import { getModuleDefinition } from '../unit/define.js'

import type { AppIdentity } from '../unit/types.js'
import type {
  ClientUnit,
  ConfigUnit,
  ModuleKind,
  ModuleUnit,
  ServiceUnit,
  StoreUnit,
} from '../unit/define.js'

export interface CoreContextModules<
  Stores extends readonly StoreUnit[] = readonly StoreUnit[],
  Configs extends readonly ConfigUnit[] = readonly ConfigUnit[],
  Clients extends readonly ClientUnit[] = readonly ClientUnit[],
  Services extends readonly ServiceUnit[] = readonly ServiceUnit[],
> {
  readonly stores?: Stores
  readonly configs?: Configs
  readonly clients?: Clients
  readonly services?: Services
}

export interface CoreContextDefinition<
  Stores extends readonly StoreUnit[] = readonly StoreUnit[],
  Configs extends readonly ConfigUnit[] = readonly ConfigUnit[],
  Clients extends readonly ClientUnit[] = readonly ClientUnit[],
  Services extends readonly ServiceUnit[] = readonly ServiceUnit[],
> {
  readonly manifest: { readonly identity: AppIdentity }
  readonly modules: CoreContextModules<Stores, Configs, Clients, Services>
}

export interface NormalizedCoreDefinition<
  Stores extends readonly StoreUnit[] = readonly StoreUnit[],
  Configs extends readonly ConfigUnit[] = readonly ConfigUnit[],
  Clients extends readonly ClientUnit[] = readonly ClientUnit[],
  Services extends readonly ServiceUnit[] = readonly ServiceUnit[],
> {
  readonly manifest: { readonly identity: AppIdentity }
  readonly modules: {
    readonly stores: Stores
    readonly configs: Configs
    readonly clients: Clients
    readonly services: Services
  }
}

type UnionToIntersection<Union> = (Union extends unknown ? (value: Union) => void : never) extends (value: infer Intersection) => void ? Intersection : never
type UnitEnv<Unit> = Unit extends ModuleUnit<ModuleKind, string, unknown, infer Env> ? Env : object

export type DefinitionEnv<
  Stores extends readonly StoreUnit[],
  Configs extends readonly ConfigUnit[],
> = [UnitEnv<Stores[number]> | UnitEnv<Configs[number]>] extends [never]
  ? object
  : UnionToIntersection<UnitEnv<Stores[number]> | UnitEnv<Configs[number]>>

function validateUnits(kind: ModuleKind, units: readonly ModuleUnit[]): void {
  const names = new Set<string>()
  for (const unit of units) {
    const definition = getModuleDefinition(unit)
    if (definition.kind !== kind) {
      throw new Error(`[core] "${definition.name}" 声明为 ${definition.kind}，却出现在 ${kind}s 槽位里`)
    }
    if (definition.override !== undefined) {
      throw new Error(`[core] "${definition.name}" 使用了 server 能力覆盖，core 不提供该能力`)
    }
    if (names.has(definition.name)) {
      throw new Error(`[core] ${kind} 槽位里有重复的 name "${definition.name}"`)
    }
    names.add(definition.name)
  }
}

export function normalizeCoreContextDefinition<
  Stores extends readonly StoreUnit[],
  Configs extends readonly ConfigUnit[],
  Clients extends readonly ClientUnit[],
  Services extends readonly ServiceUnit[],
>(
  definition: CoreContextDefinition<Stores, Configs, Clients, Services>,
): NormalizedCoreDefinition<Stores, Configs, Clients, Services> {
  if (typeof definition.manifest?.identity?.service !== 'string' || definition.manifest.identity.service === '') {
    throw new Error('[core] manifest.identity.service 必须是非空字符串')
  }
  const modules = {
    stores: definition.modules.stores ?? ([] as unknown as Stores),
    configs: definition.modules.configs ?? ([] as unknown as Configs),
    clients: definition.modules.clients ?? ([] as unknown as Clients),
    services: definition.modules.services ?? ([] as unknown as Services),
  }
  validateUnits('store', modules.stores)
  validateUnits('config', modules.configs)
  validateUnits('client', modules.clients)
  validateUnits('service', modules.services)
  return {
    manifest: definition.manifest,
    modules,
  }
}
