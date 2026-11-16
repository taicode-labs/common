# `defineServer` 接口逐个细化（类型安全规格）

> 前置：`N1-define-server-slots.md`（槽位口径）。本文只做**接口与类型**的精化，逐条给出签名、类型安全机制、负向用例。
> 状态：已并入 `design.md`（§3.2 / §3.2.1 / §6），**规格以 design.md 为准**；本文保留逐接口解释与负向用例。
> **2026-11-15 修订（`defineServer` 落定后）**：本文的**类型来源已改回泛型推导**——`defineServer<Env, Stores, Config, Clients, Services>` 从工厂推断，`ServerTypeRegistry` 与 `AppStores` / `AppConfig` / `AppClients` / `AppServices` / `AppEnv` **撤销**（`design.md` §10-31 / §10-35）；`ServerConfig` 已改名 `ServerDefinition`，且**没有 `middlewares` / `routers` 槽位**（第二个入参 `assemble` 承载插件与路由），`MiddlewareUnit` / `MiddlewareEntry` 一并不存在。本文中凡涉及这些名字的段落只作**历史推导**；现行签名以 `packages/server/source/core/types.ts` 与 `design.md` §3.2 / §3.2.1 / §6 为准。
> TS 目标版本 **5.9.3**（可用 `Awaited` / `satisfies`）。

---

## 0. 命名与总原则

- 标识符**全拼**：`requestId` / `database` / `configuration` / `service` / `Config` / `Services`（不用 `db` / `cfg`）。
- **不写泛型**：五个槽位类型由项目级 `ServerTypeRegistry` 声明合并给出（`design.md` §3.2.1）。框架侧导出 `AppStores` / `AppConfig` / `AppClients` / `AppServices` / `AppEnv` 作为唯一类型来源；`defineServer` / `Server` / `startServer` / `generateOpenApi` / `createTestServer` / `TestServer` / 全部阶段 `ctx` / `TestDataContext` 都**没有 Server 槽位类型参数**（该方案已撤销；现行由工厂泛型推导，测试对象类型用 `typeof testServer`，不导出 `TestServerOf`）。
- **零 `as`**：公共面不出现 `as SomeType` 的手写强转（治 account `auth.ts:85`）。

## 1. 类型安全总策略（8 条机制）

| # | 机制 | 作用 |
|---|---|---|
| **M1** | **分阶段 ctx（最小可见性）** | 每个工厂只拿到「该阶段该看的字段」；越层访问是**编译错误**，不是运行时惊喜 |
| **M2** | **`Awaited<>` 归一** | 工厂可同步可异步，**下游一律用 `Awaited<AppConfig>` / `Awaited<AppServices>`** —— 消除 `T \| Promise<T>` 的推断歧义，且**无需手写返回标注** |
| **M3** | **存储嵌套 `ctx.stores`** | 存储包不再是「摊平到 ctx 的键」，**保留键冲突从根上消失** |
| **M4** | **`Live<T>` 静态开关** | `cache: false` → 该键在类型上**不存在**（编译失败）；`cache: T \| undefined` → 运行期缺省 |
| **M5** | **强类型 `services`** | `middlewares` / `routers` 的 `ctx.services` 是 `AppServices` 实体（**不是 `unknown`**） |
| **M6** | **品牌 + 类型守卫** | `Server` 带品牌，`isServer()` 是类型收窄守卫；裸对象混入被拒 |
| **M7** | **负向类型测试** | 每个「不该能写的写法」都有 `@ts-expect-error` 用例（§4），作为验收 |
| **M8** | **项目级注册表** | 一个 TS 程序只有一个 `Server` 形状；同项目里写不出第二套不可赋值的定义（`design.md` §3.2.1） |

**M8 是相对泛型签名的核心改进**：泛型让「一份代码支持多种 Server 形状」成为前提，而每个服务程序只有一个 Server。注册表把类型声明从每个工厂签名挪到**项目的一处声明**，于是：

- `defineServer` / 各阶段 `ctx` / `TestServer` / `testdata/` 脚本共享同一份类型，不再出现 `defineTestData<typeof server>` / `TestServer<...>` / `StoresContext<Env>` 这类逐点重复；
- 不存在「`Env` 手写 → 其余泛型退化为 `object`」，也因此不需要 `NoInfer`；
- 同项目里第二个形状不同的 Server 是**编译错误**（声明合并只能补全，不能并列）。

### 1.1 键顺序即分层（层序契约）

