import { Disposer } from '@taicode/common-base'

import { registerCore, registerDocumentCore, createDocumentFastify, createFastify } from '../assemble.js'
import { registerSystemRoutes } from '../modules/system-routes/index.js'
import {
  createClientsContext,
  createConfigAccess,
  createConfigContext,
  createConfigRefreshChannel,
  createMiddlewareContext,
  createResourcesContext,
  createRouterContext,
  createServiceContext,
  liveResources,
  provideConfig,
  readConfigKey,
  registerConfigRefresh,
  splitResourceUnits,
} from './context.js'
import {
  CLIENTS_STAGE,
  CONFIG_STAGE,
  disposeResourceUnits,
  disposeServices,
  disposeStage,
  MIDDLEWARES_STAGE,
  middlewareUnitName,
  RESOURCES_STAGE,
  ROUTERS_STAGE,
  SERVICES_STAGE,
  setupResourceUnits,
} from './lifecycle.js'
import { runShutdown } from './shutdown.js'

import type { ConfigAccess, ConfigRefreshChannel } from './context.js'
import type { ResourceSetupUnit } from './lifecycle.js'
import type { ConfigEnv } from '../env.js'
import type { AppEnv, AppInstance, ClientsView, ErrorClassifier, LoggerLike, MiddlewareEntry, ResourcesView, Server } from '../types.js'
import type { FastifyInstance } from 'fastify'

/**
 * 装配**步料**（不是装配流程）。
 *
 * `startServer` / `generateOpenApi`（`entries.ts`）各自写明自己的步序——
 * 这里只放「一步」的实现，**不含任何 `phase` / `mode` / 跳过集**。哪个入口跑哪几步，
 * 在入口函数里一眼可见，不需要在数据结构和分支之间来回对照。
 */

/**
 * 结算 `ctx.env`：**完全按内置逻辑加载**（dotenv 分层 + 进程注入已由 `loadEnvironment` /
 * `prepareTestDatabase` 做完，结果在 `base` 与 `process.env` 里），这里只把两者合成最终视图。
 *
 * - `base`：框架固定约定值（`ENV` / `API_PORT` / `DATABASE_URL` / ...，已归一化）；
 * - 应用声明的扩展字段（`Env`，`defineServer` 的第一个泛型）：运行期取**内置加载后的**
 *   `process.env[key]` 字符串直通——框架**不提供自定义加载**，也不对扩展字段做映射 / 校验 / 默认值。
 *
 * 返回「`process.env` 直通 + 固定约定覆盖」：固定键以归一化后的 `base` 为准（放最后覆盖），
 * 其余键保持内置加载后的原始字符串。类型上窄化为 `AppEnv<Env>`（只暴露固定键 + 声明的扩展键）。
 *
 * `Env` 由调用方（`startServer` / `createTestServer`）显式传入其自身的 `Env` 泛型。
 */
export function resolveAppEnv<Env>(base: ConfigEnv): AppEnv<Env> {
  const passthrough: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string') {
      passthrough[key] = value
    }
  }
  return { ...passthrough, ...base } as AppEnv<Env>
}

/** 每个阶段一个 `Disposer`（创建与释放同处一地；关闭时按阶段逆序 flush） */
export interface StageDisposers {
  resources: Disposer
  config: Disposer
  clients: Disposer
  services: Disposer
  middlewares: Disposer
  routers: Disposer
}

/** 一次装配的**运行期上下文**（步料之间传递的、不放公共类型里的东西） */
export interface BootContext<Resources, Config, Clients, Services, Env> {
  server: Server<Resources, Config, Clients, Services, Env>
  env: AppEnv<Env>
  /** 原生 Fastify 实例（对外返回的就是它） */
  app: FastifyInstance
  /** 同一实例的框架视图（`request.ctx` 等类型增强的载体） */
  instance: AppInstance
  log: LoggerLike
  /** 身份块的 `service`（日志标签用） */
  service: string
  /** `config` 槽位的**读取能力**（出 spec 路径未产出 → `read()` 抛错） */
  configAccess: ConfigAccess<Config>
  /** `config` 的**刷新通道**（`buildConfig` 接上实现；出 spec 路径恒未接上） */
  configRefresh: ConfigRefreshChannel
  /**
   * `app.ready()` 之后执行的**启动期基线任务**（由中间件经 `ctx.onReady` 登记）。
   *
   * 生产在 ready 后执行一次；`TestServer.reset()` 在清库、资源 `setup()` 之后**重放**——
   * 这些任务写的是「清库会连根拔掉的基线」，不重放等于复位后少了启动副作用。
   * 因此登记的任务必须**幂等**（重建基线，而不是累加状态）。
   */
  readyTasks: Array<() => Promise<void>>
  /**
   * 中间件登记的**用例间复位任务**（`ctx.onReset`）：清掉中间件自己持有、又不在
   * resource / service `clean()` 覆盖范围内的进程内状态（如限流计数）。
   *
   * 只在 `TestServer.reset()` 里执行；生产关闭流程不碰它。
   */
  resetTasks: Array<() => Promise<void>>
  disposers: StageDisposers
}

