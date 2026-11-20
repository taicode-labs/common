import { compileRouter } from '../router.js'
import { getPluginDefinition } from '../server.js'
import { resolveSeedOrder } from '../store-seed.js'
import { getModuleDefinition } from '../units.js'
import { createConfigAccess, createConfigRefreshChannel, provideConfig, registerConfigRefresh, scheduleConfigRefresh } from '../modules/config/index.js'

import type { ConfigAccess, ConfigRefreshChannel } from '../modules/config/index.js'
import type { ConfigEnv } from '../modules/env/index.js'
import type { ClientUnit, ConfigUnit, ModuleKind, ModuleUnit, ServiceUnit, StoreUnit } from '../units.js'
import type { AnyRouter, CompiledViews, HttpMethod, RouterAccess } from '../router.js'
import type { AppIdentity, AppInstance, AppEnv, LoggerLike, PermissionRoleDefinition } from '../types.js'
import type { AnyPlugin, PluginContext, ServerDefinition } from '../server.js'
import type { FastifyInstance } from 'fastify'

/**
 * 装配器（设计 §3.2 / §7）——把单元数组变成**一份可运行的实例**。
 *
 * 只有三层内容：**校验**（声明期就能查出来的错，不要留到请求期）、**构造**（按层、按数组序）、
 * **释放**（逆序）。`startServer` / `createTestServer` 共用这里的每一步，差集只写在入口函数里，
 * 所以「测试跑的是不是生产那条路」不需要读文档才能确认。
 */

/** 层顺序固定：声明序即依赖序，不做拓扑排序（同层向前引用在定义期就报错） */
const LAYER_ORDER: readonly ModuleKind[] = ['store', 'config', 'client', 'service']

/** 每层能引用的层（编译期的同一张表，这里是运行期复核） */
const ALLOWED_USES: Record<ModuleKind, readonly ModuleKind[]> = {
  store: [],
  config: ['store'],
  client: ['store', 'config'],
  service: ['store', 'config', 'client', 'service'],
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
  readonly definition: {
    readonly app: AppIdentity
    readonly roles?: readonly PermissionRoleDefinition[]
    readonly stores: readonly StoreUnit[]
    readonly configs: readonly ConfigUnit[]
    readonly clients?: readonly ClientUnit[]
    readonly services: readonly ServiceUnit[]
    readonly plugins?: readonly AnyPlugin[]
  }
}

/** `validateDefinition` 的入参（`UnitSource` 的槽位部分） */
export type ModuleSlots = UnitSource['definition']

/**
 * 一次装配的**运行期单元表**。
 *
 * 四个 `Record` 是 `uses` 视图的原料：单元按 `name` 解包后直接放进来，消费方拿到的就是
 * `create` 的返回值本身（没有 `.value` 包装）。
 */
export interface UnitRegistry<Env = unknown> {
  readonly definition: ModuleSlots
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
  /** 测试复位：逐层正序 `clean()`（不重跑 `init()`；configs 由 reset 在重放 seeds 后刷新） */
  clean(): Promise<void>
}

/**
 * 校验定义图：**失败点越早越好**。
 *
 * 四条不变式：
 * 1. 每一层内 `name` 唯一（视图按 `name` 聚合，重名等于静默覆盖）；
 * 2. `uses` 只能引用本层允许的层（与编译期的 `ModuleUses` 同一张表）；
 * 3. 同层只能引用**声明更早**的单元——声明序即依赖序，装配只跑一遍；
 * 4. `plugins` 里 `name` 唯一（日志按 name 归属，重名无法区分），且插件的 `uses`
 *    只能穿过本次定义里的 config / clients / services（与路由同一道边界）；
 * 5. store 的 seeds 图合法：`name` 全定义唯一、`deps` 存在且无环。
 */
