import { planModules, runModules } from '@taicode/common-base/internal/module'

import { defaultAuthService } from '../../../builtin/auth/index.js'
import { createAuthPlugin } from '../../../builtin/auth/plugin.js'
import { withFailureUnit } from '../../../builtin/logging/stage.js'
import { createRateLimitPlugin, rateLimit } from '../../../builtin/rate-limit/index.js'
import { compileRouter } from '../../router.js'
import { getPluginDefinition } from '../define.js'
import { resolveSeedOrder } from '../../unit/store-seed.js'
import { getModuleDefinition } from '../../unit/define.js'
import { createConfigAccess, createConfigRefreshChannel, provideConfig, registerConfigRefresh, scheduleConfigRefresh } from '../../config/index.js'
import { serverLayers } from './layers.js'
import { authServiceOf } from '../auth.js'

import type { ConfigAccess, ConfigRefreshChannel } from '../../config/index.js'
import type { ConfigEnv } from '../../env/index.js'
import type { CapabilityUnit, ModuleKind, ModuleUnit, ServiceUnit } from '../../unit/define.js'
import type { AnyRouter, CompiledViews, HttpMethod, RouterAccess } from '../../router.js'
import type { AppInstance, AppEnv, LoggerLike } from '../../unit/types.js'
import type { AnyPlugin, PluginContext, ServerDefinition, ServerLifecyclePhase } from '../define.js'
import type { AuthService } from '../../../builtin/auth/index.js'
import type { RateLimitStore } from '../../../builtin/rate-limit/index.js'

import type { FastifyInstance } from 'fastify'
import type { LifecyclePhase, ModuleNode, ModulePlan } from '@taicode/common-base/internal/module'

/**
 * 装配器（设计 §3.2 / §7）——把单元数组变成**一份可运行的实例**。
 *
 * 只有三层内容：**校验**（声明期就能查出来的错，不要留到请求期）、**构造**（按层、按数组序）、
 * **释放**（逆序）。`startServer` / `createTestServer` 共用这里的每一步，差集只写在入口函数里。
 *
 * ## 能力单元在装配期被归一成「槽位」
 *
 * `rateLimit` 是可覆盖能力单元；`auth` 由 `config.auth` 在内部编译成固定键的隐藏 service。
 * 归一后的 `LayerSlot` 同时给出视图键（`key`）与实现来源（`implementedBy`），构造 / 释放 /
 * 日志都只认槽位，不再各自猜 `unit.name`。
 */

/** 层顺序固定：声明序即依赖序 */
const LAYER_ORDER = Object.keys(serverLayers) as readonly ModuleKind[]

/** 框架内置能力：按层注入，视图键固定 */
const CAPABILITY_UNITS: Record<ModuleKind, readonly CapabilityUnit[]> = {
  store: [rateLimit],
  config: [],
  client: [],
  service: [],
}

/** 把 `process.env` 直通与框架固定约定值合成装配期快照 */
export function resolveAppEnv<Env>(base: ConfigEnv): AppEnv<Env> {
  const passthrough: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string') {
      passthrough[key] = value
    }
  }
  return { ...passthrough, ...base } as AppEnv<Env>
}

/** 一条已注册业务路由的静态元信息（`TestServer.routes` 用） */
export interface RouteInfo {
  readonly method: HttpMethod
  readonly path: string
  readonly operationId: string
  readonly access: RouterAccess
}

/**
 * 装配器的入参：定义里它真正消费的那几个槽位。
 *
 * `Env` 不在这里——它是入口单独传的装配期快照；定义上的 `env` 字段只是 `defineServer`
 * 的类型载体，装配器不需要，也就不用为它的逆变买单。
 */
export interface UnitSource {
  readonly definition: ServerDefinition
}

/** `validateDefinition` 的入参（`UnitSource` 的槽位部分） */
export type ModuleSlots = ServerDefinition

/**
 * 归一后的层内槽位。
 *
 * - `unit`：真正被构造的单元（默认能力 / 接管单元 / 普通单元）；
 * - `key`：视图键（普通单元 = `name`；能力 = 能力名）；
 * - `capability`：本槽位承载的能力名（普通单元为 `undefined`）；
 * - `implementedBy`：实现来源标签（`default` 或接管单元的 `name`），只进日志 / 报错。
 */
export interface LayerSlot {
  readonly unit: ModuleUnit
  readonly key: string
  readonly capability?: string
  readonly implementedBy: string
}

