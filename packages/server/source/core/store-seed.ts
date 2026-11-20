import { getModuleDefinition } from './units.js'
import type { AppEnv, LoggerLike } from './types.js'
import type { StoreUnit } from './units.js'

/**
 * store 预置数据（设计 §4.5）——**挂在 store 自己的定义上**。
 *
 * 预置数据不是服务级概念：它写的就是某个 store 的数据，只在可清理环境（`development` /
 * `test`）里装载。`seeds` 是普通数组，数组位置就是默认执行序。
 *
 * ```ts
 * export const memoryStore = defineStore({
 *   name: 'memory',
 *   create: () => createMemoryStore(),
 *   clean: (store) => store.todos.clear(),
 *   seeds: [
 *     {
 *       name: 'baseline-todos',
 *       load(value, { env }) { … },
 *     },
 *   ],
 * })
 * ```
 *
 * 元素直接写普通对象：`seeds` 的元素类型是 `StoreSeedDefinition<Value, Env>`，`load` 的
 * `value` 因此从 `create` 的返回类型推出。不用 `defineStoreSeed(...)` 包一层——泛型函数的
 * 类型参数不会从数组元素的上下文反推，包了反而会把 `Value` 收敛成 `unknown`。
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
}

/** 运行期形状：校验后的定义，`load` 的 store 参数已擦成 `unknown` */
export interface CompiledStoreSeedDefinition {
  readonly name: string
  readonly deps: readonly string[]
  readonly load: (store: unknown, ctx: StoreSeedContext) => void | Promise<void>
}

/** 在 `defineStore` 里把一条 seed 定义编译成运行期形状；不合法直接抛错 */
export function compileStoreSeed(definition: StoreSeedDefinition<unknown, object>): CompiledStoreSeedDefinition {
  if (typeof definition?.name !== 'string' || definition.name === '') {
    throw new Error('[seed] seed 缺少 name：每个 seed 必须有非空名字（deps 按它引用）')
  }
  if (typeof definition.load !== 'function') {
    throw new Error(`[seed] "${definition.name}" 缺少 load 函数`)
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

  return Object.freeze({
    name: definition.name,
    deps: Object.freeze([...(definition.deps ?? [])]),
    load: definition.load as (store: unknown, ctx: StoreSeedContext) => void | Promise<void>,
  })
}

export interface SeedOrderEntry {
  readonly seed: CompiledStoreSeedDefinition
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
  const entries: { seed: CompiledStoreSeedDefinition; storeName: string }[] = []
  const byName = new Map<string, CompiledStoreSeedDefinition>()

  for (const store of definition.stores ?? []) {
    const storeDefinition = getModuleDefinition(store)
    for (const seed of storeDefinition.seeds) {
      if (byName.has(seed.name)) {
        throw new Error(`[seed] 有重复的 name "${seed.name}"：seed 的 name 在整份定义里必须唯一（deps 按 name 引用）`)
      }
      byName.set(seed.name, seed)
      entries.push({ seed, storeName: storeDefinition.name })
    }
  }

  for (const entry of entries) {
    for (const dep of entry.seed.deps) {
      if (!byName.has(dep)) {
        throw new Error(`[seed] "${entry.seed.name}" 依赖的 seed "${dep}" 不在本次定义里`)
      }
    }
  }

  const order: SeedOrderEntry[] = []
  const done = new Set<string>()
  while (order.length < entries.length) {
    const next = entries.find((entry) => !done.has(entry.seed.name) && entry.seed.deps.every((dep) => done.has(dep)))
    if (next === undefined) {
      const pending = entries.filter((entry) => !done.has(entry.seed.name)).map((entry) => entry.seed.name)
      throw new Error(`[seed] 检测到循环依赖：${pending.join(' → ')}`)
    }
    done.add(next.seed.name)
    order.push({ seed: next.seed, storeName: next.storeName })
  }

  return order
}
