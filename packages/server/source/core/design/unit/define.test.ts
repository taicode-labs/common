import { describe, expect, it } from 'vitest'

import { defineClient, defineConfig, defineService, defineStore, getModuleDefinition } from './define.js'
import { defineStoreSeed } from './store-seed.js'

import type {
  ClientContextFor,
  ClientUnit,
  ConfigContextFor,
  ConfigUnit,
  ServiceContextFor,
  ServiceUnit,
  StoreContext,
  StoreUnit,
  ViewOf,
} from './define.js'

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

describe('store 的 clean', () => {
  it('只有 store 承接 clean：其它层的类型里写不出来，运行期也不会保留', () => {
    const clean = (): void => {}
    const store = defineStore({ name: 'database', create: () => ({}), clean })
    const service = defineService({ name: 'user', create: () => ({}), clean } as never)

    expect(getModuleDefinition(store).clean).toBe(clean)
    expect(getModuleDefinition(service)).not.toHaveProperty('clean')
  })

  it('clean 不是函数直接抛错', () => {
    expect(() => defineStore({ name: 'database', create: () => ({}), clean: 'nope' } as never)).toThrow(/clean 必须是函数/)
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

// ── defineXxx 自身的类型推导 ──────────────────────────────────────────────
// 这些断言只存在于编译期：`name` 必须是字面量、Value 必须由 create 的返回类型推出、
// `uses` 必须驱动 ctx 视图、seed 不得反向带偏 Value。任何一处退化成 any / unknown /
// 手写泛型依赖，`tsc --noEmit` 都会失败。

const typedStore = defineStore({ name: 'typedStore', create: () => ({ marker: 'db', count: 0 }) })
const typedConfig = defineConfig({
  name: 'typedConfig',
  uses: [typedStore] as const,
  create: (ctx) => {
    const marker: string = ctx.stores.typedStore.marker
    return { marker, limit: ctx.stores.typedStore.count + 1 }
  },
})
const typedClient = defineClient({
  name: 'typedClient',
  uses: [typedStore, typedConfig] as const,
  create: (ctx) => {
    const marker: string = ctx.stores.typedStore.marker
    const limit: number = ctx.configs.typedConfig.limit
    return { marker, limit, call: async (): Promise<string> => marker }
  },
})
const typedService = defineService({
  name: 'typedService',
  uses: [typedStore, typedConfig, typedClient] as const,
  create: (ctx) => {
    const marker: string = ctx.stores.typedStore.marker
    const limit: number = ctx.configs.typedConfig.limit
    const call: () => Promise<string> = ctx.clients.typedClient.call
    return { run: async (): Promise<string> => `${await call()}:${limit}:${marker}` }
  },
})
const typedOrchestrator = defineService({
  name: 'typedOrchestrator',
  uses: [typedService] as const,
  create: (ctx) => ({ run: ctx.services.typedService.run }),
})
const asyncStore = defineStore({ name: 'asyncStore', create: async () => ({ loaded: true as const }) })

interface ExtraEnv {
  readonly APP_TOKEN?: string
}

// 额外 env 是唯一需要显式泛型的场景：Name / Value 无法与 Env 部分应用，只能一起写。
const envStore = defineStore<'envStore', { token: string | undefined }, ExtraEnv>({
  name: 'envStore',
  create: (ctx) => ({ token: ctx.env.APP_TOKEN }),
})

const mismatchedSeed = defineStoreSeed<{ other: number }>({ name: 'mismatchedSeed', environments: ['test'], load: () => {} })
// @ts-expect-error seed 的 Value 必须与 create 推出的 Value 一致：NoInfer 不允许 seed 反过来带偏 store 的类型
const storeWithMismatchedSeed = defineStore({
  name: 'storeWithMismatchedSeed',
  create: () => ({ count: 0 }),
  seeds: [mismatchedSeed],
})
void storeWithMismatchedSeed

export type DefinitionInferenceChecks = [
  // store：name 字面量 + Value 由 create 推出
  Assert<Equals<typeof typedStore, StoreUnit<'typedStore', { marker: string; count: number }>>>,
  // 异步 create：Value 是 await 之后的形状，不是 Promise<...>
  Assert<Equals<typeof asyncStore, StoreUnit<'asyncStore', { loaded: true }>>>,
  // config / client / service：Value 与 uses 驱动的 ctx 一起被推出来
  Assert<Equals<typeof typedConfig, ConfigUnit<'typedConfig', { marker: string; limit: number }>>>,
  Assert<
    Equals<
      typeof typedClient,
      ClientUnit<'typedClient', { marker: string; limit: number; call: () => Promise<string> }>
    >
  >,
  Assert<Equals<typeof typedService, ServiceUnit<'typedService', { run: () => Promise<string> }>>>,
  // 同层 service 引用：ctx.services 按 name 取到依赖的值类型
  Assert<Equals<typeof typedOrchestrator, ServiceUnit<'typedOrchestrator', { run: () => Promise<string> }>>>,
  // 显式 Env 会被单元携带（defineServer 从这里推导服务级 env）
  Assert<Equals<typeof envStore, StoreUnit<'envStore', { token: string | undefined }, ExtraEnv>>>,
]

describe('defineXxx 的类型推导（编译期断言）', () => {
  it('推断结果不影响运行期值对象：kind / name 仍是字面量', () => {
    expect([
      typedStore.kind,
      typedStore.name,
      typedConfig.kind,
      typedConfig.name,
      typedClient.kind,
      typedClient.name,
      asyncStore.name,
      envStore.name,
    ]).toEqual(['store', 'typedStore', 'config', 'typedConfig', 'client', 'typedClient', 'asyncStore', 'envStore'])
    expect([typedService.kind, typedService.name, typedOrchestrator.name]).toEqual(['service', 'typedService', 'typedOrchestrator'])
  })
})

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
