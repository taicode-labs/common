import type { Disposer, SystemError } from '@taicode/common-base'
import type { FastifyBaseLogger, FastifyInstance, RawServerDefault } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import type { IncomingMessage, ServerResponse } from 'node:http'

import type { ConfigEnv } from './env.js'

/**
 * `defineServer` 槽位口径与接口类型（N1 / N2，**唯一规格来源**）。
 *
 * 顶层是「一个身份块 + 六个工厂槽位」，**键顺序即分层**：
 *
 * ```
 * app            （身份块，无依赖）
 * resources      ← env                            引导期：唯一读 env 的地方
 * config         ← env + resources                引导期：❗不给 services（结构性解耦）
 * clients        ← resources + config             外部服务客户端：❗不给 env / services / app
 * services       ← resources + config + clients   运行期开始：❗不给 env、不给 services
 * middlewares    ← app + services + config + clients （不给 resources / env）
 * routers        ← app + services + clients       （不给 resources / env / config）
 * ```
 *
 * 槽位只能引用**排在它前面**的产物（向下引用是编译错误）；`env` 只属引导期
 * （`resources` / `config` 可见，运行期三层一律看不到）。
 *
 * **`resources` 与 `clients` 的语义分界**：`resources` = **我们拥有的基础设施**（DB / Redis，
 * 连接串来自 env）；`clients` = **我们调用的外部服务**（地址 / 凭证来自业务配置）。
 * 后者必然依赖 `config`，所以结构上只能排在 `config` 之后——这也解释了为什么不能把它
 * 并进 `resources`。
 *
 * **`disposer` 是每个槽位 ctx 的标配**（不是某个槽位专属）：在**创建某个东西的地方**当场
 * `ctx.disposer.add(() => 释放它)`，创建与释放同处一地；`disposer` 是**出口**（不产出任何依赖），
 * 因此不会造成循环，也不削弱「只给该阶段该看的字段」的约束。
 *
 * 生命周期：每个阶段一个独立的 `Disposer` 实例；关闭时**按阶段逆序 flush**
 * `routers → middlewares → services → clients → config → resources`（services 阶段内部：先 flush
 * disposer，再逐单元逆序 `dispose`）。详见 `lifecycle.ts` / `shutdown.ts`。
 *
 * 类型安全机制（N2 §1）：
 * - **M1 分阶段 ctx**：每个工厂只拿到「该阶段该看的字段」（**外加每个阶段都有的 `disposer`**）；
 * - **M2 `Awaited<>` 归一**：工厂签名写 `(ctx) => R`（不是 `R | Promise<R>`），下游一律
 *   `Awaited<R>` / `Awaited<C>` / `Awaited<CL>` / `Awaited<S>`；
 * - **M3 资源嵌套**：资源包挂在 `ctx.resources` 上（不再摊平到 ctx，键冲突从根上消失）；
 * - **M4 `Live<T>` 静态开关**：资源包 / 客户端包里值为 `false` 的键在类型上剔除；
 * - **M5 强类型 `services`**：`middlewares` / `routers` 的 `ctx.services` 是 `S` 实体；
 * - **M6 品牌 + 类型守卫**：`Server` 带品牌，`isServer()` 收窄；
 * - **M7 负向类型测试**：`define-server.negative-cases.ts`，由 `tsc --noEmit` 覆盖。
 *
 * 命名全拼：`requestId` / `database` / `configuration` / `service`（不用 `db` / `cfg`）。
 */

// ────────────────────────────────────────────────────────────
// 基础工具类型
// ────────────────────────────────────────────────────────────

/** 骨架只按 `(obj, msg)` 形态打日志；`app.log` 与 `@taicode/common-base` 的 `Logger` 都满足 */
export interface LoggerLike {
  debug: (obj: unknown, msg?: string) => void
  info: (obj: unknown, msg?: string) => void
  warn: (obj: unknown, msg?: string) => void
  error: (obj: unknown, msg?: string) => void
}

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
 * 身份块：非 env 派生，出 spec 路径也要用。
 *
 * `version` **必填、无默认值**（缺它就是编译错误，杜绝「悄悄兜底成 1.0.0」）。
 */
export interface AppIdentity {
  /** 权限注册键 / cache 前缀 / 失效通道前缀 / 日志标签 */
  readonly service: string
  readonly title: string
  /** openapi `info.version` + 权限操作自注册；建议从 package.json 读入 */
  readonly version: string
}

/**
 * Redis 句柄（惰性包装）。
 *
 * 框架**不操作** Redis 命令，只持有并在关闭时透传 dispose；构造时不建连、不 ping。
 * 因此保持开放类型，各仓注入自己的客户端实现不受约束。
 */
