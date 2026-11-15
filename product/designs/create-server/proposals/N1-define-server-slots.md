# `defineServer` 槽位口径（阿来口述版）

> **来源**：2026-10-29 阿来口述 + 「middleware 也得加上」修订。此前仓里的 `design.md` 是**另一套口径**（扁平 `service`/`setup`/`loadConfig`/`middlewares`），两者**不是一回事**。
> **状态**：已并入 `design.md`（§3.2 / §4 / §6 / §10-31）；**规格以 design.md 为准**，本文保留槽位分层与可见性的推导过程。
> **目的**：把「服务仓怎么声明一个服务」的形状定死，并用类型把**分层可见性**变成编译期约束。

---

## 1. 顶层形状

```ts
defineServer({
  app:         { service, title, version },
  permissions: { roles },                              // 可选：服务级角色元数据
  resources:   (ctx) => ({ database, redis, cache }),  // 只读 ctx.env
  config:      (ctx) => AppConfig,                     // 可读 resources
  clients:     (ctx) => AppClients,                    // 外部服务客户端（读 config）
  services:    (ctx) => AppServices,                   // ctx 有 resources + config + clients，没有 services
  middlewares: (ctx) => [ ... ],                       // 有序数组；ctx 有 app + services + config + clients
  routers:     (ctx) => { ... },                       // ctx 有 app + services + clients，没有 resources / config
})
```

六个工厂槽位（`resources` / `config` / `clients` / `services` / `middlewares` / `routers`）+ 一个身份块（`app`）+ 一个可选的声明槽位（`permissions`）。

**没有类型参数**：六个槽位的产物类型由项目级 `ServerTypeRegistry` 一次性声明（`design.md` §3.2.1），`defineServer` / 各阶段 `ctx` 都不写泛型。

### 1.1 键顺序 = 分层结构（层序契约）

**`ServerConfig` 的键顺序不是排版，是分层。** 一个槽位**只能引用排在它前面**的槽位产物；向下引用是编译错误。

| 序 | 槽位 | 可引用（上游） | 明确不可引用 |
|---|---|---|---|
| 1 | `app` | —（身份块，无依赖） | 一切 |
| 2 | `resources` | `env`（框架加载） | config / clients / services / app |
| 3 | `config` | `env` + `resources` | **`services`**（此时尚未构造）/ app |
| 4 | `clients` | `resources` + `config` | `services` / app |
| 5 | `services` | `resources` + `config` + `clients` | **`env`**（服务层不得读 env）/ `services` 自身 |
| 6 | `middlewares` | `app` + `services` + `config` + `clients` | resources / env |
| 7 | `routers` | `app` + `services` + `clients` | resources / env / config |

**「`config` 完全不依赖 service」是结构性的**：`config` 的 ctx 里没有 `services` 字段 → 引用它是编译错误。
解耦不靠自觉、不靠 code review，靠签名。

**三条层序规则**：

1. **只能向上引用**：任何槽位的实现**不得**引用排在它后面的槽位产物。
2. **新增槽位必须插在「它要引用的最后一个槽位」之后**，且**不得让任何已有槽位的可见性变小**。
3. **`clients` 与 `services` 同依赖集、但更早**：外部客户端的地址 / 凭证来自 `config`，又必须被多个 service / middleware 共享，因此自成一阶段（`design.md` §3.2 / §10-28）。

**env 可见性口径**：`env` **只属于引导期**，只有 `resources` / `config` 可见；
**运行期三层**（`clients` / `services` / `middlewares` / `routers`）**一律看不到 env** —— 运行期需要 env 派生的值，一律经 `resources` / `config` 拿。
（所以 `resources` 是**唯一读 env 的地方**，`env` 是它的实现细节。）

> 注：**可见性是「按需收窄」，不追求单调** —— `middlewares` 有 `config` 而 `routers` 没有，是刻意的能力最小化（routers 只该拿 services），不是疏漏。

## 2. ctx 可见性矩阵（本设计的核心）

