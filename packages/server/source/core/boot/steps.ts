import { Disposer, SystemError } from '@taicode/common-base'

import { registerCore, registerDocumentCore, createDocumentFastify, createFastify } from '../assemble.js'
import { installStandardPlugins } from '../../plugins/preset.js'
import { registerSystemRoutes } from '../modules/system-routes/index.js'
import { attachServerContext } from '../server-context.js'
import {
  createClientsContext,
  createConfigAccess,
  createConfigContext,
  createConfigRefreshChannel,
  createServerContext,
  createServiceContext,
  createStoresContext,
  getConfigRefresh,
  provideConfig,
  readConfigKey,
  registerConfigRefresh,
  splitUnits,
} from './context.js'
import { CLIENTS_STAGE, CONFIG_STAGE, disposeUnits, SERVICES_STAGE, STORES_STAGE } from './lifecycle.js'
import { runShutdown } from './shutdown.js'

import type { ConfigAccess, ConfigRefreshChannel } from './context.js'
import type { UnitEntry } from './lifecycle.js'
import type { ConfigEnv } from '../env.js'
import type { AppEnv, AppInstance, ErrorClassifier, LoggerLike, Server, SlotView } from '../types.js'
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

/**
 * 装配步料之间传递的**运行时定义**：不含 `assemble`。
 *
 * `assemble` 是「怎么把服务暴露出去」的代码（当前是 Fastify / HTTP），不属于服务模块运行时。
 * 收窄到这些字段之后，运行时步骤在类型上不再认识任何传输层。
 */
export type RuntimeDefinition<Stores, Config, Clients, Services, Env> = Pick<
  Server<Stores, Config, Clients, Services, Env>,
  'app' | 'roles' | 'stores' | 'config' | 'clients' | 'services'
>

/**
 * **服务运行时上下文**：`env → stores → config → clients → services` 这一段只依赖这些字段。
 *
 * 没有 `app` / `instance`——HTTP（以及任何其它传输）只是消费运行时产物的一种方式，
 * 运行时本身不假设自己会被怎样暴露。
 */
export interface RuntimeBootContext<Stores, Config, Clients, Services, Env> {
  server: RuntimeDefinition<Stores, Config, Clients, Services, Env>
  env: AppEnv<Env>
  log: LoggerLike
  /** 身份块的 `service`（日志标签用） */
  service: string
  /** `config` 槽位的**读取能力**（出 spec 路径未产出 → `read()` 抛错） */
  configAccess: ConfigAccess<Config>
  /** `config` 的**刷新通道**（`buildConfig` 接上实现；出 spec 路径恒未接上） */
  configRefresh: ConfigRefreshChannel
  /**
   * 启动期基线任务（由 API 层的 `assemble` 经 `ctx.onReady` 登记）。
   *
   * 生产在 ready 后执行一次；`TestServer.reset()` 在单元 `clean()` 之后**重放**——
   * 这些任务写的是「清库会连根拔掉的基线」，不重放等于复位后少了启动副作用。
   * 因此登记的任务必须**幂等**（重建基线，而不是累加状态）。
   */
  readyTasks: Array<() => Promise<void>>
  /**
   * 框架**内部**释放器：只放不属于任何槽位的后台资源（当前只有 `config` 自动刷新定时器）。
   *
   * 业务常驻资源必须在槽位里**作为单元返回**——`ctx` 上不提供释放入口。
   */
  background: Disposer
}

/**
 * **API 装配上下文**：在运行时上下文之上增加「请求入口」。
 *
 * 当前实现是 Fastify（`app` / `instance`），因此这里是 Fastify 类型唯一进入装配步骤的地方。
 * 换用其它 HTTP 框架或非 HTTP 传输时，新增的是另一个派生上下文与对应的入口步骤，
 * 而不是修改 `RuntimeBootContext`。
 */
export interface ApiBootContext<Stores, Config, Clients, Services, Env> extends RuntimeBootContext<Stores, Config, Clients, Services, Env> {
  server: Server<Stores, Config, Clients, Services, Env>
  /** 原生 Fastify 实例（对外返回的就是它） */
  app: FastifyInstance
  /** 同一实例的框架视图（`request.ctx` 等类型增强的载体） */
  instance: AppInstance
}

/**
 * 建**运行时**上下文：只依赖定义 + env + log，不创建任何传输层对象。
 *
 * `log` 由调用方注入（组合层用 API 实例的 `app.log`；非 HTTP 进程传自己的 logger）。
 * 层 1 因此不需要知道 pino / Fastify 的存在。
 */
