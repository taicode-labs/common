import { describe, expect, it, vi } from 'vitest'

import { AuthService } from '../../builtin/auth/service.js'
import { createMemoryStore } from '../../builtin/platform/store.js'
import { createAuthGuard } from './auth.js'
import { defineService } from '../unit/define.js'
import { WebAccessDeniedError } from '../router/runtime/access-error.js'

import type { WebAccess, WebAuthService } from '../../builtin/auth/index.js'
import type { CatchResult } from '@taicode/common-base'
import type { SigninApiError } from '../../builtin/auth/signin.js'
import type { WebServiceModule } from '../unit/define.js'
import type { WebGuardContext } from '../router/guard.js'

interface TestUser {
  readonly id: string
}

const USER: TestUser = { id: 'user-1' }

function ok<T>(value: T): CatchResult<T, SigninApiError> {
  return { value, isError: () => false } as CatchResult<T, SigninApiError>
}

function createContext<Service extends WebServiceModule<string, WebAuthService>>(
  authModule: Service,
  auth: WebAuthService,
  access?: WebAccess,
): WebGuardContext<[Service]> {
  return {
    match: {
      kind: 'page',
      path: '/reports',
      chain: [],
      leaf: {} as never,
      meta: {},
      ...(access === undefined ? {} : { access }),
      params: {},
      rawSearch: {},
      search: {},
      hash: '',
    },
    services: { [authModule.name]: auth } as never,
    signal: new AbortController().signal,
  }
}

function createAuth(user: TestUser | null, permissions: Array<{ service: string; operationId: string; effect: 'Allow' | 'Deny' }> = []) {
  return new AuthService<TestUser>({
    loader: async () => ({ user, permissions }),
  })
}

