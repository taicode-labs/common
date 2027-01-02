import { planModules, runModules } from '@taicode/common-base/module'

import { createConfigAccess, createConfigRefreshChannel, provideConfig, registerConfigRefresh, scheduleConfigRefresh } from '../../config/index.js'
import { coreLayers } from './layers.js'
import { getModuleDefinition } from '../../unit/define.js'
import { resolveSeedOrder } from '../../unit/store-seed.js'

import type { ConfigAccess, ConfigRefreshChannel } from '../../config/index.js'
import type { ConfigEnv } from '../../env/index.js'
import type { CapabilityUnit, ModuleKind, ModuleUnit } from '../../unit/define.js'
import type { AppEnv, LoggerLike } from '../../unit/types.js'
import type { NormalizedCoreDefinition } from '../composition.js'
import type { ModuleNode, ModulePlan } from '@taicode/common-base/module'

const LAYER_ORDER = Object.keys(coreLayers) as readonly ModuleKind[]

export interface LayerSlot {
  readonly unit: ModuleUnit
  readonly key: string
  readonly capability?: string
  readonly implementedBy?: string
}

export interface CreateUnitRegistryOptions {
  /**
   * 运行时附加能力（例如 server 的 rateLimit）。core 不内置任何服务端能力，
   * 但接受上层显式注入，避免 server 再实现一份模块装配器。
   */
  readonly capabilities?: Partial<Record<ModuleKind, readonly CapabilityUnit[]>>
}

export interface UnitRegistry<Env = unknown> {
  readonly definition: NormalizedCoreDefinition
  readonly layers: Record<ModuleKind, readonly LayerSlot[]>
  readonly plan: ModulePlan<ModuleKind, SlotNode>
  readonly env: AppEnv<Env>
  readonly log: LoggerLike
  readonly service: string
  readonly stores: Record<string, unknown>
  readonly configs: Record<string, unknown>
  readonly clients: Record<string, unknown>
  readonly services: Record<string, unknown>
  readonly configAccess: ConfigAccess<Record<string, unknown>>
  readonly configRefresh: ConfigRefreshChannel
  close(): Promise<void>
}

export interface SlotNode extends ModuleNode<ModuleKind, ModuleUnit> {
  readonly slot: LayerSlot
}

export function resolveAppEnv<Env>(base: ConfigEnv): AppEnv<Env> {
  const passthrough: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string') passthrough[key] = value
  }
  return { ...passthrough, ...base } as AppEnv<Env>
}

function normalizeLayer(kind: ModuleKind, units: readonly ModuleUnit[], capabilities: readonly CapabilityUnit[]): readonly LayerSlot[] {
  const capabilityNames = new Set(capabilities.map(unit => unit.name))
  const overrides = new Map<string, ModuleUnit>()
  const names = new Set<string>()

  for (const unit of units) {
    const definition = getModuleDefinition(unit)
    if (definition.kind !== kind) {
      throw new Error(`[core] "${definition.name}" 声明为 ${definition.kind}，却出现在 ${kind}s 槽位里`)
    }
    if (names.has(definition.name)) {
      throw new Error(`[core] ${kind} 槽位里有重复的 name "${definition.name}"`)
    }
    names.add(definition.name)
    if (definition.capability) {
      throw new Error(`[core] ${kind} 槽位里不能直接声明能力单元 "${definition.name}"`)
    }
    if (definition.override === undefined) continue

    const target = getModuleDefinition(definition.override)
    if (!target.capability || target.kind !== kind || !capabilityNames.has(target.name)) {
      throw new Error(`[core] "${definition.name}" 不能覆盖未注入的 ${kind} 能力 "${target.name}"`)
    }
    if (overrides.has(target.name)) {
      throw new Error(`[core] ${kind} 能力 "${target.name}" 被多个单元覆盖`)
    }
    overrides.set(target.name, unit)
  }

  for (const unit of units) {
    const definition = getModuleDefinition(unit)
    if (definition.override === undefined && capabilityNames.has(definition.name)) {
      throw new Error(`[core] ${kind} 名称 "${definition.name}" 是保留能力键`)
    }
  }

  const slots: LayerSlot[] = []
  for (const capability of capabilities) {
    if (!overrides.has(capability.name)) {
      slots.push({
        unit: capability,
        key: capability.name,
        capability: capability.name,
        implementedBy: 'default',
      })
    }
  }
  for (const unit of units) {
    const definition = getModuleDefinition(unit)
    const key = definition.override === undefined
      ? definition.name
      : getModuleDefinition(definition.override).name
    slots.push({
      unit,
      key,
      ...(definition.override === undefined ? {} : { capability: key }),
      implementedBy: definition.name,
    })
  }
  return slots
}