/** 建 app + 六个阶段 `Disposer`（两个入口的**第一步**，内容完全相同） */
export function createBootContext<Resources, Config, Clients, Services, Env>(server: Server<Resources, Config, Clients, Services, Env>, env: AppEnv<Env>): BootContext<Resources, Config, Clients, Services, Env> {
  return buildContext(server, env, createFastify(env))
}

/**
 * 出文档用的上下文：**同一个 `BootContext` 形状，但实例是最小 Fastify**（无 logger /
 * 无 requestId / 无 trustProxy，见 `createDocumentFastify`）。
 *
 * 形状不变是刻意的——`buildResources` / `registerRouters` 这些单步实现
 * 因此**不需要知道自己在哪个入口跑**，轻量只体现在「实例怎么造」和「跑哪几步」上。
 */
export function createDocumentContext<Resources, Config, Clients, Services, Env>(server: Server<Resources, Config, Clients, Services, Env>, env: AppEnv<Env>): BootContext<Resources, Config, Clients, Services, Env> {
  return buildContext(server, env, createDocumentFastify())
}

function buildContext<Resources, Config, Clients, Services, Env>(server: Server<Resources, Config, Clients, Services, Env>, env: AppEnv<Env>, app: FastifyInstance): BootContext<Resources, Config, Clients, Services, Env> {
  const log = app.log
  const configRefresh = createConfigRefreshChannel()

  // 通道按实例登记（旁表，不装饰 app）：入口函数据此暴露 `refreshConfig(app)`
  registerConfigRefresh(app, configRefresh)

  return {
    server,
    env,
    app,
    instance: app as unknown as AppInstance,
    log,
    service: server.app.service,
    configAccess: createConfigAccess<Config>(),
    configRefresh,
    readyTasks: [],
    resetTasks: [],
    disposers: {
      resources: new Disposer({ log, label: 'resources' }),
      config: new Disposer({ log, label: 'config' }),
      clients: new Disposer({ log, label: 'clients' }),
      services: new Disposer({ log, label: 'services' }),
      middlewares: new Disposer({ log, label: 'middlewares' }),
      routers: new Disposer({ log, label: 'routers' }),
    },
  }
}

/**
 * 取**已加载**配置的访问器（框架内置单元消费配置的唯一入口）。
 *
 * 出 spec 路径下 `config` 槽位未产出，读到即抛 `CONFIG_UNAVAILABLE`——
 * 「构造期不得读配置」因此有运行期护栏，而不只是文档约定。
 */
export function createConfigReader<Config>(configAccess: ConfigAccess<Config>): (key: string) => unknown {
  return (key: string): unknown => readConfigKey(configAccess.read(), key)
}

/**
 * 把各资源通过 `ctx.registerClassifyError` 注册的分类器合成单个分类器。
 *
 * 范式：**一个资源一个分类器，各管各的错误域**（认领不了就返回 `null` 交给下一个）。
 * 零个 → `undefined`（响应层落 `UNKNOWN_ERROR` 兜底）；一个 → 原样返回；多个 → 按注册
 * 顺序串成链，返回第一个非 `null`（短路）。
 */
function combineClassifiers(classifiers: ErrorClassifier[]): ErrorClassifier | undefined {
  if (classifiers.length === 0) {
    return undefined
  }
  if (classifiers.length === 1) {
    return classifiers[0]
  }
  return (error: unknown) => {
    for (const classifier of classifiers) {
      const result = classifier(error)
      if (result !== null) {
        return result
      }
    }
    return null
  }
}

