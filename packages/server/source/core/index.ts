// 核心能力出口（`@taicode/common-server` 的 `core` 部分，由 `source/index.ts` 原样转出）。
//
// 这里**逐项列举**，刻意不写 `export *`：这是框架的公开契约，每多一个导出，就多一个
// 「其实只是实现细节、却已经有人依赖、以后再也改不动」的东西。
//
// 唯一的判据是「业务仓会不会 import 它」：
//
// - 框架内部互相消费的（错误响应构造、权限目录提取、Redis 装配、`TestData*` 内部形状、
//   `types.ts` 里的装配期形状）一律不出现——它们在各自模块里照常可用，只是不再对外承诺；
// - `export *` 还会把「顺手多写一个辅助函数」自动升格成公开 API，且没人会注意到。
//   列举之后，新增导出必然是一次显式编辑，写的人得先回答「谁会 import 它」。

// ── 生产入口 ──────────────────────────────────────────────────────────────
// `defineServer` 声明服务、`startServer` 启动；`refreshConfig` 是「改完要立刻生效」时的
// 手动重跑（装配期已挂 60s 定时刷新，正常路径不用它）；`generateOpenApi` 供构建期出文档。
export { defineServer, generateOpenApi, refreshConfig, startServer } from './entries.js'

// ── 路由声明契约 ──────────────────────────────────────────────────────────
// `routerSchema` 留在 `core`：它是 `installRouteSchemaGuard` 的对偶（守卫强制
// `x-permissions`，只有它产出这个字段），不是可选的省事工厂。
//
// 查询 / 列表 / 统计 / 模糊检索与响应信封的工厂**不在这里**——它们是纯 zod 约定、
// 不含运行时机制，业务不用也不会让框架失效，因此归 `source/schema/`（`./schema` 子路径）。
// `core` 的语义是「不可替换」，把可选约定塞进来会让人误以为必须照抄。
export { routerSchema } from './modules/schema/router-schema.js'
// `routerSchema` 的签名里就写着 `RouterPermission` / `RouterPermissionItem`，它们因此是
// 公开类型契约的一部分（业务要写 `const routes: RouterPermission[]` 或给辅助函数标注）。
//
// `RouterSchemaTypeRegistry` 是模块扩展钩子：业务仓用 `declare module '@taicode/common-server'`
// 把 `permissions` 的元素类型收窄成本仓的角色 key 联合类型。接口必须出现在根 `.d.ts` 里，
// 声明合并才会生效（本仓 `types/router-permission.d.ts` 就是这么用的）。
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

// ── 标准中间件单元 ────────────────────────────────────────────────────────
// 三个工厂都返回 `MiddlewareUnit`，由业务放进 `defineServer({ middlewares })` 自己决定顺序挂载
// ——顺序是业务的事实，框架不隐式注册任何一条。
export { createAuthMiddleware } from './modules/auth/index.js'
export { createCorsMiddleware } from './modules/cors/index.js'
export { createRateLimitMiddleware } from './modules/request-limit/index.js'
export type { AuthClient, AuthVerifyMetadata } from './modules/auth-provider/index.js'
export type { MiddlewareContext, MiddlewareUnit } from './types.js'

// ── 资源与服务槽位 ────────────────────────────────────────────────────────
export { defineResource } from './resource.js'
export type { ResourcesContext, ResourceUnit, ServiceContext } from './types.js'

// ── 测试支撑 ──────────────────────────────────────────────────────────────
// `createTestServer` 是测试对象的唯一构造入口：它跑完整生产装配，并给出 `reset()` /
// `reprovision()` 两个原子操作。`defineTestData` 声明测试数据脚本。
// `loadRuntimeEnvironment` 也在这里：只有 `prisma.config.ts` 这类**工具进程**需要它——
// 它们不在 `startServer` 的装配链路里。
//
// **没有分层测试工具**：没有 `createTestResources` / `createTestConfig` / `createTestClients` /
// `createTestServices` / `createTestService` / `createTestApp`。测试拿到的是装配产物本身
// （`testServer.resources` / `services` / `app`），不是另一条装配路径。
export { loadRuntimeEnvironment } from './test-support/environment.js'
export { createTestServer } from './test-support/test-server.js'
export type { TestServerOf } from './test-support/test-server.js'
export { defineTestData } from './test-support/testdata.js'