`ServerConfig` 的**键顺序编码了分层**：槽位只能引用**排在它前面**的产物；越级/逆向引用是**编译错误**。

```
app            (无依赖)
stores         ← env                   ← 引导期：唯一读 env 的地方
config         ← env + stores          ← 引导期；❗ 不依赖 services（结构性解耦）
clients        ← stores + config       ← 外部客户端；在 services 之前构造
services       ← stores + config + clients  ← 运行期开始：❗ 不给 env
middlewares    ← app + services + config + clients   (不给 stores / env)
routers        ← app + services + clients            (不给 stores / env / config)
```

- **类型层面天然生效**：ctx 是**按阶段逐个收窄**的（`StoresContext` → `ConfigContext` → `ClientsContext` → `ServiceContext` → `MiddlewareContext` → `RouterContext`），所以「顺序 = 分层」不是文档约定，是**类型构造顺序**本身。
- **`config ⊥ services`**：`ConfigContext` 里没有 `services` 字段 → 引用即报错（负向用例 #3 / #4）。
- **`env` 只属引导期**：`clients` / `services` / `middlewares` / `routers` 的 ctx **都没有 `env`** → 运行期读 env 是编译错误（负向用例 #14 / #15）。运行期需要的 env 派生值一律经 `stores` / `config`。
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

### 2.2 `ConfigEnv` —— 框架固定加载的 env

```ts
export interface ConfigEnv {
  ENV: string
  API_PORT: string          // 只读 API_PORT，绝不回退 PORT
  LOG_LEVEL: string
  DATABASE_URL: string      // 存储构造用（stores 只读它）
  REDIS_URL?: string        // 缺省 → redis 存储为 undefined
}

/** 应用扩展字段：注册表 `env` 槽位（不含框架固定约定） */
export type AppEnvExtension = RegistrySlot<'env', object>
/** `ctx.env`：框架固定约定 + 应用扩展字段 */
export type AppEnv = ConfigEnv & AppEnvExtension
```

- **不给索引签名**（不写 `[key: string]: string`）：访问 `env.XXX` 拼错即编译错误。
- 各仓的额外 env **写在注册表 `env` 槽位里**（`declare module '@taicode/common-server' { interface ServerTypeRegistry { env: { REDIS_KEY_PREFIX?: string } } }`），`ctx.env` 因此有类型。**运行期值仍来自框架内置加载**：注册表只声明类型，不改变加载。

### 2.3 `stores` —— 只读 env（引导期最底层）

```ts
/** 入参：`env` + `log` + `disposer`（+ stores 槽位专属的 `registerClassifyError`） */
export type ErrorClassifier = (error: unknown) => SystemError | null

export interface StoresContext {
  readonly env: AppEnv
  readonly log: LoggerLike
  readonly disposer: Disposer
  /**
   * stores 槽位专属：**每个存储注册自己的错误分类器**（响应层用）。
   * 一个存储一个，各管各的错误域：只认领自己域内的错误，认领不了返回 `null` 交给下一个。
   * 多个分类器按注册顺序求值，取第一个非 `null`；全部未命中 / 零注册 → 响应层落 `UNKNOWN_ERROR` 兜底。
   */
  registerClassifyError(classifier: ErrorClassifier): void
}

export type StoresFactory = (ctx: StoresContext) => AppStores
```

- **关键类型安全**：`StoresContext` 里**没有** `config` / `services` / `app` →
  「存储依赖配置」这类循环在**编译期就写不出来**（不是靠约定）。
- **返回类型来自注册表**：工厂被上下文类型检查为 `=> AppStores`，`ctx` 与返回值从参数位置起就有完整类型；独立命名工厂需要标注时用 `AppStores`。
- 存储值可以是同步或 `Promise`；下游统一 `Awaited<AppStores>`。
- **`registerClassifyError` 是 stores 槽位专属能力**：每个存储注册自己的错误分类器（如 `prisma` 认领 Prisma 错误、`cache` / `redis` 认领缓存 / 连接错误），认领不了返回 `null` 交给下一个。boot 层按注册顺序串成链短路，全部返回 `null`（或零注册）则落 `UNKNOWN_ERROR` 兜底。其他槽位的 ctx 不提供此方法（访问是编译错误）。

**推荐范式：一个存储一个分类器，各管各的错误域**：