export interface RedisHandle {
  client: unknown
  dispose: () => void | Promise<void>
}

/**
 * 剔掉值为 `false` 的键（编译期静态开关）。
 *
 * 资源包里写 `cache: false` 表示**静态关闭**：`Live<T>` 里该键**不存在**，访问直接编译失败；
 * 而 `cache: Cache | undefined`（显式可选）表示**运行时缺省**：键存在，类型为 `Cache | undefined`。
 */
export type Live<T> = { [K in keyof T as T[K] extends false ? never : K]: T[K] }

/** 框架在 ctx 上暴露的资源视图（`Awaited<>` 归一 + `false` 键剔除） */
export type ResourcesView<R> = Live<Awaited<R>>

/** 框架在 ctx 上暴露的客户端视图（口径同 `ResourcesView`） */
export type ClientsView<CL> = Live<Awaited<CL>>

// ────────────────────────────────────────────────────────────
// 分阶段 ctx（N2 §2）
// ────────────────────────────────────────────────────────────

/**
 * 资源错误分类器（响应层用）。
 *
 * **每个资源注册自己的分类器**（一个资源一个）：只认领自己错误域内的错误，认领不了返回 `null` 交给
 * 下一个。由服务仓在 `resources(ctx)` 里通过 `ctx.registerClassifyError(...)` 注册；可注册多个，
 * 按注册顺序求值取第一个非 `null` 的结果；全部未命中 / 一个都没注册 → 响应层落 `UNKNOWN_ERROR` 兜底。
 */
export type ErrorClassifier = (error: unknown) => SystemError | null

/**
 * `resources(ctx)` 的入参：**`env` + `log` + `disposer`**（外加槽位专属的注册能力）。
 *
 * 结构上排除 `config` / `services` / `app` → 「资源依赖配置」这类循环**编译期写不出来**。
 * `disposer` 是**出口**（只能注册释放函数，不产出依赖），因此不构成新的循环面：
 * 资源在构造处当场 `ctx.disposer.add(() => 释放它)`，关闭时框架最后 flush。
 *
 * ```ts
 * resources: ({ env, log, disposer, registerClassifyError }) => {
 *   const database = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) })
 *   disposer.add(() => database.$disconnect())
 *
 *   // 本资源认领自己的错误域（不认领就返回 null 交给下一个）
 *   registerClassifyError((error) => (isPrismaError(error) ? new SystemError('DATABASE_ERROR') : null))
 *
 *   return { database }
 * }
 * ```
 */
export interface ResourcesContext {
  readonly env: ConfigEnv
  readonly log: LoggerLike
  /**
   * 本阶段的释放器：**在创建资源的地方当场注册释放**。
   *
   * 关闭序中 `resources` 阶段**最后** flush（所有其它阶段都还活着）。
   */
  readonly disposer: Disposer
  /**
   * **每个资源注册自己的错误分类器**（响应层用）。
   *
   * 一个资源一个分类器，各管各的错误域：只认领自己域内的错误，认领不了返回 `null` 交给下一个。
   * 可注册多个：按注册顺序求值，取第一个非 `null` 的结果；全部未命中 → 响应层落 `UNKNOWN_ERROR` 兜底。
   * 本方法是 **resources 槽位专属能力**（其他槽位的 ctx 不提供）。
   */
  registerClassifyError(classifier: ErrorClassifier): void
}

export type ResourcesFactory<R> = (ctx: ResourcesContext) => R

/**
 * `config(ctx)` 的入参：`env` + `log` + `disposer` + 资源视图。
 *
 * **没有** `services`（此时尚未构造）/ `app`（此时尚未装配）。
 *
 * ```ts
 * config: async ({ resources }) => {
 *   const row = await resources.database.systemConfig.findFirst()   // 启动期一次读库
 *   return { cors: row?.cors ?? defaultCors, webhook: { url: row?.webhookUrl } }
 * }
 * ```
 *
 * 返回值是**启动期快照**：进程内不再变，没有热更新通道。要能随时改的开关放数据库、请求期现读。
 */
export interface ConfigContext<R> {
  readonly env: ConfigEnv
  readonly log: LoggerLike
  /** 本阶段的释放器（关闭时在 services 之后、resources 之前 flush） */
  readonly disposer: Disposer
  readonly resources: ResourcesView<R>
}

export type ConfigFactory<R, C> = (ctx: ConfigContext<R>) => C