export function createRuntimeBootContext<Stores, Config, Clients, Services, Env>(definition: RuntimeDefinition<Stores, Config, Clients, Services, Env>, env: AppEnv<Env>, log: LoggerLike): RuntimeBootContext<Stores, Config, Clients, Services, Env> {
  const ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env> = {
    server: definition,
    env,
    log,
    service: definition.app.service,
    configAccess: createConfigAccess<Config>(),
    configRefresh: createConfigRefreshChannel(),
    readyTasks: [],
    background: new Disposer({ log, label: 'background' }),
  }

  // 通道按 runtime 登记（旁表，不装饰任何对外对象）：`TestServer.reset()` 据此重跑配置加载
  registerConfigRefresh(ctx, ctx.configRefresh)
  return ctx
}

/** `app → runtime` 的别名表：只给组合层 / 测试从 API 实例找回运行时，不参与层 1 的逻辑 */
const apiRuntimeAliases = new WeakMap<object, object>()

/** 建 API 实例（Fastify）+ 运行时上下文（两个入口的**第一步**，内容完全相同） */
export function createApiBootContext<Stores, Config, Clients, Services, Env>(server: Server<Stores, Config, Clients, Services, Env>, env: AppEnv<Env>): ApiBootContext<Stores, Config, Clients, Services, Env> {
  return buildApiBootContext(server, env, createFastify(env))
}

/**
 * 出文档用的上下文：**同一个 `ApiBootContext` 形状，但实例是最小 Fastify**（无 logger /
 * 无 requestId / 无 trustProxy，见 `createDocumentFastify`）。
 *
 * 形状不变是刻意的——`buildStores` / `runAssemble` 这些单步实现
 * 因此**不需要知道自己在哪个入口跑**，轻量只体现在「实例怎么造」和「跑哪几步」上。
 */
export function createDocumentApiBootContext<Stores, Config, Clients, Services, Env>(server: Server<Stores, Config, Clients, Services, Env>, env: AppEnv<Env>): ApiBootContext<Stores, Config, Clients, Services, Env> {
  return buildApiBootContext(server, env, createDocumentFastify())
}

function buildApiBootContext<Stores, Config, Clients, Services, Env>(server: Server<Stores, Config, Clients, Services, Env>, env: AppEnv<Env>, app: FastifyInstance): ApiBootContext<Stores, Config, Clients, Services, Env> {
  // 同一对象既是 runtime 键、也是 API 上下文：旁表在 `createRuntimeBootContext` 里按它登记，
  // 因此这里必须原地扩展，而不是 spread 出一个新对象。
  const runtime = createRuntimeBootContext(server, env, app.log)

  const ctx = Object.assign(runtime, {
    server,
    app,
    instance: app as unknown as AppInstance,
  }) as ApiBootContext<Stores, Config, Clients, Services, Env>

  apiRuntimeAliases.set(app, ctx)
  return ctx
}

