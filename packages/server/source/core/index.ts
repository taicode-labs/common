// 核心能力出口（`@taicode/common-server` 的 `core` 部分，由 `source/index.ts` 原样转出）。
//
// 这里**逐项列举**，刻意不写 `export *`：这是框架的公开契约，每多一个导出，就多一个
// 「其实只是实现细节、却已经有人依赖、以后再也改不动」的东西。
//
// 唯一的判据是「业务仓会不会 import 它」。

// ── 服务定义 ──────────────────────────────────────────────────────────────
// `defineServer` 只把「有哪些单元 + 路由 / 插件面」收拢成一个值：不建连、不启动、不读配置。
// `definePlugin` 产出的插件与单元同一形状（`kind` + `name`），列进 `plugins` 数组即可；
// 插件的依赖用 `uses` 声明，`ctx` 只出现声明过的单元（与路由同一道边界）。
export { definePlugin, defineServer } from './design/server/define.js'
export { defineAuth } from './design/server/auth.js'
export type { AuthConfig, AuthProvider } from './design/server/auth.js'
export type {
  ModuleSlot,
  PluginContext,
  PluginDefinition,
  PluginSetup,
  PluginUnit,
  Server,
  ClientsOf,
  ConfigsOf,
  ServerDefinition,
  EnvOf,
  RouterRoleDefinition,
  ServicesOf,
  StoresOf,
} from './design/server/define.js'

// ── 单元定义 ──────────────────────────────────────────────────────────────
// 四层固定顺序：stores → configs → clients → services；`uses` 的类型只允许「本层能引用的层」，
// 顺带推出 ctx 上的视图键。
export { defineClient, defineConfig, defineService, defineStore } from './design/unit/define.js'
// 高阶 config：defineConfig.from({ name, uses, loader }) 只声明值从哪来——读、校验、
// 兜底全在 loader 内完成；框架只负责每次刷新重跑 + `ctx.configs` 深层活视图。
export type { ConfigFactory, ConfigLoaderDefinition } from './design/unit/define.js'
export type {
  CapabilityUnit,
  CapabilityValue,
  ClientContextFor,
  ClientDefinition,
  ClientUnit,
  ConfigContextFor,
  ConfigDefinition,
  ConfigUnit,
  ModuleContext,
  ModuleDefinition,
  ModuleKind,
  ModuleUnit,
  ModuleUses,
  RouteUses,
  ServiceContextFor,
  ServiceDefinition,
  ServiceUnit,
  StoreContext,
  StoreDefinition,
  StoreUnit,
  ViewOf,
} from './design/unit/define.js'

// ── 鉴权与限流 ────────────────────────────────────────────────────────────
// auth 由 `defineServer({ modules: { auth } })` 登记固定槽位；rateLimit 仍是可覆盖的 store
// 能力，服务仓用 `defineStore({ name, override: rateLimit, … })` 接管实现。
export { AUTH_COOKIE_NAME } from './builtin/auth/index.js'
export {
  assertPermissionOpenApi,
  formatApiContractViolations,
  readOpenApiService,
  readOpenApiVersion,
  validatePermissionOpenApi,
} from './builtin/auth/api-contract.js'
export { extractPermissionCatalog } from './builtin/auth/permission-apis.js'
export { rateLimit } from './builtin/rate-limit/index.js'
export type {
  ApiContractViolation,
  PermissionOpenApiValidationOptions,
} from './builtin/auth/api-contract.js'
export type {
  ServiceCredential,
  AuthVerifyContext,
  AuthVerifyMetadata,
  AuthVerifyPayload,
  AuthVerifyResult,
  PermissionApi,
  PermissionApiContent,
  PermissionApiParameter,
  PermissionApiRequestBody,
  PermissionApiResponse,
  PermissionApiVariable,
  RegisterOpenApiPayload,
} from './builtin/auth/index.js'
export type { RateLimitStore } from './builtin/rate-limit/index.js'

// ── store 预置数据 ────────────────────────────────────────────────────────
// seed 是独立声明的模块：`defineStoreSeed<StoreValue>({ name, environments, load })`，再列进
// 对应 store 的 `seeds` 数组。能放单独文件、可复用；每个 seed 声明适用环境，生产基础数据也由
// seeds 初始化。
export { ALL_SEED_ENVIRONMENTS, defineStoreSeed, SEED_ENVIRONMENTS } from './design/unit/store-seed.js'
export type { SeedEnvironment, StoreSeedContext, StoreSeedDefinition, StoreSeedUnit } from './design/unit/store-seed.js'

// ── 路由声明 ──────────────────────────────────────────────────────────────
// 一条 `defineRouter` 就是一条路由：method / path / operationId / access / request / response
// 与 handler 的入参与返回类型**逐项对齐**。成功状态码由路由的 `status` 声明统一决定；
// `withRawResponse()` 是跳过信封的逃生口。
export { defineRouter, withRawResponse } from './design/router.js'
export type {
  HandlerReturn,
  HttpMethod,
  RawResponse,
  RequestSchemas,
  RouteContext,
  RouteRequest,
  Router,
  RouterAccess,
  RouterDefinition,
} from './design/router.js'

// ── 生产入口 ──────────────────────────────────────────────────────────────
// `startServer` 启动；`refreshConfig` 是「改完要立刻生效」时的手动重跑（装配期已挂定时刷新）；
// `generateOpenApi` 供构建期出文档（不构造任何单元）。
export { generateOpenApi, refreshConfig, startServer } from './design/server/entries.js'

// ── 路由 schema 契约 ──────────────────────────────────────────────────────
// `createRouterSchema` 是 `installRouteSchemaGuard` 的对偶（守卫强制 `x-roles`，只有它产出
// 这个字段），不是可选的省事工厂。
export {
  assertRoleKey,
  BUILT_IN_ROLE_KEYS,
  isBuiltInRoleKey,
  isRoleKeyForService,
  isServiceScopedRoleKey,
  createRouterSchema,
} from './builtin/schema/index.js'
// `createRouterSchema` 的签名里就写着 `RouterRoles` / `RouterRoleKey`，它们因此是公开类型契约的
// 一部分。`ServiceScopedRoleKey` 供应用声明 `RouterSchemaTypeRegistry` 时复用。
export type {
  BuiltInRoleKey,
  RouterRoleKey,
  RouterRoles,
  RouterSchemaTypeRegistry,
  ServiceScopedRoleKey,
} from './builtin/schema/index.js'

// ── 基础类型 ──────────────────────────────────────────────────────────────
export type {
  AppEnv,
  AppIdentity,
  AppInstance,
  InjectOptions,
  LightMyRequestResponse,
  LoggerLike,
  OpenApiDocument,
  PermissionRoleDefinition,
  PermissionsConfig,
} from './design/unit/types.js'

// ── env ──────────────────────────────────────────────────────────────────
// **env 的唯一出口**：层名、顺序、覆盖规则全部在框架内部。工具进程（`prisma.config.ts`、
// `scripts/dev|test|start.js`）按身份选入口——运行期用 `loadRuntimeEnvironment()`，
// 测试入口用 `loadEnvironment({ mode: 'test' })`；都不要再自己写 `process.env.ENV` 或层名。
export { loadEnvironment, loadRuntimeEnvironment } from './design/env/index.js'
export type { ConfigEnv, EnvironmentMode, LoadEnvironmentOptions } from './design/env/index.js'

// ── 测试支撑 ──────────────────────────────────────────────────────────────
// `createTestServer` 装配被测服务。
export { silentLogger } from './test-support/logger.js'
export { createTestServer } from './test-support/test-server.js'
export type { TestServer } from './test-support/test-server.js'