export function validateDefinition(definition: ModuleSlots): void {
  const layers: Record<ModuleKind, readonly ModuleUnit[]> = {
    store: definition.stores ?? [],
    config: definition.configs ?? [],
    client: definition.clients ?? [],
    service: definition.services ?? [],
  }

  for (const kind of LAYER_ORDER) {
    const units = layers[kind]
    const names = new Set<string>()

    units.forEach((unit, index) => {
      const unitDefinition = getModuleDefinition(unit)
      if (unitDefinition.kind !== kind) {
        throw new Error(`[module] "${unitDefinition.name}" 声明为 ${unitDefinition.kind}，却出现在 ${kind}s 槽位里`)
      }
      if (names.has(unitDefinition.name)) {
        throw new Error(`[module] ${kind} 槽位里有重复的 name "${unitDefinition.name}"：视图按 name 聚合，重名等于静默覆盖`)
      }
      names.add(unitDefinition.name)

      for (const target of unitDefinition.uses) {
        const targetDefinition = getModuleDefinition(target)
        if (!ALLOWED_USES[kind].includes(targetDefinition.kind)) {
          throw new Error(`[module] ${kind} "${unitDefinition.name}" 不能引用 ${targetDefinition.kind} "${targetDefinition.name}"：${kind} 层允许的层是 [${ALLOWED_USES[kind].join(', ') || '—'}]`)
        }
        if (!layers[targetDefinition.kind].includes(target)) {
          throw new Error(`[module] ${kind} "${unitDefinition.name}" 引用的 ${targetDefinition.kind} "${targetDefinition.name}" 不在本次定义里`)
        }
        if (targetDefinition.kind === kind) {
          const targetIndex = layers[kind].indexOf(target)
          if (targetIndex >= index) {
            throw new Error(`[module] ${kind} "${unitDefinition.name}" 引用了同层的 "${targetDefinition.name}"，但后者声明在它之后：同层只能引用更早声明的单元`)
          }
        }
      }
    })
  }

  const pluginNames = new Set<string>()
  for (const plugin of definition.plugins ?? []) {
    const pluginDefinition = getPluginDefinition(plugin)
    if (pluginNames.has(pluginDefinition.name)) {
      throw new Error(`[plugin] plugins 数组里有重复的 name "${pluginDefinition.name}"：日志按 name 归属，重名无法区分`)
    }
    pluginNames.add(pluginDefinition.name)

    for (const target of pluginDefinition.uses) {
      const targetDefinition = getModuleDefinition(target)
      if (targetDefinition.kind === 'store') {
        throw new Error(`[plugin] "${pluginDefinition.name}" 不能引用 store "${targetDefinition.name}"：插件只能穿过 config / clients / services`)
      }
      if (!layers[targetDefinition.kind].includes(target)) {
        throw new Error(`[plugin] "${pluginDefinition.name}" 引用的 ${targetDefinition.kind} "${targetDefinition.name}" 不在本次定义里`)
      }
    }
  }

  resolveSeedOrder(definition)
}

/** 建运行期单元表（校验 + 空槽位；此时还没有任何单元被构造） */
export function createUnitRegistry<Env>(server: UnitSource, env: AppEnv<Env>, log: LoggerLike): UnitRegistry<Env> {
  const definition = server.definition
  validateDefinition(definition)

  const configAccess = createConfigAccess<Record<string, unknown>>()
  const configRefresh = createConfigRefreshChannel()

  const stores: Record<string, unknown> = {}
  const configs: Record<string, unknown> = {}
  const clients: Record<string, unknown> = {}
  const services: Record<string, unknown> = {}

  let closed = false

  const registry: UnitRegistry<Env> = {
    definition,
    env,
    log,
    service: definition.app.service,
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
      await disposeUnits(registry)
    },
    async clean(): Promise<void> {
      await cleanUnits(registry)
    },
  }

  // 自动刷新不是对外配置面：节拍由 config 模块内部持有，测试可以调小
  const stopRefresh = scheduleConfigRefresh(configRefresh)

  return registry
}

/** 做一次装配期收尾：把刷新通道挂到 app 上（`refreshConfig(app)` 从这里取） */
export function attachRegistry(app: object, registry: UnitRegistry): void {
  registerConfigRefresh(app, registry.configRefresh)
}

// ────────────────────────────────────────────────────────────
// 构造
// ────────────────────────────────────────────────────────────

export async function buildStores(registry: UnitRegistry): Promise<void> {
  await buildLayer(registry, 'store', registry.definition.stores, registry.stores)
}

