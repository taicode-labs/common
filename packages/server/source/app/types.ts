import type { Disposer } from '@taicode/common-base'
import type { FastifyInstance } from 'fastify'

import type { RedisCache } from '../redis-cache/index.js'
import type { ConfigEnv } from './env.js'
import type { SystemError } from './errors.js'

/**
 * 统一 `ctx`（设计 §6）。
 *
 * `defineServer` 的三个入口共享同一套分阶段视图：`ConfigContext`（配置尚未就绪）→
 * `BaseContext` / `ClientsContext` / `ServiceContext`（services 构造期）/ `MiddlewareContext`
 * （去掉 `app`）→ `ServicesContext` / `WorkerContext` / `RouterContext` / `ReadyContext` →
 * `ShutdownContext`。全部 hook 都是 `(ctx) => ...`（D2）。
 *
 * 命名全拼（D5）：`database`（非 `db`）、类型参数 `Database` / `Services` / `Config`。
 */

// ────────────────────────────────────────────────────────────
// 基础工具类型
// ────────────────────────────────────────────────────────────

/** 骨架只按 `(obj, msg)` 形态打日志；`app.log` 与 `@taicode/common-base` 的 `Logger` 都满足 */
export interface LoggerLike {
  debug: (obj: unknown, msg?: string) => void
  info: (obj: unknown, msg?: string) => void
  warn: (obj: unknown, msg?: string) => void
  error: (obj: unknown, msg?: string) => void
}

/**
 * Redis 句柄（惰性包装，设计 §3.2 规则 A）。
 *
 * 框架**不操作** Redis 命令，只持有并在关闭时透传 dispose；构造时不建连、不 ping。
 * 因此保持开放类型，各仓注入自己的客户端实现不受约束。
 */
export interface RedisHandle {
  client: unknown
  dispose: () => void | Promise<void>
}

/** 一次性的清理函数（如 `clients` 钩子返回值） */
export type DisposerFunction = () => void | Promise<void>

/**
 * 带可选名字的单元基类（设计 §4.1 / D8）。
 *
 * `name` 为**可选**：用于**依赖校验 / 错误定位 / 日志跟踪**（§4.1 / §7.1），不改变任何注册 / 启动顺序。
 * 缺省时框架用**确定性退路**：`services` 用对象键、`middlewares` 用 `<service>:middleware[index]`。
 */
export interface NamedUnit {
  /** 可选：依赖校验 / 错误定位 / 日志跟踪；缺省时按集合类型走退路名字 */
  name?: string
}

/**
 * 统一生命周期单元（设计 §4.1）——**`services` 语义**。
 *
 * `dependsOn` **仅对 `services` 生效**（同一集合内其它单元的有效名字）；中间件单元
 * `MiddlewareUnit` **类型层面不暴露 `dependsOn`**，在中间件上写会装配期 fail-fast（§4.2）。
 */
export interface LifecycleUnit extends NamedUnit {
  /** 可选（仅 services 生效）：同一集合内其它单元的有效名字 */
  dependsOn?: string[]
  /** 启动：框架按顺序逐个 await */
  init?(): void | Promise<void>
  /** 关闭：框架按逆序逐个 await */
  dispose?(): void | Promise<void>
}

// ────────────────────────────────────────────────────────────
// 分阶段 ctx 视图（设计 §6）
// ────────────────────────────────────────────────────────────

/**
 * `loadConfig(ctx)` 的入参视图（设计 §3.1 ② / §6 / D9）。
 *
 * 只含**配置尚未就绪时确实存在的字段**：`log` / `env` / `service` / `database` / `redis?` /
 * `cache` / `disposer`。**不含** `config`（正在加载）、`services`（尚未构造）、`app` —— 故
 * `loadConfig` 不能依赖它们（D9）。
 */
export interface ConfigContext<Database> {
  log: LoggerLike
  /** 框架在配置前固定加载的 env（`ENV` / `API_PORT` / `LOG_LEVEL`） */
  env: ConfigEnv
  /** 权限注册键 / cache 前缀 / 失效通道前缀 / 日志标签 */
  service: string
  /** 框架在配置前从 env 引导构造 */
  database: Database
  /** 惰性包装（规则 A） */
  redis?: RedisHandle
  cache: RedisCache
  disposer: Disposer
}

