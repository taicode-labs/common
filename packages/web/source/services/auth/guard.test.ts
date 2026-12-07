import { describe, expect, it, vi } from 'vitest'

import { defineService } from '../../core/design/unit/define.js'
import { AuthService } from './auth.js'
import { createAuthGuard } from './guard.js'

import type { WebAuthService } from '../../core/builtin/auth/index.js'
import type { WebServiceModule } from '../../core/design/unit/define.js'
import type { WebGuardContext, WebRouteMeta } from '../../core/design/router/guard.js'

interface TestUser {
  readonly id: string
}

const USER: TestUser = { id: 'user-1' }

function createContext<Service extends WebServiceModule<string, WebAuthService>>(authModule: Service, auth: WebAuthService, meta: WebRouteMeta): WebGuardContext<[Service]> {
  return {
    path: '/reports',
    match: {} as never,
    meta,
    params: {},
    search: {},
    hash: '',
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
  it('没有登录或权限声明时不加载 auth service', async () => {
    const auth = createAuth(USER)
    const load = vi.spyOn(auth, 'load')
    const authModule = defineService({ name: 'auth', create: () => auth })
    const guard = createAuthGuard({
      service: authModule,
      onUnauthenticated: () => '/sign-in',
      onDenied: () => '/forbidden',
    })

    await guard.run(createContext(authModule, auth, {}))
    await guard.run(createContext(authModule, auth, { permissions: [] }))

    expect(load).not.toHaveBeenCalled()
  })

  it('requiresAuth 对匿名用户执行未登录处理', async () => {
    const auth = createAuth(null)
    const authModule = defineService({ name: 'auth', create: () => auth })
    const guard = createAuthGuard({
      service: authModule,
      onUnauthenticated: () => '/sign-in',
      onDenied: () => '/forbidden',
    })

    await expect(guard.run(createContext(authModule, auth, { requiresAuth: true }))).resolves.toBe('/sign-in')
  })

  it('requiresAuth 放行已登录用户', async () => {
    const auth = createAuth(USER)
    const authModule = defineService({ name: 'auth', create: () => auth })
    const guard = createAuthGuard({
      service: authModule,
      onUnauthenticated: () => '/sign-in',
      onDenied: () => '/forbidden',
    })

    await expect(guard.run(createContext(authModule, auth, { requiresAuth: true }))).resolves.toBeUndefined()
  })

  it('按单个 permission 放行或拒绝', async () => {
    const auth = createAuth(USER, [
      { service: 'report', operationId: 'read', effect: 'Allow' },
    ])
    const authModule = defineService({ name: 'auth', create: () => auth })
    const guard = createAuthGuard({
      service: authModule,
      onUnauthenticated: () => '/sign-in',
      onDenied: () => ({ to: '/forbidden', replace: true }),
    })

    const allowed = await guard.run(createContext(authModule, auth, {
      permission: 'report:read',
    }))
    const denied = await guard.run(createContext(authModule, auth, {
      permission: 'report:write',
    }))

    expect(allowed).toBeUndefined()
    expect(denied).toEqual({ to: '/forbidden', replace: true })
  })

  it('多权限按 permissionMode 组合', async () => {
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
    ]

    const all = await guard.run(createContext(authModule, auth, {
      permissions: requirements,
      permissionMode: 'all',
    }))
    const any = await guard.run(createContext(authModule, auth, {
      permissions: requirements,
      permissionMode: 'any',
    }))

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
    const context = createContext(authModule, auth, { permission: 'report:read' })

    await cached.run(context)
    await cached.run(context)
    expect(loader).toHaveBeenCalledTimes(1)

    await refreshed.run(context)
    expect(loader).toHaveBeenCalledTimes(2)
  })
})
