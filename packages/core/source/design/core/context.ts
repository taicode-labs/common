import { loadEnvironment } from '../env/index.js'
import { buildClients, buildConfigs, buildServices, buildStores, createUnitRegistry, resolveAppEnv } from './boot/modules.js'
import { runSeeds } from './boot/seeds.js'
import { normalizeCoreContextDefinition } from './composition.js'

import type { CoreContextDefinition, DefinitionEnv } from './composition.js'
import type { AppEnv, LoggerLike } from '../unit/types.js'
import type { ClientUnit, ConfigUnit, ServiceUnit, StoreUnit, ViewOf } from '../unit/define.js'

const silentLogger: LoggerLike = {
  debug() {},
  info() {},
  warn() {},
  error() {},
}

export interface CreateCoreContextOptions<Env> {
  readonly env?: AppEnv<Env>
  readonly log?: LoggerLike
  readonly runSeeds?: boolean
}

export interface CoreContext<
  Env,
  Stores extends readonly StoreUnit[],
  Configs extends readonly ConfigUnit[],
  Clients extends readonly ClientUnit[],
  Services extends readonly ServiceUnit[],
> {
  readonly env: AppEnv<Env>
  readonly log: LoggerLike
  readonly stores: ViewOf<Stores, 'store'>
  readonly configs: ViewOf<Configs, 'config'>
  readonly clients: ViewOf<Clients, 'client'>
  readonly services: ViewOf<Services, 'service'>
  close(): Promise<void>
}

export async function createCoreContext<Stores extends readonly StoreUnit[] = readonly StoreUnit[], Configs extends readonly ConfigUnit[] = readonly ConfigUnit[], Clients extends readonly ClientUnit[] = readonly ClientUnit[], Services extends readonly ServiceUnit[] = readonly ServiceUnit[]>(definition: CoreContextDefinition<Stores, Configs, Clients, Services>, options: CreateCoreContextOptions<DefinitionEnv<Stores, Configs>> = {}): Promise<CoreContext<DefinitionEnv<Stores, Configs>, Stores, Configs, Clients, Services>> {
  const normalized = normalizeCoreContextDefinition(definition)
  const env = options.env ?? resolveAppEnv<DefinitionEnv<Stores, Configs>>(loadEnvironment())
  const log = options.log ?? silentLogger
  const registry = createUnitRegistry({ definition: normalized }, env, log)
  try {
    await buildStores(registry)
    await buildConfigs(registry)
    await buildClients(registry)
    await buildServices(registry)
    if (options.runSeeds === true) {
      const count = await runSeeds(registry)
      if (count > 0) await registry.configRefresh.refresh()
    }
    return {
      env,
      log,
      stores: registry.stores as ViewOf<Stores, 'store'>,
      configs: registry.configs as ViewOf<Configs, 'config'>,
      clients: registry.clients as ViewOf<Clients, 'client'>,
      services: registry.services as ViewOf<Services, 'service'>,
      close: () => registry.close(),
    }
  } catch (error) {
    await registry.close()
    throw error
  }
}
