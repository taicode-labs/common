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

/**
 * 清理 store 预置数据（`reset()` / `reprovision()` 调用，**在单元 `clean()` 之前**）。
 *
 * 按 seed 执行序的**逆序**逐个调用 `clean`：后装载的先清理，依赖方先于被依赖方回滚。
 * 此时 store 的数据还没被清掉，seed 可以按自己写下的标记精确回滚；没写 `clean` 的 seed
 * 交给所属 store 的 `clean()` 整体清理。
 */
export async function cleanSeeds(registry: UnitRegistry): Promise<void> {
  const order = resolveSeedOrder(registry.definition)

  for (const entry of [...order].reverse()) {
    const seedDefinition = getStoreSeedDefinition(entry.seed)
    if (seedDefinition.clean === undefined) {
      continue
    }
    await seedDefinition.clean(registry.stores[entry.storeName], { env: registry.env, log: registry.log })
    registry.log.debug({ unit: `seed:${seedDefinition.name}`, stage: 'seeds' }, '[seed] cleaned')
  }
}
