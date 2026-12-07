import { describe, expect, it, vi } from 'vitest'

import { defineService } from '../../core/define.js'
import { AuthService } from './access-control.js'
import { createAuthGuard } from './guard.js'

import type { WebGuardContext, WebRouteMeta } from '../../core/guard.js'
import type { WebServiceModule } from '../../core/define.js'

function createContext<Service extends WebServiceModule<string, AuthService>>(access: Service, auth: AuthService, meta: WebRouteMeta): WebGuardContext<[Service]> {
  return {
    path: '/reports',
    match: {} as never,
    meta,
    params: {},
    search: {},
    hash: '',
    services: { [access.name]: auth } as never,
    signal: new AbortController().signal,
  }
}

describe('createAuthGuard', () => {
  it('没有权限声明或权限列表为空时不加载快照', async () => {
    const loader = vi.fn(async () => [])
    const auth = new AuthService({ loader })
    const authModule = defineService({ name: 'auth', create: () => auth })
    const guard = createAuthGuard({
      service: authModule,
      onDenied: () => '/forbidden',
    })

    await guard.run(createContext(authModule, auth, {}))
    await guard.run(createContext(authModule, auth, { permissions: [] }))

    expect(loader).not.toHaveBeenCalled()
  })

  it('加载快照后按单个 permission 放行或拒绝', async () => {
    const auth = new AuthService({
      loader: async () => [
        { service: 'report', operationId: 'read', effect: 'Allow' },
      ],
    })
    const authModule = defineService({ name: 'auth', create: () => auth })
    const guard = createAuthGuard({
      service: authModule,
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
    const auth = new AuthService({
      loader: async () => [
        { service: 'account', operationId: 'queryAnyUser', effect: 'Allow' },
      ],
    })
    const authModule = defineService({ name: 'auth', create: () => auth })
    const guard = createAuthGuard({
      service: authModule,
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

  it('默认复用全局快照缓存，refresh 策略强制更新', async () => {
    const loader = vi.fn(async () => [
      { service: 'report', operationId: 'read', effect: 'Allow' as const },
    ])
    const auth = new AuthService({ loader, ttlMs: 60_000 })
    const authModule = defineService({ name: 'auth', create: () => auth })
    const cached = createAuthGuard({
      service: authModule,
      onDenied: () => '/forbidden',
    })
    const refreshed = createAuthGuard({
      service: authModule,
      strategy: 'refresh',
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
