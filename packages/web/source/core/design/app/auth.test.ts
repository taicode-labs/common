import { describe, expect, it, vi } from 'vitest'

import { DefaultAuthService } from '../../builtin/auth/service.js'
import { createMemoryKeyValueStore } from '../../builtin/platform/store.js'
import { createAuthGuard } from './auth.js'
import { AccessDeniedError } from '../router/runtime/access-error.js'

import type { Access, AuthService } from '../../builtin/auth/index.js'
import type { CatchResult } from '@taicode/common-base'
import type { SigninApiError } from '../../builtin/auth/signin.js'
import type { AuthConfig } from './auth.js'
import type { GuardContext } from '../router/guard.js'
import type { ServiceModule } from '../unit/define.js'

interface TestUser {
  readonly id: string
}

const USER: TestUser = { id: 'user-1' }

function ok<T>(value: T): CatchResult<T, SigninApiError> {
  return { value, isError: () => false } as CatchResult<T, SigninApiError>
}

type AuthModule = ServiceModule<'auth', AuthService>

function createContext(
  auth: AuthService,
  access?: Access,
): GuardContext<[AuthModule]> {
  return {
    match: {
      kind: 'page',
      path: '/reports',
      pattern: '/reports',
      href: '/reports',
      chain: [],
      leaf: {} as never,
      meta: {},
      ...(access === undefined ? {} : { access }),
      params: {},
      rawSearch: {},
      search: {},
      hash: '',
    },
    services: { auth } as never,
    signal: new AbortController().signal,
  }
}

function createAuth(user: TestUser | null, permissions: Array<{ service: string; operationId: string; effect: 'Allow' | 'Deny' }> = []) {
  return new DefaultAuthService<TestUser>({
    loader: async () => ({ user, permissions }),
  })
}

describe('createAuthGuard', () => {
  it('没有 access 声明或 public 时不加载 auth service', async () => {
    const auth = createAuth(USER)
    const load = vi.spyOn(auth, 'load')
    const config = {
      onUnauthenticated: () => '/sign-in',
      onDenied: () => '/forbidden',
      create: () => auth,
    } satisfies AuthConfig
    const guard = createAuthGuard(config)

    await guard.run(createContext(auth))
    await guard.run(createContext(auth, 'public'))

    expect(load).not.toHaveBeenCalled()
  })

  it('authenticated 对匿名用户执行未登录处理', async () => {
    const auth = createAuth(null)
    let seen: unknown
    const config = {
      onUnauthenticated: (context) => {
        seen = context
        return '/sign-in'
      },
      onDenied: () => '/forbidden',
      create: () => auth,
    } satisfies AuthConfig
    const guard = createAuthGuard(config)

    await expect(guard.run(createContext(auth, 'authenticated'))).resolves.toBe('/sign-in')
    expect(Object.keys(seen as object).sort()).toEqual(['match', 'reason'])
    expect(seen).toMatchObject({
      match: { kind: 'page', path: '/reports', access: 'authenticated' },
      reason: 'unauthenticated',
    })
  })

  it('authenticated 放行已登录用户', async () => {
    const auth = createAuth(USER)
    const config = {
      onUnauthenticated: () => '/sign-in',
      onDenied: () => '/forbidden',
      create: () => auth,
    } satisfies AuthConfig
    const guard = createAuthGuard(config)

    await expect(guard.run(createContext(auth, 'authenticated'))).resolves.toBeUndefined()
  })

  it('按单个权限键放行或拒绝', async () => {
    const auth = createAuth(USER, [
      { service: 'report', operationId: 'read', effect: 'Allow' },
    ])
    const config = {
      onUnauthenticated: () => '/sign-in',
      onDenied: () => ({ to: '/forbidden', replace: true }),
      create: () => auth,
    } satisfies AuthConfig
    const guard = createAuthGuard(config)

    const allowed = await guard.run(createContext(auth, 'report:read'))
    const denied = await guard.run(createContext(auth, 'report:write'))

    expect(allowed).toBeUndefined()
    expect(denied).toEqual({ to: '/forbidden', replace: true })
  })

  it('数组按 AND、anyOf 按 OR 组合', async () => {
    const auth = createAuth(USER, [
      { service: 'account', operationId: 'queryAnyUser', effect: 'Allow' },
    ])
    const config = {
      onUnauthenticated: () => '/sign-in',
      onDenied: () => '/forbidden',
      create: () => auth,
    } satisfies AuthConfig
    const guard = createAuthGuard(config)
    const requirements = [
      'account:queryAnyUser',
      'account:listAnyUserLabel',
    ] as const

    const all = await guard.run(createContext(auth, requirements))
    const any = await guard.run(createContext(auth, { anyOf: requirements }))

    expect(all).toBe('/forbidden')
    expect(any).toBeUndefined()
  })

  it('默认复用快照缓存，refresh 策略强制更新', async () => {
    const loader = vi.fn(async () => ({
      user: USER,
      permissions: [{ service: 'report', operationId: 'read', effect: 'Allow' as const }],
    }))
    const auth = new DefaultAuthService({ loader, ttlMs: 60_000 })
    const cachedConfig = {
      onUnauthenticated: () => '/sign-in',
      onDenied: () => '/forbidden',
      create: () => auth,
    } satisfies AuthConfig
    const refreshedConfig = {
      strategy: 'refresh',
      onUnauthenticated: () => '/sign-in',
      onDenied: () => '/forbidden',
      create: () => auth,
    } satisfies AuthConfig
    const cached = createAuthGuard(cachedConfig)
    const refreshed = createAuthGuard(refreshedConfig)
    const context = createContext(auth, 'report:read')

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
    const config = { create: () => auth } satisfies AuthConfig
    const guard = createAuthGuard(config)

    const denied = guard.run(createContext(auth, 'report:write'))
    await expect(denied).rejects.toBeInstanceOf(AccessDeniedError)
    await expect(denied).rejects.toMatchObject({ kind: 'denied' })
  })

  it('省略未登录去向时抛出 unauthenticated 拒绝错误', async () => {
    const auth = createAuth(null)
    const config = { create: () => auth } satisfies AuthConfig
    const guard = createAuthGuard(config)

    await expect(guard.run(createContext(auth, 'authenticated')))
      .rejects.toMatchObject({ kind: 'unauthenticated' })
  })
})

describe('DefaultAuthService 登录弹窗', () => {
  it('已登录时关闭刷新后恢复的等待弹窗并清理持久化状态', async () => {
    const store = createMemoryKeyValueStore({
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
    const auth = new DefaultAuthService<TestUser>({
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
