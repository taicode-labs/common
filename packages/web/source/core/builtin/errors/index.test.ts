import { SystemError, UserError } from '@taicode/common-base'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { routerRuntimeOf, startApp } from '../../design/app/boot/assemble.js'
import { defineApp } from '../../design/app/define.js'
import { defineService } from '../../design/unit/define.js'
import { browserPlatform } from '../platform/index.js'
import { defineRoute } from '../../design/router/route.js'
import { HttpError } from '../../../utils/http-error/index.js'
import { createErrorRuntime, formatError } from './index.js'

import type { ErrorCatalog, ErrorPolicyContext } from './index.js'

beforeEach(() => { window.history.replaceState({}, '', '/') })
afterEach(() => { window.history.replaceState({}, '', '/') })

function Page(): null {
  return null
}

/** jsdom 有 unhandledrejection 监听，但没有 PromiseRejectionEvent 构造器；手动补 reason */
function dispatchRejection(reason: unknown): void {
  const event = new Event('unhandledrejection') as Event & { reason?: unknown }
  Object.defineProperty(event, 'reason', { value: reason })
  window.dispatchEvent(event)
}

describe('应用级错误策略', () => {
  it('defineApp 校验 runtime.error.policy 是函数', () => {
    expect(() => defineApp({
      modules: {},
      runtime: {
        error: 1 as never,
      },
    }))
      .toThrow('runtime.error 必须是对象')
    expect(() => defineApp({
      modules: {},
      runtime: {
        error: { policy: 1 as never },
      },
    }))
      .toThrow('runtime.error.policy 必须是函数')
  })

  it('模块 create 失败时策略只收到原始错误和 startup 来源', async () => {
    const seen: ErrorPolicyContext[] = []
    const failure = new SystemError('NETWORK_DOWN', undefined, 'network down')
    const broken = defineService({
      name: 'broken',
      create: () => { throw failure },
    })

    const app = defineApp({
      modules: {
        services: [broken],
      },
      runtime: {
        error: { policy: (context) => { seen.push(context as ErrorPolicyContext); } },
      },
    })

    await expect(startApp(app, browserPlatform, { env: {} })).rejects.toThrow('service:broken 的 create 失败：network down')

    expect(seen).toHaveLength(1)
    expect(Object.keys(seen[0] ?? {}).sort()).toEqual(['error', 'source'])
    expect(seen[0]?.error).toBe(failure)
    expect(seen[0]?.source).toBe('startup')
    expect(SystemError.is(seen[0]?.error) && seen[0].error.type).toBe('NETWORK_DOWN')
  })

  it('首屏 loader 错误交给策略，跳转由内核 runtime 执行', async () => {
    const seen: ErrorPolicyContext[] = []
    const failure = new Error('loader down')
    const app = defineApp({
      modules: {
        routes: [
            defineRoute({ path: '/', title: '首页', component: Page }),
            defineRoute({
                path: '/broken',
                title: '失败页',
                component: Page,
                loader: () => { throw failure; },
            }),
            defineRoute({ path: '/login', title: '登录', component: Page }),
        ],
      },
      runtime: {
        error: {
            policy: (context) => {
                seen.push(context as ErrorPolicyContext);
                return { type: 'navigate', path: '/login' };
            },
        },
      },
    })

    window.history.replaceState({}, '', '/broken')
    const handle = await startApp(app, browserPlatform, { env: {} })
    const router = routerRuntimeOf(handle)?.router

    expect(seen).toHaveLength(1)
    expect(seen[0]?.error).toBe(failure)
    expect(seen[0]?.source).toBe('route')
    expect(router?.current()).toBe('/login')

    await handle.dispose()
  })

  it('ready 失败按降级处理，并可返回 SSR 状态码', async () => {
    const seen: ErrorPolicyContext[] = []
    const failure = new Error('warmup failed')
    const flaky = defineService({
      name: 'flaky',
      create: () => ({}),
      ready: () => { throw failure },
    })

    const app = defineApp({
      modules: {
        services: [flaky],
      },
      runtime: {
        error: {
            policy: (context) => {
                seen.push(context as ErrorPolicyContext);
                return { type: 'status', status: 503 };
            },
        },
      },
    })

    const handle = await startApp(app, browserPlatform, { env: {} })
    await handle.ready

    expect(seen).toHaveLength(1)
    expect(seen[0]?.error).toBe(failure)
    expect(seen[0]?.source).toBe('ready')
    expect(handle.readyErrors).toHaveLength(1)
    expect(handle.errorStatus).toBe(503)

    await handle.dispose()
  })

  it('运行期未捕获的拒绝保留原始 UserError 实例，并在释放后取消订阅', async () => {
    const failure = new UserError('AUTH_FAILED', { operation: 'profile.load' }, '登录已失效')
    const seen: ErrorPolicyContext[] = []
    const app = defineApp({
      modules: {
        services: [defineService({ name: 'empty', create: () => ({}) })],
      },
      runtime: {
        error: {
            policy: (context) => {
                seen.push(context as ErrorPolicyContext);
                return { type: 'status', status: 500 };
            },
        },
      },
    })

    const handle = await startApp(app, browserPlatform, { env: {} })

    dispatchRejection(failure)
    await vi.waitFor(() => { expect(seen).toHaveLength(1) })
    expect(seen[0]?.source).toBe('async')
    expect(seen[0]?.error).toBe(failure)
    expect(UserError.is(seen[0]?.error) && seen[0].error.type).toBe('AUTH_FAILED')
    expect(handle.errorStatus).toBe(500)

    await handle.dispose()
    dispatchRejection(new Error('after dispose'))
    await Promise.resolve()
    expect(seen).toHaveLength(1)
  })

  it('策略自身抛错只记录日志，不替代原错误', async () => {
    const broken = defineService({
      name: 'broken',
      create: () => { throw new Error('network down') },
    })
    const app = defineApp({
      modules: {
        services: [broken],
      },
      runtime: {
        error: { policy: () => { throw new Error('policy boom'); } },
      },
    })

    await expect(startApp(app, browserPlatform, { env: {} })).rejects.toThrow('service:broken 的 create 失败：network down')
  })

  it('runtime 同步执行策略，业务直接拿到 void 而不是错误决定', () => {
    const failure = new UserError('AUTH_FAILED', undefined, '登录已失效')
    const seen: ErrorPolicyContext[] = []
    const runtime = createErrorRuntime({
      policy: (context) => {
        seen.push(context)
        return { type: 'silent' }
      },
    })

    expect(runtime.report(failure, { source: 'action', presentation: 'global' })).toBeUndefined()
    expect(seen).toEqual([{ error: failure, source: 'action' }])
  })
})

