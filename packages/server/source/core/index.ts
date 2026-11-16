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
// `defineServer` 声明服务、`startServer` 启动、`generateOpenApi` 供构建期出文档。
// 配置的「立即刷新」不再对外导出：正常路径是框架内部的自动节拍，`TestServer.reset()`
// 内部也会重跑一次；业务侧没有「手动刷新」这个入口。
export { defineServer, generateOpenApi, startServer } from './entries.js'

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

// ── 槽位与单元 ────────────────────────────────────────────────────────────
// 三个单元构造器**一对一**对应槽位：`defineStore` / `defineClient` / `defineService`。
// 它们产出同一个单元外壳（品牌 + `value` + 生命周期），分开命名只为让调用点自己说明
// 「这个生命周期属于哪一层」。自家 service 直接在对象上实现 `init` / `clean` / `dispose`
// 即可，不必包一层。
//
// 四个工厂 ctx 与装配回调 ctx 是**独立文件里的工厂**标注参数的唯一名字
// （`export function createServices(ctx: ServiceContext<…>)`），因此保留。
// 装配期形状 `SlotView` / `Unit` / `UnitLifecycle` / `ServerDefinition` 不导出：它们只出现在
// 推导结果里，业务从不手写；`Server` 同理——测试里用 `typeof testServer` 就够。
export { defineClient, defineService, defineStore } from './unit.js'
export type {
  ClientsContext,
  ConfigContext,
  ServerContext,
  ServiceContext,
  StoresContext,
} from './types.js'

// ── 鉴权提供方契约 ────────────────────────────────────────────────────────
// `auth` 是**内置插件**（框架默认安装），业务不注册它；唯一的供给是 `services.auth`，其形状由
// `AuthGate` 在编译期校验。这里只导出契约类型——实现（地址 / 签名 / HTTP 栈）在业务侧，
// 框架不提供任何客户端。
export type {
  AuthClient,
  AuthVerifyMetadata,
  AuthVerifyPayload,
  AuthVerifyResult,
  RegisterPermissionOperationsPayload,
} from './modules/auth-provider/index.js'

// ── 测试支撑 ──────────────────────────────────────────────────────────────
// `createTestServer` 是测试对象的唯一构造入口：它跑完整生产装配，并给出 `reset()` /
// `reprovision()` 两个原子操作。`defineTestData` 声明测试数据脚本。
// `loadRuntimeEnvironment` 也在这里：只有 `prisma.config.ts` 这类**工具进程**需要它——
// 它们不在 `startServer` 的装配链路里。
//
// 测试对象的类型**不导出推导助手**：测试文件在自己模块里 `const testServer = await createTestServer(server)`
// 之后直接 `typeof testServer`，比一个 `TestServerOf<typeof server>` 的公共类型更直白。
//
// **没有分层测试工具**：没有 `createTestResources` / `createTestConfig` / `createTestClients` /
// `createTestServices` / `createTestService` / `createTestApp`。测试拿到的是装配产物本身
// （`testServer.stores` / `services` / `app`），不是另一条装配路径。
export { loadRuntimeEnvironment } from './test-support/environment.js'
export { createTestServer } from './test-support/test-server.js'
export { defineTestData } from './test-support/testdata.js'