export interface PluginSlot {
  readonly plugin: AnyPlugin
  readonly source: 'builtin' | 'user'
}

/** 归一结果：层槽位 + 有序插件（内置在前） */
export interface NormalizedDefinition {
  readonly layers: Record<ModuleKind, readonly LayerSlot[]>
  readonly plugins: readonly PluginSlot[]
}

/**
 * 一次装配的**运行期单元表**。
 *
 * 四个 `Record` 是 `uses` 视图的原料：单元按 `key`（能力是能力名，普通单元是 `name`）
 * 解包后直接放进来，消费方拿到的就是 `create` 的返回值本身。
 */
export interface UnitRegistry<Env = unknown> {
  readonly definition: ModuleSlots
  readonly layers: Record<ModuleKind, readonly LayerSlot[]>
  /** 模块图：层顺序、声明序与生命周期顺序的唯一来源 */
  readonly plan: ModulePlan<ModuleKind, SlotNode>
  /** 业务声明的生命周期阶段（setup 在装配尾部，teardown 在单元释放之前） */
  readonly lifecycles: readonly ServerLifecyclePhase[]
  readonly plugins: readonly PluginSlot[]
  readonly env: AppEnv<Env>
  readonly log: LoggerLike
  readonly service: string
  readonly stores: Record<string, unknown>
  /** 各 config 单元的**活视图**（稳定 Proxy，按 `name` 键控） */
  readonly configs: Record<string, unknown>
  readonly clients: Record<string, unknown>
  readonly services: Record<string, unknown>
  readonly configAccess: ConfigAccess<Record<string, unknown>>
  readonly configRefresh: ConfigRefreshChannel
  readonly readyTasks: (() => void | Promise<void>)[]
  readonly routes: RouteInfo[]
  /** 停掉自动刷新并逐层逆序 `dispose()` */
  close(): Promise<void>
}

/** 普通单元与能力槽位的键：能力按能力名，普通单元按 name */
function resolveSlotKey(unitDefinition: ReturnType<typeof getModuleDefinition>): string {
  return unitDefinition.override === undefined ? unitDefinition.name : getModuleDefinition(unitDefinition.override).name
}

function normalizeLayer(kind: ModuleKind, units: readonly ModuleUnit[]): readonly LayerSlot[] {
  const capabilities = CAPABILITY_UNITS[kind]
  const capabilityNames = new Set(capabilities.map((unit) => unit.name))
  const names = new Set<string>()
  const overrides = new Map<string, ModuleUnit>()

  units.forEach((unit) => {
    const unitDefinition = getModuleDefinition(unit)

    if (unitDefinition.kind !== kind) {
      throw new Error(`[module] "${unitDefinition.name}" 声明为 ${unitDefinition.kind}，却出现在 ${kind}s 槽位里`)
    }
    if (names.has(unitDefinition.name)) {
      throw new Error(`[module] ${kind} 槽位里有重复的 name "${unitDefinition.name}"：视图按 name 聚合，重名等于静默覆盖`)
    }
    names.add(unitDefinition.name)

    if (unitDefinition.capability) {
      throw new Error(`[module] ${kind} 槽位里不能直接声明能力单元 "${unitDefinition.name}"：能力由框架注入`)
    }

    if (unitDefinition.override === undefined) {
      return
    }

    const target = getModuleDefinition(unitDefinition.override)
    if (!target.capability) {
      throw new Error(`[module] ${kind} "${unitDefinition.name}" 的 override 指向了普通单元 "${target.name}"：只能覆盖框架导出的能力单元`)
    }
    if (target.kind !== kind) {
      throw new Error(`[module] ${kind} "${unitDefinition.name}" 不能覆盖 ${target.kind} 能力 "${target.name}"：能力与层绑定`)
    }
    if (overrides.has(target.name)) {
      throw new Error(`[module] 能力 "${target.name}" 被多个单元覆盖（"${overrides.get(target.name)!.name}" / "${unitDefinition.name}"）：每个能力只能有一个接管实现`)
    }
    overrides.set(target.name, unit)
  })

  // 普通单元不得占用能力键：视图键冲突会让「用的是默认实现还是覆盖」从声明上读不出来
  for (const unit of units) {
    const unitDefinition = getModuleDefinition(unit)
    if (unitDefinition.override === undefined && capabilityNames.has(unitDefinition.name)) {
      throw new Error(`[module] ${kind} 名称 "${unitDefinition.name}" 是框架保留的能力键：用 override 接管能力，或换一个 name`)
    }
  }

  const slots: LayerSlot[] = []

  // 默认能力前置（被接管的那个不注入默认实现）
  for (const capability of capabilities) {
    if (!overrides.has(capability.name)) {
      slots.push({ unit: capability, key: capability.name, capability: capability.name, implementedBy: 'default' })
    }
  }

  // 声明序保持：接管单元占能力键的位置
  for (const unit of units) {
    const unitDefinition = getModuleDefinition(unit)
    const key = resolveSlotKey(unitDefinition)
    slots.push({
      unit,
      key,
      ...(unitDefinition.override === undefined ? {} : { capability: key }),
      implementedBy: unitDefinition.name,
    })
  }

  return slots
}