export interface ResourceBuildResult<Resources> {
  /** 剔除了「编译期静态关闭」（值为 `false`）的键，并完成单元解包 */
  resources: ResourcesView<Resources>
  /** 待执行的资源 `setup`（按声明序；空数组 = 无需准备） */
  units: ResourceSetupUnit[]
  /** 各资源注册的分类器合成结果（零个 = `undefined`） */
  classifyResourceError: ErrorClassifier | undefined
}

/**
 * `resources(ctx)`：**只构造、不建连**（仅运行期入口执行）。
 *
 * 只看两件事：调用工厂、拆解单元（视图 + 待执行的 `setup`）。**不执行** `setup` —— 那是下一个
 * 单步 `setupResources`，两个入口各自显式写明（与整个 `steps.ts` 【步料不是流程】的定位一致）。
 */
export async function buildResources<Resources, Config, Clients, Services, Env>(ctx: BootContext<Resources, Config, Clients, Services, Env>): Promise<ResourceBuildResult<Resources>> {
  const classifiers: ErrorClassifier[] = []

  const built = (await ctx.server.resources(
    createResourcesContext({
      env: ctx.env,
      log: ctx.log,
      disposer: ctx.disposers.resources,
      registerClassifyError: (classifier) => {
        classifiers.push(classifier)
      },
    }),
  )) as Resources

  const { view, units } = splitResourceUnits(built as object)

  return {
    resources: view as ResourcesView<Resources>,
    units,
    classifyResourceError: combineClassifiers(classifiers),
  }
}

/**
 * 资源单元 `setup` 步：建连验证 / 同步库结构 / 预热，**在 `config` 之前**。
 *
 * 为什么必须是独立一步而不是 `buildResources` 内部：它是一道**有失败可能的装配动作**，
 * 入口需要能把它跟「构造」分开看（失败时已构造的资源照样要释放）。
 */
export async function setupResources<Resources, Config, Clients, Services, Env>(ctx: BootContext<Resources, Config, Clients, Services, Env>, units: readonly ResourceSetupUnit[]): Promise<void> {
  await setupResourceUnits({ service: ctx.service, log: ctx.log, units })
}

/**
 * core 装配：`identity` + `permissions` → `schema`（+ 路由契约守卫）→ `requestContext` →
 * `cookie` → `response` → `openapi` → `requestId` 回吐。
 *
 * 仅运行期入口执行——它装的是「请求怎么被处理」，构建期没有请求。
 */
export async function registerCoreStep<Resources, Config, Clients, Services, Env>(ctx: BootContext<Resources, Config, Clients, Services, Env>, classifyResourceError?: ErrorClassifier): Promise<void> {
  await registerCore(ctx.app, {
    identity: ctx.server.app,
    permissions: ctx.server.permissions,
    env: ctx.env,
    classifyResourceError,
    readConfig: createConfigReader(ctx.configAccess),
  })
}

/**
 * **文档 core** 装配：`identity` + `permissions` → `schema`（+ 路由契约守卫）→ `openapi`。
 *
 * 只装「把 zod schema 转成 OpenAPI 文档」所需的四件事。`requestContext` / `cookie` /
 * `response` / `requestId` 不装：它们影响的是请求怎么被处理，而构建期一条请求都不会发。
 * 守卫仍必须在——文档就是权限目录（§10-26）。角色声明同样挂到 `app` 上，保证两个入口
 * 挂载的是同一份 `defineServer` 产物。
 */
export async function registerDocumentCoreStep<Resources, Config, Clients, Services, Env>(ctx: BootContext<Resources, Config, Clients, Services, Env>): Promise<void> {
  await registerDocumentCore(ctx.app, { identity: ctx.server.app, permissions: ctx.server.permissions })
}

/** `config` 自动更新的默认间隔（毫秒）。用「分钟级节拍 + 原子替换」，不是缓存 TTL 语义。 */
export const DEFAULT_CONFIG_REFRESH_INTERVAL_MS = 60_000

