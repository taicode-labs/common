# `defineServer` 接口逐个细化（类型安全规格）

> 前置：`N1-define-server-slots.md`（槽位口径）。本文只做**接口与类型**的精化，逐条给出签名、类型安全机制、负向用例。
> **状态**：**已被取代（2026-11-20）**，只作历史。分相 `M1–M7` 的 ctx 类型与 `R / C / S` 泛型都没有落地；现行 ctx 契约见 `../design.md` §6。TS 目标版本 **5.9.3**（可用 `Awaited` / `NoInfer` / `satisfies` / `const` 泛型）。

---

## 0. 命名与总原则

- 标识符**全拼**：`requestId` / `database` / `configuration` / `service` / `Config` / `Services`（不用 `db` / `cfg`）。
- 泛型参数固定三名：`R`（resources）/ `C`（config）/ `S`（services）。**调用方不写泛型**（全推导）。
- **零 `as`**：公共面不出现 `as SomeType` 的手写强转（治 account `auth.ts:85`）。

## 1. 类型安全总策略（7 条机制）

| # | 机制 | 作用 |
|---|---|---|
| **M1** | **分阶段 ctx（最小可见性）** | 每个工厂只拿到「该阶段该看的字段」；越层访问是**编译错误**，不是运行时惊喜 |
| **M2** | **`Awaited<>` 归一** | 工厂可同步可异步，**下游一律用 `Awaited<R/C/S>`** —— 消除 `T \| Promise<T>` 的推断歧义，且**无需手写返回标注** |
| **M3** | **资源嵌套 `ctx.resources`** | 资源包不再是「摊平到 ctx 的键」，**保留键冲突从根上消失**（旧口径的 `Live<Setup> & ctx` 交叉 `never` 那套不再需要） |
| **M4** | **`Live<T>` 静态开关** | `cache: false` → 该键在类型上**不存在**（编译失败）；`cache: T \| undefined` → 运行期缺省 |
| **M5** | **强类型 `services`** | `middlewares` / `routers` 的 `ctx.services` 是 `S` 实体（**不是 `unknown`**） |
| **M6** | **品牌 + 类型守卫** | `Server` 带品牌，`isServer()` 是类型收窄守卫；裸对象混入被拒 |
| **M7** | **负向类型测试** | 每个「不该能写的写法」都有 `@ts-expect-error` 用例（§4），作为验收 |

**M2 是本文的核心改进**（相对旧 `design.md` 的 `() => T | Promise<T>`）：

```ts
// ❌ 旧写法：T | Promise<T> 导致 TS 可能把 T 推成 Promise<X>
resources: (ctx: ResourcesContext) => R | Promise<R>

// ✅ 新写法：R 原样收下（可以是 Promise<X>，也可以是 X），下游用 Awaited<R>
resources: (ctx: ResourcesContext) => R
```

```ts
export type Resources = Awaited<R>   // 框架内部与下游一律用这个
```

效果：`async (ctx) => ({ database, redis })` 与 `(ctx) => ({ database, redis })` **两种写法类型完全等价**，调用方零成本。

### 1.1 键顺序即分层（层序契约）

`ServerConfig` 的**键顺序编码了分层**：槽位只能引用**排在它前面**的产物；越级/逆向引用是**编译错误**。

```
app            (无依赖)
resources      ← env                        ← 引导期：唯一读 env 的地方
config         ← env + resources          ← 引导期；❗ 不依赖 services（结构性解耦）
services       ← resources + config       ← 运行期开始：❗ 不给 env
middlewares    ← app + services + config   (不给 resources / env)
routers        ← app + services            (不给 resources / env / config)
```

