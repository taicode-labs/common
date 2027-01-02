import { getStoreSeedDefinition, resolveSeedOrder } from '../../unit/store-seed.js'

import type { UnitRegistry } from './modules.js'

export async function runSeeds(registry: UnitRegistry): Promise<number> {
  const order = resolveSeedOrder(registry.definition.modules)
    .filter((entry) => (getStoreSeedDefinition(entry.seed).environments as readonly string[]).includes(registry.env.ENV))
  for (const entry of order) {
    const definition = getStoreSeedDefinition(entry.seed)
    await definition.load(registry.stores[entry.storeName], { env: registry.env, log: registry.log })
  }
  return order.length
}
