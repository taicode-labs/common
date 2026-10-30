// 服务入口 barrel（`@taicode/common-server/app`）：**只有入口 API 与「可替换」的能力工厂**。
//
// 目录布局（见 `common/product/designs/create-server/design.md` §7.1）：
// ```
// source/
// ├── core/            核心设计（锁定：不可替换、不可修改，**不对外导出装配**）
// ├── app/             服务入口 barrel（本文件，不含实现）
// ├── auth/            可选：鉴权中间件
// ├── cors/            可选：CORS 中间件
// ├── rate-limit/      可选：限流中间件 + 限流实现
// ├── redis/           请求期 Redis / 缓存 helper
// └── redis-queue/     可选：Redis 队列
// ```
//
// 判定标准：**框架自己能决定的一律不进这里**——core 装配（`createFastify` / `registerCore` /
// `registerCookie` / `registerResponse` / `registerOpenApi` / `registerSchema` / `registerRequestId` /
// 系统路由）、`request.ctx` 装配、默认中间件预设，全部由框架在内部固定完成，不导出。
import '../core/type-augment.js'

// ── 入口 API（定义 / 启动 / 出文档）───────────────────────────────
export { defineServer, startServer, generateOpenApi } from '../core/entries.js'

// ── env 分层加载（仅供 vitest.config.ts / scripts 这类构建工具进程）──
export { loadEnvFiles, ENV_FILE_LAYERS } from '../core/env.js'

// ── 可替换的标准中间件工厂 ────────────────────────────────────────
export { createCorsMiddleware } from '../cors/index.js'
export { createAuthMiddleware } from '../auth/index.js'
export { createRateLimitMiddleware } from '../rate-limit/index.js'

// ── 请求期 Redis / 缓存 helper（资源包里自行构造）─────────────────
export { createRedis, createCache } from '../redis/index.js'

// ── 文档出口路径（`GET /system/openapi`，供自定义 skip 判定）──────
export { OPENAPI_ROUTE_PATH } from '../core/modules/openapi/index.js'

// account 的**地址与路径不在这里**：`serviceUrl`、`/gateway/verify`、
// `/permission/operation/register` 都属于 account 的业务契约与部署配置，
// 框架只提供 `AccountClient` 类型（下方 type 导出），实现与地址全在业务侧。
// 服务凭证签名同理：直接用 `@taicode/auth-sdk` 的 `signToken`（跨仓契约，不复刻）。

// ── 类型 ─────────────────────────────────────────────────────────
export type {
  AppInstance,
  ConfigContext,
  LoggerLike,
  Middleware,
  MiddlewareContext,
  ResourcesContext,
  RouterContext,
  ServiceContext,
} from '../core/types.js'
export type { ConfigEnv } from '../core/env.js'
export type { AuthSkip, AuthVerifyInput, AuthVerifyMetadata, AuthVerifyResult } from '../auth/index.js'
export type {
  AccountClient,
  AccountVerifyPayload,
  AccountVerifyResult,
  RegisterPermissionOperationsPayload,
} from '../core/modules/account/index.js'
export type { CorsMiddlewareOptions } from '../cors/index.js'
export type { RateLimitMiddlewareOptions } from '../rate-limit/index.js'