/**
 * 当前生效的节拍（默认 `DEFAULT_CONFIG_REFRESH_INTERVAL_MS`）。
 *
 * **不是对外配置面**：`defineServer` 不提供 `configRefresh` 之类的开关，节拍由框架内部持有
 * （`app` 桶也不导出本模块）。这里留一个可调入口只服务于测试——否则验证一次自动重跑要真等 60s。
 * 传 `0` 即关闭自动节拍（只剩 `refreshConfig(app)`），测试「只手动刷新」的语义时用。
 */
let configRefreshIntervalMs = DEFAULT_CONFIG_REFRESH_INTERVAL_MS

/** 仅供测试：调整自动重跑节拍；返回恢复默认值的函数。**不属于对外 API** */
export function setConfigRefreshIntervalForTesting(intervalMs: number): () => void {
  const previous = configRefreshIntervalMs
  configRefreshIntervalMs = intervalMs
  return () => {
    configRefreshIntervalMs = previous
  }
}

/**
 * `config(ctx)`：**仅运行期**（出 spec 路径不跑）。
 *
 * 工厂先跑一次拿到首份配置，之后由框架按内部节拍（默认 60s）**自动重跑**，也可由
 * `refreshConfig(app)` 手动触发。每次成功的重跑都原子替换 `ConfigAccess` 里的值，
 * 因此所有 `ctx.config` 消费点（稳定 Proxy 活视图）都读到最新一份。
 *
 * **失败语义 fail-open**：重跑抛错时保留上一份配置、只 `log.error`——配置源短暂不可用
 * （库在切换、网络抖动）不应该让整个进程退化成「没有配置」。启动期首次加载失败仍然**抛**：
 * 那时没有任何「上一份」可留，带着半份配置开门更糟。
 *
 * 定时器归 `ctx.disposers.config` 所有，关闭时（`config` 阶段）被清掉；并 `unref()`，
 * 单独跑脚本时不会因为它在跑而吊住事件循环。
 */
export async function buildConfig<Resources, Config, Clients, Services, Env>(ctx: BootContext<Resources, Config, Clients, Services, Env>, resources: ResourcesView<Resources>): Promise<void> {
  const loadConfigOnce = async (): Promise<void> => {
    const config = (await ctx.server.config(
      createConfigContext({ env: ctx.env, log: ctx.log, disposer: ctx.disposers.config, resources }),
    )) as Awaited<Config>

    // 引用级整体替换：读到的永远是「上一次成功的完整值」，不存在读到半份的窗口
    provideConfig(ctx.configAccess, config)
  }

  // 首份配置：失败就抛，启动随之失败（此时没有「上一份」可留）
  await loadConfigOnce()

  // 节拍来自框架内部（默认 60s），应用无法也不该调它；测试可通过 `setConfigRefreshIntervalForTesting` 调
  const intervalMs = configRefreshIntervalMs

  ctx.configRefresh.attach(async (): Promise<void> => {
    try {
      await loadConfigOnce()
      ctx.log.debug({ service: ctx.service, stage: CONFIG_STAGE }, '[config] refreshed')
    } catch (error) {
      // fail-open：保留上一份配置。手动刷新需要**知道**失败，所以这里抛，由调用方决定怎么报
      ctx.log.error({ service: ctx.service, stage: CONFIG_STAGE, error }, '[config] refresh failed: keep previous value')
      throw error
    }
  })

  if (intervalMs <= 0) {
    return
  }

  const timer = setInterval(() => {
    // 定时触发的失败已经在 attach 的实现里 `log.error` 过了，这里只需吞掉 rejection
    // （单飞保证重叠节拍复用同一次重跑，不会堆积）
    void ctx.configRefresh.refresh().catch(() => undefined)
  }, intervalMs)

  timer.unref()
  ctx.disposers.config.add(() => {
    clearInterval(timer)
  })
}

/**
 * `clients(ctx)`：**仅运行期**（需要 `config`，出 spec 路径不跑）。
 *
 * 外部客户端的地址 / 凭证来自业务配置，所以它必须排在 `config` 之后；
 * 又因为多个 service 要共享同一份实例（而 `services` 之间禁止互依），所以它必须排在 `services` 之前。
 *
 * **槽位可选**：应用省略 `clients` 时，这里按「空客户端包」处理（`Clients` 退化为空）。
 */
