import { getModuleDefinition } from '@taicode/common-core'
import {
  attachRegistry as attachCoreRegistry,
  buildClients as buildCoreClients,
  buildConfigs as buildCoreConfigs,
  buildServices as buildCoreServices,
  buildStores as buildCoreStores,
  cleanStores as cleanCoreStores,
  createUnitRegistry as createCoreUnitRegistry,
  disposeUnits as disposeCoreUnits,
  resolveAppEnv,
} from '@taicode/common-core/runtime'

import { defaultAuthService } from '../../../builtin/auth/index.js'
import { createAuthPlugin } from '../../../builtin/auth/plugin.js'
import { withFailureUnit } from '../../../builtin/logging/stage.js'
import { createRateLimitPlugin, rateLimit } from '../../../builtin/rate-limit/index.js'
import { compileRouter } from '../../router.js'
import { getPluginDefinition } from '../define.js'
import { authServiceOf } from '../auth.js'

import type { UnitRegistry as CoreUnitRegistry } from '@taicode/common-core/runtime'
import type { AnyRouter, CompiledViews } from '../../router.js'
import type { AppEnv, LoggerLike, ModuleUnit, ServiceUnit } from '@taicode/common-core'
import type { AppInstance } from '../../unit/types.js'
import type { AnyPlugin, NormalizedServerDefinition, PluginContext } from '../define.js'
import type { AuthService } from '../../../builtin/auth/index.js'
import type { RateLimitStore } from '../../../builtin/rate-limit/index.js'

import type { FastifyInstance } from 'fastify'

export { resolveAppEnv }

export interface RouteInfo {
  readonly method: string
  readonly path: string
  readonly operationId: string
  readonly access: unknown
}

export interface UnitSource {
  readonly definition: NormalizedServerDefinition
}

export type ModuleSlots = NormalizedServerDefinition

export interface PluginSlot {
  readonly plugin: AnyPlugin
  readonly source: 'builtin' | 'user'
}

export type UnitRegistry<Env = unknown> = Omit<CoreUnitRegistry<Env>, 'definition'> & {
  readonly definition: ModuleSlots
  readonly plugins: readonly PluginSlot[]
  readonly readyTasks: (() => void | Promise<void>)[]
  readonly routes: RouteInfo[]
}

function normalizePlugins(definition: ModuleSlots, stores: Record<string, unknown>, authService: ServiceUnit<'auth', AuthService>): readonly PluginSlot[] {
  const builtin: readonly PluginSlot[] = [
    { plugin: createAuthPlugin(authService), source: 'builtin' },
    {
      plugin: createRateLimitPlugin({
        getStore: () => stores.rateLimit as RateLimitStore,
        service: definition.manifest.identity.service,
      }),
      source: 'builtin',
    },
  ]
  return [
    ...builtin,
    ...definition.modules.plugins.map((plugin): PluginSlot => ({ plugin, source: 'user' })),
  ]
}

function validatePlugins(registry: Pick<UnitRegistry, 'layers'>, plugins: readonly PluginSlot[]): void {
  const presentKeys = new Set<string>()
  for (const [kind, slots] of Object.entries(registry.layers)) {
    for (const slot of slots) presentKeys.add(`${kind}:${slot.key}`)
  }

  const names = new Set<string>()
  for (const slot of plugins) {
    const definition = getPluginDefinition(slot.plugin)
    if (names.has(definition.name)) {
      throw new Error(`[plugin] plugins 数组里有重复的 name "${definition.name}"`)
    }
    names.add(definition.name)

    for (const target of definition.uses) {
      const targetDefinition = getModuleDefinition(target)
      if (targetDefinition.kind === 'store') {
        throw new Error(`[plugin] "${definition.name}" 不能引用 store "${targetDefinition.name}"`)
      }
      if (targetDefinition.override !== undefined) {
        throw new Error(`[plugin] "${definition.name}" 引用了覆盖单元 "${targetDefinition.name}"`)
      }
      if (!presentKeys.has(`${targetDefinition.kind}:${targetDefinition.name}`)) {
        throw new Error(`[plugin] "${definition.name}" 引用的 ${targetDefinition.kind} "${targetDefinition.name}" 不在本次定义里`)
      }
    }
  }
}

