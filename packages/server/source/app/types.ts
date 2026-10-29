import type { Disposer } from '@taicode/common-base'
import type { FastifyBaseLogger, FastifyInstance, RawServerDefault } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import type { IncomingMessage, ServerResponse } from 'node:http'

import type { ConfigEnv } from './env.js'
import type { SystemError } from './errors.js'

/**
 * `defineServer` 槽位口径与接口类型（N1 / N2，**唯一规格来源**）。
 *
 * 顶层是「一个身份块 + 五个工厂槽位」，**键顺序即分层**：
 *
 * ```
 * app            （身份块，无依赖）
 * resources      ← env                     引导期：唯一读 env 的地方
 * config         ← env + resources         引导期：❗不给 services（结构性解耦）
 * services       ← resources + config      运行期开始：❗不给 env、不给 services
 * middlewares    ← app + services + config （不给 resources / env）
 * routers        ← app + services          （不给 resources / env / config）
 * ```
 *
 * 槽位只能引用**排在它前面**的产物（向下引用是编译错误）；`env` 只属引导期
 * （`resources` / `config` 可见，运行期三层一律看不到）。
 *
 * **`disposer` 是每个槽位 ctx 的标配**（不是某个槽位专属）：在**创建某个东西的地方**当场
 * `ctx.disposer.add(() => 释放它)`，创建与释放同处一地；`disposer` 是**出口**（不产出任何依赖），
 * 因此不会造成循环，也不削弱「只给该阶段该看的字段」的约束。
 *
 * 生命周期：每个阶段一个独立的 `Disposer` 实例；关闭时**按阶段逆序 flush**
 * `routers → middlewares → services → config → resources`（services 阶段内部：先 flush
 * disposer，再逐单元逆序 `dispose`）。详见 `lifecycle.ts` / `shutdown.ts`。
 *
 * 类型安全机制（N2 §1）：
 * - **M1 分阶段 ctx**：每个工厂只拿到「该阶段该看的字段」（**外加每个阶段都有的 `disposer`**）；
 * - **M2 `Awaited<>` 归一**：工厂签名写 `(ctx) => R`（不是 `R | Promise<R>`），下游一律
 *   `Awaited<R>` / `Awaited<C>` / `Awaited<S>`；
 * - **M3 资源嵌套**：资源包挂在 `ctx.resources` 上（不再摊平到 ctx，键冲突从根上消失）；
 * - **M4 `Live<T>` 静态开关**：资源包里值为 `false` 的键在类型上剔除；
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

/** 同步或异步（`Awaited<>` 归一的原料） */
export type MaybePromise<T> = T | Promise<T>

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
 * 一个 service 值：可选实现 `init` / `dispose`。
 *
 * **没有 `name` / `dependsOn`**：名字用对象键，依赖不存在（`services` ctx 没有 `services` 字段，
 * 编译期禁止互依）。顺序语义只有一条：按**对象声明序** `init` / **逆序** `dispose`。
 */
export interface ServiceUnit {
  init?(): void | Promise<void>
  dispose?(): void | Promise<void>
}

/**
 * `services(ctx)` 的入参：`log` + `disposer` + `resources` + `config`。
 *
 * ❗**故意没有 `env`**（服务层属运行期，不得读 env）；❗**故意没有 `services`**（禁 service 互依）。
 */
export interface ServiceContext<R, C> {
  readonly log: LoggerLike
  /** 本阶段的释放器（关闭时**先** flush 它，再逐单元逆序 `dispose`） */
  readonly disposer: Disposer
  readonly resources: ResourcesView<R>
  readonly config: Awaited<C>
}

export type ServicesFactory<R, C, S> = (ctx: ServiceContext<R, C>) => S

/**
 * 中间件单元：一个注册函数（`register(app)`），按**数组序**注册。
 *
 * `name` 仅用于报错定位 / 日志跟踪；**不参与生命周期**（要常驻资源就放 `services`）。
 */
export interface MiddlewareUnit {
  readonly name?: string
  register(app: AppInstance): void | Promise<void>
}

/**
 * `middlewares(ctx)` 的入参：`app` + `log` + `disposer` + `services` + `config`。
 *
 * ❗**故意没有 `resources` / `env`** —— 中间件要访问数据层必须穿过 service。
 */