- **类型层面天然生效**：ctx 类型是**按这个顺序逐个构造**的（`ResourcesContext` → `ConfigContext<R>` → `ServiceContext<R, C>` → `MiddlewareContext<C, S>` → `RouterContext<S>`），所以「顺序 = 分层」不是文档约定，是**类型构造顺序**本身。
- **`config ⊥ services`**：`ConfigContext` 里没有 `services` 字段 → 引用即报错（负向用例 #3 / #4）。
- **`env` 只属引导期**：`services` / `middlewares` / `routers` 的 ctx **都没有 `env`** → 运行期读 env 是编译错误（负向用例 #14 / #15）。运行期需要的 env 派生值一律经 `resources` / `config`。
- **可见性按需收窄，非单调**：`middlewares` 有 `config`、`routers` 没有；这是能力最小化，不是遗漏。

---

## 2. 逐个接口

### 2.1 `AppIdentity` —— 身份块

```ts
export interface AppIdentity {
  /** 权限注册键 / cache 前缀 / 日志标签；非 env 派生 */
  readonly service: string
  readonly title: string
  /** 必填，无默认；openapi `info.version` + 权限操作自注册；建议从 package.json 读入 */
  readonly version: string
}
```

- 全 `readonly`：定义产物不可被下游改写。
- `version` **无默认值**：缺它就是编译错误（类型必填），杜绝「悄悄兜底成 `1.0.0`」。
- **类型安全点**：`service` 是 `string` 但语义是「注册键」→ 需要更强约束时用 `const` 泛型保留字面量（见 §3）。

### 2.2 `ConfigEnv` —— 框架固定加载的 env

```ts
export interface ConfigEnv {
  ENV: string
  API_PORT: string          // 只读 API_PORT，绝不回退 PORT
  LOG_LEVEL: string
  DATABASE_URL: string      // 资源构造用（resources 只读它）
  REDIS_URL?: string        // 缺省 → redis 资源为 undefined
}
```

- **不给索引签名**（不写 `[key: string]: string`）：访问 `env.XXX` 拼错即编译错误。
- 各仓若有额外 env，**不扩展这个类型** —— 走 `process.env.XXX`（在 `resources` 里读），框架不背书。

### 2.3 `resources` —— 只读 env（引导期最底层）

```ts
/** 入参：`env` + `log`（+ resources 槽位专属的 `registerClassifyError`） */
export type ErrorClassifier = (error: unknown) => SystemError | null

export interface ResourcesContext {
  readonly env: ConfigEnv
  readonly log: LoggerLike
  /**
   * resources 槽位专属：**每个资源注册自己的错误分类器**（响应层用）。
   * 一个资源一个，各管各的错误域：只认领自己域内的错误，认领不了返回 `null` 交给下一个。
   * 多个分类器按注册顺序求值，取第一个非 `null`；全部未命中 / 零注册 → 响应层落 `UNKNOWN_ERROR` 兜底。
   */
  registerClassifyError(classifier: ErrorClassifier): void
}

export type ResourcesFactory<R> = (ctx: ResourcesContext) => R
```

- **关键类型安全**：`ResourcesContext` 里**没有** `config` / `services` / `app` →
  「资源依赖配置」这类循环在**编译期就写不出来**（不是靠约定）。
- **`registerClassifyError` 是 resources 槽位专属能力**：**每个资源注册自己的错误分类器**（如 `prisma` 认领 Prisma 错误、`cache` / `redis` 认领缓存 / 连接错误），各管各的错误域；认领不了返回 `null` 交给下一个。`bootServer` 按注册顺序串成链短路，全部返回 `null`（或零注册）则落 `UNKNOWN_ERROR` 兜底。其他槽位的 ctx 不提供此方法（访问是编译错误）。
- `R` 不需要标注返回类型（M2）；但**建议**标注，便于阅读与错误定位。
- 资源值可以是同步或 `Promise`；下游统一 `Awaited<R>`。

**推荐范式：一个资源一个分类器，各管各的错误域**（每个资源只认领自己抛出的底层错误，认领不了返回 `null` 交给下一个）：