/** 配置已就绪后的基础视图 */
export interface BaseContext<Database, Config> {
  app: FastifyInstance
  log: LoggerLike
  /** 权限注册键 / cache 前缀 / 失效通道前缀 / 日志标签（非 env 派生） */
  service: string
  /**
   * 读取**最新**配置中的某个键（设计 §6 / §10-10）。
   *
   * **每次调用都读最新快照**（框架周期刷新 / Redis 失效后立即可见）——即刷新发生后，任何消费点
   * 下一次 `readConfig(key)` 立即拿到新值；**不得缓存返回值**（把结果存进局部变量 / 服务字段会拿到陈值）。
   *
   * 配置尚未就绪时（`generateOpenApi` 路径不调 `loadConfig`）抛 `SystemError('CONFIG_UNAVAILABLE')`；
   * 故任何单元**不得在构造期读配置**（规则 B），需在请求期 / `init()` 之后按需现读。
   */
  readConfig<Key extends keyof Config>(key: Key): Config[Key]
  database: Database
  /** 惰性包装（规则 A） */
  redis?: RedisHandle
  cache: RedisCache
  disposer: Disposer
  /** 订阅刷新（用于派生状态重建 / 客户端重建等**副作用**）；读值一律走 `readConfig` */
  onConfigChange(listener: (next: Config) => void): () => void
}

/** `clients` 阶段视图：services 尚未构造 */
export type ClientsContext<Database, Config> = BaseContext<Database, Config>

/** `services` 与 `middlewares` 共用**同一个** ctx 类型（设计 §6） */
export type ServiceContext<Database, Config> = BaseContext<Database, Config> & {
  /** 取 `ServerConfig.version`（openapi 用） */
  version: string
  /** 阶段相关：services 构造期未就绪；middlewares 构造期 = 已建 services */
  services: unknown
}

/** 中间件侧投影：与 services 共用同一 ctx 实例，仅去掉 `app`（设计 §4.2 / D6） */
export type MiddlewareContext<Database, Config> = Omit<ServiceContext<Database, Config>, 'app'>

/** `workers` / `routers` / `onReady` 的强类型 services 视图 */
export type ServicesContext<Database, Services, Config> = BaseContext<Database, Config> & {
  services: Services
}
export type WorkerContext<Database, Services, Config> = ServicesContext<Database, Services, Config>
export type RouterContext<Database, Services, Config> = ServicesContext<Database, Services, Config>
export type ReadyContext<Database, Services, Config> = ServicesContext<Database, Services, Config>

/** 关闭阶段视图（设计 §7.3） */
export type ShutdownContext = BaseContext<unknown, unknown> & { services: unknown }

// ────────────────────────────────────────────────────────────
// 标准中间件单元（设计 §4.2）
// ────────────────────────────────────────────────────────────

export type NextFunction = () => Promise<void>

/** 标准请求视图：框架提供的只读投影 */
export interface RequestView {
  readonly method: string
  readonly url: string
  readonly headers: Readonly<Record<string, string | string[] | undefined>>
  readonly requestId: string
  /** 认证后由 auth 单元填充 */
  user?: unknown
  token?: unknown
}

/** 标准响应视图 */
export interface ReplyView {
  header(name: string, value: string): void
  status(code: number): ReplyView
  /** 结束响应 */
  send(body?: unknown): void
}

/**
 * 中间件单元（设计 §4.2）：与 services 的值同构，是**标准接口**（不含任何框架内部类型），
 * 由框架内部适配为框架钩子。
 *
 * **一等公民地拥有 `name`**（用于日志跟踪 / 报错定位），但**类型层面不暴露 `dependsOn`** ——
 * 中间件的依赖关系就是数组顺序（依赖图只对 `services` 建）；甩 JS / `as any` 绕过类型在中间件上
 * 写 `dependsOn` 仍会被装配期守卫 fail-fast（§4.1 / §5.3）。
 */
export interface MiddlewareUnit<Database = unknown, Config = unknown> extends NamedUnit {
  handle(input: MiddlewareInput<Database, Config>, next: NextFunction): void | Promise<void>
  /** 启动：框架按数组序逐个 await */
  init?(): void | Promise<void>
  /** 关闭：框架按数组逆序逐个 await */
  dispose?(): void | Promise<void>
}