```ts
defineServer({
  // ...
  stores: (ctx) => {
    // prisma 存储：只认领自己域内的数据库错误
    ctx.registerClassifyError((error) =>
      error instanceof Prisma.PrismaClientKnownRequestError
        ? new SystemError('DATABASE_ERROR', { operation: 'query' }, '数据库错误')
        : null, // 不是我的域 → 交给下一个
    )
    // cache / redis 存储：只认领缓存 / 连接 / 命令错误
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

**缺省存储的两种写法（M4）**：

```ts
// ① 运行期缺省：键存在，值为 undefined（推荐）
redis: RedisHandle | undefined
// ② 编译期静态关闭：键在 ctx.stores 上不存在，写 ctx.stores.cache 直接编译失败
cache: false
```

配套：

```ts
export type Live<T> = { [K in keyof T as T[K] extends false ? never : K]: T[K] }
/** 框架在 ctx 上暴露的存储视图 */
export type StoresView<Stores> = Live<Awaited<Stores>>
```

### 2.4 `config` —— 可读 stores

```ts
export interface ConfigContext {
  readonly env: AppEnv
  readonly log: LoggerLike
  readonly disposer: Disposer
  readonly stores: StoresView<AppStores>
}

export type ConfigFactory = (ctx: ConfigContext) => AppConfig
```

- `ctx.stores` 是**强类型 `Live<Awaited<AppStores>>`** → `ctx.stores.database` 有类型。
- **没有** `services`（还没建）/ `app`（还没装配）/ `config`（尚未就绪）→ 编译期禁止。
- 同步 / 异步均可（返回值也可为 `Promise<X>`，下游 `Awaited<AppConfig>`）。

### 2.5 `services` —— **没有 `services`、没有 `env`**

```ts
export interface ServiceContext {
  readonly log: LoggerLike
  readonly disposer: Disposer
  readonly stores: StoresView<AppStores>
  readonly config: Awaited<AppConfig>
  readonly clients: ClientsView<AppClients>
  // ❗ 故意没有 env —— 服务层属运行期，不得读 env
  // ❗ 故意没有 services —— 这是「禁止 service 互依」的类型实现
}

export type ServicesFactory = (ctx: ServiceContext) => AppServices & ServicesShape<AppServices>
```

**类型安全点**：

- `ServiceContext` 无 `services` 字段 → `ctx.services.foo` 是 **`Property 'services' does not exist`**，**编译期**挡住互依（诉求②）。
- `ServiceContext` 无 `env` 字段 → `ctx.env.DATABASE_URL` 是 **编译错误**；运行期拿 env 派生值只能经 `ctx.stores` / `ctx.config`。
- **已删除**：`ServiceUnit` / `AssertNoDependencies` 均不存在；`dependsOn` 闸门靠「类型里根本没有 `dependsOn`」实现，互依仍由 `ServiceContext` 无 `services` 字段挡住。

- `AppServices` 的键即单元名（对象键天然唯一）；框架按**声明序** `init()` / **逆序** `dispose()`，只检测 `init` / `dispose` 是否为函数。
- 值允许嵌套（非单元对象也可）；**但值是原始类型（string/number/boolean）→ 拒绝**（防把配置塞进 services）：

```ts
export type ServicesShape<Services> = {
  [K in keyof Services]: Services[K] extends string | number | boolean ? never : Services[K]
}
```

### 2.6 `middlewares` —— `app + services + config + clients`

```ts
export interface MiddlewareContext {
  readonly app: AppInstance              // 见 §2.9：带 ZodTypeProvider
  readonly log: LoggerLike
  readonly disposer: Disposer
  readonly services: Awaited<AppServices> // ✅ 强类型，不是 unknown
  readonly config: Awaited<AppConfig>     // ✅ 中间件可直接读配置（cors origins / 限流上限）
  readonly clients: ClientsView<AppClients>
  // ❗ 故意没有 stores / env —— 中间件要访问数据层必须穿过 service
}

/** 一个已构造好的中间件：接收 app 的注册函数；不参与生命周期（要常驻存储放 services） */
export type Middleware = (app: AppInstance) => void | Promise<void>

export interface MiddlewareUnit {
  readonly name: string
  readonly register: Middleware
}

export type MiddlewareEntry = MiddlewareUnit | Middleware