function createDependencyResolver(nodes: readonly SlotNode[]): (reference: ModuleUnit, owner: SlotNode) => SlotNode | undefined {
  const byUnit = new Map<ModuleUnit, SlotNode>()
  const byCapability = new Map<string, SlotNode>()
  for (const node of nodes) {
    if (node.slot.capability === undefined) {
      byUnit.set(node.slot.unit, node)
    } else {
      byCapability.set(`${node.layer}:${node.slot.capability}`, node)
    }
  }
  return (reference, owner) => {
    const targetDefinition = getModuleDefinition(reference)
    if (targetDefinition.override !== undefined) {
      const ownerDefinition = getModuleDefinition(owner.slot.unit)
      throw new Error(`[core] ${owner.layer} "${ownerDefinition.name}" 引用了覆盖单元 "${targetDefinition.name}"`)
    }
    const target = targetDefinition.capability
      ? byCapability.get(`${targetDefinition.kind}:${targetDefinition.name}`)
      : byUnit.get(reference)
    if (target === undefined) {
      const ownerDefinition = getModuleDefinition(owner.slot.unit)
      throw new Error(`[core] ${owner.layer} "${ownerDefinition.name}" 引用的 ${targetDefinition.kind} "${targetDefinition.name}" 不在本次定义里`)
    }
    return target
  }
}

function buildNodes(layers: Record<ModuleKind, readonly LayerSlot[]>): readonly SlotNode[] {
  const nodes: SlotNode[] = []
  for (const kind of LAYER_ORDER) {
    for (const slot of layers[kind]) {
      nodes.push({ layer: kind, name: slot.key, uses: getModuleDefinition(slot.unit).uses, slot })
    }
  }
  return nodes
}

interface CoreSource {
  readonly definition: NormalizedCoreDefinition
}

export function createUnitRegistry<Env>(core: CoreSource, env: AppEnv<Env>, log: LoggerLike, options: CreateUnitRegistryOptions = {}): UnitRegistry<Env> {
  const definition = core.definition
  const configAccess = createConfigAccess<Record<string, unknown>>()
  const configRefresh = createConfigRefreshChannel()
  const layers = {
    store: normalizeLayer('store', definition.modules.stores, options.capabilities?.store ?? []),
    config: normalizeLayer('config', definition.modules.configs, options.capabilities?.config ?? []),
    client: normalizeLayer('client', definition.modules.clients, options.capabilities?.client ?? []),
    service: normalizeLayer('service', definition.modules.services, options.capabilities?.service ?? []),
  }
  const nodes = buildNodes(layers)
  const plan = planModules(coreLayers, nodes, createDependencyResolver(nodes))
  resolveSeedOrder(definition.modules)
  const registry: UnitRegistry<Env> = {
    definition,
    layers,
    plan,
    env,
    log,
    service: definition.manifest.identity.service,
    stores: {},
    configs: {},
    clients: {},
    services: {},
    configAccess,
    configRefresh,
    async close(): Promise<void> {
      stopRefresh()
      await disposeUnits(registry)
    },
  }
  const stopRefresh = scheduleConfigRefresh(configRefresh)
  return registry
}

export function attachRegistry(app: object, registry: UnitRegistry): void {
  registerConfigRefresh(app, registry.configRefresh)
}

export async function buildStores(registry: UnitRegistry): Promise<void> {
  await buildLayer(registry, 'store', registry.stores)
}

