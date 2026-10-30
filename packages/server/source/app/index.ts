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

// ── 文档出口路径（`GET /system/openapi`；由框架在该路由上声明 `NoLoginRequired`）──
export { OPENAPI_ROUTE_PATH } from '../core/modules/openapi/index.js'

// 鉴权提供方的**地址与路径不在这里**：`serviceUrl`、具体端点路径都属于提供方的
// 业务契约与部署配置，框架只提供 `AuthClient` 类型（下方 type 导出），
// 实现与地址全在业务侧。account 只是其中一种实现，可被任意提供方替换。
// 服务凭证签名同理：直接用 `@taicode/auth-sdk` 的 `signToken`（跨仓契约，不复刻）。

// ── 类型 ─────────────────────────────────────────────────────────
export type {
  AppInstance,
  ClientsContext,
  ClientsFactory,
  ClientsView,
  ConfigContext,
  LoggerLike,
  Middleware,
  MiddlewareContext,
  ResourcesContext,
  ResourcesView,
  RouterContext,
  ServiceContext,
} from '../core/types.js'
export type { ConfigEnv } from '../core/env.js'
export type { AuthVerifyInput, AuthVerifyMetadata, AuthVerifyResult } from '../auth/index.js'
export type { AuthMiddlewareOptions } from '../auth/index.js'
export type {
  AuthClient,
  AuthVerifyPayload,
  RegisterPermissionOperationsPayload,
} from '../core/modules/auth-provider/index.js'
export type { RateLimitMiddlewareOptions } from '../rate-limit/index.js'