describe('common 错误格式化', () => {
  const catalog = {
    default: {
      'zh-CN': '请求失败，请稍后重试',
      'en-US': 'The request failed. Please try again.',
    },
    kinds: {
      network: {
        'zh-CN': '网络连接失败，请检查网络后重试',
        'en-US': 'Unable to connect. Check your network and try again.',
      },
      system: {
        'zh-CN': '服务暂时不可用，请稍后重试',
        'en-US': 'The service is temporarily unavailable.',
      },
    },
    codes: {
      TOO_MANY_REQUESTS: {
        messages: {
          'zh-CN': '请求过于频繁，请稍后再试',
          'en-US': 'Too many requests, please try again later',
        },
      },
      INVALID_INPUT: {
        messages: {
          'zh-CN': '提交内容不符合要求',
          'en-US': 'The submitted data is invalid.',
        },
      },
      PRESERVE_SERVER_MESSAGE: null,
    },
  } satisfies ErrorCatalog

  it('直接识别 common 原始错误，不创建派生错误模型', () => {
    const http = new HttpError({
      status: 400,
      code: 'TOO_MANY_REQUESTS',
      body: { status: 'TOO_MANY_REQUESTS', message: '请求过于频繁' },
      request: { method: 'POST', url: '/sign-in' },
    })
    expect(http).toBeInstanceOf(HttpError)
    expect(formatError(http, catalog, 'zh-CN')).toBe('请求过于频繁，请稍后再试')
    expect(formatError(http, catalog, 'en-US')).toBe('Too many requests, please try again later')

    const user = new UserError('INVALID_INPUT', { field: 'name' }, '名称无效')
    expect(UserError.is(user)).toBe(true)
    expect(formatError(user, catalog, 'zh-CN')).toBe('提交内容不符合要求')

    const system = new SystemError('DATABASE_DOWN', undefined, '数据库连接失败')
    expect(SystemError.is(system)).toBe(true)
    expect(formatError(system, catalog, 'en-US')).toBe('The service is temporarily unavailable.')
  })

  it('识别 SDK 包装、网络错误、取消和保留服务端文案', () => {
    const server = new HttpError({
      status: 400,
      code: 'PRESERVE_SERVER_MESSAGE',
      body: { status: 'PRESERVE_SERVER_MESSAGE', message: '请使用新的验证码' },
      request: { method: 'POST', url: '/security-code/verify' },
    })
    expect(formatError({ error: server }, catalog, 'en-US')).toBe('请使用新的验证码')

    const network = new TypeError('Failed to fetch')
    expect(formatError(network, catalog, 'zh-CN')).toBe('网络连接失败，请检查网络后重试')
    expect(formatError(network, catalog, 'en-US')).toBe('Unable to connect. Check your network and try again.')

    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' })
    expect(formatError(abort, catalog, 'zh-CN')).toBe('aborted')
  })
})