export interface MiddlewareContext<C, S> {
  readonly app: AppInstance
  readonly log: LoggerLike
  /** 本阶段的释放器（关闭时最早 flush：在 services / config / resources 之前） */
  readonly disposer: Disposer
  readonly services: Awaited<S>
  readonly config: Awaited<C>
}

export type MiddlewaresFactory<C, S> = (ctx: MiddlewareContext<C, S>) => MiddlewareUnit[]

/**
 * `routers(ctx)` 的入参：`app` + `log` + `disposer` + `services`。
 *
 * ❗**故意没有 `resources` / `env` / `config`** —— 路由**只能穿过 service**，绕不过层直连数据层。
 */
export interface RouterContext<S> {
  readonly app: AppInstance
  readonly log: LoggerLike
  /** 本阶段的释放器（关闭时**最先** flush） */
  readonly disposer: Disposer
  readonly services: Awaited<S>
}

export type RoutersFactory<S> = (ctx: RouterContext<S>) => void | Promise<void>

// ────────────────────────────────────────────────────────────
// services 形状闸门（N2 §2.5）
// ────────────────────────────────────────────────────────────

/**
 * 若某个 service 值声明了 `dependsOn`，该值类型塌成 `never` → 赋值报错。
 */
export type AssertNoDependencies<S> = {
  [K in keyof S]: S[K] extends { dependsOn: unknown } ? never : S[K]
}

/**
 * `services` 返回值形状闸门：
 * - 原始类型值（`string` / `number` / `boolean`）**拒绝**（防把配置塞进 services）；
 * - 声明了 `dependsOn` 的值**拒绝**（禁 service 互依）。
 */
export type ServicesShape<S> = {
  [K in keyof S]: S[K] extends string | number | boolean
    ? never
    : S[K] extends { dependsOn: unknown }
      ? never
      : S[K]
}

// ────────────────────────────────────────────────────────────
// 顶层配置 / 定义产物 / 入口选项
// ────────────────────────────────────────────────────────────

/**
 * `defineServer()` 入参：一个身份块 + 五个工厂槽位（键顺序=分层）。
 *
 * `S` 上的两道闸门（`ServicesShape<S>`，N2 §2.5）写在 `services` 的返回类型上：
 * `S & ServicesShape<S>` —— 形状合法时恒等，非法时该值塌成 `never` → 编译失败。
 */
export interface ServerConfig<R, C, S> {
  app: AppIdentity
  resources: ResourcesFactory<R>
  config: ConfigFactory<NoInfer<R>, C>
  services: (ctx: ServiceContext<NoInfer<R>, NoInfer<C>>) => S & ServicesShape<S>
  middlewares: MiddlewaresFactory<NoInfer<C>, NoInfer<S>>
  /**
   * 业务路由注册（**可选**）。
   *
   * 框架已自动注册 4 条系统路由（`/` / `/health` / `/system/health` / `/system/info`，
   * 见 `core/system-routes.ts`），应用侧无需再写 `createSystemRouter`；本槽位只用于注册
   * **业务**路由。纯系统路由的应用可省略本槽位。
   */
  routers?: RoutersFactory<NoInfer<S>>
}

/** 品牌字段值（`Server` 的 `__brand`） */
export const SERVER_BRAND = 'taicode.server'

/** 纯定义产物：同一份定义可同时喂给「启动」与「出 spec」 */
export type Server<R, C, S> = ServerConfig<R, C, S> & {
  readonly __brand: typeof SERVER_BRAND
}

/** `startServer()` 的逃生选项 */
export interface StartServerOptions<R = unknown, C = unknown, S = unknown> {
  /** 是否 listen + 装信号；默认 `NODE_ENV !== 'test'` */
  listen?: boolean
  /** 整体覆盖关闭流程 */
  shutdown?: (ctx: ShutdownContext<R, C, S>) => Promise<void>
}

/** 关闭阶段视图：`services` ctx + `app` + `services` 实体 */
export interface ShutdownContext<R, C, S> extends ServiceContext<R, C> {
  readonly app: AppInstance
  readonly services: Awaited<S>
}

/** `generateOpenApi()` 的返回（OpenAPI 文档对象） */
export type OpenApiDocument = Record<string, unknown>
