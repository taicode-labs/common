# `defineServer` 槽位口径（阿来口述版 · 待拍板）

> **来源**：2026-10-29 阿来口述 + 「middleware 也得加上」修订。此前仓里的 `design.md` 是**另一套口径**（扁平 `service`/`setup`/`loadConfig`/`middlewares`），两者**不是一回事**。
> **状态**：**已被取代（2026-11-20）**，只作历史。`resources / config / clients / services / middlewares / routers` 这套槽位没有落地：现行规格是 `../design.md` 的**单元模型**（`stores / configs / clients / services` + `uses` + `plugins` + `routes`），环境连接归 store、运行期配置归 config 单元、功能中间件归 plugin。冲突时以 `../design.md` 为准。
> **目的**：把「服务仓怎么声明一个服务」的形状定死，并用类型把**分层可见性**变成编译期约束。

---

## 1. 顶层形状

```ts
defineServer({
  app:         { service, title, version },
  resources:   (env) => ({ database, redis, cache }),  // 只读 env
  config:      (ctx) => Config,                        // 可读 resources
  services:    (ctx) => Services,                      // ctx 里只有 resources + config，没有 services
  middlewares: (ctx) => [...],                         // ctx 里只有 services + app + config
  routers:     (ctx) => [...],                         // ctx 里只有 services + app，没有 resources
})
```

五个工厂槽位（`resources` / `config` / `services` / `middlewares` / `routers`）+ 一个身份块（`app`）。

### 1.1 键顺序 = 分层结构（层序契约）

**`ServerConfig` 的键顺序不是排版，是分层。** 一个槽位**只能引用排在它前面**的槽位产物；向下引用是编译错误。

| 序 | 槽位 | 可引用（上游） | 明确不可引用 |
|---|---|---|---|
| 1 | `app` | —（身份块，无依赖） | 一切 |
| 2 | `resources` | `env`（框架加载） | config / services / app |
| 3 | `config` | `env` + `resources` | **`services`**（此时尚未构造）/ app |
| 4 | `services` | `resources` + `config` | **`env`**（服务层不得读 env）/ `services` 自身 |
| 5 | `middlewares` | `app` + `services` + `config` | resources / env |
| 6 | `routers` | `app` + `services` | resources / env / config |

**「`config` 完全不依赖 service」是结构性的**：`config` 的 ctx 里没有 `services` 字段 → 引用它是编译错误。
解耦不靠自觉、不靠 code review，靠签名。

**两条层序规则**：

1. **只能向上引用**：任何槽位的实现**不得**引用排在它后面的槽位产物。
2. **新增槽位必须插在「它要引用的最后一个槽位」之后**，且**不得让任何已有槽位的可见性变小**。

**env 可见性口径（已定）**：`env` **只属于引导期**，只有 `resources` / `config` 可见；
**运行期三层**（`services` / `middlewares` / `routers`）**一律看不到 env** —— 运行期需要 env 派生的值，一律经 `resources` / `config` 拿。
（所以 `resources` 是**唯一读 env 的地方**，`env` 是它的实现细节。）

> 注：**可见性是「按需收窄」，不追求单调** —— `middlewares` 有 `config` 而 `routers` 没有，是刻意的能力最小化（routers 只该拿 services），不是疏漏。是否要抹平见 §9-3。

## 2. ctx 可见性矩阵（本设计的核心）

| 槽位 | 入参 | 可见 | **明确不可见** | 为什么 |
|---|---|---|---|---|
| `resources` | `env`（**纯 env，不是 ctx**） | `env` | 一切 ctx 设施、config、services | 引导期最底层；只允许从 env 拿连接串，**结构上排除**「资源依赖配置」的循环 |
| `config` | `ctx` | `env` + `resources` | `services` / `app` | 配置可从资源（如数据库）读 |
| `services` | `ctx` | `resources` + `config` | **`env`** / **`services`** | **没有 `services` 入参 = 编译期写不出 service 互依**（诉求②）；服务层属运行期，不得读 env |
| `middlewares` | `ctx` | `app` + `services` + **`config`** | `resources` / `env` | 中间件是横切装配位：消费已建好的 services，并**可直接读配置**（cors origins / 限流上限） |
| `routers` | `ctx` | `app` + `services` | **`resources`**（也没有 env / config） | 路由**只能穿过 service**，绕不过层直连 db |

一句话：**谁该看得见什么，由签名决定，不靠约定和 code review。**

**为什么 `middlewares` 排在 `services` 之后**：account 的 `auth` 中间件需要 8 个 service + cache，且有中间件要读配置（cors origins / 限流上限）；排在 `services` 之后，二者都拿得到。

