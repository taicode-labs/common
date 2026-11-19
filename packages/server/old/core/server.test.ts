import { describe, expect, it } from 'vitest'

import { defineServer } from './server.js'
import { defineConfig, defineService, defineStore } from './units.js'

const identity = { service: 'demo', title: 'Demo', version: '1.0.0' }

describe('defineServer', () => {
  it('缺少 app 的必填字段直接抛错', () => {
    expect(() => defineServer({ app: { service: 'demo' } as never, stores: [], configs: [], services: [] }, { routes: [] })).toThrow(/缺少 app/)
  })

  it('stores / configs / services 必须是数组（省略不合法，用 []）', () => {
    expect(() => defineServer({ app: identity, configs: [], services: [] } as never, { routes: [] })).toThrow(/必须是数组/)
  })

  it('routes 必须是数组（没有业务路由就写 []）', () => {
    expect(() => defineServer({ app: identity, stores: [], configs: [], services: [] }, {} as never)).toThrow(/surfaces.routes 必须是数组/)
  })

  it('返回值是纯定义：品牌 + 两个槽位原样保留', () => {
    const database = defineStore({ name: 'database', create: () => ({}) })
    const settings = defineConfig({ name: 'settings', create: () => ({}) })
    const userService = defineService({ name: 'user', create: () => ({}) })

    const role = { key: 'account.basic', name: '基础用户', description: '只读', global: false }
    const server = defineServer(
      { app: identity, roles: [role], stores: [database], configs: [settings], services: [userService] },
      { routes: [] },
    )

    expect(server.__brand).toBe('taicode.server')
    expect(server.definition.stores).toEqual([database])
    expect(server.definition.roles).toEqual([role])
    expect(server.surfaces.routes).toEqual([])
  })
})
