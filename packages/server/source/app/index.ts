// 服务入口 barrel（`@taicode/common-server/app`）：**只有入口 API 与「可替换」的能力工厂**。
//
// 目录布局（见 `common/product/designs/create-server/design.md` §7.1）：
// ```
// source/
// ├── core/            核心设计（锁定：不可替换、不可修改，**不对外导出装配**）
// │   └── test-support/  测试支持（`createTestServer` / 测试数据库闸门）
// ├── app/             服务入口 barrel（本文件，不含实现）
// ├── auth/            可选：鉴权中间件
// ├── cors/            可选：CORS 中间件
// ├── rate-limit/      可选：限流中间件 + 限流实现
// ├── redis/           请求期 Redis / 缓存 helper
// └── redis-queue/     可选：Redis 队列（含自己的 `test` 辅助）
// ```
//
// 判定标准：**框架自己能决定的一律不进这里**——core 装配（`createFastify` / `registerCore` /
// `registerCookie` / `registerResponse` / `registerOpenApi` / `registerSchema` / `registerRequestId` /
// 系统路由）、`request.ctx` 装配、默认中间件预设，全部由框架在内部固定完成，不导出。
//
// 测试工具**与正式工具同一个导出面**（不多开 `test-support` subpath）：入口的测试同构体
// 就是入口，分两个出口只会让调用方多记一个路径。归属按「谁提供功能，谁提供配套测试工具」：
// 队列的测试辅助在 `redis-queue` 里，服务装配的测试入口在 `core/test-support/` 里。
import '../core/type-augment.js'

// ── 入口 API（定义 / 启动 / 出文档 / 测试）─────────────────────────
export { defineServer, startServer, generateOpenApi } from '../core/entries.js'
export { createTestServer } from '../core/test-support/test-server.js'

// ── 可替换的标准中间件工厂 ────────────────────────────────────────
export { createCorsMiddleware } from '../cors/index.js'
export { createAuthMiddleware } from '../auth/index.js'
export { createRateLimitMiddleware } from '../rate-limit/index.js'

// ── 请求期 Redis / 缓存 helper（资源包里自行构造）─────────────────
export { createRedis, createCache } from '../redis/index.js'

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
// 测试入口的产物：`app` + 装配期真实构造出的六个槽位产物（测试要断言的是它们本身）。
// 同样只导出函数，`CreateTestServerOptions` / `TestServer` 留在实现文件里——
// 调用方靠推断拿得到，写出类型名的地方一个都没有。
export type { AuthVerifyInput, AuthVerifyMetadata, AuthVerifyResult } from '../auth/index.js'
export type { AuthMiddlewareOptions } from '../auth/index.js'
export type {
  AuthClient,
  AuthVerifyPayload,
  RegisterPermissionOperationsPayload,
} from '../core/modules/auth-provider/index.js'
export type { RateLimitMiddlewareOptions } from '../rate-limit/index.js'
