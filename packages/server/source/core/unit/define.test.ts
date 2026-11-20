import { describe, expect, it } from 'vitest'

import { defineClient, defineConfig, defineService, defineStore, getModuleDefinition } from './define.js'

import type { ClientContextFor, ConfigContextFor, ServiceContextFor, StoreContext, ViewOf } from './define.js'

describe('defineStore', () => {
  it('返回不可变的单元：kind / name 就位，定义收在 WeakMap 里', () => {
    const unit = defineStore({ name: 'database', create: () => ({ marker: 'db' }) })

    expect(unit.kind).toBe('store')
    expect(unit.name).toBe('database')
    expect(Object.isFrozen(unit)).toBe(true)
    expect(getModuleDefinition(unit)).toMatchObject({ kind: 'store', name: 'database', uses: [] })
  })

  it('缺 name 直接抛错（它同时是 ctx 上的键）', () => {
    expect(() => defineStore({ name: '', create: () => ({}) })).toThrow(/缺少 name/)
  })

  it('缺 create 直接抛错（不是等到装配期才发现）', () => {
    expect(() => defineStore({ name: 'db' } as never)).toThrow(/缺少 create/)
  })

  it('不是 define* 产物的对象读定义时报错', () => {
    expect(() => getModuleDefinition({ kind: 'store', name: 'fake' } as never)).toThrow(/不是 defineStore/)
  })
})

describe('clean 只属于 store', () => {
  it('store 定义带上 clean', () => {
    const clean = (): void => {}
    const store = defineStore({ name: 'database', create: () => ({}), clean })

    expect(getModuleDefinition(store).clean).toBe(clean)
  })

  it('其它层即使带 clean 也不承接', () => {
    const clean = (): void => {}
    const service = defineService({ name: 'user', create: () => ({}), clean } as never)

    expect(getModuleDefinition(service).clean).toBeUndefined()
  })
})

describe('defineConfig / defineClient / defineService', () => {
  it('kind 各归各层，uses 被记录', () => {
    const store = defineStore({ name: 'database', create: () => ({}) })
    const config = defineConfig({ name: 'settings', uses: [store] as const, create: () => ({}) })
    const client = defineClient({ name: 'webhook', uses: [store, config] as const, create: () => ({}) })
    const service = defineService({ name: 'user', uses: [config, client] as const, create: () => ({}) })

    expect(config.kind).toBe('config')
    expect(client.kind).toBe('client')
    expect(service.kind).toBe('service')
    expect(getModuleDefinition(service).uses).toEqual([config, client])
  })
})

const settings = defineConfig({ name: 'settings', create: () => ({ version: 1 }) })
const database = defineStore({ name: 'database', create: () => ({ marker: 'db' }) })
const userService = defineService({ name: 'user', create: () => ({ run(): string { return 'ok' } }) })

// 编译期断言：映射必须按层挑键、按 name 取 Value；任何一处退化都会被 tsc 拦下
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
type Assert<T extends true> = T

export type ViewOfChecks = [
  Assert<Equals<ViewOf<readonly [typeof settings, typeof userService], 'config'>, { readonly settings: { version: number } }>>,
  Assert<Equals<ViewOf<readonly [typeof settings, typeof userService], 'service'>, { readonly user: { run(): string } }>>,
  Assert<Equals<ViewOf<readonly [typeof database], 'store'>, { readonly database: { marker: string } }>>,
  Assert<Equals<keyof ViewOf<readonly [typeof settings], 'service'>, never>>,
]

interface ContextEnv {
  readonly APP_TOKEN?: string
}

// 编译期断言：每层 ctx 只存在它能用的键；拿不到的键不是 never、也不是空对象，而是不存在
export type ModuleContextChecks = [
  Assert<Equals<keyof StoreContext<ContextEnv>, 'log' | 'env'>>,
  Assert<Equals<keyof ConfigContextFor<readonly [typeof database], ContextEnv>, 'log' | 'env' | 'stores'>>,
  Assert<Equals<keyof ClientContextFor<readonly [typeof database, typeof settings]>, 'log' | 'stores' | 'configs'>>,
  Assert<
    Equals<
      keyof ServiceContextFor<readonly [typeof database, typeof settings, typeof userService]>,
      'log' | 'stores' | 'configs' | 'clients' | 'services'
    >
  >,
]

describe('ViewOf', () => {
  it('运行期视图就是按 name 键控的那份值', () => {
    const configs: ViewOf<readonly [typeof settings, typeof userService], 'config'> = { settings: { version: 1 } }

    expect([settings.name, database.name, userService.name]).toEqual(['settings', 'database', 'user'])
    expect(configs.settings.version).toBe(1)
  })

  it('同名的两个单元各归各层，不互相覆盖', () => {
    const configA = defineConfig({ name: 'A', create: () => ({ from: 'config' }) })
    const serviceA = defineService({ name: 'A', create: () => ({ from: 'service' }) })
    type Uses = readonly [typeof configA, typeof serviceA]

    const configs: ViewOf<Uses, 'config'> = { A: { from: 'config' } }
    const services: ViewOf<Uses, 'service'> = { A: { from: 'service' } }

    expect([configA.name, serviceA.name]).toEqual(['A', 'A'])
    expect(configs.A.from).toBe('config')
    expect(services.A.from).toBe('service')
  })
})
