import { Disposer, SystemError } from '@taicode/common-base'

import { compileRouter } from '../router.js'
import { createCorsMiddleware } from '../modules/cors/index.js'
import { createAuthMiddleware } from '../modules/auth/index.js'
import { createRateLimitMiddleware } from '../modules/request-limit/index.js'
import { registerSystemRoutes } from '../modules/system-routes/index.js'
import { getModuleDefinition } from '../units.js'
import { createConfigAccess, createConfigRefreshChannel, provideConfig, readConfigKey, registerConfigRefresh } from './context.js'

import type { ConfigAccess, ConfigRefreshChannel } from './context.js'
import type { ConfigEnv } from '../env.js'
import type { ClientUnit, CompiledModuleDefinition, ConfigUnit, ModuleKind, ModuleUnit, ServiceUnit, StoreUnit } from '../units.js'
import type { AnyRouter, CompiledViews, HttpMethod, RouterAccess } from '../router.js'
import type { AppIdentity, AppInstance, AppEnv, ErrorClassifier, LoggerLike, MiddlewareContext, PermissionRoleDefinition } from '../types.js'
import type { PluginContext, ServerSurfaces } from '../server.js'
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

export const DEFAULT_CONFIG_REFRESH_INTERVAL_MS = 60_000

let configRefreshIntervalMs = DEFAULT_CONFIG_REFRESH_INTERVAL_MS

/** 仅供测试：调整自动重跑节拍；返回恢复原值的函数。**不属于对外 API** */
export function setConfigRefreshIntervalForTesting(intervalMs: number): () => void {
  const previous = configRefreshIntervalMs
  configRefreshIntervalMs = intervalMs
  return () => {
    configRefreshIntervalMs = previous
  }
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
  readonly classifyError: ErrorClassifier
  /** 停掉自动刷新并逐层逆序 `dispose()` */
  close(): Promise<void>
  /** 测试复位：逐层正序 `clean()`，再重跑 configs（不重跑 `init()`） */
  clean(): Promise<void>
}

