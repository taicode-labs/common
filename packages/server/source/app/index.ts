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
// 测试对象的**唯一**构造方式：同一份 `defineServer` 定义、同一套装配，不给槽位覆盖入口。
//
// env 加载、测试库结算、闸门、`process.env.DATABASE_URL` 改写都是它的**内部步骤**，
// 不单独导出。导出那一步就等于把「什么时候该跑闸门」交给调用方——顺序本身就是安全前提，
// 历史上有仓把环境闸门排在 env 加载之前（判的是空的 `ENV`），守卫于是变成装饰。
export { createTestServer } from '../core/test-support/test-server.js'

// ── 工具进程的 env 出口（**不在任何入口里跑**的进程）──────────────
//
// `prisma.config.ts` / `scripts/*.ts` / 被它们静态 import 的配置模块：ES 模块顶层求值早于
// 入口函数执行，所以「入口里加载 env」救不了这些文件。这个函数就是它们唯一的开口，只加载
// 运行期分层、不带任何测试闸门。
//
// 测试侧不需要对应物：测试库结算属于 `createTestServer` 的内部步骤（见上）。
export { loadRuntimeEnvironment } from '../core/test-support/environment.js'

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
// 测试入口的产物（`TestServer`）与测试数据库选项**不导出**：`createTestServer` 的返回值靠推断即可。
export type { AuthVerifyInput, AuthVerifyMetadata, AuthVerifyResult } from '../auth/index.js'
export type { AuthMiddlewareOptions } from '../auth/index.js'
export type {
  AuthClient,
  AuthVerifyPayload,
  RegisterPermissionOperationsPayload,
} from '../core/modules/auth-provider/index.js'
export type { RateLimitMiddlewareOptions } from '../rate-limit/index.js'