/** 返回**有序数组**：数组位置即注册序（design.md §4.2） */
export type MiddlewaresFactory = (ctx: MiddlewareContext) => MiddlewareEntry[]
```

- **可见性**：`middlewares` 比 `routers` **多一个 `config`**，但**同样没有 `stores`** —— 中间件不得直连数据层。
- **返回数组，不是对象**：注册序是安全属性（`cors` 必须在 `auth` 之前、`auth` 在限流之前），而对象枚举序由 JS 引擎决定；数组把顺序交还给书写顺序。裸函数由框架补占位名 `middleware[i]`。
- **标准工厂返回具名 `MiddlewareUnit`**（`createCorsMiddleware` / `createRateLimitMiddleware` / `createAuthMiddleware`），调用方摆进数组即可。—— **已否决**：`middlewares` 数组与这组 `createXxxMiddleware` 工厂均已删除，现行内置插件由框架预设默认安装、业务不注册（`auth` 的能力来自 `services.auth`），见 `design.md` §4.2 / §5.2 / §10-38。

### 2.7 `routers` —— `app + services + clients`（**无 stores / config**）

```ts
export interface RouterContext {
  readonly app: AppInstance
  readonly log: LoggerLike
  readonly disposer: Disposer
  readonly services: Awaited<AppServices>
  readonly clients: ClientsView<AppClients>
}

export type RoutersFactory = (ctx: RouterContext) => void | Promise<void>
```

- **没有 `stores` / `env` / `config`** → 路由**绕不过 service**（想直连 `ctx.stores.database` 是编译错误）。
- `ctx.services` 强类型 → 路由里 `services.user.get(...)` 有完整签名与返回类型。

### 2.8 `ServerConfig` / `Server` / `defineServer`

```ts
export interface ServerConfig {
  app: AppIdentity
  permissions?: PermissionsConfig
  stores: StoresFactory
  config: ConfigFactory
  clients: ClientsFactory
  services: ServicesFactory
  middlewares: MiddlewaresFactory
  routers: RoutersFactory                    // 必填（无业务路由写 `() => {}`）
}

export const SERVER_BRAND = 'taicode.server'
export type Server = ServerConfig & { readonly __brand: typeof SERVER_BRAND }

export function defineServer(config: ServerConfig & ServicesGate<AppServices>): Server
export function isServer(value: unknown): value is Server
```

- **没有类型参数**：所有槽位类型来自 `ServerTypeRegistry`（§0 / `design.md` §3.2.1）。
- **`ServicesGate<AppServices>`** 是 `defineServer` 入参上的类型闸门，用来保证组合定义（`defineServer({ ...server, routers })`）仍然检查 services 形状。
- **`routers` 必填**：七槽位恒定（`app` + 六个工厂），没有「可省略」分支；系统路由由框架自动注册。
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

  handler 的**返回类型 = 内层 `data`**，由框架的 serializer 补信封 —— 这需要自定义 `SerializerReply`，**先在 spike 里验证可行再定稿**。

### 2.10 `startServer`

```ts
export function startServer(server: Server): Promise<FastifyInstance>
```

- 参数类型是 `Server`（品牌）→ 传裸对象**编译失败**，只有 `defineServer()` 产物能进。
- **只有一个参数**：不提供 `listen` / `runWorkers` 之类的选项面——启动即 listen；不 listen 的是 `createTestServer`（`inject`）。两个入口各自固定自己的行为。

### 2.11 `generateOpenApi`

```ts
export function generateOpenApi(server: Server): Promise<OpenApiDocument>
export type OpenApiDocument = Record<string, unknown>
```

- 与 `startServer` 共用同一份定义 → 「定义 / 启动 / 出文档」三件事的定义**只有一份**（类型上同一 `Server`）。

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

- **状态码不在错误类上**：由 `core/response.ts` 固定映射，**禁止按 `error.type` 细分**；业务不读也不写 `error.status`。
- `is()` 提供类型收窄 → `if (UserError.is(error)) { error.type /* string */ }`。

### 2.13 引导期 helper

```ts
/** REDIS_URL 缺失 → 返回 undefined（类型即 `RedisHandle | undefined`） */
export function createRedis(env: ConfigEnv, log?: LoggerLike): RedisHandle | undefined
export function createCache(params: { env: ConfigEnv; prefix: string; redis?: RedisHandle; log?: LoggerLike }): CacheHandle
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
/** 声明合并钩子：应用声明整个项目唯一的 Server 类型；框架自身不声明任何槽位 */
export interface ServerTypeRegistry {}

type RegistrySlot<Key extends string, Fallback> =
  ServerTypeRegistry extends Record<Key, infer Value> ? Value : Fallback

export type AppStores = RegistrySlot<'stores', object>
export type AppConfig = RegistrySlot<'config', object>
export type AppClients = RegistrySlot<'clients', object>
export type AppServices = RegistrySlot<'services', object>
export type AppEnvExtension = RegistrySlot<'env', object>
export type AppEnv = ConfigEnv & AppEnvExtension