```ts
defineServer({
  // ...
  resources: (ctx) => {
    // prisma 资源：只认领自己域内的数据库错误
    ctx.registerClassifyError((error) =>
      error instanceof Prisma.PrismaClientKnownRequestError
        ? new SystemError('DATABASE_ERROR', { operation: 'query' }, '数据库错误')
        : null, // 不是我的域 → 交给下一个
    )
    // cache / redis 资源：只认领缓存 / 连接 / 命令错误
    ctx.registerClassifyError((error) =>
      error instanceof RedisError
        ? new SystemError('CACHE_ERROR', { operation: 'command' }, '缓存错误')
        : null,
    )
    return { prisma, cache }
  },
  // ...
})
```

**缺省资源的两种写法（M4）**：

```ts
// ① 运行期缺省：键存在，值为 undefined（推荐）
redis: RedisHandle | undefined
// ② 编译期静态关闭：键在 ctx.resources 上不存在，写 ctx.resources.cache 直接编译失败
cache: false
```

配套：

```ts
export type Live<T> = { [K in keyof T as T[K] extends false ? never : K]: T[K] }
/** 框架在 ctx 上暴露的资源视图 */
export type ResourcesView<R> = Live<Awaited<R>>
```

### 2.4 `config` —— 可读 resources

```ts
export interface ConfigContext<R> {
  readonly env: ConfigEnv
  readonly resources: ResourcesView<R>
}

export type ConfigFactory<R, C> = (ctx: ConfigContext<R>) => C
```

- `ctx.resources` 是**强类型 `Live<Awaited<R>>`** → `ctx.resources.database` 有类型。
- **没有** `services`（还没建）/ `app`（还没装配）→ 编译期禁止。
- 同步 / 异步均可（`C` 也可为 `Promise<X>`，下游 `Awaited<C>`）。

### 2.5 `services` —— **没有 `services`、没有 `env`**

```ts
export interface ServiceContext<R, C> {
  readonly resources: ResourcesView<R>
  readonly config: Awaited<C>
  readonly disposer: Disposer
  // ❗ 故意没有 env —— 服务层属运行期，不得读 env
  // ❗ 故意没有 services —— 这是「禁止 service 互依」的类型实现
}

```

**类型安全点**：

- `ServiceContext` 无 `services` 字段 → `ctx.services.foo` 是 **`Property 'services' does not exist`**，**编译期**挡住互依（诉求②）。
- `ServiceContext` 无 `env` 字段 → `ctx.env.DATABASE_URL` 是 **编译错误**；运行期拿 env 派生值只能经 `ctx.resources` / `ctx.config`。
- **已删除**：`ServiceUnit` / `ServicesFactory` / `AssertNoDependencies` 均不再存在（现实现只保留 `ServicesShape` 形状闸门，见下）。`dependsOn` 闸门靠「类型里根本没有 `dependsOn`」实现，不需要额外 `never` 塌陷；互依仍由 `ServiceContext` 无 `services` 字段在编译期挡住。

- `S` 的键即单元名（对象键天然唯一）；框架按**声明序** `init()` / **逆序** `dispose()`，只检测 `init` / `dispose` 是否为函数。
- `S` 允许嵌套值（非单元对象也可）；**但 `S` 的值若是原始类型（string/number）→ 拒绝**（防把配置塞进 services）：

```ts
export type ServicesShape<S> = {
  [K in keyof S]: S[K] extends string | number | boolean ? never : S[K]
}
```

### 2.6 `middlewares` —— `app + services + config`

```ts
export interface MiddlewareContext<C, S> {
  readonly app: AppInstance          // 见 §2.9：带 ZodTypeProvider
  readonly services: Awaited<S>      // ✅ 强类型，不是 unknown
  readonly config: Awaited<C>        // ✅ 已定：中间件可直接读配置（cors origins / 限流上限）
  // ❗ 故意没有 resources / env —— 中间件要访问数据层必须穿过 service
}

/** 一个已构造好的中间件：接收 app 的注册函数；不参与生命周期（要常驻资源放 services） */
export type Middleware = (app: AppInstance) => void | Promise<void>

/** 必须返回 { 名字: 注册函数 } —— 键即 name、键序即注册序 */
export type MiddlewaresFactory<C, S> = (ctx: MiddlewareContext<C, S>) => Record<string, Middleware>
```

