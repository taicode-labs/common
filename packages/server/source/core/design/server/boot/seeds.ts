import { withFailureUnit } from '../../../builtin/logging/stage.js'
import { getStoreSeedDefinition, resolveSeedOrder } from '../../unit/store-seed.js'

import type { UnitRegistry } from './modules.js'

/**
 * 装载 store 预置数据（`readyTasks` 之后；仅可清理环境）。
 *
 * 顺序由 `resolveSeedOrder` 给出：store 声明序 → seeds 数组序，`deps` 优先。每个 seed
 * 只拿自己的 store 值与 `{ env, log }`。
 *
 * 不在这里刷新 configs：`reset()` 与装配入口的刷新时机不同（reset 无论有没有 seed 都要
 * 回到当前配置）。返回**装载的 seed 数量**（`0` 表示没有 seed），入口据此决定要不要多跑一次 config。
 */
export async function runSeeds(registry: UnitRegistry): Promise<number> {
  const order = resolveSeedOrder(registry.definition)
  if (order.length === 0) {
    return 0
  }

  for (const entry of order) {
    const seedDefinition = getStoreSeedDefinition(entry.seed)
    try {
      await seedDefinition.load(registry.stores[entry.storeName], { env: registry.env, log: registry.log })
    } catch (error) {
      throw withFailureUnit(error, `seed:${seedDefinition.name}`)
    }
    registry.log.debug({ unit: `seed:${seedDefinition.name}`, stage: 'seeds' }, '[seed] loaded')
  }

  return order.length
}

export interface CleanSeedsOptions {
  /**
   * 已经被整体清空的 store（`cleanStores()` 的返回值）。
   *
   * 属于这些 store 的 seed 不再执行 `clean`：数据已经没了，按标记回滚只会踩空；
   * 它们会在随后的 `runSeeds()` 里重新装载。
   */
  readonly skipStores?: ReadonlySet<string>
}

/**
 * 清理预置数据（`reset()` / `reprovision()` 调用，排在 `cleanStores()` 之后）。
 *
 * 按 seed 执行序的**逆序**逐个调用 `clean`：后装载的先清理，依赖方先于被依赖方回滚。
 * 此时数据还在，seed 可以按自己写下的标记精确回滚——这正是它适合并行测试的原因：
 * 它只碰自己写下的数据。
 *
 * 它是**兜底**：声明了 `clean` 的 store 已经被 `cleanStores()` 整体清空，并通过
 * `skipStores` 跳过这里；只有清不了整体的 store 才靠 seed 逐个回滚。漏写 `clean` 的
 * seed 会留下残留，不做补偿。
 */
export async function cleanSeeds(registry: UnitRegistry, options: CleanSeedsOptions = {}): Promise<void> {
  const order = resolveSeedOrder(registry.definition)
  const skipStores = options.skipStores

  for (const entry of [...order].reverse()) {
    if (skipStores?.has(entry.storeName) === true) {
      continue
    }
    const seedDefinition = getStoreSeedDefinition(entry.seed)
    if (seedDefinition.clean === undefined) {
      continue
    }
    await seedDefinition.clean(registry.stores[entry.storeName], { env: registry.env, log: registry.log })
    registry.log.debug({ unit: `seed:${seedDefinition.name}`, stage: 'seeds' }, '[seed] cleaned')
  }
}
