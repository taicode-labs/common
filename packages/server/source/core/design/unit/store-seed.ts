import { getModuleDefinition } from './define.js'
import type { AppEnv, LoggerLike } from './types.js'
import type { StoreUnit } from './define.js'

/**
 * store 预置数据（设计 §4.5）——**seed 是独立声明的单元**，挂在 store 自己的 `seeds` 数组上。
 *
 * 预置数据不是服务级概念：它写的就是某个 store 的数据，只在可清理环境（`development` /
 * `test`）里装载。`seeds` 是普通数组，数组位置就是默认执行序；每个元素是
 * `defineStoreSeed(...)` 的产物，可以放在单独文件里、被多个 store 复用。
 *
 * ```ts
 * // seeds/baseline-todos.ts
 * export const baselineTodosSeed = defineStoreSeed<MemoryStore>({
 *   name: 'baseline-todos',
 *   load(value, { env }) { … },
 *   // 清理与装载成对写在这里：store 没有 `clean` 槽位，漏写就会在 reset 后残留
 *   clean(value) { … },
 * })
 *
 * // units/memory-store.ts
 * export const memoryStore = defineStore({
 *   name: 'memory',
 *   create: () => createMemoryStore(),
 *   seeds: [baselineTodosSeed],
 * })
 * ```
 *
 * `Value` 从 `defineStoreSeed<Value>` 的显式泛型来（或由 `load` 的第一个参数标注推出）：
 * seed 单元通常声明在 store 之前、甚至另一个文件里，没有「从 `create` 反推」的上下文。
 * `StoreDefinition.seeds` 用 `NoInfer` 把 seed 单元排除在 `defineStore` 的推断之外，
 * 所以 store 的 `Value` 仍然只由 `create` 决定。
 *
 * `deps` 按 **seed 的 name** 引用其它 seed（可以跨 store）：seed 只写自己的 store，依赖
 * 只决定执行顺序。名字在整份服务定义里唯一，装配期校验缺失、重复与环。
 */

export interface StoreSeedContext<Env = object> {
  readonly env: AppEnv<Env>
  readonly log: LoggerLike
}

export interface StoreSeedDefinition<Value, Env = object> {
  /** 唯一名字：日志字段、`deps` 引用与失败定位都按它归属 */
  readonly name: string
  /** 这些 seed 执行完之后再执行本 seed（写 seed 的 name，可跨 store） */
  readonly deps?: readonly string[]
  /** 装载本 store 的预置数据；失败即整个入口失败。**必须幂等**（dev 重启会重跑，不清库） */
  load(store: Value, ctx: StoreSeedContext<Env>): void | Promise<void>
  /**
   * 清理 `load` 写下的东西（`reset()` / `reprovision()` 调用）。
   *
   * 按 seed 执行序的**逆序**运行：此时 store 数据还在，可以按 seed 自己写的标记精确回滚。
   * **这是框架唯一的数据清理入口**（store 没有 `clean` 槽位）：基线与测试数据都必须在这里
   * 写清楚怎么清；实现必须能重复调用。
   */
  clean?(store: Value, ctx: StoreSeedContext<Env>): void | Promise<void>
}

/**
 * 运行时形状：与单元 / 插件一样是值对象——只带 `kind` / `name`，定义收在 WeakMap 里。
 *
 * `value` / `env` 只是类型载体（永不赋值），让 `seeds` 数组能校验 seed 与所属 store 的类型
 * 是否一致。
 */
