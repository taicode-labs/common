// 提供 `request.user` / `request.token` / `request.ctx` 与 `routeOptions.config.accessControls`
// 的统一类型增强。
import './helpers/type-augment.js'

// ── 入口 API（N1 §1 / N2 §2.8 / §2.10 / §2.11）───────────────────
export { defineServer, isServer, SERVER_BRAND, startServer, generateOpenApi } from './entries.js'

// ── 配置层（env 固定加载）────────────────────────────────────────
export { loadEnvFiles, loadRuntimeEnvFiles, resolveConfigEnv, ENV_FILE_LAYERS, TEST_ENV_FILE_LAYER, DEFAULT_LOG_LEVEL } from './env.js'
export type { ConfigEnv } from './env.js'

// ── 错误类型（N2 §2.12）──────────────────────────────────────────
export { UserError, SystemError } from './errors.js'

// ── 引导期 helper（`resources(ctx)` 里按需调用）─────────────────
export { createRedis, createCache, DEFAULT_REDIS_CACHE_TTL_SECONDS } from './helpers/redis.js'

// ── 标准中间件单元 ───────────────────────────────────────────────
export { createCorsMiddleware, createContextMiddleware, createAuthMiddleware, createRateLimitMiddleware, defaultMiddlewares, defaultAuthSkip } from './middleware/index.js'

// ── 公共路由 / header 常量 ───────────────────────────────────────
export { REQUEST_ID_HEADER } from './core/request-id.js'
export { DOC_ROUTE_PREFIX, DOC_SPEC_ROUTE } from './core/openapi.js'

// ── 权限操作目录（框架内置；各仓用它替代自写实现）───────────────
export { extractPermissionOperations } from './core/permission-operations.js'

// ── 类型（N1 / N2）───────────────────────────────────────────────
export type {
  // 身份 / 实例
  AppIdentity,
  AppInstance,
  LoggerLike,
  MaybePromise,
  RedisHandle,
  // 工具类型
  Live,
  ResourcesView,
  AssertNoDependencies,
  ServicesShape,
  // 分阶段 ctx
  ErrorClassifier,
  ResourcesContext,
  ResourcesFactory,
  ConfigContext,
  ConfigFactory,
  ServiceUnit,
  ServiceContext,
  ServicesFactory,
  MiddlewareUnit,
  MiddlewareContext,
  MiddlewaresFactory,
  RouterContext,
  RoutersFactory,
  // 顶层
  ServerConfig,
  Server,
  StartServerOptions,
  ShutdownContext,
  OpenApiDocument,
} from './types.js'
export type { CacheSetupParams } from './helpers/redis.js'
export type { PermissionOperation } from './core/permission-operations.js'
export type { CorsMiddlewareOptions, ContextMiddlewareOptions, AuthMiddlewareOptions, AuthSkip, AuthVerifyInput, AuthVerifyMetadata, AuthVerifyResult, AccountIntegrationConfig, RateLimitMiddlewareOptions } from './middleware/index.js'
export type { AccessControl, RateLimitRule } from './helpers/type-augment.js'