function normalizePlugins(definition: ModuleSlots, configAccess: ConfigAccess<Record<string, unknown>>, stores: Record<string, unknown>, authService: ServiceUnit<'auth', AuthService>): readonly PluginSlot[] {
  // 内置插件拿不到 `uses` 之外的视图：auth 插件只消费内部 auth service，rateLimit 的 store
  // 由框架直接注入（插件不能 `uses` store，设计 §4.2 唯一破例）。
  const builtin: readonly PluginSlot[] = [
    {
      plugin: createAuthPlugin(authService),
      source: 'builtin',
    },
    {
      plugin: createRateLimitPlugin({ getStore: () => stores.rateLimit as RateLimitStore, service: definition.config.app.service }),
      source: 'builtin',
    },
  ]

  return [...builtin, ...(definition.layers.plugins ?? []).map((plugin): PluginSlot => ({ plugin, source: 'user' }))]
}

/**
 * 装配期的图节点：槽位 + 它声明的 `uses` 引用。
 *
 * 对生命周期阶段暴露的是 `layer` / `name`；`slot` 是装配器取值的锚点。`uses` 原样保留
 * 单元引用，怎么落到图节点上由 `createDependencyResolver` 决定（内核不关心引用形状）。
 */
export interface SlotNode extends ModuleNode<ModuleKind, ModuleUnit> {
  readonly slot: LayerSlot
}

/** 把槽位摊成内核认识的图节点；引用解析留给 `createDependencyResolver` */
function buildModuleNodes(layers: Record<ModuleKind, readonly LayerSlot[]>): readonly SlotNode[] {
  const nodes: SlotNode[] = []

  for (const kind of LAYER_ORDER) {
    for (const slot of layers[kind]) {
      nodes.push({ layer: kind, name: slot.key, uses: getModuleDefinition(slot.unit).uses, slot })
    }
  }

  return nodes
}

/**
 * server 的**依赖策略**：把单元引用解析成图节点。
 *
 * 目标按「能力 → 能力槽位、普通单元 → 普通槽位」解析，所以能力被接管后仍可按能力名引用。
 * 覆盖单元本身不产生视图键，直接引用它在装配期报错。
 */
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
      throw new Error(`[module] ${owner.layer} "${ownerDefinition.name}" 引用了覆盖单元 "${targetDefinition.name}"：覆盖单元不产生视图键，请引用它接管的能力`)
    }

    const target = targetDefinition.capability
      ? byCapability.get(`${targetDefinition.kind}:${targetDefinition.name}`)
      : byUnit.get(reference)
    if (target === undefined) {
      const ownerDefinition = getModuleDefinition(owner.slot.unit)
      throw new Error(`[module] ${owner.layer} "${ownerDefinition.name}" 引用的 ${targetDefinition.kind} "${targetDefinition.name}" 不在本次定义里`)
    }

    return target
  }
}

/**
 * 校验并归一化定义图：**失败点越早越好**。
 *
 * 单元图交给 `@taicode/common-base/internal/module` 内核：层间规则、同层声明序、目标存在性与释放顺序
 * 都从 `serverLayers` 这一份策略推出，装配器不再自己维护第二张表。这里只兜底内核管不到的：
 *
 * 1. 覆盖单元不能作为 `uses` 目标（它不产生视图键）；
 * 2. `plugins` 里 `name` 唯一（含内置插件），插件只能穿过 config / clients / services；
 * 3. store 的 seeds 图合法。
 *
 * 返回模块图：构造 / 释放顺序都由 `runModules` 从这里取。
 */
