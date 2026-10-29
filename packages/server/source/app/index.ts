// 提供 `request.user` / `request.token` / `request.ctx` 与 `routeOptions.config.accessControls`
// 的统一类型增强。
import './helpers/type-augment.js'

// ── 入口 API（N1 §1 / N2 §2.8 / §2.10 / §2.11）───────────────────
export { defineServer, startServer, generateOpenApi } from './entries.js'

// ── 配置层（env 固定加载）────────────────────────────────────────
export { loadEnvFiles, ENV_FILE_LAYERS } from './env.js'

// ── 错误类型（N2 §2.12）──────────────────────────────────────────
export { UserError, SystemError } from './errors.js'

// ── 标准中间件单元 ───────────────────────────────────────────────
export { createCorsMiddleware, createAuthMiddleware } from './middleware/index.js'

// ── 公共路由常量 ─────────────────────────────────────────────────
export { DOC_ROUTE_PREFIX } from './core/openapi.js'

// ── 类型（N1 / N2）───────────────────────────────────────────────
export type {
  LoggerLike,
  ResourcesContext,
  ConfigContext,
  ServiceContext,
  MiddlewareUnit,
  MiddlewareContext,
} from './types.js'
export type { AuthSkip, AuthVerifyInput, AuthVerifyMetadata, AuthVerifyResult } from './middleware/index.js'
