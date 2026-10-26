import type { Disposer } from '@taicode/common-base'
import type { FastifyInstance, FastifyPluginAsync } from 'fastify'

import type { ModuleAssembly } from './module.js'
import type { ShutdownStepName } from './shutdown.js'
import type { StepName } from './steps.js'

/** 原生 Fastify 实例，原样返回（不包 `fastify-plugin`、不返回包装对象） */
export type ServerInstance = FastifyInstance

export type ServerMode = 'production' | 'test' | 'openapi-build'

/** 错误工厂：由各服务 `errors.ts` 的 `define()` 产出（`class extends Error`） */
export type ErrorFactory = new (...args: never[]) => Error

export interface ErrorFactories {
  UserError: ErrorFactory
  SystemError: ErrorFactory
}

/** 运行时配置快照（对应各仓导出的 `config` 常量） */
export interface RuntimeConfig {
  debug: boolean
  port: number
}

/**
 * 配置模块端口（design §4.2）。`loadConfig` 必填；依赖数据层的服务才需要 `loadPostgresConfig`。
 *
 * 骨架不替调用方加载 env —— 请先自行调用 `loadEnvFiles()`（详见 `./env.js`）。
 */
export interface ConfigModule {
  loadConfig: () => RuntimeConfig
  loadPostgresConfig?: () => unknown | Promise<unknown>
  resolveRedisUrl?: () => string | undefined
  resolveCachePrefix?: () => string | undefined
}

/** 骨架只按 `(obj, msg)` 形态打日志；`app.log` 与 `@taicode/common-base` 的 `Logger` 都满足 */
export interface LoggerLike {
  debug: (obj: unknown, msg?: string) => void
  info: (obj: unknown, msg?: string) => void
  warn: (obj: unknown, msg?: string) => void
  error: (obj: unknown, msg?: string) => void
}

/**
 * 骨架**不操作** Redis 命令，只持有并在关闭时透传 dispose；
 * 因此保持开放类型，各仓注入自己的客户端（如 node-redis）不受约束。
 */
export type RedisLike = unknown

export interface RedisHandle {
  client: RedisLike
  dispose: () => Promise<void>
}

export type DisposeFunction = () => unknown
export type UnsubscribeFunction = () => unknown

export interface GlobalConfigOptions {
  redisUrl?: string
  channelPrefix?: string
}

/** 贯穿步骤 5/6/8 的依赖上下文 */
export interface DbContext<Db = unknown> {
  db: Db
  redis?: RedisLike
  globalConfig: unknown
}

export interface ServicesContext<S = unknown> {
  services: S
}

export interface InitContext<Db = unknown, S = unknown> extends DbContext<Db> {
  services: S
}

export interface WorkersContext<Db = unknown, S = unknown> extends DbContext<Db> {
  services: S
  disposer: Disposer
}

export interface ReadyContext<S = unknown> {
  app: FastifyInstance
  services: S
}

export interface ServerOptions {
  port: number
  host?: string
}

export type ResolveMessage = (type: string, context: unknown, explicit?: string) => string | undefined
export type MapStatus = (type: string) => number | null

/** 骨架内部持有的运行时句柄（配置 / 关闭流程用） */
export interface RuntimeState {
  app?: FastifyInstance
  db?: unknown
  redis?: RedisHandle
  globalConfig?: unknown
  services?: unknown
  disposer: Disposer
  unsubscribe?: UnsubscribeFunction
  disposeConfig?: DisposeFunction
}

/** 每个步骤执行时拿到的上下文（`log` 在 `createFastify` 之后默认降级/升级为 `app.log`） */
export interface StepContext {
  options: DefineServerOptions
  state: RuntimeState
  log: LoggerLike
}

export type StepRunner = (ctx: StepContext) => unknown | Promise<unknown>
export type StepImplementations = Record<StepName, StepRunner>
export type ShutdownRunner = (ctx: StepContext) => unknown | Promise<unknown>
export type ShutdownImplementations = Record<ShutdownStepName, ShutdownRunner>

/** 模块可贡献的生命周期 hook（design §4.2） */
export interface ServerHooks {
  beforeShutdown?: () => unknown | Promise<unknown>
  shutdown?: (signal: string) => unknown | Promise<unknown>
  disposeServices?: (ctx: ServicesContext) => unknown | Promise<unknown>
  disposeClients?: () => unknown | Promise<unknown>
}

/**
 * `defineServer()` 入参（design §3.4）。
 *
 * `Db` 由 `modules.database`（`database` 模块的 `createClient` 返回类型）**推断**（决策 10-2），
 * 因此调用方**不需要**在 `createServices` 里写 `as PrismaClient` 强转。
 */
export interface DefineServerOptions<Db = unknown, S = unknown> {
  // ── 身份 / 品牌（有意差异，必填）─────────────────────────
  serviceName: string
  title: string
  description: string
  version?: string

  // ── 模式 ────────────────────────────────────────────────
  mode?: ServerMode

  // ── 运行时 ──────────────────────────────────────────────
  serverOptions?: ServerOptions
  serverUrl?: string | (() => string | null)
  openapiVersion?: string
  docPath?: string
  log?: LoggerLike
  signal?: boolean

  // ── 错误契约（P3 由 response 模块消费；P1 只透传）────────
  errors: ErrorFactories
  messages?: Record<string, string>
  resolveMessage?: ResolveMessage
  mapStatus?: MapStatus

  // ── 模块装配（见 design §3.1–§3.3）───────────────────────
  modules?: ModuleAssembly<Db>

  // ── 生命周期 hook ───────────────────────────────────────
  config: ConfigModule
  setupCompilers?: (app: FastifyInstance) => void
  createRedis?: (config: ConfigModule) => RedisHandle | undefined
  initGlobalConfig?: (db: Db, opts: GlobalConfigOptions) => void | DisposeFunction
  onGlobalConfigChange?: (globalConfig: unknown) => void
  initClients?: (ctx: DbContext<Db>) => Promise<void | UnsubscribeFunction>
  extraPlugins?: FastifyPluginAsync[]
  createServices: (ctx: DbContext<Db>) => S
  initServices?: (ctx: ServicesContext<S>) => Promise<void>
  backgroundWorkers?: (ctx: WorkersContext<Db, S>) => Promise<void>
  registerRouters: (app: FastifyInstance, ctx: ServicesContext<S>) => Promise<void> | void
  afterInit?: (ctx: InitContext<Db, S>) => Promise<DisposeFunction | void>
  afterReady?: (ctx: ReadyContext<S>) => Promise<void>
  beforeShutdown?: () => Promise<void> | void
  disposeServices?: (ctx: ServicesContext<S>) => Promise<void> | void
  disposeClients?: () => Promise<void> | void
  /** 覆盖默认关闭流程（design §3.4 / §5） */
  shutdown?: (signal: string) => Promise<void> | void
}