/** 由 API 实例取配置刷新通道（组合层便利函数；层 1 用 `getConfigRefresh(runtime)`） */
export function getApiConfigRefresh(app: object): ConfigRefreshChannel {
  return getConfigRefresh(apiRuntimeAliases.get(app) ?? app)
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
 * 把各存储在 `defineStore(value, { classifyError })` 上声明的分类器合成单个分类器。
 *
 * 范式：**一个存储一个分类器，各管各的错误域**（认领不了就返回 `null` 交给下一个）。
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

export interface StoreBuildResult<Stores> {
  /** 剔除了「编译期静态关闭」（值为 `false`）的键，并完成单元解包 */
  stores: SlotView<Stores>
  /** 待执行的单元（按声明序；空数组 = 无生命周期） */
  units: UnitEntry[]
  /** 各存储声明的分类器合成结果（零个 = `undefined`） */
  classifyStoreError: ErrorClassifier | undefined
}

/**
 * `stores(ctx)`：**只构造、不建连**（仅运行期入口执行）。
 *
 * 只看两件事：调用工厂、拆解单元（视图 + 待执行的 `init` / `clean` / `dispose`）。**不执行**
 * `init` —— 那是入口显式写明的下一步，与整个 `steps.ts` 【步料不是流程】的定位一致。
 */
export async function buildStores<Stores, Config, Clients, Services, Env>(ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env>): Promise<StoreBuildResult<Stores>> {
  const built = (await ctx.server.stores(createStoresContext({ env: ctx.env, log: ctx.log }))) as Stores

  const { view, units, classifiers } = splitUnits(built as object)

  return {
    stores: view as SlotView<Stores>,
    units,
    classifyStoreError: combineClassifiers(classifiers),
  }
}

/**
 * core 装配：`identity` + `roles` → `schema`（+ 路由契约守卫）→ `requestContext` →
 * `cookie` → `response` → `openapi` → `requestId` 回吐。
 *
 * 仅运行期入口执行——它装的是「请求怎么被处理」，构建期没有请求。
 */
export async function registerCoreStep<Stores, Config, Clients, Services, Env>(ctx: ApiBootContext<Stores, Config, Clients, Services, Env>, classifyStoreError?: ErrorClassifier): Promise<void> {
  await registerCore(ctx.app, {
    identity: ctx.server.app,
    roles: ctx.server.roles,
    env: ctx.env,
    classifyStoreError,
    readConfig: createConfigReader(ctx.configAccess),
  })
}

/**
 * **文档 core** 装配：`identity` + `roles` → `schema`（+ 路由契约守卫）→ `openapi`。
 *
 * 只装「把 zod schema 转成 OpenAPI 文档」所需的四件事。`requestContext` / `cookie` /
 * `response` / `requestId` 不装：它们影响的是请求怎么被处理，而构建期一条请求都不会发。
 * 守卫仍必须在——文档就是权限目录（§10-26）。角色声明同样挂到 `app` 上，保证两个入口
 * 挂载的是同一份 `defineServer` 产物。
 */
export async function registerDocumentCoreStep<Stores, Config, Clients, Services, Env>(ctx: ApiBootContext<Stores, Config, Clients, Services, Env>): Promise<void> {
  await registerDocumentCore(ctx.app, { identity: ctx.server.app, roles: ctx.server.roles })
}

/** `config` 自动更新的默认间隔（毫秒）。用「分钟级节拍 + 原子替换」，不是缓存 TTL 语义。 */
export const DEFAULT_CONFIG_REFRESH_INTERVAL_MS = 60_000

/**
 * 当前生效的节拍（默认 `DEFAULT_CONFIG_REFRESH_INTERVAL_MS`）。
 *
 * **不是对外配置面**：`defineServer` 不提供 `configRefresh` 之类的开关，节拍由框架内部持有
 * （`app` 桶也不导出本模块）。这里留一个可调入口只服务于测试——否则验证一次自动重跑要真等 60s。
 * 传 `0` 即关闭自动节拍（只剩 `TestServer.reset()` 内部那一次重跑），测试「只手动刷新」的语义时用。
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
 * 工厂先跑一次拿到首份配置，之后由框架按内部节拍（默认 60s）**自动重跑**；测试复位时
 * 由 `TestServer.reset()` 内部再触发一次（业务侧没有手动刷新入口）。每次成功的重跑都原子替换 `ConfigAccess` 里的值，
 * 因此所有 `ctx.config` 消费点（稳定 Proxy 活视图）都读到最新一份。
 *
 * **失败语义 fail-open**：重跑抛错时保留上一份配置、只 `log.error`——配置源短暂不可用
 * （库在切换、网络抖动）不应该让整个进程退化成「没有配置」。启动期首次加载失败仍然**抛**：
 * 那时没有任何「上一份」可留，带着半份配置开门更糟。
 *
 * 定时器归 `ctx.background` 所有，关闭时（第一步 `flushBackground`）被清掉；并 `unref()`，
 * 单独跑脚本时不会因为它在跑而吊住事件循环。
 */
export async function buildConfig<Stores, Config, Clients, Services, Env>(ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env>, stores: SlotView<Stores>): Promise<void> {
  const loadConfigOnce = async (): Promise<void> => {
    const config = (await ctx.server.config(createConfigContext({ env: ctx.env, log: ctx.log, stores }))) as Awaited<Config>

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
  ctx.background.add(() => {
    clearInterval(timer)
  })
}

/** `clients(ctx)` / `services(ctx)` 的构造结果：对外视图 + 待执行单元 */
export interface SlotBuildResult<Value> {
  /** 剔除了「编译期静态关闭」（值为 `false`）的键，并完成单元解包 */
  view: SlotView<Value>
  /** 待执行的单元（按声明序；空数组 = 无生命周期） */
  units: UnitEntry[]
}

/**
 * `clients(ctx)`：**仅运行期**（需要 `config`，出 spec 路径不跑）。
 *
 * 外部客户端的地址 / 凭证来自业务配置，所以它必须排在 `config` 之后；
 * 又因为多个 service 要共享同一份实例（`services` 之间允许依赖，但不推荐把它当作共享通道），
 * 所以它必须排在 `services` 之前。
 *
 * **槽位可选**：应用省略 `clients` 时，这里按「空客户端包」处理（`Clients` 退化为空）。
 */
export async function buildClients<Stores, Config, Clients, Services, Env>(ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env>, stores: SlotView<Stores>): Promise<SlotBuildResult<Clients>> {
  if (ctx.server.clients === undefined) {
    return { view: {} as SlotView<Clients>, units: [] }
  }

  const built = (await ctx.server.clients(
    createClientsContext({ log: ctx.log, stores, configAccess: ctx.configAccess }),
  )) as Clients

  // `clients` 多是第三方对象：只认 `defineClient` 的品牌外壳，不猜裸对象的方法名
  const { view, units } = splitUnits(built as object)

  return { view: view as SlotView<Clients>, units }
}

/**
 * `services(ctx)`：**只构造**（`init` 由入口显式执行）。
 *
 * 与 `stores` / `clients` 不同，服务是自家对象，**裸对象上的 `init` / `clean` / `dispose`**
 * 也会被识别为生命周期（`detectBare`）。
 */
export async function buildServices<Stores, Config, Clients, Services, Env>(ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env>, stores: SlotView<Stores>, clients: SlotView<Clients>): Promise<SlotBuildResult<Services>> {
  const built = (await ctx.server.services(
    createServiceContext({ log: ctx.log, stores, configAccess: ctx.configAccess, clients }),
  )) as Services

  const { view, units } = splitUnits(built as object, { detectBare: true })

  return { view: view as SlotView<Services>, units }
}

/** `runAssemble` 的开关（只有出文档路径会关掉标准插件） */
export interface AssembleOptions {
  /**
   * 是否安装标准插件预设（默认**是**）。
   *
   * 出文档路径必须关掉：那里没有 `services` / `config`（读即抛的占位），预设一装上去就会
   * 在注册期读配置 / 判断 auth 形状。文档只由路由声明决定，插件的请求期行为与它无关。
   */
  readonly standardPlugins?: boolean
}

/**
 * `assemble(ctx)`：把已建好的运行期产物交给应用，**之后就是普通 Fastify 代码**。
 *
 * 插件注册、路由声明、`onReady` 基线登记都在这一步发生；框架不做二次包装。
 *
 * 标准插件（`cors` / `auth` / `requestLimit`）在这里、业务 `assemble` 之前安装：业务不需要
 * 为它们写任何 `register`，但仍可在 `assemble` 里放路由 / 自定义插件。core 只认识
 * 「一次预设安装」这个动作，不认识具体插件（见 `plugins/preset.ts`）。
 */
export async function runAssemble<Stores, Config, Clients, Services, Env>(ctx: ApiBootContext<Stores, Config, Clients, Services, Env>, services: SlotView<Services>, clients: SlotView<Clients>, options: AssembleOptions = {}): Promise<void> {
  const serverContext = createServerContext({
    app: ctx.instance,
    log: ctx.log,
    services,
    clients,
    configAccess: ctx.configAccess,
    registerReadyTask: task => ctx.readyTasks.push(task),
  })

  // 标准插件以普通 Fastify 插件的形式注册，拿不到 `assemble` 的闭包 → 把 ctx 挂到根实例上
  attachServerContext(ctx.instance, serverContext)

  if (options.standardPlugins !== false) {
    await installStandardPlugins(ctx.instance, serverContext, ctx)
  }

  await ctx.server.assemble(serverContext)
}

/**
 * 执行 `assemble` 登记的启动期基线任务（`ctx.onReady`），**按登记序、逐个 await**。
 *
 * 必须在 `app.ready()` 之后调用：任务可能要读 `app.swagger()`（权限目录的来源），
 * 而 swagger 自身也挂在 `onReady` 上。生产入口只跑一次；`TestServer.reset()` 会重放。
 *
 * 失败**冒泡**：基线没建起来就继续，等于后面所有请求都在半成品世界里判定。
 */
export async function runReadyTasks<Stores, Config, Clients, Services, Env>(ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env>): Promise<void> {
  for (const task of ctx.readyTasks) {
    await task()
  }
}

/** 框架内置系统路由（`/` / `/health` / `/system/health` / `/system/openapi` / `/system/info`） */
export function registerSystemRoutesStep<Stores, Config, Clients, Services, Env>(ctx: ApiBootContext<Stores, Config, Clients, Services, Env>, services: SlotView<Services>): void {
  registerSystemRoutes(ctx.instance, {
    identity: ctx.server.app,
    services: services as Record<string, unknown>,
    readConfig: createConfigReader(ctx.configAccess),
  })
}

/**
 * 出文档路径传给 `assemble` 的 `services` / `clients` 占位。
 *
 * 文档只由路由声明决定，因此出 spec 既不构造、也不 `init` 业务单元；`config` 同样未产出
 * （`ConfigAccess.read()` 自己会抛）。
 *
 * ## 允许「取出来递给别人」，禁止「真的用它」
 *
 * 根视图的顶层读（`ctx.services.user`）是**允许**的：它返回一个**用法即抛**的代理。
 * 于是这两种写法在出 spec 时都正常：
 *
 * ```ts
 * const client = createInProcessAuthClient(ctx)      // 只是把 service 对象闭包起来
 * ctx.app.get('/user/:id', (req) => ctx.services.user.get(req.params.id))   // handler 请求期才读
 * ```
 *
 * 而 `ctx.services.user.get(…)`、`createUserRouter(ctx.services.user)`（工厂内部会读方法）
 * 这类**注册期真的用了**的写法会抛 `CONFIG_UNAVAILABLE`——不是安静地生成一份缺路由的 spec。
 *
 * 文档路径不会发出任何请求，因此这些代理永远不会在「合法时机」被读到。
 */
function unavailableView(label: string): Record<string, unknown> {
  const fail = (path: string): never => {
    throw new SystemError(
      'CONFIG_UNAVAILABLE',
      undefined,
      `generateOpenApi 路径不构造 \`${label}\`：装配期不得使用 ${path}（只允许捕获进 handler、请求期使用）`,
    )
  }

  const trap = (path: string): Record<string, unknown> =>
    new Proxy({} as Record<string, unknown>, {
      get: (_target, key) => fail(`${path}${String(key)}`),
      has: (_target, key) => fail(`${path}${String(key)}`),
      ownKeys: () => [],
    })

  return new Proxy({} as Record<string, unknown>, {
    get: (_target, key) => (typeof key === 'symbol' ? undefined : trap(`ctx.${label}.${String(key)}.`)),
    has: () => false,
    ownKeys: () => [],
  })
}

/** 系统路由（出文档路径：不构造 `services`） */
export function registerDocumentSystemRoutesStep<Stores, Config, Clients, Services, Env>(ctx: ApiBootContext<Stores, Config, Clients, Services, Env>): void {
  registerSystemRoutesStep(ctx, unavailableView('services') as unknown as SlotView<Services>)
}

/**
 * 业务装配（出文档路径）：这是文档内容的**唯一**业务来源。
 *
 * `services` / `clients` 换成读即抛的占位；`config` 未产出时 `ctx.config` 本身读即抛。
 */
export async function runDocumentAssemble<Stores, Config, Clients, Services, Env>(ctx: ApiBootContext<Stores, Config, Clients, Services, Env>): Promise<void> {
  await runAssemble(
    ctx,
    unavailableView('services') as unknown as SlotView<Services>,
    unavailableView('clients') as unknown as SlotView<Clients>,
    // 出文档路径没有 services / config：预设装上去会读占位（读即抛），且请求期行为与文档无关
    { standardPlugins: false },
  )
}

/** 一次装配拆出的三阶段单元（关闭顺序：services → clients → stores，各阶段逆序） */
export interface ShutdownUnits {
  stores?: readonly UnitEntry[]
  clients?: readonly UnitEntry[]
  services?: readonly UnitEntry[]
}

/**
 * 关闭流程（四步，顺序写在 `shutdown.ts` 里，不可覆盖）。
 *
 * 由 `onClose` 钩子触发；spec 入口在 `finally` 里 `close()` 同样会走它——
 * 「构造了什么就释放什么」，构建脚本不再留下未释放的存储。
 */
export function buildShutdownFlow<Stores, Config, Clients, Services, Env>(ctx: RuntimeBootContext<Stores, Config, Clients, Services, Env>, units: ShutdownUnits = {}): () => Promise<void> {
  return async (): Promise<void> => {
    const base = { service: ctx.service, log: ctx.log }
    await runShutdown(
      {
        flushBackground: () => ctx.background.dispose(),
        disposeServices: () => disposeUnits({ ...base, stage: SERVICES_STAGE, units: units.services }),
        disposeClients: () => disposeUnits({ ...base, stage: CLIENTS_STAGE, units: units.clients }),
        disposeStores: () => disposeUnits({ ...base, stage: STORES_STAGE, units: units.stores }),
      },
      ctx.log,
    )
  }
}

/** 把关闭流程挂到 `onClose`（谁 `close()` 谁负责释放） */
export function installShutdownHook<Stores, Config, Clients, Services, Env>(ctx: ApiBootContext<Stores, Config, Clients, Services, Env>, units: ShutdownUnits = {}): void {
  const flow = buildShutdownFlow(ctx, units)
  ctx.app.addHook('onClose', () => flow())
}