export function validateDefinition(definition: ModuleSlots, normalized: NormalizedDefinition): ModulePlan<ModuleKind, SlotNode> {
  const nodes = buildModuleNodes(normalized.layers)
  const plan = planModules(serverLayers, nodes, createDependencyResolver(nodes))

  // 视图键集合：能力是能力名，普通单元是 name
  const presentKeys = new Set<string>()
  for (const kind of LAYER_ORDER) {
    for (const slot of normalized.layers[kind]) {
      presentKeys.add(`${kind}:${slot.key}`)
    }
  }

  const pluginNames = new Set<string>()
  for (const slot of normalized.plugins) {
    const pluginDefinition = getPluginDefinition(slot.plugin)
    if (pluginNames.has(pluginDefinition.name)) {
      throw new Error(`[plugin] plugins 数组里有重复的 name "${pluginDefinition.name}"：日志按 name 归属，重名无法区分`)
    }
    pluginNames.add(pluginDefinition.name)

    for (const target of pluginDefinition.uses) {
      const targetDefinition = getModuleDefinition(target)
      if (targetDefinition.kind === 'store') {
        throw new Error(`[plugin] "${pluginDefinition.name}" 不能引用 store "${targetDefinition.name}"：插件只能穿过 config / clients / services`)
      }
      if (targetDefinition.override !== undefined) {
        throw new Error(`[plugin] "${pluginDefinition.name}" 引用了覆盖单元 "${targetDefinition.name}"：请引用它接管的能力`)
      }
      if (!presentKeys.has(`${targetDefinition.kind}:${targetDefinition.name}`)) {
        throw new Error(`[plugin] "${pluginDefinition.name}" 引用的 ${targetDefinition.kind} "${targetDefinition.name}" 不在本次定义里`)
      }
    }
  }

  resolveSeedOrder(definition.layers)

  return plan
}

/** 建运行期单元表（校验 + 空槽位；此时还没有任何单元被构造） */
export function createUnitRegistry<Env>(server: UnitSource, env: AppEnv<Env>, log: LoggerLike): UnitRegistry<Env> {
  const definition = server.definition

  const configAccess = createConfigAccess<Record<string, unknown>>()
  const configRefresh = createConfigRefreshChannel()

  const stores: Record<string, unknown> = {}
  const configs: Record<string, unknown> = {}
  const clients: Record<string, unknown> = {}
  const services: Record<string, unknown> = {}
  const authService = authServiceOf(definition.config.auth) ?? defaultAuthService

  const normalized: NormalizedDefinition = {
    layers: {
      store: normalizeLayer('store', definition.layers.stores),
      config: normalizeLayer('config', definition.layers.configs),
      client: normalizeLayer('client', definition.layers.clients ?? []),
      service: normalizeLayer('service', [...definition.layers.services, authService]),
    },
    plugins: normalizePlugins(definition, configAccess, stores, authService),
  }

  const plan = validateDefinition(definition, normalized)

  let closed = false

  const registry: UnitRegistry<Env> = {
    definition,
    layers: normalized.layers,
    plan,
    lifecycles: definition.layers.lifecycles ?? [],
    plugins: normalized.plugins,
    env,
    log,
    service: definition.config.app.service,
    stores,
    configs,
    clients,
    services,
    configAccess,
    configRefresh,
    readyTasks: [],
    routes: [],
    async close(): Promise<void> {
      if (closed) {
        return
      }
      closed = true
      stopRefresh()
      // 业务 teardown 先跑：此时单元值仍然可用，释放之后再跑就只剩空壳
      await runTeardownLifecycles(registry)
      await disposeUnits(registry)
    },
  }

  // 自动刷新不是对外配置面：节拍由 config 模块内部持有，测试可以调小
  const stopRefresh = scheduleConfigRefresh(configRefresh)

  // 结构行：只读声明，不读 env / config / 单元值；层序 + 声明序，一次一条（设计 §7.5）
  // `service` / `env` 由 logger base 提供，这里不重复传
  log.info(
    {
      version: definition.config.app.version,
      stage: 'structure',
      stores: describeLayer(normalized.layers.store),
      configs: describeLayer(normalized.layers.config),
      clients: describeLayer(normalized.layers.client),
      services: describeLayer(normalized.layers.service),
      plugins: normalized.plugins.map((slot) => ({ name: getPluginDefinition(slot.plugin).name, source: slot.source })),
      routes: definition.layers.routes.map((router) => ({
        method: router.definition.method,
        path: router.definition.path,
        operationId: router.definition.operationId,
        access: router.definition.access,
      })),
    },
    '[boot] structure',
  )

  return registry
}