| 槽位 | 可见 | **明确不可见** | 为什么 |
|---|---|---|---|
| `resources` | `env` + `log` + `disposer` + `registerClassifyError` | config / clients / services / app | 引导期最底层；只允许从 env 拿连接串，**结构上排除**「资源依赖配置」的循环 |
| `config` | `env` + `log` + `disposer` + `resources` | `services` / `clients` / `app` / `config` 自身 | 配置可从资源（如数据库）读；配置此刻尚未就绪 |
| `clients` | `log` + `disposer` + `resources` + `config` | `env` / `services` / `app` | 地址 / 凭证来自业务配置，因此必须排在 `config` 之后 |
| `services` | `log` + `disposer` + `resources` + `config` + `clients` | **`env`** / **`services`** / `app` | **没有 `services` 入参 = 编译期写不出 service 互依**；服务层属运行期，不得读 env |
| `middlewares` | `app` + `log` + `disposer` + `services` + **`config`** + `clients` | `resources` / `env` | 中间件是横切装配位：消费已建好的 services，并**可直接读配置**（cors origins / 限流上限） |
| `routers` | `app` + `log` + `disposer` + `services` + `clients` | **`resources`** / `env` / `config` | 路由**只能穿过 service**，绕不过层直连 db |

一句话：**谁该看得见什么，由签名决定，不靠约定和 code review。**

**为什么 `middlewares` 排在 `services` 之后**：account 的 `auth` 中间件需要多个 service + cache，且有中间件要读配置（cors origins / 限流上限）；排在 `services` 之后，二者都拿得到。

**可见性口径**：`middlewares` 的 ctx = `app` + `services` + `config` + `clients` —— 比 `routers` **多一个 `config`**，但**仍不给 `resources`**（中间件必须穿过 service 访问数据层）。

## 3. 类型写实

```ts
/** 身份块：非 env 派生，出 spec 路径也要用 */
export interface AppIdentity {
  service: string   // 权限注册键 / cache 前缀 / 失效通道前缀 / 日志标签
  title: string
  version: string   // 必填，无默认；openapi + 权限注册用；建议从 package.json 读
}

/** 框架固定加载的 env（固定读取约定） */
export interface ConfigEnv {
  ENV: string
  API_PORT: string
  LOG_LEVEL: string
}

/** ── resources：只读 env（+ 专属注册能力） ───────────────────────────── */
export interface ResourcesContext {
  readonly env: AppEnv
  readonly log: LoggerLike
  readonly disposer: Disposer
  /** resources 槽位专属：**每个资源注册自己的错误分类器**（响应层用；多分类器按注册顺序短路） */
  registerClassifyError(classifier: ErrorClassifier): void
}
/** 资源错误分类器：一个资源一个，只认领自己错误域内的错误；认领不了返回 `null` 交给下一个 */
export type ErrorClassifier = (error: unknown) => SystemError | null
export type ResourcesFactory = (ctx: ResourcesContext) => AppResources

/** ── config：可读 resources ─────────────────────────── */
export interface ConfigContext {
  readonly env: AppEnv
  readonly log: LoggerLike
  readonly disposer: Disposer
  readonly resources: ResourcesView<AppResources>
}
export type ConfigFactory = (ctx: ConfigContext) => AppConfig

/** ── clients：与 services 同依赖集，但更早构造 ──────── */
export interface ClientsContext {
  readonly log: LoggerLike
  readonly disposer: Disposer
  readonly resources: ResourcesView<AppResources>
  readonly config: Awaited<AppConfig>
}
export type ClientsFactory = (ctx: ClientsContext) => AppClients

/** ── services：有 resources + config + clients，没有 services ── */
export interface ServiceContext {
  readonly log: LoggerLike
  readonly disposer: Disposer
  readonly resources: ResourcesView<AppResources>
  readonly config: Awaited<AppConfig>
  readonly clients: ClientsView<AppClients>
}
export type ServicesFactory = (ctx: ServiceContext) => AppServices & ServicesShape<AppServices>

/** ── middlewares：app + services + config + clients（没有 resources / env）── */
export interface MiddlewareContext {
  readonly app: AppInstance
  readonly log: LoggerLike
  readonly disposer: Disposer
  readonly services: Awaited<AppServices>
  readonly config: Awaited<AppConfig>
  readonly clients: ClientsView<AppClients>
}
export type MiddlewaresFactory = (ctx: MiddlewareContext) => MiddlewareEntry[]

/** ── routers：app + services + clients ───────────────── */
export interface RouterContext {
  readonly app: AppInstance
  readonly log: LoggerLike
  readonly disposer: Disposer
  readonly services: Awaited<AppServices>
  readonly clients: ClientsView<AppClients>
}
export type RoutersFactory = (ctx: RouterContext) => void | Promise<void>

/** 一个已构造好的中间件：接收 app 的注册函数；不参与生命周期 */
export type Middleware = (app: AppInstance) => void | Promise<void>

/** ── 顶层配置 ──────────────────────────────────────── */
export interface ServerConfig {
  app: AppIdentity
  permissions?: PermissionsConfig
  resources: ResourcesFactory
  config: ConfigFactory
  clients: ClientsFactory
  services: ServicesFactory
  middlewares: MiddlewaresFactory
  routers: RoutersFactory
}

export function defineServer(config: ServerConfig & ServicesGate<AppServices>): Server
```