export async function buildClients<Resources, Config, Clients, Services, Env>(ctx: BootContext<Resources, Config, Clients, Services, Env>, resources: ResourcesView<Resources>): Promise<ClientsView<Clients>> {
  if (ctx.server.clients === undefined) {
    return {} as ClientsView<Clients>
  }

  const built = (await ctx.server.clients(
    createClientsContext({ log: ctx.log, disposer: ctx.disposers.clients, resources, configAccess: ctx.configAccess }),
  )) as Clients

  return liveResources(built as object) as ClientsView<Clients>
}

/** `services(ctx)`：**只构造**（`init()` 由调用方决定跑不跑） */
export async function buildServices<Resources, Config, Clients, Services, Env>(ctx: BootContext<Resources, Config, Clients, Services, Env>, resources: ResourcesView<Resources>, clients: ClientsView<Clients>): Promise<Awaited<Services>> {
  return ctx.server.services(
    createServiceContext({ log: ctx.log, disposer: ctx.disposers.services, resources, configAccess: ctx.configAccess, clients }),
  ) as Awaited<Services>
}

/** 归一化一个 `MiddlewareEntry`：裸函数补一个用于日志的占位名（`middleware[i]`） */
function normalizeMiddleware(entry: MiddlewareEntry, index: number): { name: string; register: (app: AppInstance) => void | Promise<void> } {
  if (typeof entry === 'function') {
    return { name: `middleware[${index}]`, register: entry }
  }
  return { name: entry.name, register: entry.register }
}

/** `middlewares(ctx)`：按**数组顺序**逐个 `register(app)`（两个入口都执行） */
export async function registerMiddlewares<Resources, Config, Clients, Services, Env>(ctx: BootContext<Resources, Config, Clients, Services, Env>, services: Awaited<Services>, clients: ClientsView<Clients>): Promise<void> {
  const middlewares = ctx.server.middlewares(
    createMiddlewareContext({
      app: ctx.instance,
      log: ctx.log,
      disposer: ctx.disposers.middlewares,
      services,
      configAccess: ctx.configAccess,
      clients,
      registerReadyTask: task => ctx.readyTasks.push(task),
      registerResetTask: task => ctx.resetTasks.push(task),
    }),
  )

  for (const [index, entry] of middlewares.entries()) {
    const { name, register } = normalizeMiddleware(entry, index)
    await register(ctx.instance)
    ctx.log.debug(
      { service: ctx.service, unit: middlewareUnitName(ctx.service, name), stage: MIDDLEWARES_STAGE },
      '[middleware] registered',
    )
  }
}

/**
 * 执行中间件登记的启动期基线任务（`ctx.onReady`），**按登记序、逐个 await**。
 *
 * 必须在 `app.ready()` 之后调用：任务可能要读 `app.swagger()`（权限目录的来源），
 * 而 swagger 自身也挂在 `onReady` 上。生产入口只跑一次；`TestServer.reset()` 会重放。
 *
 * 失败**冒泡**：基线没建起来就继续，等于后面所有请求都在半成品世界里判定。
 */
export async function runReadyTasks<Resources, Config, Clients, Services, Env>(ctx: BootContext<Resources, Config, Clients, Services, Env>): Promise<void> {
  for (const task of ctx.readyTasks) {
    await task()
  }
}

/**
 * 执行中间件登记的**用例间复位任务**（`ctx.onReset`），按登记序。
 *
 * 只在 `TestServer.reset()` 里调用：清掉资源 / 服务 `clean()` 覆盖不到的进程内状态
 * （典型：限流计数）。失败冒泡——状态没复位干净，下一条用例的结论不可信。
 */
export async function runResetTasks<Resources, Config, Clients, Services, Env>(ctx: BootContext<Resources, Config, Clients, Services, Env>): Promise<void> {
  for (const task of ctx.resetTasks) {
    await task()
  }
}

/** 框架内置系统路由（`/` / `/health` / `/system/health` / `/system/openapi` / `/system/info`） */
export function registerSystemRoutesStep<Resources, Config, Clients, Services, Env>(ctx: BootContext<Resources, Config, Clients, Services, Env>, services: Awaited<Services>): void {
  registerSystemRoutes(ctx.instance, {
    identity: ctx.server.app,
    services: services as Record<string, unknown>,
    readConfig: createConfigReader(ctx.configAccess),
  })
}