/**
 * `clients(ctx)` 的入参：`log` + `disposer` + `resources` + `config`。
 *
 * 与 `ServiceContext` 同一依赖集，差别只在**时序与语义**：`clients` 在 `services` 之前构造，
 * 因此服务单元可以共享同一份外部客户端，而**不需要**破「service 之间禁止互依」。
 *
 * ❗**故意没有 `env`**（运行期不得读 env）；❗**故意没有 `services`**（此时尚未构造）；
 * ❗**故意没有 `app`**（拿不到 app 就不可能注册路由）。
 *
 * 语义边界：`resources` = **我们拥有的基础设施**（连接串来自 env）；`clients` = **我们调用的
 * 外部服务**（地址 / 凭证来自业务配置，即 `config`）。这也是它必须排在 `config` 之后的原因。
 *
 * ```ts
 * clients: ({ config, disposer, log }) => {
 *   const http = createHttpClient({ baseUrl: config.upstream.baseUrl, log })
 *   disposer.add(() => http.close())
 *   return { upstream: http }
 * }
 * ```
 *
 * 没有外部客户端时写 `clients: () => ({})`——槽位恒定，不留「可省略」分支。
 */
export interface ClientsContext<R, C> {
  readonly log: LoggerLike
  /** 本阶段的释放器（关闭时在 services 之后、config 之前 flush） */
  readonly disposer: Disposer
  readonly resources: ResourcesView<R>
  readonly config: Awaited<C>
}

export type ClientsFactory<R, C, CL> = (ctx: ClientsContext<NoInfer<R>, NoInfer<C>>) => CL

/**
 * `services(ctx)` 的入参：`log` + `disposer` + `resources` + `config` + `clients`。
 *
 * ❗**故意没有 `env`**（服务层属运行期，不得读 env）；❗**故意没有 `services`**（禁 service 互依）。
 *
 * ```ts
 * services: ({ resources, config, clients, disposer, log }) => {
 *   const user = createUserService({ database: resources.database, config, log })
 *   const queue = createQueue({ redis: resources.redis })   // 常驻单元：自己挂 init / dispose
 *   disposer.add(() => queue.stop())
 *   return { user, queue }
 * }
 * ```
 *
 * 两个约束：
 * - **不得返回原始类型值**（`string` / `number` / `boolean`）——那是配置，不是服务。
 * - **service 之间不得互依**：要共享的东西放 `clients`；需要常驻资源的单元自己实现
 *   `init()` / `dispose()`（框架会在 `middlewares` 之前 `init`、关闭时逆序 `dispose`）。
 */
export interface ServiceContext<R, C, CL = unknown> {
  readonly log: LoggerLike
  /** 本阶段的释放器（关闭时**先** flush 它，再逐单元逆序 `dispose`） */
  readonly disposer: Disposer
  readonly resources: ResourcesView<R>
  readonly config: Awaited<C>
  readonly clients: ClientsView<CL>
}

/**
 * 一个已构造好的中间件：接收 app 的注册函数。
 *
 * 中间件**不参与生命周期**（要常驻资源就放 `services`）；注册后不再暴露内部钩子名。
 */
export type Middleware = (app: AppInstance) => void | Promise<void>

/**
 * `middlewares(ctx)` 的入参：`app` + `log` + `disposer` + `services` + `config` + `clients`。
 *
 * ❗**故意没有 `resources` / `env`** —— 中间件要访问数据层必须穿过 service。
 *
 * ```ts
 * middlewares: (ctx) => ({
 *   cors: createCorsMiddleware(ctx),
 *   auth: createAuthMiddleware(ctx, { client: createAuthClient(ctx.services) }),
 *   rateLimit: createRateLimitMiddleware(ctx, { limit: ctx.config.rateLimit }),
 * })
 * ```
 *
 * 返回对象是**键即名字、键序即注册序**（见下方 `MiddlewaresFactory` 的数字键陷阱）。
 */
export interface MiddlewareContext<C, S, CL = unknown> {
  readonly app: AppInstance
  readonly log: LoggerLike
  /** 本阶段的释放器（关闭时最早 flush：在 services / clients / config / resources 之前） */
  readonly disposer: Disposer
  readonly services: Awaited<S>
  readonly config: Awaited<C>
  readonly clients: ClientsView<CL>
}

/**
 * `middlewares` 必须返回 `{ 名字: 注册函数 }` —— **键即 name、键序即注册序**。
 *
 * 键只用于报错定位 / 注册期日志，**不参与生命周期**。
 *
 * ⚠️ **坑**：JS 对象的枚举序是「整数样式的键在前（按数值升序），其余按插入序」。所以
 * **纯数字键会被引擎重排到最前**，注册序随之改变——键名避免纯数字（用 `auth` / `rateLimit`
 * 这类标识符即可）。除此外，注册序 = 对象键顺序。
 */
