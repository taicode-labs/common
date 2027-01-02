/**
 * Runtime assembly primitives consumed by `@taicode/common-server`.
 *
 * This subpath is intentionally below the business-facing core contract:
 * it exposes module graph construction and lifecycle, not service APIs.
 */
export {
  attachRegistry,
  buildClients,
  buildConfigs,
  buildServices,
  buildStores,
  cleanStores,
  createUnitRegistry,
  disposeUnits,
  resolveAppEnv,
} from './design/core/boot/modules.js'
export type { CreateUnitRegistryOptions, LayerSlot, SlotNode, UnitRegistry } from './design/core/boot/modules.js'
export { runSeeds } from './design/core/boot/seeds.js'
