import type { FastifyBaseLogger, FastifyInstance, RawServerDefault } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import type { IncomingMessage, ServerResponse } from 'node:http'

import type { AuthClient } from './modules/auth-provider/index.js'
import type { LoggerLike, RuntimeDefinition, SlotView } from './runtime/types.js'

/**
 * **API 层类型**：把运行时产物接到请求入口（当前实现是 Fastify / HTTP）。
 *
 * 服务运行时的类型（env / 槽位 / 单元 / `ServerDefinition` / `RuntimeDefinition`）住在
 * `runtime/types.ts`，本文件 re-export 它们以保持既有导入路径不变。
 *
 * 分界：
 * - **运行时**不认识 `app` / `FastifyInstance` / `assemble`；
 * - **API 层**定义 `AppInstance` / `ServerContext` / `Assemble` / `AuthGate` / `Server`。
 *
 * 槽位口径（键顺序即分层）：
 *
 * ```
 * defineServer(
 *   {
 *     app            （身份块，无依赖）
 *     roles          （服务级角色声明，可选；不进分层依赖链）
 *     stores         ← env                         引导期：唯一读 env 的地方
 *     config         ← env + stores                引导期：❗不给 services（结构性解耦）
 *     clients        ← stores + config（可选）      外部服务客户端
 *     services       ← stores + config + clients   运行期开始：❗不给 env、不给 services
 *   },
 *   (ctx) => { ...原生 Fastify... }                 ← app + log + config + clients + services
 * )
 * ```
 *
 * 生命周期归**单元**所有（见 `runtime/types.ts` 的 `UnitLifecycle`）：`stores.init →
 * config → clients.init → services.init → API 装配 → ready`；关闭与复位序同前。
 *
 * 命名全拼：`requestId` / `database` / `configuration` / `service`（不用 `db` / `cfg`）。
 */

// ────────────────────────────────────────────────────────────
// 运行时类型的再导出（保持既有导入路径）
// ────────────────────────────────────────────────────────────

export type {
  AppEnv,
  AppIdentity,
  ClientsContext,
  ClientsFactory,
  ConfigContext,
  ConfigFactory,
  DefineUnit,
  ErrorClassifier,
  InvalidSlotKeys,
  Live,
  LoggerLike,
  PermissionRoleDefinition,
  RedisHandle,
  RuntimeDefinition,
  ServerDefinition,
  ServiceContext,
  SlotGate,
  SlotShape,
  SlotView,
  StoresContext,
  StoresFactory,
  Unit,
  UnitLifecycle,
  UnwrapUnit,
} from './runtime/types.js'
export { UNIT_BRAND } from './runtime/types.js'

// ────────────────────────────────────────────────────────────
// API 层类型
// ────────────────────────────────────────────────────────────

/**
 * 路由级类型安全的载体：带 `ZodTypeProvider` 的 `FastifyInstance`。
 *
 * 裸 `FastifyInstance` 会让路由的 `params` / `body` / `query` 全是 `unknown`；带上 provider 后
 * `request.params.id` 有类型。
 */
export type AppInstance = FastifyInstance<
  RawServerDefault,
  IncomingMessage,
  ServerResponse,
  FastifyBaseLogger,
  ZodTypeProvider
>

/**
 * `assemble(ctx)` 的入参：**装配期能拿到的一切** + 装配期唯一能登记的一件事（`onReady`）。
 *
 * ```ts
 * defineServer({ stores, config, clients, services }, (ctx) => {
 *   ctx.onReady(() => submitPermissionCatalog(ctx))
 *   ctx.app.get('/user/:id', (req) => ctx.services.user.get(req.params.id))
 * })
 * ```
 *
 * 内置插件（`cors` / `auth` / `requestLimit`）由框架在进入本回调之前装好，不在这里注册；
 * 业务对它们唯一的供给是 `services.auth`。
 *
 * - `services` / `clients` 是**解包后的活视图**（读 `ctx.services.user` 直接拿到 service 本体）。
 * - 没有 `stores` / `env`：装配期**只能穿过 service**，绕不过层直连数据层；运行期需要 env 派生的值
 *   由 `config` 承载。
 * - `config` 是**可刷新快照**：在 handler / 钩子里按需读取即可跟随刷新，不要在外层缓存一份值。
 *
 * ❗**注册期不得调用 `services` / `clients` 的方法、也不得读 `config` 的字段**（只能把它们捕获进
 * handler、请求期使用）：`generateOpenApi` 不构造这三个槽位，注册期解引用会直接抛错。
 */
export interface ServerContext<Config, Clients = unknown, Services = unknown> {
  readonly app: AppInstance
  readonly log: LoggerLike

  readonly config: Awaited<Config>
  readonly clients: SlotView<Clients>
  readonly services: SlotView<Services>

  /**
   * 登记「`app.ready()` 之后执行」的**启动期基线任务**（如权限目录自注册）。
   *
   * 生产在 ready 后跑一次；`TestServer.reset()` 在清库、单元 `clean()` 之后**重放**，
   * 因为清库会把这类基线一起抹掉。登记的任务因此必须**幂等**：写的是可重建的基线，
   * 不是只能起一次的监听器 / 定时器（那些属于单元的 `init()`）。
   */
  onReady(task: () => Promise<void>): void
}

/** 装配函数：`defineServer` 的第二个入参，写的就是普通 Fastify 代码 */
export type Assemble<Config, Clients = unknown, Services = unknown> = (ctx: ServerContext<Config, Clients, Services>) => void | Promise<void>

/**
 * `services.auth` 的形状闸门（与 {@link SlotGate} 同一施加位置：`defineServer` 的**入参**）。
 *
 * `auth` 是**内置插件**，框架默认注册；业务唯一的供给就是 `services.auth`。它**可选**
 * （纯路由 / 纯文档的装配不必造一个 `AuthClient`，启动期只告警），但**一旦出现就必须是
 * `AuthClient`**——名字撞上 / 漏了 `registerPermissionOperations` 这类错误，应该在编译期
 * 就挡住，而不是等运行期请求打进来才发现「校验没生效」。
 *
 * 判据用结构比较（`Auth extends AuthClient`），不解构 `SlotView` 之外的形状：`defineService()`
 * 包装过的服务会被 `UnwrapUnit` 解包后再判断，所以两种写法都通过。
 */
export type AuthGate<Services> = SlotView<Services> extends { auth?: infer Auth }
  ? // 没有 `auth`（或声明为可选）→ 不判：可选性由运行期「缺席则告警跳过」承接
    undefined extends Auth
    ? unknown
    : [Auth] extends [AuthClient]
      ? unknown
      : { readonly __auth_invalid: '`services.auth` 必须实现 AuthClient（verify + registerPermissionOperations）' }
  : unknown

/** 品牌字段值（`Server` 的 `__brand`） */
export const SERVER_BRAND = 'taicode.server'

/**
 * `defineServer()` 的产物：**运行时定义** + **装配函数** + 品牌。
 *
 * 同一份产物可同时喂给「启动」与「出 spec」；`TestServer.reprovision()` 也依赖它
 * 重新跑一遍 `assemble`。
 */
export type Server<Stores, Config, Clients = object, Services = object, Env = object> = RuntimeDefinition<
  Stores,
  Config,
  Clients,
  Services,
  Env
> & {
  readonly assemble: Assemble<Config, Clients, Services>
  readonly __brand: typeof SERVER_BRAND
}

/** `generateOpenApi()` 的返回（OpenAPI 文档对象） */
export type OpenApiDocument = Record<string, unknown>