- **可见性**：`middlewares` 比 `routers` **多一个 `config`**，但**同样没有 `resources`** —— 中间件不得直连数据层。
- **返回的是对象**（不是 Promise）：中间件构造期不许做异步 IO（与「构造期不连库」一条线）。
- 顺序 = **对象键序**；要表达 `auth` 早于 `rateLimit`，靠**书写顺序**（类型上无法表达偏序，故意不做）。
  ⚠️ 键名避免**纯数字**：JS 会把整数样式的键重排到最前，注册序随之改变（`design.md` §4.2）。
- **不需要 `defineMiddleware(name, register)` 这类辅助构造器**：键已经是名字，直接写 `{ [名字]: (app) => … }`。

### 2.7 `routers` —— `app + services`（**无 resources**）

```ts
export interface RouterContext<S> {
  readonly app: AppInstance
  readonly services: Awaited<S>
}

export type RoutersFactory<S> = (ctx: RouterContext<S>) => void | Promise<void>
```

- **没有 `resources` / `env` / `config`** → 路由**绕不过 service**（想直连 `ctx.resources.database` 是编译错误）。
- `ctx.services` 强类型 → 路由里 `services.user.get(...)` 有完整签名与返回类型。

### 2.8 `ServerConfig` / `Server` / `defineServer`

```ts
export interface ServerConfig<R, C, S> {
  app: AppIdentity
  resources: ResourcesFactory<R>                        // (ctx: ResourcesContext) => R
  config: ConfigFactory<NoInfer<R>, C>                  // (ctx: ConfigContext<NoInfer<R>>) => C
  services: (ctx: ServiceContext<NoInfer<R>, NoInfer<C>>) => S & ServicesShape<S>
  middlewares: MiddlewaresFactory<NoInfer<C>, NoInfer<S>>   // (ctx: MiddlewareContext<C, S>) => Record<string, Middleware>
  routers: RoutersFactory<NoInfer<S>>                    // 必填（无业务路由写 `() => {}`）
}

export const SERVER_BRAND = 'taicode.server'
export type Server<R, C, S> = ServerConfig<R, C, S> & { readonly __brand: typeof SERVER_BRAND }

export function defineServer<R, C, S>(config: ServerConfig<R, C, S>): Server<R, C, S>
export function isServer(value: unknown): value is Server<unknown, unknown, unknown>
```

- **推导顺序**：`R`（resources 返回）→ `C`（config 返回，ctx 已绑定 R）→ `S`（services 返回，ctx 已绑定 R/C）→ 下游 ctx 全部就位。**零手写泛型**。
- **`NoInfer`**：`R` / `C` / `S` 只从产出侧（`resources` / `config` / `services`）推导，不被下游 ctx 反向干扰。
- **`ServicesShape<S>`**：`services` 返回值写成 `S & ServicesShape<S>` —— 原始类型值塌成 `never` → 编译失败。
- **`routers` 必填**：六槽位恒定，没有「可省略」分支；4 条系统路由由框架自动注册。
- `MiddlewaresFactory` / `RoutersFactory` 的 ctx 用 `Awaited<S>` → 即使用户写 `async (ctx) => ({...})` 也正确。
- 品牌 `__brand` 让 `Server` 与裸 `ServerConfig` 不可互换（防「忘了 defineServer 直接传对象」）。

### 2.9 `AppInstance` —— 路由级类型安全的载体

```ts
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
export type AppInstance = FastifyInstance<
  RawServerDefault, IncomingMessage, ServerResponse,
  FastifyBaseLogger, ZodTypeProvider          // ← 关键：带 type provider
>
```

- `ctx.app` 若是裸 `FastifyInstance`，**路由的 `params` / `body` / `query` 全是 `unknown`**，等于没类型。
- 带上 `ZodTypeProvider` 后：

```ts
routers: ({ app, services }) => {
  app.get('/user/:id', {
    schema: {
      params: z.object({ id: z.string().uuid() }),
      response: { 200: envelope(z.object({ id: z.string(), name: z.string() })) },
    },
  }, async (request) => {
    request.params.id              // ✅ string
    return services.user.get(request.params.id)   // ✅ 返回内层 data，信封由框架补
  })
}
```

