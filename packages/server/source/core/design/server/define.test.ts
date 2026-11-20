import { describe, expect, it } from 'vitest'

import { definePlugin, defineServer } from './define.js'
import { defineConfig, defineService, defineStore } from '../unit/define.js'

import type { ServerEnv } from './define.js'

const identity = { service: 'demo', title: 'Demo', version: '1.0.0' }

describe('defineServer', () => {
  it('缺少 app 的必填字段直接抛错', () => {
    expect(() => defineServer({ app: { service: 'demo' } as never, stores: [], configs: [], services: [], routes: [] })).toThrow(/缺少 app/)
  })

  it('stores / configs / services 必须是数组（省略不合法，用 []）', () => {
    expect(() => defineServer({ app: identity, configs: [], services: [], routes: [] } as never)).toThrow(/必须是数组/)
  })

  it('routes 必须是数组（没有业务路由就写 []）', () => {
    expect(() => defineServer({ app: identity, stores: [], configs: [], services: [] } as never)).toThrow(/routes 必须是数组/)
  })

  it('返回值是纯定义：品牌 + 定义原样保留', () => {
    const database = defineStore({ name: 'database', create: () => ({}) })
    const settings = defineConfig({ name: 'settings', create: () => ({}) })
    const userService = defineService({ name: 'user', create: () => ({}) })

    const role = { key: 'account.basic', name: '基础用户', description: '只读', global: false }
    const server = defineServer({
      app: identity,
      roles: [role],
      stores: [database],
      configs: [settings],
      services: [userService],
      routes: [],
    })

    expect(server.__brand).toBe('taicode.server')
    expect(server.definition.stores).toEqual([database])
    expect(server.definition.roles).toEqual([role])
    expect(server.definition.routes).toEqual([])
  })

  it('definePlugin 产出与单元同形状的值对象，并校验 name / setup', () => {
    const plugin = definePlugin({ name: 'timing', setup: () => {} })

    expect(plugin.kind).toBe('plugin')
    expect(plugin.name).toBe('timing')
    expect(Object.isFrozen(plugin)).toBe(true)

    expect(() => definePlugin({ name: '', setup: () => {} })).toThrow(/缺少 name/)
    expect(() => definePlugin({ name: 'timing' } as never)).toThrow(/缺少 setup/)
    expect(() => definePlugin({ name: 'timing', uses: 'nope', setup: () => {} } as never)).toThrow(/uses 必须是数组/)
  })

  it('plugins 必须是数组（省略不合法，用 [] 或直接不写）', () => {
    expect(() => defineServer({ app: identity, stores: [], configs: [], services: [], routes: [], plugins: {} } as never)).toThrow(/plugins 必须是数组/)
  })

  it('Env 由 store / config 单元推导，调用处不写泛型', () => {
    interface DemoEnv {
      readonly APP_GREETING?: string
    }

    const database = defineStore<'database', object, DemoEnv>({ name: 'database', create: () => ({}) })
    const settings = defineConfig<'settings', { readonly greeting: string }, [], DemoEnv>({
      name: 'settings',
      create: () => ({ greeting: 'hi' }),
    })

    const server = defineServer({ app: identity, stores: [database], configs: [settings], services: [], routes: [] })

    type Env = ServerEnv<typeof server>
    // 编译期：Env 必须真的是 DemoEnv（若退化成 object，keyof 会是 never）
    const key: keyof Env = 'APP_GREETING'
    const env: Env = { APP_GREETING: 'hi' }

    expect(server.__brand).toBe('taicode.server')
    expect(key).toBe('APP_GREETING')
    expect(env.APP_GREETING).toBe('hi')
  })
})
