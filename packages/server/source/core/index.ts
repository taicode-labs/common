// 核心能力出口（`@taicode/common-server` 的 `core` 部分，由 `source/index.ts` 原样转出）。
//
// 这里**逐项列举**，刻意不写 `export *`：这是框架的公开契约，每多一个导出，就多一个
// 「其实只是实现细节、却已经有人依赖、以后再也改不动」的东西。
//
// 唯一的判据是「业务仓会不会 import 它」：
//
// - 框架内部互相消费的（错误响应构造、权限目录提取、`TestData*` 内部形状）一律不出现——
//   它们在各自模块里照常可用，只是不再对外承诺；
// - `export *` 还会把「顺手多写一个辅助函数」自动升格成公开 API，且没人会注意到。
//   列举之后，新增导出必然是一次显式编辑，写的人得先回答「谁会 import 它」。

// ── 模块体系 ────────────────────────────────────────────────────────────
// 业务只写模块（`defineModule`）与根列表（`defineApp`）：依赖闭包由 `dependencies` 自动收集。
export { defineApp, start } from '@taicode/common-base/app'
export { defineModule, defineValueModule, serverLayers } from './runtime/layers.js'

export type { AppDefinition, AppHandle, AppLogger, AnyModule, Module, ModuleInstance } from '@taicode/common-base/app'
export type { ServerInputs } from './runtime/layers.js'

// ── 框架模块工厂 ──────────────────────────────────────────────────────────
// 每个资源一个 Module；HTTP 拆成 `fastify`（宿主）/ `fastify:plugin`（插件）/ `fastify:router`（路由）
// 三层，业务路由只依赖「已经装好的最后一个 HTTP 模块」。
export { createEnvModule } from './framework/env.js'
export { createConfigModule } from './framework/config.js'
export { createFastifyModule } from './framework/fastify.js'
export { createCoreModule } from './framework/core.js'
export { createStandardPluginsModule } from './framework/standard-plugins.js'
export { createSystemRoutesModule } from './framework/system-routes.js'

export type { EnvModule } from './framework/env.js'
export type { ConfigLoadContext, ConfigModuleOptions } from './framework/config.js'
export type { FastifyModule } from './framework/fastify.js'
export type { CoreHandle, CoreModuleOptions } from './framework/core.js'
export type { AuthModule, HttpModule, StandardPluginsOptions } from './framework/standard-plugins.js'
export type { SystemRoutesOptions } from './framework/system-routes.js'

// ── 启动入口 ──────────────────────────────────────────────────────────────
// `startServer(app, { identity })` 跑模块生命周期、装错误分类器、`ready()`、测试数据与 listen；
// 测试传 `listen: false` 后用 `values.fastify.inject()`。
export { startServer } from './start-server.js'
export type { ServerHandle, StartServerOptions } from './start-server.js'

// ── 基础类型 ──────────────────────────────────────────────────────────────
export { CLEANABLE_ENVS, loadEnvironment, resolveAppEnv } from './env.js'
export type { AppEnv, ConfigEnv, LoadEnvironmentOptions } from './env.js'
export type { AppIdentity, PermissionRoleDefinition, ServerIdentity } from './identity.js'
export { normalizeLogger } from './logger.js'
export type { LoggerLike } from './logger.js'
export { readConfigKey } from './runtime/config.js'
export type { ConfigAccess } from './runtime/config.js'
export type { AccessControl, AppInstance, ErrorClassifier, OpenApiDocument, RateLimitRule } from './fastify.js'

// ── 路由声明契约 ──────────────────────────────────────────────────────────
// `routerSchema` 留在 `core`：它是 `installRouteSchemaGuard` 的对偶（守卫强制
// `x-permissions`，只有它产出这个字段），不是可选的省事工厂。
//
// 查询 / 列表 / 统计 / 模糊检索与响应信封的工厂**不在这里**——它们是纯 zod 约定、
// 不含运行时机制，业务不用也不会让框架失效，因此归 `source/schema/`（`./schema` 子路径）。
export { routerSchema } from './modules/schema/router-schema.js'
export type {
  BuiltInPermissionKey,
  RouterPermission,
  RouterPermissionItem,
  RouterSchemaTypeRegistry,
} from './modules/schema/router-schema.js'

// ── 响应构造 ──────────────────────────────────────────────────────────────
// 只有成功侧：错误响应由框架的 error handler 统一产出，业务没有「自己造一个错误响应」的路径。
export { createSuccessResponse } from './modules/response/index.js'

// ── 请求上下文 ────────────────────────────────────────────────────────────
export { createContext } from './modules/context/index.js'
export type { RequestContext } from './modules/context/index.js'

// ── 鉴权提供方契约 ────────────────────────────────────────────────────────
// `auth` 是**内置插件**（框架默认安装），业务不注册它；唯一的供给是 `auth` 模块的值。
// 这里只导出契约类型——实现（地址 / 签名 / HTTP 栈）在业务侧，框架不提供任何客户端。
export type {
  AuthClient,
  AuthVerifyMetadata,
  AuthVerifyPayload,
  AuthVerifyResult,
  RegisterPermissionOperationsPayload,
} from './modules/auth-provider/index.js'

// ── 测试支撑 ──────────────────────────────────────────────────────────────
// 测试直接组装模块（只传被测模块作根），用 `startServer(app, { listen: false })` 拿 `inject()`；
// 没有 `createTestServer` / `reset()` / `reprovision()` 这类第二套装配路径。
// `loadRuntimeEnvironment` 留给 `prisma.config.ts` 这类**工具进程**——它们不在启动链路里。
export { loadRuntimeEnvironment } from './test-support/environment.js'
export { defineTestData } from './test-support/testdata.js'
export type { TestDataContext, TestDataScript, TestDataUnit } from './test-support/testdata.js'