export interface StoreSeedUnit<Value = unknown, Env = object> {
  readonly kind: 'store-seed'
  readonly name: string
  /** 仅类型载体（永不赋值） */
  readonly value?: Value
  /** 仅类型载体（永不赋值） */
  readonly env?: Env
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 集合位置的类型擦除，与 AnyRouter / AnyPlugin 同一取向
export type AnyStoreSeed = StoreSeedUnit<any, any>

export interface CompiledStoreSeedDefinition {
  readonly name: string
  readonly deps: readonly string[]
  readonly load: (store: unknown, ctx: StoreSeedContext) => void | Promise<void>
  readonly clean?: (store: unknown, ctx: StoreSeedContext) => void | Promise<void>
}

const seedDefinitions = new WeakMap<object, CompiledStoreSeedDefinition>()

/** 读取 seed 定义；不是 `defineStoreSeed` 产出的对象直接报错 */
export function getStoreSeedDefinition(unit: AnyStoreSeed): CompiledStoreSeedDefinition {
  const definition = seedDefinitions.get(unit)
  if (definition === undefined) {
    throw new Error(`[seed] "${String(unit?.name)}" 不是 defineStoreSeed 的产物`)
  }
  return definition
}

/**
 * 声明一份 store 预置数据（seed 模块）。
 *
 * `Value` 写显式泛型：`defineStoreSeed<MemoryStore>({ … })`；或者直接标注 `load` 的第一个参数，
 * 由它反推。seed 属于哪个 store 由它被放进谁的 `seeds` 数组决定。
 */
export function defineStoreSeed<Value = unknown, Env = object>(definition: StoreSeedDefinition<Value, Env>): StoreSeedUnit<Value, Env> {
  if (typeof definition?.name !== 'string' || definition.name === '') {
    throw new Error('[seed] seed 缺少 name：每个 seed 必须有非空名字（deps 按它引用）')
  }
  if (typeof definition.load !== 'function') {
    throw new Error(`[seed] "${definition.name}" 缺少 load 函数`)
  }
  if (definition.clean !== undefined && typeof definition.clean !== 'function') {
    throw new Error(`[seed] "${definition.name}" 的 clean 必须是函数（没有清理就省略）`)
  }
  if (definition.deps !== undefined) {
    if (!Array.isArray(definition.deps)) {
      throw new Error(`[seed] "${definition.name}" 的 deps 必须是数组（没有依赖就省略）`)
    }
    for (const dep of definition.deps) {
      if (typeof dep !== 'string' || dep === '') {
        throw new Error(`[seed] "${definition.name}" 的 deps 里有非空字符串以外的值`)
      }
    }
    if (definition.deps.includes(definition.name)) {
      throw new Error(`[seed] "${definition.name}" 不能依赖自己`)
    }
  }

  const unit: StoreSeedUnit<Value, Env> = { kind: 'store-seed', name: definition.name }
  seedDefinitions.set(unit, {
    name: definition.name,
    deps: definition.deps ?? [],
    load: definition.load as (store: unknown, ctx: StoreSeedContext) => void | Promise<void>,
    clean: definition.clean as ((store: unknown, ctx: StoreSeedContext) => void | Promise<void>) | undefined,
  })
  Object.freeze(unit)
  return unit
}

export interface SeedOrderEntry {
  readonly seed: AnyStoreSeed
  readonly storeName: string
}

/** `resolveSeedOrder` 只需要定义里的 store 槽位 */
export interface SeedSlots {
  readonly stores: readonly StoreUnit[]
}

/**
 * 校验 seed 图并给出稳定执行序（定义期 / 装配期调用）。
 *
 * 顺序：store 声明序 → 每个 store 的 `seeds` 数组序，`deps` 优先。校验项：
 * 1. name 在整份定义里唯一；
 * 2. `deps` 指向的 seed 存在；
 * 3. 没有环。
 */
export function resolveSeedOrder(definition: SeedSlots): readonly SeedOrderEntry[] {
  const entries: { seed: AnyStoreSeed; definition: CompiledStoreSeedDefinition; storeName: string }[] = []
  const byName = new Map<string, CompiledStoreSeedDefinition>()

  for (const store of definition.stores ?? []) {
    const storeDefinition = getModuleDefinition(store)
    for (const seed of storeDefinition.seeds) {
      const seedDefinition = getStoreSeedDefinition(seed)
      if (byName.has(seedDefinition.name)) {
        throw new Error(`[seed] 有重复的 name "${seedDefinition.name}"：seed 的 name 在整份定义里必须唯一（deps 按 name 引用）`)
      }
      byName.set(seedDefinition.name, seedDefinition)
      entries.push({ seed, definition: seedDefinition, storeName: storeDefinition.name })
    }
  }

  for (const entry of entries) {
    for (const dep of entry.definition.deps) {
      if (!byName.has(dep)) {
        throw new Error(`[seed] "${entry.definition.name}" 依赖的 seed "${dep}" 不在本次定义里`)
      }
    }
  }

  const order: SeedOrderEntry[] = []
  const done = new Set<string>()
  while (order.length < entries.length) {
    const next = entries.find((entry) => !done.has(entry.definition.name) && entry.definition.deps.every((dep) => done.has(dep)))
    if (next === undefined) {
      const pending = entries.filter((entry) => !done.has(entry.definition.name)).map((entry) => entry.definition.name)
      throw new Error(`[seed] 检测到循环依赖：${pending.join(' → ')}`)
    }
    done.add(next.definition.name)
    order.push({ seed: next.seed, storeName: next.storeName })
  }

  return order
}