export type MiddlewaresFactory<C, S, CL = unknown> = (ctx: MiddlewareContext<C, S, CL>) => Record<string, Middleware>

/**
 * `routers(ctx)` 的入参：`app` + `log` + `disposer` + `services` + `clients`。
 *
 * ❗**故意没有 `resources` / `env` / `config`** —— 路由**只能穿过 service**，绕不过层直连数据层。
 *
 * ```ts
 * routers: ({ app, services }) => {
 *   app.register(createUserRouter(services.user))
 * }
 * ```
 *
 * ❗**注册期不得调用 `services` 的方法**（只能把 service 捕获进 handler、请求期使用）：
 * `generateOpenApi` 走这条路径时不构造 `services`，注册期就读它会让出 spec 直接失败。
 * 没业务路由也要写 `routers: () => {}`。
 */
export interface RouterContext<S, CL = unknown> {
  readonly app: AppInstance
  readonly log: LoggerLike
  /** 本阶段的释放器（关闭时**最先** flush） */
  readonly disposer: Disposer
  readonly services: Awaited<S>
  readonly clients: ClientsView<CL>
}

export type RoutersFactory<S, CL = unknown> = (ctx: RouterContext<S, CL>) => void | Promise<void>

// ────────────────────────────────────────────────────────────
// services 形状闸门（N2 §2.5）
// ────────────────────────────────────────────────────────────

/**
 * `services` 返回值形状闸门：
 * - 原始类型值（`string` / `number` / `boolean`）**拒绝**（防把配置塞进 services）。
 */
export type ServicesShape<S> = {
  [K in keyof S]: S[K] extends string | number | boolean ? never : S[K]
}

// ────────────────────────────────────────────────────────────
// 顶层配置 / 定义产物 / 入口选项
// ────────────────────────────────────────────────────────────

/**
 * `defineServer()` 入参：一个身份块 + **六个**工厂槽位（键顺序=分层）。
 *
 * ```
 * app → resources(env) → config(env+resources) → clients(resources+config)
 *     → services(resources+config+clients) → middlewares(app+services+config+clients)
 *     → routers(app+services+clients)
 * ```
 *
 * `S` 上的两道闸门（`ServicesShape<S>`，N2 §2.5）写在 `services` 的返回类型上：
 * `S & ServicesShape<S>` —— 形状合法时恒等，非法时该值塌成 `never` → 编译失败。
 */
export interface ServerConfig<R, C, CL, S> {
  app: AppIdentity
  resources: ResourcesFactory<R>
  config: ConfigFactory<NoInfer<R>, C>
  /**
   * 外部服务客户端（**我们调用的、地址/凭证来自业务配置的外部服务**）。
   *
   * 存在的唯一理由是「`services` 之间禁止互依」与「客户端需要 `config`」这两条约束
   * 的交集：多个 service / middleware 必须共享同一份客户端，而它们之间没有共享通道。
   * 没有这种需求就写 `() => ({})` —— 槽位恒定，不留「可省略」分支。
   */
  clients: ClientsFactory<NoInfer<R>, NoInfer<C>, CL>
  services: (ctx: ServiceContext<NoInfer<R>, NoInfer<C>, NoInfer<CL>>) => S & ServicesShape<S>
  middlewares: MiddlewaresFactory<NoInfer<C>, NoInfer<S>, NoInfer<CL>>
  /**
   * 业务路由注册（**必填**）。
   *
   * 框架已自动注册 5 条系统路由（`/` / `/health` / `/system/health` / `/system/info` /
   * `/system/openapi`，见 `core/modules/system-routes/`），应用侧无需再写 `createSystemRouter`；
   * 本槽位只用于注册**业务**路由。没有业务路由的应用也必须显式传入（写 `() => {}`），
   * 以保持槽位结构恒定、无「可省略」分支。
   */
  routers: RoutersFactory<NoInfer<S>, NoInfer<CL>>
}

/** 品牌字段值（`Server` 的 `__brand`） */
export const SERVER_BRAND = 'taicode.server'

/** 纯定义产物：同一份定义可同时喂给「启动」与「出 spec」 */
export type Server<R, C, CL, S> = ServerConfig<R, C, CL, S> & {
  readonly __brand: typeof SERVER_BRAND
}

/** `generateOpenApi()` 的返回（OpenAPI 文档对象） */
export type OpenApiDocument = Record<string, unknown>