**可见性口径（已定）**：`middlewares` 的 ctx = `app` + `services` + `config` —— 比 `routers` **多一个 `config`**，但**仍不给 `resources`**（中间件必须穿过 service 访问数据层）。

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
  env: ConfigEnv
  log: LoggerLike
  /** resources 槽位专属：**每个资源注册自己的错误分类器**（响应层用；多分类器按注册顺序短路） */
  registerClassifyError(classifier: ErrorClassifier): void
}
/** 资源错误分类器：一个资源一个，只认领自己错误域内的错误；认领不了返回 `null` 交给下一个 */
export type ErrorClassifier = (error: unknown) => SystemError | null
export type ResourcesFactory<R> = (ctx: ResourcesContext) => R | Promise<R>

/** ── config：可读 resources ─────────────────────────── */
export interface ConfigContext<R> {
  env: ConfigEnv
  log: LoggerLike
  resources: R
}
export type ConfigFactory<R, C> = (ctx: ConfigContext<R>) => C | Promise<C>

/** ── services：有 resources + config，没有 services ── */
export interface ServiceContext<R, C> {
  log: LoggerLike
  disposer: Disposer
  resources: R
  config: C
}
export type ServicesFactory<R, C, S> = (ctx: ServiceContext<R, C>) => S

/** ── middlewares：app + services + config（没有 resources / env）── */
export interface MiddlewareContext<C, S> {
  app: FastifyInstance
  log: LoggerLike
  services: S
  config: C
}
export type MiddlewaresFactory<C, S> = (ctx: MiddlewareContext<C, S>) => Record<string, Middleware>

/** ── routers：只有 app + services ───────────────────── */
export interface RouterContext<S> {
  app: FastifyInstance
  log: LoggerLike
  services: S
}
export type RoutersFactory<S> = (ctx: RouterContext<S>) => void | Promise<void>

/** 一个已构造好的中间件：接收 app 的注册函数；名字来自 `middlewares` 对象的键 */
export type Middleware = (app: FastifyInstance) => void | Promise<void>

/** ── 顶层配置 ──────────────────────────────────────── */
export interface ServerConfig<R, C, S> {
  app: AppIdentity
  resources: ResourcesFactory<R>
  config: ConfigFactory<R, C>
  services: ServicesFactory<R, C, S>
  middlewares: MiddlewaresFactory<C, S>
  routers: RoutersFactory<S>
}

export function defineServer<R, C, S>(
  config: ServerConfig<R, C, S>,
): Server<R, C, S>
```

> `R` / `C` / `S` 全部**从工厂返回类型推导**，调用方不写泛型。
> 关键收益：`middlewares` / `routers` 的 `ctx.services` 是**强类型 `S`** —— 治掉 account `auth.ts:85` 那种手写 `as` cast（诉求⑥）。

## 4. service 单元格式（诉求①）

```ts
/** 一个 service 值：可选实现 init / dispose */
export interface Service {
  init?(): void | Promise<void>
  dispose?(): void | Promise<void>
}
```

- `services` 返回**扁平对象**，**对象键即单元名**（用于报错定位 / 日志跟踪）。
- 框架按**对象声明序** `init()`、**逆序** `dispose()` —— 没有拓扑排序、没有依赖声明。
- **没有 `name` / `dependsOn` 字段**：名字用对象键，依赖不存在（诉求② 的正面禁止）。
- 不是 `Service` 的值（无 `init` / `dispose`）照样能放，框架只检测这两个方法。

**中间件**：返回**对象** `{ 名字: 注册函数 }`，**键即 name、键序即注册序**（`auth` 必须早于 `rateLimit` 这类约束由键序显式表达；键名避免纯数字，见 `design.md` §4.2）。中间件**不参与生命周期**（要常驻资源就放 `services`）。

## 5. 步序

```text
启动：
  1. 加载 env（框架固定）              → env
  2. resources(env)                    → R（只构造，不建连；连接惰性）
  3. config({ env, resources })        → C
  4. services({ resources, config })   → S，随后按声明序 init()
  5. middlewares({ app, services })    → 按对象键序注册
  6. routers({ app, services })        → 注册路由
  7. ready / listen