- **信封与类型**：框架导出 `envelope(inner)`（普通函数，非类型体操）：

```ts
export function envelope<T extends z.ZodTypeAny>(data: T) {
  return z.object({ status: z.string(), message: z.string(), data })
}
```

  handler 的**返回类型 = 内层 `data`**，由框架的 serializer 补信封 —— 这需要自定义 `SerializerReply`（见 §3 原语），**先在 spike 里验证可行再定稿**。

### 2.10 `startServer` / `StartServerOptions`

```ts
export interface StartServerOptions {
  listen?: boolean                    // 默认 NODE_ENV !== 'test'
  runWorkers?: boolean                // 默认 NODE_ENV !== 'test'
}
// 关闭流程固定六步、不可覆盖：`shutdown` 逃生选项已删除

export function startServer<R, C, S>(
  server: Server<R, C, S>,
  options?: StartServerOptions,
): Promise<FastifyInstance>            // 原生实例，不包装（红线）
```

- 参数类型是 `Server<R, C, S>`（品牌）→ 传裸对象**编译失败**，只有 `defineServer()` 产物能进。

### 2.11 `generateOpenApi`

```ts
export function generateOpenApi<R, C, S>(server: Server<R, C, S>): Promise<OpenApiDocument>
export type OpenApiDocument = Record<string, unknown>
```

- 与 `startServer` 共用同一份定义 → 「定义 / 启动 / 出文档」三件事的定义**只有一份**（类型上同一 `Server<R,C,S>`）。

### 2.12 错误类型 —— 复用 base，框架只做映射

错误类**不在 server 侧定义、也不从本包导出**：直接复用 `@taicode/common-base` 的
`UserError` / `SystemError`（`packages/base/source/error/error.ts`），业务从 base 导入并抛出。
框架只负责**状态码映射**（`UserError`→400 / `SystemError`→500）与响应信封，**不重复实现错误类**。

品牌同源（`Symbol.for('@taicode/common/UserError')` / `...SystemError`），故跨包 / 编译后 /
原型链丢失都仍能被 `is()` 识别（**不用 `instanceof`**）：

```ts
// 来自 @taicode/common-base（非本包导出）
export class UserError<T extends string = string> extends Error {
  static is<T extends string = string>(value: unknown): value is UserError<T>
  constructor(type: T, context?: ErrorContext, message?: string)
}
export class SystemError<T extends string = string> extends Error {
  static is<T extends string = string>(value: unknown): value is SystemError<T>
  constructor(type: T, context?: ErrorContext, message?: string)
}
```

- **状态码不在错误类上**：由 `core/response.ts` 固定映射（`UserError.is()`→400 /
  `SystemError.is()`→500），**禁止按 `error.type` 细分**；业务不读也不写 `error.status`。
- `is()` 提供类型收窄 → `if (UserError.is(error)) { error.type /* string */ }`。

### 2.13 引导期 helper

```ts
/** REDIS_URL 缺失 → 返回 undefined（类型即 `RedisHandle | undefined`） */
export function createRedis(env: ConfigEnv): RedisHandle | undefined
export function createCache(env: ConfigEnv, redis?: RedisHandle): CacheHandle
```

- 返回 `| undefined` 把「可能没有 Redis」写进类型 → 调用方**必须处理**（`strictNullChecks` 下）。

### 2.14 类型增强（`declare module 'fastify'`）

```ts
declare module 'fastify' {
  interface FastifyRequest {
    user?: unknown                       // 认证后由 auth 填充（各仓可收窄）
    token?: unknown
    ctx?: RequestContext
  }
  interface FastifyContextConfig {
    accessControls?: AccessControl[]
    rateLimit?: RateLimitRule
  }
}
```

- 由 common **统一提供**，各仓删除自建声明（否则同名 declare 会冲突）。
- `user` / `token` 保持 `unknown`：**认证结果形状归各服务**，框架不替它们定；各仓用模块增强收窄：