> 槽位类型全部来自项目级 `ServerTypeRegistry`（`design.md` §3.2.1），`defineServer` **不写泛型**。
> 关键收益：`middlewares` / `routers` 的 `ctx.services` 是**强类型 `AppServices`** —— 治掉 account `auth.ts:85` 那种手写 `as` cast。

## 4. service 单元格式

```ts
/** 一个 service 值：可选实现 init / dispose */
export interface Service {
  init?(): void | Promise<void>
  dispose?(): void | Promise<void>
}
```

- `services` 返回**扁平对象**，**对象键即单元名**（用于报错定位 / 日志跟踪）。
- 框架按**对象声明序** `init()`、**逆序** `dispose()` —— 没有拓扑排序、没有依赖声明。
- **没有 `name` / `dependsOn` 字段**：名字用对象键，依赖不存在（正面禁止）。
- 不是 `Service` 的值（无 `init` / `dispose`）照样能放，框架只检测这两个方法。
- **原始类型值被拒**：`ServicesShape<AppServices>` 把它们在类型上塌成 `never`（防把配置塞进 services）。

**中间件**：返回**有序数组**，**数组位置即注册序**（`auth` 必须早于 `rateLimit` 这类约束由书写顺序表达）。标准工厂返回具名 `MiddlewareUnit`；裸函数由框架补占位名 `middleware[i]`。中间件**不参与生命周期**（要常驻资源就放 `services`）。

## 5. 步序

```text
启动：
  1. 加载 env（框架固定）                          → env
  2. resources(ctx)                                → AppResources（只构造，不建连；连接惰性）
  3. resources 单元的 setup()                       → 按声明序
  4. core 装配（schema 守卫 / requestContext / cookie / response / openapi / requestId）
  5. config(ctx)                                   → AppConfig
  6. clients(ctx)                                  → AppClients
  7. services(ctx)                                 → AppServices，随后按声明序 init()
  8. middlewares(ctx)                              → 按数组顺序注册
  9. 系统路由 → routers(ctx)                        → 注册业务路由
 10. 关闭钩子 → ready → （可清理环境）testdata/ load() → listen / 信号

关闭：八步（services 逆序 dispose → clients → config 定时器 → resources dispose → …）
```

- **`resources` 只构造不建连**：db / redis / cache 一律惰性包装，首次真正使用才连 —— 让「出 spec 不连库 / Redis」结构性成立。
- **出 spec 路径**（`generateOpenApi`）：只跑 core 最小装配 + 系统路由 + `routers`，**不跑** `resources` / `config` / `clients` / `services`，**不装中间件**；`ctx.config` 读即抛 `CONFIG_UNAVAILABLE`（`design.md` §3.2 / §10-27）。

## 6. 六条诉求 → 落点对照