export type Live<T> = { [K in keyof T as T[K] extends false ? never : K]: T[K] }
export type StoresView<Stores> = Live<Awaited<Stores>>
export type ClientsView<Clients> = Live<Awaited<Clients>>
```

- **不再需要 `NoInfer`**：槽位类型不参与推导，也就没有「下游 ctx 反推污染上游」的问题。
- 注册表为空（框架自身 / 未声明）时槽位回落 `object`；错误出现在第一次使用槽位类型的地方（`ctx.stores.database` 报「属性不存在」），运行期行为不变。

---

## 4. 负向用例清单（验收用 `@ts-expect-error`）

> 这些**必须编译失败**；写进 `define-server.types.test.ts`（`tsc --noEmit` 跑，不进 vitest 运行期）。

| # | 写法 | 期望错误 |
|---|---|---|
| 1 | `stores: ({ config }) => ...` | `config` 不存在于 `StoresContext` |
| 2 | `stores: ({ services }) => ...` | `services` 不存在 |
| 3 | `config: (ctx) => ctx.services.x` | `services` 不存在于 `ConfigContext` |
| 4 | `services: (ctx) => ctx.services.a` | **`services` 不存在于 `ServiceContext`** ← 禁互依 |
| 5 | `routers: (ctx) => ctx.stores.database` | **`stores` 不存在于 `RouterContext`** ← 禁绕层 |
| 6 | `routers: (ctx) => ctx.config` | `config` 不存在 |
| 7 | `services: () => ({ count: 1 })` | 原始类型值被拒 |
| 8 | `startServer({ ...裸 ServerConfig })` | 缺 `__brand`，不是 `Server` |
| 9 | `defineServer({ ... })` 缺 `version` | `AppIdentity.version` 必填 |
| 10 | `ctx.stores.cache`（当 `cache: false`） | 键被 `Live<>` 剔除 |
| 11 | `config: (ctx) => ctx.app` | `app` 不存在 |
| 12 | `middlewares: (ctx) => ctx.stores.database` | **`stores` 不存在于 `MiddlewareContext`** ← 中间件禁直连数据层 |
| 13 | `middlewares: (ctx) => ctx.env` | `env` 不存在 |
| 14 | **`services: (ctx) => ctx.env.DATABASE_URL`** | **`env` 不存在于 `ServiceContext`** ← 服务层禁读 env |
| 15 | `config: (ctx) => ctx.registerClassifyError` | **`registerClassifyError` 是 stores 槽位专属能力** ← `ConfigContext` 不存在 |
| 16 | `services: (ctx) => ctx.registerClassifyError` | **`registerClassifyError` 不存在于 `ServiceContext`** |
| 17 | `middlewares: (ctx) => ctx.registerClassifyError` | **`registerClassifyError` 不存在于 `MiddlewareContext`** |
| 18 | `routers: (ctx) => ctx.registerClassifyError` | **`registerClassifyError` 不存在于 `RouterContext`** |
| 19 | 同项目再声明一份形状不同的 `ServerTypeRegistry` | 声明合并冲突（同一槽位不可声明成不同类型） |
| 20 | 漏声明注册表后读 `ctx.stores.database` / `testServer.services.xxx` | 槽位为 `object` → 属性不存在 |

---

## 5. 已由 `design.md` 定稿、本文不再重复的项

1. **`testdata/` 脚本的类型**：`TestDataContext` 无泛型，五个槽位来自注册表；`defineTestData` 不再接受 `typeof server`（`design.md` §4.5 / §10-31）。
2. **`TestServer`**：无泛型，槽位类型来自注册表（`design.md` §3.2）。
3. **配置刷新**：`ctx.config` 是深层 Proxy 活视图；节拍 / 手动刷新归框架（`design.md` §10-13）。
4. **信封类型（`envelope` + 自定义 `SerializerReply`）**：仍需 spike 验证可行（`design.md` §5）。这是本文件唯一保留的未决项。
5. **测试对象与类型**：`createTestServer` 的返回值 `TestServer` 带工厂推导出的泛型，测试侧类型用 `typeof testServer`（不导出 `TestServerOf`）；逐用例复位是 `reset()`，换环境才 `reprovision()`（`design.md` §7.5 / §10-32）。曾裁定的单元句柄与 `createTest*Context` 已撤销（`T2-layered-test-toolkit.md`）；负向用例沿用本文件的 §4 口径：测试拿到的 ctx 同样不得越层。