export async function buildClients(registry: UnitRegistry): Promise<void> {
  await buildLayer(registry, 'client', registry.clients)
}

export async function buildServices(registry: UnitRegistry): Promise<void> {
  await buildLayer(registry, 'service', registry.services)
}

export async function cleanStores(registry: UnitRegistry): Promise<ReadonlySet<string>> {
  const cleaned = new Set<string>()
  for (const slot of registry.layers.store) {
    const definition = getModuleDefinition(slot.unit)
    if (definition.clean === undefined) continue
    await definition.clean(registry.stores[slot.key])
    cleaned.add(slot.key)
    registry.log.debug({ unit: `store:${slot.key}`, stage: 'reset' }, '[module] cleaned')
  }
  return cleaned
}

export async function buildConfigs(registry: UnitRegistry): Promise<void> {
  const slots = registry.layers.config
  const loadOnce = async (): Promise<Record<string, unknown>> => {
    const values: Record<string, unknown> = {}
    for (const slot of slots) {
      const definition = getModuleDefinition(slot.unit)
      values[slot.key] = await definition.create(createModuleContext(registry, slot.unit))
    }
    return values
  }
  const apply = (values: Record<string, unknown>): void => {
    provideConfig(registry.configAccess, values)
    const view = registry.configAccess.view as Record<string, unknown>
    for (const key of Object.keys(values)) registry.configs[key] = view[key]
  }
  apply(await loadOnce())
  for (const slot of slots) {
    const definition = getModuleDefinition(slot.unit)
    await definition.init?.(registry.configs[slot.key])
  }
  registry.configRefresh.attach(async (): Promise<void> => {
    apply(await loadOnce())
  })
}

async function buildLayer(registry: UnitRegistry, kind: ModuleKind, target: Record<string, unknown>): Promise<void> {
  await runModules(registry.plan, [
    {
      name: `${kind}:create`,
      direction: 'setup',
      layers: [kind],
      run: async (node) => {
        const { slot } = node
        const definition = getModuleDefinition(slot.unit)
        target[slot.key] = await definition.create(createModuleContext(registry, slot.unit))
      },
    },
    {
      name: `${kind}:init`,
      direction: 'setup',
      layers: [kind],
      run: async (node) => {
        const { slot } = node
        const definition = getModuleDefinition(slot.unit)
        await definition.init?.(target[slot.key])
      },
    },
  ])
}

function createModuleContext(registry: UnitRegistry, unit: ModuleUnit): Record<string, unknown> {
  const definition = getModuleDefinition(unit)
  const uses = definition.uses
  const kind = definition.kind
  const available: Record<string, unknown> = { log: registry.log, env: registry.env }
  const context: Record<string, unknown> = {}
  for (const input of coreLayers[kind].inputs) context[input] = available[input]
  if (kind !== 'store') context.stores = pickViews(registry.stores, uses, 'store')
  if (kind === 'client' || kind === 'service') context.configs = pickViews(registry.configs, uses, 'config')
  if (kind === 'service') {
    context.clients = pickViews(registry.clients, uses, 'client')
    context.services = pickViews(registry.services, uses, 'service')
  }
  return context
}

function pickViews(source: Record<string, unknown>, uses: readonly ModuleUnit[], kind: ModuleKind): Record<string, unknown> {
  const view: Record<string, unknown> = {}
  for (const unit of uses) {
    const definition = getModuleDefinition(unit)
    if (definition.kind === kind) view[definition.name] = source[definition.name]
  }
  return view
}

function layerValues(registry: UnitRegistry, kind: ModuleKind): Record<string, unknown> {
  switch (kind) {
    case 'store': return registry.stores
    case 'config': return registry.configs
    case 'client': return registry.clients
    case 'service': return registry.services
  }
}

export async function disposeUnits(registry: UnitRegistry): Promise<void> {
  await runModules(registry.plan, [
    {
      name: 'dispose',
      direction: 'teardown',
      run: async (node) => {
        const definition = getModuleDefinition(node.slot.unit)
        if (definition.dispose === undefined) return
        await definition.dispose(layerValues(registry, node.layer)[node.slot.key])
      },
    },
  ])
}
