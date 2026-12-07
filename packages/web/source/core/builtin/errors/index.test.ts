import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { routerRuntimeOf, startWebApp } from '../../design/app/boot/assemble.js'
import { defineWeb } from '../../design/app/define.js'
import { defineService } from '../../design/unit/define.js'
import { browserPlatform } from '../platform/index.js'
import { defineRoute } from '../../design/router/route.js'

import type { WebErrorContext } from './index.js'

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
  it('defineWeb 校验 onError 是函数', () => {
    expect(() => defineWeb(browserPlatform, { onError: 1 as never }))
      .toThrow('onError 必须是函数')
  })

  it('模块 create 失败时策略拿到 startup 来源，此时还没有 router', async () => {
    const seen: WebErrorContext[] = []
    const broken = defineService({
      name: 'broken',
      create: () => { throw new Error('network down') },
    })

    const app = defineWeb(browserPlatform, {
      services: [broken],
      onError: (context) => { seen.push(context as WebErrorContext) },
    })

    await expect(startWebApp(app, { env: {} })).rejects.toThrow('service:broken 的 create 失败：network down')

    expect(seen).toHaveLength(1)
    expect(seen[0]?.source).toBe('startup')
    expect(seen[0]?.router).toBeUndefined()
    expect((seen[0]?.error as Error).message).toContain('network down')
  })

  it('首屏 loader 错误交给策略，跳转经内核 router', async () => {
    const seen: WebErrorContext[] = []
    const app = defineWeb(browserPlatform, {
      routes: [
        defineRoute({ path: '/', title: '首页', component: Page }),
        defineRoute({
          path: '/broken',
          title: '失败页',
          component: Page,
          loader: () => { throw new Error('loader down') },
        }),
        defineRoute({ path: '/login', title: '登录', component: Page }),
      ],
      onError: (context) => {
        seen.push(context as WebErrorContext)
        return { type: 'navigate', path: '/login' }
      },
    })

    window.history.replaceState({}, '', '/broken')
    const handle = await startWebApp(app, { env: {} })
    const router = routerRuntimeOf(handle)?.router

    expect(seen).toHaveLength(1)
    expect(seen[0]?.source).toBe('route')
    expect(seen[0]?.router).toBe(router)
    expect(seen[0]?.services).toEqual({})
    expect(router?.current()).toBe('/login')

    await handle.dispose()
  })

  it('ready 失败按降级处理，并可返回 SSR 状态码', async () => {
    const seen: WebErrorContext[] = []
    const flaky = defineService({
      name: 'flaky',
      create: () => ({}),
      ready: () => { throw new Error('warmup failed') },
    })

    const app = defineWeb(browserPlatform, {
      services: [flaky],
      onError: (context) => {
        seen.push(context as WebErrorContext)
        return { type: 'status', status: 503 }
      },
    })

    const handle = await startWebApp(app, { env: {} })
    await handle.ready

    expect(seen).toHaveLength(1)
    expect(seen[0]?.source).toBe('ready')
    expect(seen[0]?.services).toHaveProperty('flaky')
    expect(handle.readyErrors).toHaveLength(1)
    expect(handle.errorStatus).toBe(503)

    await handle.dispose()
  })

  it('运行期未捕获的拒绝进入策略，并在释放后取消订阅', async () => {
    const seen: WebErrorContext[] = []
    const app = defineWeb(browserPlatform, {
      services: [defineService({ name: 'empty', create: () => ({}) })],
      onError: (context) => {
        seen.push(context as WebErrorContext)
        return { type: 'status', status: 500 }
      },
    })

    const handle = await startWebApp(app, { env: {} })

    dispatchRejection(new Error('event handler boom'))
    await vi.waitFor(() => { expect(seen).toHaveLength(1) })
    expect(seen[0]?.source).toBe('async')
    expect(seen[0]?.services).toHaveProperty('empty')
    expect(seen[0]?.router).toBe(routerRuntimeOf(handle)?.router)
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
    const app = defineWeb(browserPlatform, {
      services: [broken],
      onError: () => { throw new Error('policy boom') },
    })

    await expect(startWebApp(app, { env: {} })).rejects.toThrow('service:broken 的 create 失败：network down')
  })
})