/**
 * `[boot] plugins` 行：两个内置能力当前生效的实现来源（默认 / 接管单元名）。
 *
 * `rateLimit` 的默认实现是进程内存储，标签写成 `default/memory`；被接管时就是接管单元名。
 */
export function describeCapabilities(registry: UnitRegistry): Record<string, string> {
  const rateLimit = registry.layers.store.find((slot) => slot.capability === 'rateLimit')?.implementedBy ?? 'default'
  return { auth: registry.definition.config.auth === undefined ? 'default' : 'config.auth', rateLimit: rateLimit === 'default' ? 'default/memory' : rateLimit }
}

function describeLayer(slots: readonly LayerSlot[]): readonly Record<string, unknown>[] {
  return slots.map((slot) => {
    const unitDefinition = getModuleDefinition(slot.unit)
    return {
      name: slot.key,
      ...(slot.capability === undefined ? {} : { implementedBy: slot.implementedBy }),
      uses: unitDefinition.uses.map((unit) => getModuleDefinition(unit).name),
    }
  })
}

/** 做一次装配期收尾：把刷新通道挂到 app 上（`refreshConfig(app)` 从这里取） */
export function attachRegistry(app: object, registry: UnitRegistry): void {
  registerConfigRefresh(app, registry.configRefresh)
}

// ────────────────────────────────────────────────────────────
// 构造
// ────────────────────────────────────────────────────────────

export async function buildStores(registry: UnitRegistry): Promise<void> {
  await buildLayer(registry, 'store', registry.stores)
}

/**
 * 构造 config：**首份必 await**（失败即启动失败），之后每 60s 逐单元重跑。
 *
 * 每次成功的重跑都**整份原子替换**：读到的永远是上一次完整的值，不存在半份配置的窗口。
 * 重跑失败保留上一份并 `log.error`（fail-open）——配置源短暂不可用不该让进程退化成「没有配置」。
 */
export async function buildConfigs(registry: UnitRegistry): Promise<void> {
  const slots = registry.layers.config

  const loadOnce = async (): Promise<Record<string, unknown>> => {
    const values: Record<string, unknown> = {}
    for (const slot of slots) {
      const unitDefinition = getModuleDefinition(slot.unit)
      try {
        values[slot.key] = await unitDefinition.create(createModuleContext(registry, slot.unit))
      } catch (error) {
        throw withFailureUnit(error, `config:${slot.key}`)
      }
    }
    return values
  }

  const apply = (values: Record<string, unknown>): void => {
    provideConfig(registry.configAccess, values)
    const view = registry.configAccess.view as Record<string, unknown>
    for (const key of Object.keys(values)) {
      // 每个 config 单元一个稳定活视图：刷新后旧引用仍读到新值
      registry.configs[key] = view[key]
    }
  }

  apply(await loadOnce())

  for (const slot of slots) {
    const unitDefinition = getModuleDefinition(slot.unit)
    await unitDefinition.init?.(registry.configs[slot.key])
  }

  registry.configRefresh.attach(async (): Promise<void> => {
    try {
      apply(await loadOnce())
      registry.log.debug({ stage: 'config' }, '[config] refreshed')
    } catch (error) {
      // 手动刷新需要知道失败，所以这里抛；定时触发的那条路径在调用处吞掉
      registry.log.error({ stage: 'config', err: error }, '[config] refresh failed: keep previous value')
      throw error
    }
  })
}

export async function buildClients(registry: UnitRegistry): Promise<void> {
  await buildLayer(registry, 'client', registry.clients)
}

export async function buildServices(registry: UnitRegistry): Promise<void> {
  await buildLayer(registry, 'service', registry.services)
}