关闭：services 逆序 dispose()
```

- **`resources` 只构造不建连**：db / redis / cache 一律惰性包装，首次真正使用才连 —— 让「出 spec 不连库/Redis」结构性成立。
- **出 spec 路径**（`generateOpenApi`）：跑 1–2 与路由注册（中间件照注册，保证 schema 一致），**不跑 `config`**。

## 6. 六条诉求 → 落点对照

| 诉求 | 本设计怎么满足 |
|---|---|
| ① 约束 service 格式 + 自动 init/回收 | `Service` 接口（§4）；声明序 init / 逆序 dispose 由框架统一执行 |
| ② routers 传 services、**禁 service 互依** | `routers` ctx 有 `services`；`services` ctx **没有 services**（编译期禁止互依） |
| ③ 统一配置加载 | 独立 `config(ctx)` 槽位；时机 / 重载 / 重试由框架管（可读 resources） |
| ④ 统一错误 handler | 框架内置 `setErrorHandler`：`UserError`→400 / `SystemError`→500；业务只抛 |
| ⑤ 统一初始化数据库等类型（可自定义） | `resources(env)` 槽位：db / redis / cache 由各仓**自己构造**，框架不提供 Prisma 工厂 |
| ⑥ 类型友好 | R / C / S 全推导；`middlewares` / `routers` 的 `ctx.services: S` 强类型，消除手写 cast |

## 7. 调用方示例（account）

```ts
export const server = defineServer({
  app: { service: 'account', title: 'Taicode Account Service', version: packageJson.version },

  // 只读 env：连接串只从 env 拿；⚠️ `?schema=` 是 Prisma 约定，pg 不认 → 必须转 `--search_path=`
  resources: (env) => {
    const connectionString = env.DATABASE_URL
    const schema = new URL(connectionString).searchParams.get('schema') ?? 'public'
    return {
      database: new PrismaClient({
        adapter: new PrismaPg({ connectionString, options: `--search_path=${schema}` }, { schema }),
      }),
      redis: createRedis(env),     // 无 REDIS_URL → undefined
      cache: createCache(env),
    }
  },

  // 可读 resources（例如从库读业务配置）
  config: ({ resources }) => ({
    server: { domain: process.env.SERVER_DOMAIN },
    account: { enabled: true, serviceUrl: process.env.ACCOUNT_SERVICE_URL },
    rateLimit: { max: 600, windowMs: 60_000 },
  }),

  // 只有 resources + config：写不出「service 依赖 service」
  services: ({ resources, config }) => createServices(resources.database, resources.cache),

  // app + services + config：按对象键序注册（auth 早于 rateLimit）
  middlewares: ({ app, services, config }) => ({
    auth: (a) => createAuth({ verify: authorize(services) }).register(a),
    rateLimit: (a) => registerRateLimit(a, { max: config.rateLimit.max, windowMs: config.rateLimit.windowMs }),
  }),

  // 只有 app + services：拿不到 resources，绕不过层
  routers: ({ app, services }) => {
    app.get('/user/:id', (req) => services.user.get(req.params.id))
  },
})
```

## 8. 与现 `design.md` 的差异（逐条）

| 维度 | 现 `design.md`（旧口径） | 本口径 |
|---|---|---|
| 身份 | 顶层扁平 `service` / `title` / `version` | 收进 **`app`** 块 |
| 资源构造 | `setup(ctx: SetupContext)`（虚线） | **`resources(env)`** —— 入参从 ctx **降为纯 env**，硬切「资源→配置」方向 |
| 配置 | `loadConfig(ctx: ConfigContext<Setup>)` | **`config(ctx)`**，ctx 可读 resources |
| services ctx | 含 `app` / `readConfig` / `version` / `services`（`unknown`） | **只有 `resources` + `config`**（无 `env`、无 `services`） |
| 中间件 | `middlewares(ctx)` 对象（键即名字、键序即注册序） | **第 6 槽位**，位置在 services 后；ctx = **`app` + `services` + `config`** |
| routers ctx | 含资源包 / `readConfig` / `services` | **只有 `app` + `services`**（**无 resources**） |
| `workers` / `onReady` | 有 | **本口径未涉及**（见 §9-3） |
| 依赖声明 | `dependsOn` 已删 | 同（由 ctx 结构正面禁止） |

## 9. 待你拍板（开放问题）

1. **ctx 里要不要 `log` / `disposer`**：本文按「框架设施该给」写进去了（`resources` / `config` / `services` 给 `log`，`services` 另给 `disposer`）；若你要**绝对最小**（只有 `env` / `resources` / `config` / `services` / `app`），我去掉。
2. **`workers` / `onReady`** 要不要（后台常驻任务 / ready 后动作）。或统一收进 service 的 `init()`。
3. **`routers.ctx` 真的不给 `config` / `env` 吗**：若某路由确需配置值（如 cors origins、cookie domain），只能经 service 暴露 —— 确认这个「一律走 service」是否你要的强度。
4. **`app.service` 之外的框架内置能力**（requestId / openapi / 错误契约 / cors / cookie）**是否全锁死不留参数面**。
5. **资源「缺省」表示法**：`redis: RedisHandle | undefined`（键存在值为 undefined）还是 `false` 静态开关。