export function createUnitRegistry<Env>(server: UnitSource, env: AppEnv<Env>, log: LoggerLike): UnitRegistry<Env> {
  const definition = server.definition
  const authService = authServiceOf(definition.modules.auth) ?? defaultAuthService
  const core = createCoreUnitRegistry(
    {
      definition: {
        manifest: definition.manifest,
        modules: {
          stores: definition.modules.stores,
          configs: definition.modules.configs,
          clients: definition.modules.clients,
          services: [...definition.modules.services, authService],
        },
      },
    },
    env,
    log,
    { capabilities: { store: [rateLimit] } },
  )

  const plugins = normalizePlugins(definition, core.stores, authService)
  validatePlugins(core, plugins)

  return {
    ...core,
    definition,
    plugins,
    readyTasks: [],
    routes: [],
    async close(): Promise<void> {
      await core.close()
    },
  }
}

export function describeCapabilities(registry: UnitRegistry): Record<string, string> {
  const rateLimitSource = registry.layers.store
    .find(slot => slot.capability === 'rateLimit')?.implementedBy ?? 'default'
  return {
    auth: registry.definition.modules.auth === undefined ? 'default' : 'modules.auth',
    rateLimit: rateLimitSource === 'default' ? 'default/memory' : rateLimitSource,
  }
}

export function attachRegistry(app: object, registry: UnitRegistry): void {
  attachCoreRegistry(app, registry as CoreUnitRegistry)
}

export async function buildStores(registry: UnitRegistry): Promise<void> {
  await buildCoreStores(registry as CoreUnitRegistry)
}

export async function buildConfigs(registry: UnitRegistry): Promise<void> {
  await buildCoreConfigs(registry as CoreUnitRegistry)
}

export async function buildClients(registry: UnitRegistry): Promise<void> {
  await buildCoreClients(registry as CoreUnitRegistry)
}

export async function buildServices(registry: UnitRegistry): Promise<void> {
  await buildCoreServices(registry as CoreUnitRegistry)
}

function pickModuleViews(source: Record<string, unknown>, uses: readonly ModuleUnit[], kind: ModuleUnit['kind']): Record<string, unknown> {
  const view: Record<string, unknown> = {}
  for (const unit of uses) {
    const definition = getModuleDefinition(unit)
    if (definition.kind === kind) view[definition.name] = source[definition.name]
  }
  return view
}

export function registerRoutersOn(app: FastifyInstance, routers: readonly AnyRouter[], registry: Pick<UnitRegistry, 'configs' | 'clients' | 'services' | 'routes'>): void {
  const views: CompiledViews = {
    configs: registry.configs,
    clients: registry.clients,
    services: registry.services,
  }

  for (const router of routers) {
    const compiled = compileRouter(router, views)
    app.route({
      method: compiled.method,
      url: compiled.url,
      schema: compiled.schema,
      config: compiled.config,
      handler: compiled.handler as never,
    })
    registry.routes.push({
      method: compiled.method,
      path: compiled.url,
      operationId: compiled.operationId,
      access: compiled.access,
    })
  }
}

export async function registerSurfacesOn(app: FastifyInstance, registry: UnitRegistry): Promise<void> {
  for (const slot of registry.plugins) {
    const definition = getPluginDefinition(slot.plugin)
    try {
      await definition.setup(app as unknown as AppInstance, createPluginContext(registry, definition.uses))
    } catch (error) {
      throw withFailureUnit(error, `plugin:${definition.name}`)
    }
    registry.log.debug({ unit: `plugin:${definition.name}`, stage: 'plugins' }, '[plugin] setup')
  }
}

function createPluginContext(registry: UnitRegistry, uses: readonly ModuleUnit[]): PluginContext {
  const configs = pickModuleViews(registry.configs, uses, 'config')
  return {
    log: registry.log,
    configs,
    config: configs,
    clients: pickModuleViews(registry.clients, uses, 'client'),
    services: pickModuleViews(registry.services, uses, 'service'),
    onReady(task: () => void | Promise<void>): void {
      registry.readyTasks.push(task)
    },
  }
}

export async function runReadyTasks(registry: UnitRegistry): Promise<void> {
  for (const task of registry.readyTasks) await task()
}

export async function cleanStores(registry: UnitRegistry): Promise<ReadonlySet<string>> {
  return cleanCoreStores(registry as CoreUnitRegistry)
}

export async function disposeUnits(registry: UnitRegistry): Promise<void> {
  await disposeCoreUnits(registry as CoreUnitRegistry)
}