```ts
// 各仓：把 user 收窄成自己的形状
declare module 'fastify' {
  interface FastifyRequest { user?: AccountUser }
}
```

---

## 3. 需要的 TS 原语（集中定义）

```ts
export type Live<T> = { [K in keyof T as T[K] extends false ? never : K]: T[K] }
export type ResourcesView<R> = Live<Awaited<R>>
export type NoInfer<T> = [T][T extends unknown ? 0 : never]   // 或直接用 TS 内置 NoInfer
```

- `NoInfer`（TS 5.4+ **内置**，不必自己写）：防止下游 ctx 反推污染 `R` / `C` / `S`。
  在工厂签名里包一层：`services: (ctx: ServiceContext<NoInfer<R>, NoInfer<C>>) => S` —— 保证 **`S` 只从 services 自己推**。

---

## 4. 负向用例清单（验收用 `@ts-expect-error`）

> 这些**必须编译失败**；写进 `define-server.types.test.ts`（`tsc --noEmit` 跑，不进 vitest 运行期）。

| # | 写法 | 期望错误 |
|---|---|---|
| 1 | `resources: ({ config }) => ...` | `config` 不存在于 `ResourcesContext` |
| 2 | `resources: ({ services }) => ...` | `services` 不存在 |
| 3 | `config: (ctx) => ctx.services.x` | `services` 不存在于 `ConfigContext` |
| 4 | `services: (ctx) => ctx.services.a` | **`services` 不存在于 `ServiceContext`** ← 禁互依 |
| 5 | `routers: (ctx) => ctx.resources.database` | **`resources` 不存在于 `RouterContext`** ← 禁绕层 |
| 6 | `routers: (ctx) => ctx.config` | `config` 不存在 |
| 7 | `services: () => ({ count: 1 })` | 原始类型值被拒 |
| 8 | `startServer({ ...裸 ServerConfig })` | 缺 `__brand`，不是 `Server` |
| 9 | `defineServer({ ... })` 缺 `version` | `AppIdentity.version` 必填 |
| 10 | `ctx.resources.cache`（当 `cache: false`） | 键被 `Live<>` 剔除 |
| 11 | `config: (ctx) => ctx.app` | `app` 不存在 |
| 12 | `middlewares: (ctx) => ctx.resources.database` | **`resources` 不存在于 `MiddlewareContext`** ← 中间件禁直连数据层 |
| 13 | `middlewares: (ctx) => ctx.env` | `env` 不存在 |
| 14 | **`services: (ctx) => ctx.env.DATABASE_URL`** | **`env` 不存在于 `ServiceContext`** ← 服务层禁读 env |
| 15 | `config: (ctx) => ctx.registerClassifyError` | **`registerClassifyError` 是 resources 槽位专属能力** ← `ConfigContext` 不存在 |
| 16 | `services: (ctx) => ctx.registerClassifyError` | **`registerClassifyError` 不存在于 `ServiceContext`** |
| 17 | `middlewares: (ctx) => ctx.registerClassifyError` | **`registerClassifyError` 不存在于 `MiddlewareContext`** |
| 18 | `routers: (ctx) => ctx.registerClassifyError` | **`registerClassifyError` 不存在于 `RouterContext`** |

---

## 5. 待定（与 N1 §9 合并后仍需你定）

1. **ctx 是否给 `log` / `disposer`** —— 本文 `resources` 只给 `env`；`services` 给 `disposer`；`middlewares` 给 `app + services + config`、`routers` 给 `app + services`（**均未给 `log`**）。要统一给 `log` 的话，M1 表要改。
2. **`middlewares` 返回数组还是异步** —— 本文取**必同步**（构造期不做 IO）。
3. **信封类型（`envelope` + 自定义 `SerializerReply`）** 需 spike 验证可行。
4. `ServicesShape` / `NoInfer` 闸门是否会误伤（`AssertNoDependencies` 已删除，无需再验）。
