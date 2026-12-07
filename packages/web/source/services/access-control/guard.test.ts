import { describe, expect, it, vi } from 'vitest'

import { defineService } from '../../core/define.js'
import { AccessControl } from './access-control.js'
import { createAccessControlGuard } from './guard.js'

import type { WebGuardContext, WebRouteMeta } from '../../core/guard.js'
import type { WebServiceModule } from '../../core/define.js'

function createContext<Control extends WebServiceModule<string, AccessControl>>(access: Control, control: AccessControl, meta: WebRouteMeta): WebGuardContext<[Control]> {
  return {
    path: '/reports',
    match: {} as never,
    meta,
    params: {},
    search: {},
    hash: '',
    services: { [access.name]: control } as never,
    signal: new AbortController().signal,
  }
}

describe('createAccessControlGuard', () => {
  it('没有权限声明或权限列表为空时不加载快照', async () => {
    const loader = vi.fn(async () => [])
    const control = new AccessControl({ loader })
    const access = defineService({ name: 'access', create: () => control })
    const guard = createAccessControlGuard({
      control: access,
      onDenied: () => '/forbidden',
    })

    await guard.run(createContext(access, control, {}))
    await guard.run(createContext(access, control, { permissions: [] }))

    expect(loader).not.toHaveBeenCalled()
  })

  it('加载快照后按单个 permission 放行或拒绝', async () => {
    const control = new AccessControl({
      loader: async () => [
        { service: 'report', operationId: 'read', effect: 'Allow' },
      ],
    })
    const access = defineService({ name: 'access', create: () => control })
    const guard = createAccessControlGuard({
      control: access,
      onDenied: () => ({ to: '/forbidden', replace: true }),
    })

    const allowed = await guard.run(createContext(access, control, {
      permission: 'report:read',
    }))
    const denied = await guard.run(createContext(access, control, {
      permission: 'report:write',
    }))

    expect(allowed).toBeUndefined()
    expect(denied).toEqual({ to: '/forbidden', replace: true })
  })

  it('多权限按 permissionMode 组合', async () => {
    const control = new AccessControl({
      loader: async () => [
        { service: 'account', operationId: 'queryAnyUser', effect: 'Allow' },
      ],
    })
    const access = defineService({ name: 'access', create: () => control })
    const guard = createAccessControlGuard({
      control: access,
      onDenied: () => '/forbidden',
    })
    const requirements = [
      'account:queryAnyUser',
      'account:listAnyUserLabel',
    ]

    const all = await guard.run(createContext(access, control, {
      permissions: requirements,
      permissionMode: 'all',
    }))
    const any = await guard.run(createContext(access, control, {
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
    const control = new AccessControl({ loader, ttlMs: 60_000 })
    const access = defineService({ name: 'access', create: () => control })
    const cached = createAccessControlGuard({
      control: access,
      onDenied: () => '/forbidden',
    })
    const refreshed = createAccessControlGuard({
      control: access,
      strategy: 'refresh',
      onDenied: () => '/forbidden',
    })
    const context = createContext(access, control, { permission: 'report:read' })

    await cached.run(context)
    await cached.run(context)
    expect(loader).toHaveBeenCalledTimes(1)

    await refreshed.run(context)
    expect(loader).toHaveBeenCalledTimes(2)
  })
})