/** 构造 + 初始化一层：两个 setup 阶段，先全部 create 再全部 init（`init` 里同层实例都已存在） */
async function buildLayer(registry: UnitRegistry, kind: ModuleKind, target: Record<string, unknown>): Promise<void> {
  await runModules(registry.plan, [
    {
      name: `${kind}:create`,
      direction: 'setup',
      layers: [kind],
      run: async (node) => {
        const { slot } = node
        const unitDefinition = getModuleDefinition(slot.unit)
        try {
          target[slot.key] = await unitDefinition.create(createModuleContext(registry, slot.unit))
        } catch (error) {
          throw withFailureUnit(error, `${kind}:${slot.key}`)
        }
        registry.log.debug({ unit: `${kind}:${slot.key}`, stage: kind }, '[module] created')
      },
    },
    {
      name: `${kind}:init`,
      direction: 'setup',
      layers: [kind],
      run: async (node) => {
        const { slot } = node
        const unitDefinition = getModuleDefinition(slot.unit)
        try {
          await unitDefinition.init?.(target[slot.key])
        } catch (error) {
          throw withFailureUnit(error, `${kind}:${slot.key}`)
        }
        registry.log.debug({ unit: `${kind}:${slot.key}`, stage: kind }, '[module] initialized')
      },
    },
  ])
}

/**
 * `create` 的 ctx：只放该层能用的键（与 `ModuleContext` 的类型表逐行对应）。
 *
 * 环境输入（`log` / `env`）由 `serverLayers[kind].inputs` 决定，依赖视图由 `uses` 决定——
 * 两者都不是这里第二份硬编码。运行期不放「空视图」：store 的 ctx 上不存在 `services`，
 * client 的 ctx 上不存在 `env`。
 */
function createModuleContext(registry: UnitRegistry, unit: ModuleUnit): Record<string, unknown> {
  const unitDefinition = getModuleDefinition(unit)
  const uses = unitDefinition.uses
  const kind = unitDefinition.kind

  const available: Record<string, unknown> = { log: registry.log, env: registry.env }
  const context: Record<string, unknown> = {}
  for (const input of serverLayers[kind].inputs) {
    if (!(input in available)) {
      throw new Error(`[module] ${kind} 层声明了未知的环境输入 "${input}"`)
    }
    context[input] = available[input]
  }
  if (kind !== 'store') {
    context.stores = pickModuleViews(registry.stores, uses, 'store')
  }
  if (kind === 'client' || kind === 'service') {
    context.configs = pickModuleViews(registry.configs, uses, 'config')
  }
  if (kind === 'service') {
    context.clients = pickModuleViews(registry.clients, uses, 'client')
    context.services = pickModuleViews(registry.services, uses, 'service')
  }
  return context
}

function pickModuleViews(source: Record<string, unknown>, uses: readonly ModuleUnit[], kind: ModuleKind): Record<string, unknown> {
  const view: Record<string, unknown> = {}
  for (const unit of uses) {
    const unitDefinition = getModuleDefinition(unit)
    if (unitDefinition.kind === kind) {
      // 普通单元与能力单元的 name 都是视图键；能力被接管时 source 里已经是接管实现
      view[unitDefinition.name] = source[unitDefinition.name]
    }
  }
  return view
}

// ────────────────────────────────────────────────────────────
// 装配面：插件 / 业务路由 / 基线任务
// ────────────────────────────────────────────────────────────