export interface MiddlewareInput<Database, Config> {
  request: RequestView
  reply: ReplyView
  ctx: MiddlewareContext<Database, Config>
}

// ────────────────────────────────────────────────────────────
// 数据层端口（设计 §3.2）
// ────────────────────────────────────────────────────────────

/** 步骤 `database.createClient` 的入参（连接串由框架在配置前从 env 引导） */
export interface DatabaseClientParams {
  log: LoggerLike
  env: ConfigEnv
}

/** 各仓生成的 Prisma 命名空间里、错误分类用到的 5 个错误类构造器（跨包 instanceof 不可靠） */
export interface DatabaseErrorClass {
  new (...args: never[]): unknown
}

/**
 * 数据层端口（设计 §3.2）：任何实现只要满足它即可整体替换。
 *
 * `createClient` **构造但不建连**（规则 A：`generateOpenApi` 也调用它）；连接串（`DATABASE_URL`）
 * 由实现内部从 env 读取（框架在配置前引导，D9）。
 */
export interface DatabaseModule<Database> {
  createClient(params: DatabaseClientParams): Database | Promise<Database>
  /** 错误分类：命中 → `SystemError`；未命中 → `null`（落回 `UNKNOWN_ERROR` 兜底） */
  classifyError(error: unknown): SystemError | null
  /** 关闭步 `disposeDatabase`：释放连接 */
  dispose?(database: Database): void | Promise<void>
}

// ────────────────────────────────────────────────────────────
// 三入口 API（设计 §3.2）
// ────────────────────────────────────────────────────────────

/** `defineServer()` 入参（设计 §3.2 完整签名） */
export interface ServerConfig<Database, Services, Config> {
  // ── 身份（没有 mode）────────────────────────────────────────
  /** 权限注册键 / cache 前缀 / 失效通道前缀 / 日志标签；**非 env 派生** */
  service: string
  title: string
  description: string
  /** 必填：应用版本号，用于 openapi `info.version` 与权限操作自注册；建议由各服务从自身 package.json 读入；不得从 env / DB 推导 */
  version: string

  // ── 配置（唯一需要提供的配置方法）──────────────────────────
  loadConfig: (ctx: ConfigContext<Database>) => Config | Promise<Config>

  // ── 数据层（必填，或 false）─────────────────────────────────
  database: DatabaseModule<Database> | false

  // ── 错误文案表（码 → 文案；不影响信封与状态码）─────────────
  messages?: Record<string, string>

  // ── 装配：标准中间件单元（有序数组；省略 = 默认预设）────────
  middlewares?: (ctx: ServiceContext<Database, Config>) => MiddlewareUnit<Database, Config>[]

  // ── 外链客户端（执行在 initConfig 之后、createServices 之前）─
  clients?: (
    ctx: ClientsContext<Database, Config>,
  ) => void | DisposerFunction | Promise<void | DisposerFunction>

  // ── 业务（services 与 routers 必填，其余可选）───────────────
  services: (ctx: ServiceContext<Database, Config>) => Services
  workers?: (ctx: WorkerContext<Database, Services, Config>) => void | Promise<void>
  routers: (ctx: RouterContext<Database, Services, Config>) => void | Promise<void>
  onReady?: (ctx: ReadyContext<Database, Services, Config>) => void | Promise<void>

  // ── listen 覆盖（极少用）────────────────────────────────────
  /** 默认 '0.0.0.0' */
  host?: string
  /** 默认 env.API_PORT */
  port?: number
}

/** 纯定义产物：同一份定义可同时喂给「启动」与「出 spec」 */
export type Server<Database, Services, Config> = ServerConfig<Database, Services, Config> & {
  readonly __brand: 'taicode.server'
}

/** `startServer()` 的逃生选项（设计 §3.2） */
export interface StartServerOptions {
  /** 是否 listen + 装信号；默认 `NODE_ENV !== 'test'` */
  listen?: boolean
  /** 是否启动 workers；默认 `NODE_ENV !== 'test'` */
  runWorkers?: boolean
  /** 整体覆盖关闭流程（设计 §7.3） */
  shutdown?: (ctx: ShutdownContext) => Promise<void>
}

/** `generateOpenApi()` 的返回（OpenAPI 文档对象） */
export type OpenApiDocument = Record<string, unknown>