| 诉求 | 本设计怎么满足 |
| --- | --- |
| ① 约束 service 格式 + 自动 init/回收 | `Service` 接口（§4）；声明序 init / 逆序 dispose 由框架统一执行 |
| ② routers 传 services、**禁 service 互依** | `routers` ctx 有 `services`；`services` ctx **没有 services**（编译期禁止互依） |
| ③ 统一配置加载 | 独立 `config(ctx)` 槽位；时机 / 重载 / 重试由框架管（可读 resources；可刷新，§10-13） |
| ④ 统一错误 handler | 框架内置 `setErrorHandler`：`UserError`→400 / `SystemError`→500；业务只抛 |
| ⑤ 统一初始化数据库等类型（可自定义） | `resources(ctx)` 槽位：db / redis / cache 由各仓**自己构造**，框架不提供 Prisma 工厂 |
| ⑥ 类型友好 | 槽位类型来自项目级注册表；`middlewares` / `routers` 的 `ctx.services: AppServices` 强类型，消除手写 cast |

## 7. 调用方示例（account）

```ts
export const server = defineServer({
  app: { service: 'account', title: 'Taicode Account Service', version: packageJson.version },
  permissions: { roles: [{ key: 'account.basic', name: '基础用户权限', description: '…', global: true }] },

  // 只读 ctx.env：连接串只从 env 拿；⚠️ `?schema=` 是 Prisma 约定，pg 不认 → 必须转 `--search_path=`
  resources: (ctx) => {
    const connectionString = ctx.env.DATABASE_URL
    const schema = new URL(connectionString).searchParams.get('schema') ?? 'public'
    ctx.registerClassifyError((error) =>
      error instanceof Prisma.PrismaClientKnownRequestError
        ? new SystemError('DATABASE_ERROR', { operation: 'query' }, '数据库错误')
        : null,
    )
    return {
      database: new PrismaClient({
        adapter: new PrismaPg({ connectionString, options: `--search_path=${schema}` }, { schema }),
      }),
      redis: createRedis(ctx.env),     // 无 REDIS_URL → undefined
      cache: createCache({ env: ctx.env, prefix: ctx.service }),
    }
  },

  // 可读 resources（例如从库读业务配置）
  config: ({ resources }) => ({
    server: { domain: process.env.SERVER_DOMAIN },
    account: { enabled: true, serviceUrl: process.env.ACCOUNT_SERVICE_URL },
    rateLimit: { max: 600, windowMs: 60_000 },
  }),

  // 外部客户端：地址 / 凭证来自 config，一次构造、多处共享
  clients: ({ config }) => ({ account: createAccountClient(config.account) }),

  // 只有 resources + config + clients：写不出「service 依赖 service」
  services: ({ resources, config, clients }) => createServices(resources.database, resources.cache, clients),

  // 有序数组：数组位置即注册序（auth 早于 rateLimit）
  middlewares: (ctx) => [
    createCorsMiddleware(ctx),
    createAuthMiddleware(ctx, { client: createInProcessAuthClient(ctx) }),
    createRateLimitMiddleware(ctx),
  ],

  // 只有 app + services + clients：拿不到 resources，绕不过层
  routers: ({ app, services }) => {
    app.get('/user/:id', (req) => services.user.get(req.params.id))
  },
})
```

## 8. 原开放问题（均已由 `design.md` 定稿）

1. **ctx 里要不要 `log` / `disposer`**：要。每个阶段都给 `log`；`resources` / `config` / `clients` / `services` / `middlewares` / `routers` 都给 `disposer`（创建与释放同处一地，`design.md` §6）。
2. **`workers` / `onReady`**：不新增槽位；后台常驻任务收进 service 的 `init()` / `dispose()` 或 `ctx.disposer`。
3. **`routers.ctx` 给不给 `config` / `env`**：不给。路由期需要的配置值经 service 暴露（`design.md` §6）。
4. **框架内置能力是否留参数面**：全锁死，`CoreOptions` 已删除（`design.md` §10-5）。
5. **资源「缺省」表示法**：`redis: RedisHandle | undefined`（键存在值为 undefined）与 `false` 静态开关并存，前者运行期缺省、后者编译期关闭（`design.md` §4.4）。
6. **类型参数**：全部移除，改用项目级 `ServerTypeRegistry` 声明合并（`design.md` §3.2.1 / §10-31）。测试工具同口径：`createTestServer` / `TestServer` 没有 Server 槽位泛型，槽位类型来自注册表；它是唯一测试构造器，逐用例 `reset()`、换环境 `reprovision()`（`design.md` §7.5 / §10-32）。
