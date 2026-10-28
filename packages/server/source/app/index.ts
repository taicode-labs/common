// 提供 `request.user` / `request.token` / `request.ctx` 与 `routeOptions.config.accessControls`
// 的统一类型增强（设计 §8「类型增强」红线）。
import './type-augment.js'

// ── 三入口 API（设计 §3.2）──────────────────────────────────────
export { defineServer, isServer, SERVER_BRAND, startServer, generateOpenApi } from './entries.js'

// ── 配置层（设计 §3.1 ①）────────────────────────────────────────
export { loadEnvFiles, loadRuntimeEnvFiles, resolveConfigEnv, ENV_FILE_LAYERS, TEST_ENV_FILE_LAYER, DEFAULT_LOG_LEVEL } from './env.js'
export type { ConfigEnv } from './env.js'

// ── 错误类型（设计 §5.1 / D7）───────────────────────────────────
export { UserError, SystemError } from './errors.js'

// ── 数据层默认实现（设计 §3.2 / 调研 D）─────────────────────────
export { createPrismaDatabaseModule, loadPostgresConfigFromConnectionString, DATABASE_ERROR_STATUS, DEFAULT_DATABASE_SCHEMA } from './database.js'

// ── 引导期 helper（setup 统一引导块里按需调用）─────────────────
export { createRedis, createCache, DEFAULT_REDIS_CACHE_TTL_SECONDS } from './redis.js'

// ── 标准中间件单元（设计 §5.2）──────────────────────────────────
export { createCorsMiddleware, createContextMiddleware, createAuthMiddleware, createRateLimitMiddleware, defaultMiddlewares, defaultAuthSkip } from './middleware/index.js'

// ── 公共路由 / header 常量（设计 §5.1）──────────────────────────
export { REQUEST_ID_HEADER } from './core/request-id.js'
export { DOC_ROUTE_PREFIX, DOC_SPEC_ROUTE } from './core/openapi.js'

// ── 类型（设计 §3.2 / §4 / §6）──────────────────────────────────
export type {
  ServerConfig,
  Server,
  StartServerOptions,
  OpenApiDocument,
  NamedUnit,
  LifecycleUnit,
  MiddlewareUnit,
  MiddlewareInput,
  NextFunction,
  RequestView,
  ReplyView,
  SetupContext,
  Live,
  ConfigContext,
  BaseContext,
  ServiceContext,
  MiddlewareContext,
  ServicesContext,
  ShutdownContext,
  DatabaseModule,
  DatabaseClientParams,
  LoggerLike,
  RedisHandle,
  DisposerFunction,
} from './types.js'
export type { RedisSetupParams } from './redis.js'
export type { PrismaDatabaseModuleParams, PostgresConfig, PrismaNamespace, PrismaOperationKey, PrismaOperationLabels } from './database.js'
export type { CorsMiddlewareOptions, ContextMiddlewareOptions, AuthMiddlewareOptions, AuthSkip, AuthVerifyInput, AuthVerifyMetadata, AuthVerifyResult, AccountIntegrationConfig, RateLimitMiddlewareOptions } from './middleware/index.js'
export type { AccessControl, RateLimitRule } from './type-augment.js'