/** `routers(ctx)`：业务路由（文档与权限目录都从这里来） */
export async function registerRouters<Resources, Config, Clients, Services, Env>(ctx: BootContext<Resources, Config, Clients, Services, Env>, services: Awaited<Services>, clients: ClientsView<Clients>): Promise<void> {
  await ctx.server.routers(
    createRouterContext({ app: ctx.instance, log: ctx.log, disposer: ctx.disposers.routers, services, clients }),
  )
}

/**
 * 出文档路径传给路由 / 中间件槽位的 `services` / `clients` 占位。
 *
 * 文档**只由路由声明决定**，所以出 spec 既不构造、也不 `init` 业务单元。这依赖一条契约：
 * `routers` / 系统路由在**注册期不得读取 `services` / `clients`**，只能捕获进 handler、在
 * **请求期**使用——构建期一条请求都不会发，因此这些空对象永远不会被读到（与规则 B「构造期
 * 不得查库 / 建连 / 发请求」同类）。
 */
const DOCUMENT_UNITS: Record<string, unknown> = Object.freeze({})

/** 系统路由（出文档路径：不构造 `services`） */
export function registerDocumentSystemRoutesStep<Resources, Config, Clients, Services, Env>(ctx: BootContext<Resources, Config, Clients, Services, Env>): void {
  registerSystemRoutesStep(ctx, DOCUMENT_UNITS as unknown as Awaited<Services>)
}

/** 业务路由（出文档路径：不构造 `services` / `clients`；这是文档内容的**唯一**业务来源） */
export async function registerDocumentRoutersStep<Resources, Config, Clients, Services, Env>(ctx: BootContext<Resources, Config, Clients, Services, Env>): Promise<void> {
  await registerRouters(ctx, DOCUMENT_UNITS as unknown as Awaited<Services>, DOCUMENT_UNITS as unknown as ClientsView<Clients>)
}

/**
 * 关闭流程（固定八步，顺序写在 `shutdown.ts` 里，不可覆盖）。
 *
 * 由 `onClose` 钩子触发；spec 入口在 `finally` 里 `close()` 同样会走它——
 * 「构造了什么就释放什么」，构建脚本不再留下未释放的资源。
 */
export function buildShutdownFlow<Resources, Config, Clients, Services, Env>(ctx: BootContext<Resources, Config, Clients, Services, Env>, services: Awaited<Services>, resourceUnits: readonly ResourceSetupUnit[] = []): () => Promise<void> {
  return async (): Promise<void> => {
    await runShutdown(
      {
        flushRouters: () => disposeStage({ service: ctx.service, log: ctx.log, stage: ROUTERS_STAGE, disposer: ctx.disposers.routers }),
        flushMiddlewares: () =>
          disposeStage({ service: ctx.service, log: ctx.log, stage: MIDDLEWARES_STAGE, disposer: ctx.disposers.middlewares }),
        flushServices: () =>
          disposeStage({ service: ctx.service, log: ctx.log, stage: SERVICES_STAGE, disposer: ctx.disposers.services }),
        disposeServices: () => disposeServices({ service: ctx.service, log: ctx.log, services: services as Record<string, unknown> }),
        flushClients: () => disposeStage({ service: ctx.service, log: ctx.log, stage: CLIENTS_STAGE, disposer: ctx.disposers.clients }),
        flushConfig: () => disposeStage({ service: ctx.service, log: ctx.log, stage: CONFIG_STAGE, disposer: ctx.disposers.config }),
        disposeResources: () => disposeResourceUnits({ service: ctx.service, log: ctx.log, units: resourceUnits }),
        flushResources: () =>
          disposeStage({ service: ctx.service, log: ctx.log, stage: RESOURCES_STAGE, disposer: ctx.disposers.resources }),
      },
      ctx.log,
    )
  }
}

/** 把关闭流程挂到 `onClose`（两个入口都挂：谁 `close()` 谁负责释放） */
export function installShutdownHook<Resources, Config, Clients, Services, Env>(ctx: BootContext<Resources, Config, Clients, Services, Env>, services: Awaited<Services>, resourceUnits: readonly ResourceSetupUnit[] = []): void {
  const flow = buildShutdownFlow(ctx, services, resourceUnits)
  ctx.app.addHook('onClose', () => flow())
}
