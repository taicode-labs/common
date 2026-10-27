// 提供 `request.user` / `request.token` / `request.ctx` 与 `routeOptions.config.accessControls`
// 的统一类型增强（设计 §8「类型增强」红线）。
import './type-augment.js'

// ── 三入口 API（设计 §3.2）──────────────────────────────────────
export { defineServer, isServer, SERVER_BRAND } from './define-server.js'
export { startServer } from './start-server.js'
export { generateOpenApi } from './generate-openapi.js'

// ── 配置层（设计 §3.1 ①）────────────────────────────────────────
export {
  loadEnvFiles,
  loadRuntimeEnvFiles,
  resolveConfigEnv,
  ENV_FILE_LAYERS,
  TEST_ENV_FILE_LAYER,
  DEFAULT_LOG_LEVEL,
} from './env.js'
export type { ConfigEnv } from './env.js'

// ── 错误类型（设计 §5.1 / D7）───────────────────────────────────
export {
  UserError,
  SystemError,
  LifecycleDependencyError,
  LIFECYCLE_DEPENDENCY_INVALID,
} from './errors.js'

// ── 数据层默认实现（设计 §3.2 / 调研 D）─────────────────────────
export {
  createPrismaDatabaseModule,
  loadPostgresConfigFromConnectionString,
  DATABASE_ERROR_STATUS,
  DEFAULT_DATABASE_SCHEMA,
} from './database.js'

// ── 标准中间件单元（设计 §5.2）──────────────────────────────────
export {
  createCorsMiddleware,
  createContextMiddleware,
  createAuthMiddleware,
  createRateLimitMiddleware,
  defaultMiddlewares,
  defaultAuthSkip,
} from './middleware/index.js'

// ── 装配期依赖校验（设计 §4.1 / §5.3；框架内置，公开以便测试与诊断）──
export {
  validateLifecycleDependencies,
  serviceUnitName,
  middlewareUnitName,
  SERVICES_STAGE,
  MIDDLEWARES_STAGE,
  LIFECYCLE_PHASE_INIT,
  LIFECYCLE_PHASE_DISPOSE,
} from './lifecycle.js'

// ── 内部步序常量（用于测试断言与诊断）───────────────────────────
export {
  BOOT_PHASE_START,
  BOOT_PHASE_OPENAPI,
  CONFIG_LOAD_RETRY_COUNT,
  CONFIG_LOAD_RETRY_DELAY_MS,
  CONFIG_REFRESH_INTERVAL_MS,
  DEFAULT_HOST,
} from './boot.js'
export { SHUTDOWN_ORDER } from './shutdown.js'
export { REQUEST_ID_HEADER, REQUEST_ID_LOG_LABEL } from './core/request-id.js'
export { DOC_ROUTE_PREFIX, DOC_SPEC_ROUTE } from './core/openapi.js'

// ── 类型（设计 §3.2 / §4 / §6）──────────────────────────────────
export type {
  // 三入口
  ServerConfig,
  Server,
  StartServerOptions,
  OpenApiDocument,
  // 生命周期单元
  NamedUnit,
  LifecycleUnit,
  // 标准中间件契约
  MiddlewareUnit,
  MiddlewareInput,
  NextFunction,
  RequestView,
  ReplyView,
  // ctx
  ConfigContext,
  BaseContext,
  ClientsContext,
  ServiceContext,
  MiddlewareContext,
  ServicesContext,
  WorkerContext,
  RouterContext,
  ReadyContext,
  ShutdownContext,
  // 数据层
  DatabaseModule,
  DatabaseClientParams,
  LoggerLike,
  RedisHandle,
  DisposerFunction,
} from './types.js'
export type { LifecycleValidation, ValidateLifecycleParams } from './lifecycle.js'
export type { LifecyclePhase, LifecycleLogContext, LifecycleUnitLogFields } from './lifecycle.js'
export type { ShutdownStepName, ShutdownHandles } from './shutdown.js'
export type {
  PrismaDatabaseModuleParams,
  PostgresConfig,
  PrismaNamespace,
  PrismaOperationKey,
  PrismaOperationLabels,
} from './database.js'
export type {
  CorsMiddlewareOptions,
  ContextMiddlewareOptions,
  AuthMiddlewareOptions,
  AuthSkip,
  AuthVerifyInput,
  AuthVerifyResult,
  AccountIntegrationConfig,
  RateLimitMiddlewareOptions,
} from './middleware/index.js'
export type { AccessControl, RateLimitRule } from './type-augment.js'