/**
 * 校验定义图：**失败点越早越好**。
 *
 * 三条不变式：
 * 1. 每一层内 `name` 唯一（视图按 `name` 聚合，重名等于静默覆盖）；
 * 2. `uses` 只能引用本层允许的层（与编译期的 `ModuleUses` 同一张表）；
 * 3. 同层只能引用**声明更早**的单元——声明序即依赖序，装配只跑一遍。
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

  const classifiers: NonNullable<CompiledModuleDefinition['classifyError']>[] = []
  for (const unit of [...definition.stores, ...definition.configs, ...(definition.clients ?? []), ...definition.services]) {
    const classifier = getModuleDefinition(unit).classifyError
    if (classifier !== undefined) {
      classifiers.push(classifier)
    }
  }

  let stopRefresh: (() => void) | undefined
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
    classifyError(error: unknown): SystemError | null {
      for (const classifier of classifiers) {
        const classified = classifier(error)
        if (classified !== null) {
          return classified
        }
      }
      return null
    },
    async close(): Promise<void> {
      if (closed) {
        return
      }
      closed = true
      stopRefresh?.()
      await disposeUnits(registry)
    },
    async clean(): Promise<void> {
      await cleanUnits(registry)
    },
  }

  // 自动刷新不是对外配置面：节拍由框架内部持有，测试可以调小
  const intervalMs = configRefreshIntervalMs
  if (intervalMs > 0) {
    const timer = setInterval(() => {
      // 定时触发的失败已在通道实现里 `log.error` 过；单飞保证重叠节拍复用同一次重跑
      void configRefresh.refresh().catch(() => undefined)
    }, intervalMs)
    timer.unref()
    stopRefresh = () => clearInterval(timer)
  }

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

/** `create` 的 ctx：固定部分 + `uses` 推出的视图；未声明的层没有键 */
function createModuleContext(registry: UnitRegistry, unit: ModuleUnit): Record<string, unknown> {
  const unitDefinition = getModuleDefinition(unit)
  const uses = unitDefinition.uses

  const context: Record<string, unknown> = {
    log: registry.log,
    stores: pickViews(registry.stores, uses, 'store'),
    configs: pickViews(registry.configs, uses, 'config'),
    clients: pickViews(registry.clients, uses, 'client'),
    services: pickViews(registry.services, uses, 'service'),
  }
  if (unitDefinition.kind === 'store' || unitDefinition.kind === 'config') {
    context.env = registry.env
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
// 装配面：系统路由 / 内置中间件 / 插件 / 业务路由 / 基线任务
// ────────────────────────────────────────────────────────────

/** 框架内置系统路由（`/` / `/health` / `/system/*`）：与业务路由同一套信封与错误映射 */
export function registerSystemRoutesOn(app: FastifyInstance, registry: UnitRegistry): void {
  registerSystemRoutes(app, {
    identity: registry.definition.app,
    services: registry.services,
    readConfig: (key: string) => readConfigKey(registry.configAccess.view, key),
  })
}

/**
 * 内置中间件（固定序）：`cors` → `auth` → `requestLimit`。
 *
 * `cors` 零配置（每次请求现读配置里的 `cors` 键）；`auth` 只在 `services.auth` 存在时安装
 * （缺省告警跳过，形状不对直接失败）；`requestLimit` 只认路由级规则。
 */
export async function registerBuiltinMiddlewares(app: FastifyInstance, registry: UnitRegistry): Promise<void> {
  const context: MiddlewareContext<unknown, unknown> = {
    app: app as unknown as AppInstance,
    log: registry.log,
    disposer: new Disposer(),
    services: registry.services,
    config: registry.configAccess.view,
    clients: registry.clients,
  }

  const middlewares = [createCorsMiddleware(context)]

  const auth = registry.services.auth as { verify?: unknown } | undefined
  if (auth === undefined) {
    registry.log.warn({ service: registry.service }, '[auth] services.auth 缺席：跳过 auth 中间件（路由的 access 策略不会被执行）')
  } else if (typeof auth.verify !== 'function') {
    throw new Error('[auth] services.auth 形状不对：必须实现 verify()')
  } else {
    middlewares.push(createAuthMiddleware(context, { client: auth as never }))
  }

  middlewares.push(createRateLimitMiddleware(context))

  for (const middleware of middlewares) {
    await middleware.register(app)
  }
}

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

/** `plugins(app, ctx)`：视图与 `onReady` 交给应用，运行期依赖只在真实装配路径存在 */
export async function registerSurfacesOn<Configs extends readonly ConfigUnit[], Clients extends readonly ClientUnit[], Services extends readonly ServiceUnit[]>(app: FastifyInstance, surfaces: ServerSurfaces<Configs, Clients, Services>, registry: UnitRegistry): Promise<void> {
  const plugins = surfaces.plugins
  if (plugins === undefined) {
    return
  }

  const context: PluginContext<Configs, Clients, Services> = {
    log: registry.log,
    configs: registry.configs as PluginContext<Configs, Clients, Services>['configs'],
    config: registry.configAccess.view as PluginContext<Configs, Clients, Services>['config'],
    clients: registry.clients as PluginContext<Configs, Clients, Services>['clients'],
    services: registry.services as PluginContext<Configs, Clients, Services>['services'],
    onReady(task: () => void | Promise<void>): void {
      registry.readyTasks.push(task)
    },
  }

  await plugins(app as unknown as AppInstance, context)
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
 * 测试复位：`stores` → `clients` → `services` 各按声明序 `clean()`，然后重跑 configs。
 *
 * 不重跑 `init()`、不重建连接：内存态（限流桶、缓存）的复位属于「重新装配」，
 * 那是 `reprovision()` 的事；这里只做**数据行 / 缓存 / 缓冲**的清理。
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

  await registry.configRefresh.refresh()
}
