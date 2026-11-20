import { getStoreSeedDefinition, resolveSeedOrder } from '../store-seed.js'

import type { UnitRegistry } from './modules.js'

/**
 * 装载 store 预置数据（`readyTasks` 之后；仅可清理环境）。
 *
 * 顺序由 `resolveSeedOrder` 给出：store 声明序 → seeds 数组序，`deps` 优先。每个 seed
 * 只拿自己的 store 值与 `{ env, log }`；写入配置源的 seed 由最后的 `refresh()` 在同一次
 * 装配内生效。
 */
export async function runSeeds(registry: UnitRegistry): Promise<void> {
  const order = resolveSeedOrder(registry.definition)
  if (order.length === 0) {
    return
  }

  for (const entry of order) {
    const seedDefinition = getStoreSeedDefinition(entry.seed)
    await seedDefinition.load(registry.stores[entry.storeName], { env: registry.env, log: registry.log })
    registry.log.debug({ service: registry.service, unit: `seed:${seedDefinition.name}`, stage: 'seeds' }, '[seed] loaded')
  }

  await registry.configRefresh.refresh()
}