describe('createAuthGuard', () => {
  it('没有 access 声明或 public 时不加载 auth service', async () => {
    const auth = createAuth(USER)
    const load = vi.spyOn(auth, 'load')
    const authModule = defineService({ name: 'auth', create: () => auth })
    const guard = createAuthGuard({
      service: authModule,
      onUnauthenticated: () => '/sign-in',
      onDenied: () => '/forbidden',
    })

    await guard.run(createContext(authModule, auth))
    await guard.run(createContext(authModule, auth, 'public'))

    expect(load).not.toHaveBeenCalled()
  })

  it('authenticated 对匿名用户执行未登录处理', async () => {
    const auth = createAuth(null)
    const authModule = defineService({ name: 'auth', create: () => auth })
    let seen: unknown
    const guard = createAuthGuard({
      service: authModule,
      onUnauthenticated: (context) => {
        seen = context
        return '/sign-in'
      },
      onDenied: () => '/forbidden',
    })

    await expect(guard.run(createContext(authModule, auth, 'authenticated'))).resolves.toBe('/sign-in')
    expect(Object.keys(seen as object).sort()).toEqual(['match', 'reason'])
    expect(seen).toMatchObject({
      match: { kind: 'page', path: '/reports', access: 'authenticated' },
      reason: 'unauthenticated',
    })
  })

  it('authenticated 放行已登录用户', async () => {
    const auth = createAuth(USER)
    const authModule = defineService({ name: 'auth', create: () => auth })
    const guard = createAuthGuard({
      service: authModule,
      onUnauthenticated: () => '/sign-in',
      onDenied: () => '/forbidden',
    })

    await expect(guard.run(createContext(authModule, auth, 'authenticated'))).resolves.toBeUndefined()
  })

  it('按单个权限键放行或拒绝', async () => {
    const auth = createAuth(USER, [
      { service: 'report', operationId: 'read', effect: 'Allow' },
    ])
    const authModule = defineService({ name: 'auth', create: () => auth })
    const guard = createAuthGuard({
      service: authModule,
      onUnauthenticated: () => '/sign-in',
      onDenied: () => ({ to: '/forbidden', replace: true }),
    })

    const allowed = await guard.run(createContext(authModule, auth, 'report:read'))
    const denied = await guard.run(createContext(authModule, auth, 'report:write'))

    expect(allowed).toBeUndefined()
    expect(denied).toEqual({ to: '/forbidden', replace: true })
  })

  it('数组按 AND、anyOf 按 OR 组合', async () => {
    const auth = createAuth(USER, [
      { service: 'account', operationId: 'queryAnyUser', effect: 'Allow' },
    ])
    const authModule = defineService({ name: 'auth', create: () => auth })
    const guard = createAuthGuard({
      service: authModule,
      onUnauthenticated: () => '/sign-in',
      onDenied: () => '/forbidden',
    })
    const requirements = [
      'account:queryAnyUser',
      'account:listAnyUserLabel',
    ] as const

    const all = await guard.run(createContext(authModule, auth, requirements))
    const any = await guard.run(createContext(authModule, auth, { anyOf: requirements }))

    expect(all).toBe('/forbidden')
    expect(any).toBeUndefined()
  })

  it('默认复用快照缓存，refresh 策略强制更新', async () => {
    const loader = vi.fn(async () => ({
      user: USER,
      permissions: [{ service: 'report', operationId: 'read', effect: 'Allow' as const }],
    }))
    const auth = new AuthService({ loader, ttlMs: 60_000 })
    const authModule = defineService({ name: 'auth', create: () => auth })
    const cached = createAuthGuard({
      service: authModule,
      onUnauthenticated: () => '/sign-in',
      onDenied: () => '/forbidden',
    })
    const refreshed = createAuthGuard({
      service: authModule,
      strategy: 'refresh',
      onUnauthenticated: () => '/sign-in',
      onDenied: () => '/forbidden',
    })
    const context = createContext(authModule, auth, 'report:read')

    await cached.run(context)
    await cached.run(context)
    expect(loader).toHaveBeenCalledTimes(1)

    await refreshed.run(context)
    expect(loader).toHaveBeenCalledTimes(2)
  })

  it('省略去向时抛出内置拒绝错误，交由路由渲染内置页', async () => {
    const auth = createAuth(USER, [
      { service: 'report', operationId: 'read', effect: 'Allow' },
    ])
    const authModule = defineService({ name: 'auth', create: () => auth })
    const guard = createAuthGuard({ service: authModule })

    const denied = guard.run(createContext(authModule, auth, 'report:write'))
    await expect(denied).rejects.toBeInstanceOf(WebAccessDeniedError)
    await expect(denied).rejects.toMatchObject({ kind: 'denied' })
  })

  it('省略未登录去向时抛出 unauthenticated 拒绝错误', async () => {
    const auth = createAuth(null)
    const authModule = defineService({ name: 'auth', create: () => auth })
    const guard = createAuthGuard({ service: authModule })

    await expect(guard.run(createContext(authModule, auth, 'authenticated')))
      .rejects.toMatchObject({ kind: 'unauthenticated' })
  })
})

describe('AuthService 登录弹窗', () => {
  it('已登录时关闭刷新后恢复的等待弹窗并清理持久化状态', async () => {
    const store = createMemoryStore({
      '__signin_service_state__': JSON.stringify({
        ticket: {
          ticket: 'ticket-1',
          signinUrl: 'https://example.com/signin',
          expiredTime: new Date(Date.now() + 60_000).toISOString(),
        },
        dialogStatus: 'waiting',
        errorMessage: '',
        timestamp: Date.now(),
      }),
    })
    const checkStatus = vi.fn(async () => ok({ status: 'Pending' as const }))
    const auth = new AuthService<TestUser>({
      loader: async () => ({ user: USER, permissions: [] }),
      signin: {
        store,
        pollInterval: 10,
        applySignin: async () => ok({
          ticket: 'ticket-2',
          signinUrl: 'https://example.com/signin',
          expiredTime: new Date(Date.now() + 60_000).toISOString(),
        }),
        checkStatus,
      },
    })

    await auth.load()

    expect(auth.authenticated).toBe(true)
    await new Promise(resolve => setTimeout(resolve, 150))
    expect(auth.signin?.isDialogOpen).toBe(false)
    expect(store.get('__signin_service_state__')).toBeNull()

    // 已登录后票据轮询必须真正停止，而不是仅隐藏弹窗：结算后再观察一个周期，调用次数不再增长。
    const settledCount = checkStatus.mock.calls.length
    await new Promise(resolve => setTimeout(resolve, 100))
    expect(checkStatus.mock.calls.length).toBe(settledCount)

    auth.dispose()
  })
})