/**
 * 构造 config：**首份必 await**（失败即启动失败），之后每 60s 逐单元重跑。
 *
 * 每次成功的重跑都**整份原子替换**：读到的永远是上一次完整的值，不存在半份配置的窗口。
 * 重跑失败保留上一份并 `log.error`（fail-open）——配置源短暂不可用不该让进程退化成「没有配置」。
 */
export async function buildConfigs(registry: UnitRegistry): Promise<void> {
  const units = registry.definition.configs

  const loadOnce = async (): Promise<Record<string, unknown>> => {
    const values: Record<string, unknown> = {}
    for (const unit of units) {
      const unitDefinition = getModuleDefinition(unit)
      values[unitDefinition.name] = await unitDefinition.create(createModuleContext(registry, unit))
    }
    return values
  }

  const apply = (values: Record<string, unknown>): void => {
    provideConfig(registry.configAccess, values)
    const view = registry.configAccess.view as Record<string, unknown>
    for (const name of Object.keys(values)) {
      // 每个 config 单元一个稳定活视图：刷新后旧引用仍读到新值
      registry.configs[name] = view[name]
    }
  }

  apply(await loadOnce())

  for (const unit of units) {
    const unitDefinition = getModuleDefinition(unit)
    await unitDefinition.init?.(registry.configs[unitDefinition.name])
  }

  registry.configRefresh.attach(async (): Promise<void> => {
    try {
      apply(await loadOnce())
      registry.log.debug({ service: registry.service, stage: 'config' }, '[config] refreshed')
    } catch (error) {
      // 手动刷新需要知道失败，所以这里抛；定时触发的那条路径在调用处吞掉
      registry.log.error({ service: registry.service, stage: 'config', error }, '[config] refresh failed: keep previous value')
      throw error
    }
  })
}

export async function buildClients(registry: UnitRegistry): Promise<void> {
  await buildLayer(registry, 'client', registry.definition.clients ?? [], registry.clients)
}

export async function buildServices(registry: UnitRegistry): Promise<void> {
  await buildLayer(registry, 'service', registry.definition.services, registry.services)
}

async function buildLayer(registry: UnitRegistry, kind: ModuleKind, units: readonly ModuleUnit[], target: Record<string, unknown>): Promise<void> {
  // 先全部 create，再全部 init：`init` 里可以依赖同层的全部实例都已存在
  for (const unit of units) {
    const unitDefinition = getModuleDefinition(unit)
    target[unitDefinition.name] = await unitDefinition.create(createModuleContext(registry, unit))
    registry.log.debug({ service: registry.service, unit: `${kind}:${unitDefinition.name}`, stage: kind }, '[module] created')
  }

  for (const unit of units) {
    const unitDefinition = getModuleDefinition(unit)
    await unitDefinition.init?.(target[unitDefinition.name])
    registry.log.debug({ service: registry.service, unit: `${kind}:${unitDefinition.name}`, stage: kind }, '[module] initialized')
  }
}

/**
 * `create` 的 ctx：只放该层能用的键（与 `ModuleContext` 的类型表逐行对应）。
 *
 * 运行期不放「空视图」：store 的 ctx 上不存在 `services`，client 的 ctx 上不存在 `env`。
 * 类型与运行期同一条边界，`Object.keys(ctx)` 断言才有意义。
 */
function createModuleContext(registry: UnitRegistry, unit: ModuleUnit): Record<string, unknown> {
  const unitDefinition = getModuleDefinition(unit)
  const uses = unitDefinition.uses
  const kind = unitDefinition.kind

  const context: Record<string, unknown> = { log: registry.log }
  if (kind === 'store' || kind === 'config') {
    context.env = registry.env
  }
  if (kind !== 'store') {
    context.stores = pickViews(registry.stores, uses, 'store')
  }
  if (kind === 'client' || kind === 'service') {
    context.configs = pickViews(registry.configs, uses, 'config')
  }
  if (kind === 'service') {
    context.clients = pickViews(registry.clients, uses, 'client')
    context.services = pickViews(registry.services, uses, 'service')
  }
  return context
}