/** 编译并注册业务路由（`generateOpenApi` 也走这里，只是视图为空） */
export function registerRoutersOn(app: FastifyInstance, routers: readonly AnyRouter[], registry: Pick<UnitRegistry, 'configs' | 'clients' | 'services' | 'routes'>): void {
  const views: CompiledViews = { configs: registry.configs, clients: registry.clients, services: registry.services }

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

/**
 * `plugins`：**内置在前（auth → rateLimit），业务插件在后**，各自拿一份按 `uses` 收窄的上下文。
 *
 * 视图只在真实装配路径存在；`generateOpenApi` 不调用这里，所以插件里的钩子 / 装饰器
 * 不会进文档路径。
 */
export async function registerSurfacesOn(app: FastifyInstance, registry: UnitRegistry): Promise<void> {
  for (const slot of registry.plugins) {
    const pluginDefinition = getPluginDefinition(slot.plugin)
    try {
      await pluginDefinition.setup(app as unknown as AppInstance, createPluginContext(registry, pluginDefinition.uses))
    } catch (error) {
      throw withFailureUnit(error, `plugin:${pluginDefinition.name}`)
    }
    registry.log.debug({ unit: `plugin:${pluginDefinition.name}`, stage: 'plugins' }, '[plugin] setup')
  }
}

/** 插件的 ctx：视图按 `uses` 挑键；`config` 与 `configs` 是同一份 */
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

/** 跑一遍基线任务（`ready()` 之后；`reset()` 会重放，所以任务必须幂等） */
export async function runReadyTasks(registry: UnitRegistry): Promise<void> {
  for (const task of registry.readyTasks) {
    await task()
  }
}

// ────────────────────────────────────────────────────────────
// 释放 / 复位
// ────────────────────────────────────────────────────────────

/**
 * **整体清空**：按 store 声明序调用每个 store 的 `clean`，清空它拥有的全部数据。
 *
 * 与 `cleanSeeds()` 的分工见 `StoreDefinition.clean` 的注释：这里不知道 seed 写下的标记，
 * 只按「谁拥有这份数据」清空，因此 seed / 运行期 / 手工写入与 store 自己的内存态都会消失；
 * 结构（表 / 索引 / 命名空间 / 连接）保留，实例继续可用。
 *
 * 返回**实际执行了 `clean` 的 store 视图键集合**：调用方据此跳过这些 store 下 seed 的
 * `clean`——数据已经整体没了，再按标记回滚只会踩空。
 *
 * 只在可清理环境、且确认没有在途请求时调用：实现可能在删表 / 删 key，与正在处理的请求并发
 * 不是这个钩子能承受的语义。失败即抛（带 `store:<name>` 归属），后续 store 不再清理。
 */
export async function cleanStores(registry: UnitRegistry): Promise<ReadonlySet<string>> {
  const cleaned = new Set<string>()

  for (const slot of registry.layers.store) {
    const unitDefinition = getModuleDefinition(slot.unit)
    if (unitDefinition.clean === undefined) {
      continue
    }
    try {
      await unitDefinition.clean(registry.stores[slot.key])
    } catch (error) {
      throw withFailureUnit(error, `store:${slot.key}`)
    }
    cleaned.add(slot.key)
    registry.log.debug({ unit: `store:${slot.key}`, stage: 'reset' }, '[module] cleaned')
  }

  return cleaned
}

/** 层 → 已构造值的视图（生命周期阶段按视图键取值） */
function layerValues(registry: UnitRegistry, kind: ModuleKind): Record<string, unknown> {
  switch (kind) {
    case 'store':
      return registry.stores
    case 'config':
      return registry.configs
    case 'client':
      return registry.clients
    case 'service':
      return registry.services
  }
}

/** 把业务阶段适配成内核阶段：节点收窄成「层 + 视图键」，并带上构造后的值 */
function adaptLifecyclePhase(registry: UnitRegistry, phase: ServerLifecyclePhase): LifecyclePhase<SlotNode> {
  return {
    name: phase.name,
    direction: phase.direction,
    ...(phase.layers === undefined ? {} : { layers: phase.layers }),
    run: async (node) => {
      try {
        await phase.run({ kind: node.layer, name: node.name }, layerValues(registry, node.layer)[node.slot.key])
      } catch (error) {
        throw withFailureUnit(error, `lifecycle:${phase.name}`)
      }
    },
  }
}

/** 业务 setup 阶段：按声明序串行，失败即启动失败（由入口回滚） */
export async function runSetupLifecycles(registry: UnitRegistry): Promise<void> {
  const phases = registry.lifecycles.filter((phase) => phase.direction === 'setup').map((phase) => adaptLifecyclePhase(registry, phase))
  await runModules(registry.plan, phases)
}

/** 业务 teardown 阶段：单个阶段失败只记录，继续把单元释放完 */
export async function runTeardownLifecycles(registry: UnitRegistry): Promise<void> {
  for (const phase of registry.lifecycles.filter((entry) => entry.direction === 'teardown')) {
    try {
      await runModules(registry.plan, [adaptLifecyclePhase(registry, phase)])
    } catch (error) {
      registry.log.error({ stage: 'shutdown', phase: phase.name, err: error }, '[module] lifecycle teardown failed')
    }
  }
}

/** 关闭序：层逆序、层内逆声明序；单点失败记录后继续 */
export async function disposeUnits(registry: UnitRegistry): Promise<void> {
  await runModules(registry.plan, [
    {
      name: 'dispose',
      direction: 'teardown',
      run: async (node) => {
        const { layer: kind, slot } = node
        const unitDefinition = getModuleDefinition(slot.unit)
        if (unitDefinition.dispose === undefined) {
          return
        }
        try {
          await unitDefinition.dispose(layerValues(registry, kind)[slot.key])
        } catch (error) {
          registry.log.error({ unit: `${kind}:${slot.key}`, stage: 'shutdown', err: error }, '[module] dispose failed')
        }
      },
    },
  ])
}