function pickViews(source: Record<string, unknown>, uses: readonly ModuleUnit[], kind: ModuleKind): Record<string, unknown> {
  const view: Record<string, unknown> = {}
  for (const unit of uses) {
    const unitDefinition = getModuleDefinition(unit)
    if (unitDefinition.kind === kind) {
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
      operationId: (router.definition as { operationId: string }).operationId,
      access: (router.definition as { access: RouterAccess }).access,
    })
  }
}

/**
 * `plugins` 数组：**按数组序**逐个执行，每个插件拿一份按自己 `uses` 收窄的上下文。
 *
 * 视图只在真实装配路径存在；`generateOpenApi` 不调用这里，所以插件里的装饰器 / 钩子
 * 不会进文档路径。
 */
export async function registerSurfacesOn(app: FastifyInstance, definition: Pick<ServerDefinition, 'plugins'>, registry: UnitRegistry): Promise<void> {
  const plugins = definition.plugins ?? []
  if (plugins.length === 0) {
    return
  }

  for (const plugin of plugins) {
    const pluginDefinition = getPluginDefinition(plugin)
    await pluginDefinition.setup(app as unknown as AppInstance, createPluginContext(registry, pluginDefinition.uses))
    registry.log.debug({ service: registry.service, unit: `plugin:${pluginDefinition.name}`, stage: 'plugins' }, '[plugin] setup')
  }
}

/** 插件的 ctx：视图按 `uses` 挑键；`config` 与 `configs` 是同一份（内置中间件按整份配置读约定键） */
function createPluginContext(registry: UnitRegistry, uses: readonly ModuleUnit[]): PluginContext {
  const configs = pickViews(registry.configs, uses, 'config')
  return {
    log: registry.log,
    configs,
    config: configs,
    clients: pickViews(registry.clients, uses, 'client'),
    services: pickViews(registry.services, uses, 'service'),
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

/** 关闭序：services → clients → configs → stores，层内逆声明序；单点失败记录后继续 */
export async function disposeUnits(registry: UnitRegistry): Promise<void> {
  const layers: [ModuleKind, readonly ModuleUnit[], Record<string, unknown>][] = [
    ['service', registry.definition.services, registry.services],
    ['client', registry.definition.clients ?? [], registry.clients],
    ['config', registry.definition.configs, registry.configs],
    ['store', registry.definition.stores, registry.stores],
  ]

  for (const [kind, units, values] of layers) {
    for (const unit of [...units].reverse()) {
      const unitDefinition = getModuleDefinition(unit)
      if (unitDefinition.dispose === undefined) {
        continue
      }
      try {
        await unitDefinition.dispose(values[unitDefinition.name])
      } catch (error) {
        registry.log.error({ service: registry.service, unit: `${kind}:${unitDefinition.name}`, stage: 'shutdown', error }, '[module] dispose failed')
      }
    }
  }
}

/**
 * 测试复位：`stores` → `clients` → `services` 各按声明序 `clean()`。
 *
 * 不重跑 `init()`、不重建连接：内存态（限流桶、缓存）的复位属于「重新装配」，
 * 那是 `reprovision()` 的事；这里只做**数据行 / 缓存 / 缓冲**的清理。
 *
 * 不刷新 configs：`reset()` 在重放 seeds 之后统一刷新一次（config 可能依赖 seed 数据，
 * 在清空与重放之间刷新既浪费又可能读到半成品）。
 */
export async function cleanUnits(registry: UnitRegistry): Promise<void> {
  const layers: [ModuleKind, readonly ModuleUnit[], Record<string, unknown>][] = [
    ['store', registry.definition.stores, registry.stores],
    ['client', registry.definition.clients ?? [], registry.clients],
    ['service', registry.definition.services, registry.services],
  ]

  for (const [kind, units, values] of layers) {
    for (const unit of units) {
      const unitDefinition = getModuleDefinition(unit)
      if (unitDefinition.clean === undefined) {
        continue
      }
      await unitDefinition.clean(values[unitDefinition.name])
      registry.log.debug({ service: registry.service, unit: `${kind}:${unitDefinition.name}`, stage: 'clean' }, '[module] cleaned')
    }
  }
}
