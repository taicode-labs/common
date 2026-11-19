# 服务框架设计：defineServer 与 schema-first 路由

> 状态：**目标设计（收敛稿）**，2026-11-18。
>
> 本文是服务装配的唯一设计文档。旧的 `create-server/design.md`、其下的 `proposals/` / `research/`、
> `app/usage-server.md`、`app/layered-model.md`、`app/module-server-gaps.md` 已并入本文并删除。
>
> 关联：
> - [`../app/problems.md`](../app/problems.md)：问题基线（P1–P6）。
> - [`../app/usage-web.md`](../app/usage-web.md)：web 侧用法，未受本文影响。

---

## 0. 结论

1. **服务只有一个入口**：`defineServer(definition, { routes, plugins? })`。
2. **分层固定**：`stores → configs → clients → services → plugins → routes`。
3. **路由要抽象，但不重写 HTTP**：在 Fastify 的路由器之上做一层 schema-first 的声明式路由；
   Fastify 仍是执行引擎。
4. **路由是一个标准对象**：`defineRouter({...})` 定义一条路由（handler 是它的最后一个字段），
   `routes` 就是这些对象的数组。注册期不执行 handler、读不到 `configs` / `services` / `clients`，
   依赖只在请求期上下文里取得。出文档因此不再需要第二条装配路径，也不需要「读即抛」的代理。
5. **只有一个装配入口**：不提供第二套 API；实现内部复用任何通用执行器都只是细节，
   不从 server 包出口泄漏。

一句话：**恢复旧 `defineServer` 的分层写法，把 `assemble` 里的路由换成声明式路由表，其余 Fastify 能力仍留在 `plugins` 逃生口。**

---

## 1. 目标与非目标

### 目标

- 一个服务文件能读完全部装配：身份、存储、配置、客户端、服务、路由。
- 层顺序由框架固定；每层的 `uses` 只能引用允许的层，写错层在定义处就是编译错误（§3.2）。
- 路由的 **schema、类型、校验、序列化、OpenAPI、权限目录** 来自同一份声明。
- 测试与生产走同一套装配；测试套件是框架成品，不是各仓手写。
- 出文档不启动服务、不连接任何外部资源。

### 非目标

- 不重写 HTTP 服务器、不替换 Fastify 的路由匹配与插件生态。
- 不做 DI 容器、不做模块目录扫描、不做运行时动态加路由。
- 不提供第二套装配 API；`plugins` 是逃生口，不是第二条主路径。
- 不为「只测一个 service」另开轻量装配。

### 问题基线对照

| 问题 | 本设计的落点 |
|---|---|
| P3 依赖不是一等 | 四层固定；模块之间通过 `uses` 显式引用（store / config / client / service 各有允许范围）；不再要求逐资源模块化 |
| P4 三条装配路径 | `defineServer` 唯一入口；`startServer` / `createTestServer` / `generateOpenApi` 共享同一份定义与同一份路由表 |
| P5 生命周期归属 | 生命周期只在模块单元上；配置刷新与限流计数是框架内部设施，不出现在业务面 |
| P6 HTTP 游离在图外 | 路由是声明式数据，进入定义本身；`plugins` 只能挂钩子，不能注册路由 |

P3 的精度是有意让步：模块粒度粗（一个 store、一个 service），但依赖不省略——`uses` 同时是
类型来源与装配来源，且只按「层 + 数组顺序」解析，不做拓扑排序（§3.2）。

---

## 2. 对外 API 总览

```ts
export function defineServer<
  Env = object,
  Stores extends readonly StoreUnit[] = [],
  Configs extends readonly ConfigUnit[] = [],
  Clients extends readonly ClientUnit[] = [],
  Services extends readonly ServiceUnit[] = [],
>(
  definition: ServerDefinition<Env, Stores, Configs, Clients, Services>,
  surfaces: ServerSurfaces<Configs, Clients, Services>,
): Server<Env, Stores, Configs, Clients, Services>

export interface ServerSurfaces<
  Configs extends readonly ConfigUnit[],
  Clients extends readonly ClientUnit[],
  Services extends readonly ServiceUnit[],
> {
  /** 唯一的路由面：一个 Router 就是一条路由 */
  routes: readonly Router[]
  /** Fastify 逃生口：只挂钩子 / 装饰器 / onReady，不得注册路由 */
  plugins?: (app: AppInstance, ctx: PluginContext<Configs, Clients, Services>) => void | Promise<void>
}

export function defineStore<Name extends string, Value>(
  definition: StoreDefinition<Name, Value>,
): StoreUnit<Name, Value>
export function defineConfig<Name extends string, Value, Uses extends readonly StoreUnit[] = []>(
  definition: ConfigDefinition<Name, Value, Uses>,
): ConfigUnit<Name, Value>
export function defineClient<
  Name extends string,
  Value,
  Uses extends readonly (StoreUnit | ConfigUnit)[] = [],
>(definition: ClientDefinition<Name, Value, Uses>): ClientUnit<Name, Value>
export function defineService<
  Name extends string,
  Value,
  Uses extends readonly (StoreUnit | ConfigUnit | ClientUnit | ServiceUnit)[] = [],
>(definition: ServiceDefinition<Name, Value, Uses>): ServiceUnit<Name, Value>

export function defineRouter<
  Request extends RequestSchemas,
  ResponseSchema extends ZodType,
  Uses extends RouteUses = [],
>(definition: RouterDefinition<Request, ResponseSchema, Uses>): Router<Uses>

export function startServer(server): Promise<AppInstance>
export function generateOpenApi(server): Promise<OpenApiDocument>
export function createTestServer(server): Promise<TestServer>
```

四个**模块构建器**形状一致：`name` + `uses` + `create` + 可选生命周期；差异只有「`uses` 能引用哪些层」
与「`create` 的 ctx 里除 `uses` 视图外还有什么」（§3.2）。槽位只接收它们的数组，按数组顺序构造，
按逆序清理。`defineRouter` 是第五个构建器：只有 `uses` + `handler`，没有 `create`，也没有生命周期。

`defineServer` 是**纯定义**：不建连、不启动、不读配置。三个入口消费同一份定义：

| 入口 | 做什么 | 返回 |
|---|---|---|
| `startServer(server)` | 按数组顺序构造单元、跑 `init`、装 core / 插件 / 路由、`ready`、基线任务、testdata、`listen` | `Promise<AppInstance>` |
| `generateOpenApi(server)` | 只读 `routes` 与系统路由，生成 OpenAPI；不构造任何槽位、不启动服务 | `Promise<OpenApiDocument>` |
| `createTestServer(server)` | 与 `startServer` 同一套步序，去掉 `listen` 与信号处理器，末尾装载 `testdata/` | `Promise<TestServer>` |

覆盖全部槽位与三个入口的完整示例见 [§12](#12-完整示例)。

---

## 3. 定义与槽位

### 3.1 形状

```ts
export interface ServerDefinition<
  Env,
  Stores extends readonly StoreUnit[],
  Configs extends readonly ConfigUnit[],
  Clients extends readonly ClientUnit[],
  Services extends readonly ServiceUnit[],
> {
  app: AppIdentity
  roles?: readonly PermissionRoleDefinition[]
  stores: Stores
  configs: Configs
  clients?: Clients
  services: Services
}
```

四类模块都由单元数组推导：框架按每个单元的 `name` 聚成 `ctx.stores` / `ctx.configs` / `ctx.clients` /
`ctx.services` 视图，`ctx.stores.database` 读到的就是 `PrismaClient` 本身，不是单元包装。
视图里有谁由消费方自己的 `uses` 决定——**声明什么，就只拿到什么**（§3.2）。

```ts
// 每个单元在自己的文件里定义（§3.3–§3.6 / §4.2）；这里只按层组装
export const server = defineServer(
  {
    app: {
      service: 'account',
      title: 'Taicode Account Service',
      version: packageJson.version,
    },
    roles: [
      { key: 'account.basic', name: '基础用户', description: '…', global: true },
    ],

    stores: [databaseStore, cacheStore],
    configs: [serverConfig, upstreamConfig, noticeConfig],
    clients: [upstreamClient, mailerClient],
    services: [permissionService, accountService, billingService, noticeService, dispatcherService],
  },
  {
    routes: [getAccountRouter, listAccountsRouter, createAccountRouter, deleteAccountRouter],
    plugins: (app, ctx) => {
      app.addHook('onRequest', async request => {
        request.log.debug({ requestId: request.id }, 'incoming')
      })
      ctx.onReady(async () => {
        await ctx.services.permission.registerOperations()
      })
    },
  },
)
```

### 3.2 `uses` 规则：每层能引用什么

层顺序不变，`uses` 只决定「这一层能引用哪些层」。`ctx` 里只有 `uses` 声明的模块（按 `name` 聚合），
外加该层固定的 `env` / `log`：

| 序 | 层 | 形态 | `uses` 可引用 | 固定 ctx | 必填 |
|---|---|---|---|---|---|
| 0 | `stores` | `StoreUnit[]` | ——（只拿 `env` / `log`） | `env`、`log` | 是 |
| 1 | `configs` | `ConfigUnit[]` | `stores` | `env`、`log` | 是 |
| 2 | `clients` | `ClientUnit[]` | `stores`、`configs` | `log` | 否（省略 = `[]`） |
| 3 | `services` | `ServiceUnit[]` | `stores`、`configs`、`clients`、`services` | `log` | 是 |
| 4 | `plugins` | 单个函数 | ——（不写 `uses`） | `app`、`log`、config / clients / services 视图、`onReady` | 否 |
| 5 | `routes` | `Router[]` | `configs`、`clients`、`services` | 无：请求期才有 ctx | 是（可为 `[]`） |

五条硬规则：

1. **声明什么，就只拿到什么**。`uses` 的元素按 `name` 出现在 `ctx` 上；没声明的模块在类型上不存在，
   也没有「顺手从整个视图里拿」的入口。
2. **只能向后引用**。`uses` 里的单元必须属于本层或更早的层；同层只能引用数组里排在前面的，
   「声明序即依赖序」，不做拓扑排序。注册与顺序都在启动期逐条校验，错误信息带两端名字。
3. **层决定 `uses` 的元素类型**。`defineClient` 引用 service、`defineRouter` 引用 store 这类写法
   在定义处就是编译错误，不是启动期才发现。
4. **连接串只在 `stores` 里从 `env` 读**。`configs` 的 ctx 也有 `env`（`SERVER_DOMAIN`、外部服务地址
   这类引导期配置），但 `DATABASE_URL` / `REDIS_URL` 是引导期约定，不得来自业务配置。
5. **`plugins` 没有 `stores` / `env`；`routes` 连 `stores` 也没有**。装配期只能穿过 `services`，
   路由层只能穿过 `services` / `clients` / `configs`——两者都绕不过层直连数据层。
   `routes` 还是静态数组，注册期不执行 handler，这条让出文档路径结构性安全（见 §4.7、§10 D3）。

### 3.3 `stores`

一条存储一个 `StoreUnit`，`name` 就是 `ctx.stores` 的键：

```ts
export const databaseStore = defineStore({
  name: 'database',
  create: ({ env }) => new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) }),
  init: database => database.$connect(),
  clean: database => truncateAll(database),
  dispose: database => database.$disconnect(),
  classifyError: error => (isPrismaError(error) ? new SystemError('DATABASE_ERROR') : null),
})
```

- `create` 只构造、不建连；连接动作写进 `init`。
- 生命周期回调都收到 `create` 的返回值，单元文件因此自洽，不需要在 `defineServer` 处再写闭包。
- 可选存储让 `create` 返回 `undefined`，`ctx.stores.cache` 的类型就是 `Cache | undefined`；不按 env 过滤数组。
- 存储错误分类由单元自己的 `classifyError` 声明；框架按数组顺序串成链，第一个非 `null` 生效。
- 没有 `uses`：存储只拿 `env` / `log`，不读任何模块（§3.2）。
- `name` 在 `stores` 内唯一；重复在启动期报错。

### 3.4 `configs`

配置是模块，不是「一个函数」：一个服务可以有多个配置单元，各有 `name`，互不覆盖。

```ts
// configs/server.ts
export const serverConfig = defineConfig({
  name: 'server',
  create: ({ env }) => ({
    domain: env.SERVER_DOMAIN,
    rateLimit: { limit: 300, window: 60 },
  }),
})

// configs/upstream.ts —— 配置本身可以来自 store
export const upstreamConfig = defineConfig({
  name: 'upstream',
  uses: [databaseStore],
  create: async ({ stores }) => ({
    baseUrl: await readUpstreamBaseUrl(stores.database),
    timeoutMs: 5_000,
  }),
})
```

- `ctx.configs.<name>` 就是该单元的 `create` 返回值；`server` 与 `upstream` 各占一个键。
- 首份在装配期 `await`；之后每个单元按内部固定节拍（60s）各自重跑，成功一次就原子替换自己那一份。
- 视图是**稳定、深层 Proxy 活视图**：`ctx.configs.upstream.baseUrl` 任意深度读取都回到当前一份。
- config 单元的 ctx 只有 `env` / `log` 和 `uses` 里的 stores；config / clients / services 视图都是空的，
  也没有 `app`。
- 配置单元的 `create` 会被重复执行，因此不要在每次重跑里登记不可累积的清理；定时器归框架自己管。
- 业务侧没有「手动刷新配置」入口。测试复位末尾的那次重跑是框架内部通道，不是公开 API。
- `name` 在 `configs` 内唯一；重复在启动期报错。

### 3.5 `clients`

```ts
export const upstreamClient = defineClient({
  name: 'upstream',
  uses: [upstreamConfig],
  create: ({ configs, log }) =>
    createHttpClient({
      baseUrl: configs.upstream.baseUrl,
      log,
      timeoutMs: configs.upstream.timeoutMs,
    }),
  dispose: http => http.close(),
})
```

- 地址 / 凭证来自声明的 config（`uses` 里写 `upstreamConfig`，ctx 上才有 `configs.upstream`），
  在 `services` 之前构造一次，多个 service / 插件共享同一实例。
- `uses` 只能引用 stores 与 configs；client 之间不能互相引用。
- 框架一个字节都不读 `clients`；它的意义就是「在 `services` 之前构造好」。
- 省略即空数组，不写 `clients: []` 也可以。
- 语义分界：`stores` 是我们拥有的基础设施（连接串来自 env），`clients` 是我们调用的外部服务（地址 / 凭证来自业务配置）。

### 3.6 `services`

```ts
export const accountService = defineService({
  name: 'account',
  uses: [databaseStore, cacheStore],
  create: ({ stores, log }) =>
    createAccountService({ database: stores.database, cache: stores.cache, log }),
})

export const billingService = defineService({
  name: 'billing',
  uses: [accountService, databaseStore],
  create: ({ services, stores, log }) =>
    createBillingService({ account: services.account, database: stores.database, log }),
})
```

- `create` 的 ctx 有 `log` 和 `uses` 里各层的视图：`stores` / `configs` / `clients` / `services`；
  哪一层没在 `uses` 里出现，那一层视图就是空的，没有键可读。
- `uses` 里写的是单元对象本身；它在视图上以对方的 `name` 出现。依赖必须排在数组前面，
  否则启动期报错——**声明序即依赖序**，不做拓扑排序。
- 只拿到 `uses` 里写明的模块；数组里其它服务、其它配置在类型上不存在。
- 有副作用的服务（消费者、定时器）在单元上写 `init` / `dispose`，拿到的就是 `create` 的返回值。
- `create` 必须返回对象；返回原始类型在定义处就是编译错误，防止把配置塞进服务槽。

### 3.7 模块生命周期

四类模块共用一个形状，`Kind` 只决定 `uses` 与 `create` ctx 的可见范围（§3.2）：

```ts
export type ModuleKind = 'store' | 'config' | 'client' | 'service'

export interface ModuleUnit<Kind extends ModuleKind, Name extends string, Value> {
  readonly kind: Kind
  /** 保留字面量类型：视图的键就是它 */
  readonly name: Name
  /** 仅类型：`create` 的返回值，视图解包用 */
  readonly value?: Value
}

export type StoreUnit<Name extends string = string, Value = unknown> = ModuleUnit<'store', Name, Value>
export type ConfigUnit<Name extends string = string, Value = unknown> = ModuleUnit<'config', Name, Value>
export type ClientUnit<Name extends string = string, Value = unknown> = ModuleUnit<'client', Name, Value>
export type ServiceUnit<Name extends string = string, Value = unknown> = ModuleUnit<'service', Name, Value>

/** 每层允许的 `uses` 元素；写错层在定义处就是编译错误 */
export interface ModuleUses {
  store: never
  config: StoreUnit
  client: StoreUnit | ConfigUnit
  service: StoreUnit | ConfigUnit | ClientUnit | ServiceUnit
}

/** 按 `name` 聚合 `uses` 里声明的模块；没声明的键在类型上不存在 */
export type ViewOf<Uses extends readonly ModuleUnit<any, any, any>[], Kind extends ModuleKind> = {
  readonly [U in Uses[number] as U extends ModuleUnit<Kind, any, any> ? U['name'] : never]:
    U extends ModuleUnit<any, any, infer Value> ? Value : never
}

/** `create` 的 ctx：固定部分 + `uses` 推出的视图；未声明的层没有键可读 */
export type ModuleContext<
  Kind extends ModuleKind,
  Uses extends readonly ModuleUnit<any, any, any>[],
> = {
  readonly log: LoggerLike
  /** 只有 store / config 的 ctx 有 env */
  readonly env: Kind extends 'store' | 'config' ? AppEnv : never
  readonly stores: ViewOf<Uses, 'store'>
  readonly configs: ViewOf<Uses, 'config'>
  readonly clients: ViewOf<Uses, 'client'>
  readonly services: ViewOf<Uses, 'service'>
}

export interface ModuleDefinition<
  Kind extends ModuleKind,
  Name extends string,
  Value,
  Uses extends readonly ModuleUnit<any, any, any>[] = [],
> {
  name: Name
  /** 只能写本层允许的层（§3.2 第 3 条） */
  uses?: Uses & readonly ModuleUses[Kind][]
  create(ctx: ModuleContext<Kind, Uses>): Value | Promise<Value>
  init?(value: Value): void | Promise<void>
  clean?(value: Value): void | Promise<void>
  dispose?(value: Value): void | Promise<void>
  classifyError?(error: unknown): ClassifiedError | null
}

export type StoreDefinition<Name extends string, Value> = ModuleDefinition<'store', Name, Value>
export type ConfigDefinition<Name extends string, Value, Uses extends readonly StoreUnit[] = []> =
  ModuleDefinition<'config', Name, Value, Uses>
export type ClientDefinition<
  Name extends string,
  Value,
  Uses extends readonly (StoreUnit | ConfigUnit)[] = [],
> = ModuleDefinition<'client', Name, Value, Uses>
export type ServiceDefinition<
  Name extends string,
  Value,
  Uses extends readonly (StoreUnit | ConfigUnit | ClientUnit | ServiceUnit)[] = [],
> = ModuleDefinition<'service', Name, Value, Uses>

/** 路由的 `uses`：不给 store */
export type RouteUses = readonly (ConfigUnit | ClientUnit | ServiceUnit)[]

// `defineService({ name: 'account', … })` 返回 ServiceUnit<'account', Value>：
// 名字留在类型里，`uses: [serverConfig, accountService, billingService]` 就直接聚成
// `ctx.configs.server` / `ctx.services.account` / `ctx.services.billing`，
// 声明了什么才有哪个键，没声明的连键都不存在。
```

| 方法 | 谁调 | 何时 | 做什么 |
|---|---|---|---|
| `create` | 框架 | 进入该槽位时；数组顺序 | 构造对象，不建连、不订阅 |
| `init` | 框架（运行期入口） | `create` 之后、下一槽位之前；数组顺序 | 建连 / 迁移 / 起 timer / 起 consumer |
| `clean` | 框架（仅测试入口） | `reset()` / `reprovision()` 最前面，连接还活着 | 清数据行 / 缓存 / 缓冲；句柄保持可用 |
| `dispose` | 框架（关闭流程） | 阶段内数组逆序 | 断连 / 停 timer / 释放句柄 |
| `classifyError` | 响应层（仅 `stores`） | 请求出错时按数组顺序短路 | 认领本存储错误域，返回 `SystemError` 或 `null` |

- 没有 `setup`，没有 `ctx.disposer`，没有 `registerClassifyError`。
- `clean()` 必须可复用：调用后等价于 `init()` 刚结束。把单元置于终态的清理只属于生产关闭。
- `reset()` 不重跑 `init()`；基线数据由 `onReady` 任务重放，因此那些任务必须幂等。
- 四个构造器形状相同，分开命名只为让调用点自己说明生命周期属于哪一层；`defineRouter` 只有 `uses` + `handler`，没有生命周期。
- `StoreDefinition` / `ConfigDefinition` / `ClientDefinition` / `ServiceDefinition` 都是
  `ModuleDefinition<Kind, Name, Value, Uses>` 的别名；`Kind` 决定 `uses` 能写什么、`create` 的 ctx 里除视图外还有什么。
- `name` 在同一层内唯一；视图按 `name` 聚合并解包，消费方读 `ctx.stores.database` 拿到的是 `PrismaClient` 本身。

---

## 4. 路由：schema-first 的声明式路由

### 4.1 为什么抽象

Fastify 的路由本身很快，问题在**注册面**：

| 维度 | 裸 Fastify | 本设计 |
|---|---|---|
| 注册方式 | `app.get(path, { schema }, handler)`，命令式、有副作用 | `routes: [getAccountRouter, …]`，一条路由一个 `defineRouter` 对象 |
| schema | 可选，且与 handler 类型分离 | 必填；params / query / body / response 从 schema 推导类型 |
| 元信息 | `operationId` / `tags` 塞在 `schema` 里，漏写只在启动期报错 | 一等字段；`operationId` / `summary` 必填，`tags` 由路径推导 |
| 权限与访问 | `routerSchema()` 手工产出 `x-permissions`；`config.accessControls` 是另一个无类型袋子 | 一个 `access` 字段同时回答「要不要登录」与「谁能调」 |
| 限流 | `config.rateLimit` 无类型袋子 | `rateLimit` 字段 |
| 出文档 | 依赖已注册的 Fastify 实例；第二条装配路径 | 同一份路由表；不启动服务 |
| 测试 | 需要 boot 实例才能检查路由 | 路由表可单独检查 |
| 逃生 | 全部 Fastify 能力 | 显式 `raw()`；其余能力在 `plugins` |

抽象的是**声明与注册**，不是 HTTP 引擎：路径匹配、参数解析、请求生命周期仍由 Fastify 负责。

### 4.2 路由定义：一个对象就是一条路由

```ts
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/** 角色 key：与 `definition.roles[].key`、`AuthUser.roles` 是同一套词汇 */
export type RoleKey = string

/**
 * 「谁能调」——一条路由只回答这一个问题。
 *
 * - `'public'`：不需要登录
 * - `'authenticated'`：登录即可，不绑定角色
 * - `{ roles }`：登录，且由权限中心按角色 key 判定；`[]` = 不自动绑定任何角色
 * - `{ securityCode: true, roles? }`：在登录之上再加安全码
 * - `{ ignorePermission: true, roles? }`：登录但跳过权限中心判定（系统 / 内部调用）
 */
export type RouterAccess =
  | 'public'
  | 'authenticated'
  | { readonly roles: readonly RoleKey[] }
  | { readonly securityCode: true; readonly roles?: readonly RoleKey[] }
  | { readonly ignorePermission: true; readonly roles?: readonly RoleKey[] }

/** zod schema → 输出类型 */
type InferSchema<S> = S extends ZodType<infer Output> ? Output : undefined

/** `request` 上声明了某个键才推导，没声明就是 `undefined` */
type InferKey<R extends RequestSchemas, K extends keyof RequestSchemas> =
  R extends Record<K, infer S> ? InferSchema<S> : undefined

export interface RequestSchemas {
  params?: ZodType
  query?: ZodType
  headers?: ZodType<Record<string, string | undefined>>
  body?: ZodType
}

/**
 * 泛型参数是 **schema 本身**，不是它的输出类型。
 *
 * handler 的输入与返回都从这两个 schema 推出来：`request.params` 换掉，`request.params` 的类型就跟着变；
 * `response` 换掉，handler 的返回值不对就编译不过。若泛型写成 `Params, Query, Body, Response`，
 * 它们与 schema 之间只是「两边都能推」的约束，写错一处可能双双退化，而不是报错。
 */
export interface RouterDefinition<
  Request extends RequestSchemas,
  ResponseSchema extends ZodType,
  Uses extends RouteUses = [],
> {
  // —— 接口身份 ——
  method: HttpMethod
  /** 完整路径，含业务前缀；Fastify 的 :param / * 语法 */
  path: string
  /** 必填，全局唯一；文档的 operationId，也是测试里定位路由的键 */
  operationId: string
  /** 必填，一句话；文档 summary 与权限目录里的操作摘要就是它 */
  summary: string
  /** 可选：一句话说不完时才写，不要和 `summary` 互为回声 */
  description?: string
  /** 可选：省略时取路径第一段（`/accounts/:id` → `['accounts']`） */
  tags?: readonly string[]

  // —— 谁能调 ——
  access: RouterAccess

  // —— 依赖 ——
  /** 只写这条路由用到的 configs / clients / services；ctx 上只出现这些名字（§3.2） */
  uses?: Uses

  // —— 输入输出 ——
  request?: Request
  response: ResponseSchema     // 必填：没有它就没有序列化与类型
  status?: 200 | 201

  // —— 运维 ——
  rateLimit?: RateLimitRule | false

  // —— 实现 ——
  handler: (
    request: RouteRequest<
      InferKey<Request, 'params'>,
      InferKey<Request, 'query'>,
      InferKey<Request, 'body'>
    >,
    ctx: RouteContext<Uses>,
  ) => HandlerReturn<InferSchema<ResponseSchema>>
}

/** handler 的合法返回：数据 / 201 包装 / 显式接管响应；`async` 时整体再包一层 Promise */
export type HandlerReturn<Response> =
  | Response
  | Created<Response>
  | RawResponse
  | Promise<Response | Created<Response> | RawResponse>

/** 只由 `created()` 产出；带上 `response` 的类型，`created()` 的参数写错就编译不过 */
declare const createdBrand: unique symbol
export interface Created<Response> {
  readonly [createdBrand]: Response
}

/** 纯数据：不读 env、不构造任何东西，可以在任何环境求值 */
export function defineRouter<
  Request extends RequestSchemas,
  ResponseSchema extends ZodType,
  Uses extends RouteUses = [],
>(definition: RouterDefinition<Request, ResponseSchema, Uses>): Router<Uses>
```

依赖写在路由上，`ctx` 的类型从 `uses` 推导——不需要项目级绑定，也不需要 `defineRouter` 的调用方知道装配了什么：

```ts
// packages/account/source/routes/get-account.ts
import { defineRouter, z } from '@taicode/common-server'

import { accountService } from '../services/account.js'

export const getAccountRouter = defineRouter({
  method: 'GET',
  path: '/accounts/:id',
  operationId: 'getAccount',
  summary: '读取账户',
  description: '按 id 返回账户详情',
  access: { roles: ['account.basic'] },
  uses: [accountService],
  request: { params: z.object({ id: z.string().uuid() }) },
  response: accountSchema,
  handler: async ({ params }, { services }) => services.account.get(params.id),
})
```

```ts
// packages/account/source/routes/create-account.ts
import { created, defineRouter, z } from '@taicode/common-server'

import { accountService } from '../services/account.js'

export const createAccountRouter = defineRouter({
  method: 'POST',
  path: '/accounts',
  operationId: 'createAccount',
  summary: '创建账户',
  description: '创建后返回完整账户',
  access: { roles: ['account.admin'] },
  uses: [accountService],
  request: { body: createAccountSchema },
  response: accountSchema,
  handler: async ({ body }, { services }) => created(await services.account.create(body)),
})
```

装配处就是数组：

```ts
routes: [getAccountRouter, createAccountRouter, deleteAccountRouter]
```

- `ctx.services.account` 之所以有类型，是因为 `uses` 里有 `accountService`；没声明的模块在类型上不存在。
- `uses` 的元素类型按 `defineRouter` 收窄：只能写 config / client / service，写 store 在定义处就是编译错误。
- 用到一个没注册的单元，启动期报错并带两端名字——装配关系不靠猜（§3.2）。
- `uses` 只是对象引用，`Router` 仍是纯数据；注册期不执行 handler，也不构造任何单元。

字段顺序就是阅读顺序：**接口身份 → 谁能调 → 依赖 → 输入输出 → 运维 → 实现**。看一个对象时先知道
「这是什么接口、谁能调」，再看契约，最后才是实现。

字段按职责分组，每组只有一个归属，没有第二处可写：

- 接口身份：`method` / `path` / `operationId` / `summary` / `description` / `tags`。只有 `operationId`
  与 `summary` 必填——前者是全局唯一的键，后者是文档与权限目录里的那一行；`description` 只在一句话
  说不完时才写，`tags` 缺省由路径第一段推导，不让同一个值在每条路由上抄一遍。
- `access`：权限与登录要求。不再有独立的 `permissions` 字段——「要不要登录」和「谁能调」本来就是
  同一个问题的两半，拆成两个字段只会写出 `permissions: []` + `access: 'public'` 这类互相矛盾的值。
- `uses`：这条路由用到的 config / client / service。它同时是依赖声明和 `ctx` 的类型来源，
  不是可选的「顺手写一下」——没有它，`ctx.services` 里就什么都没有。
- `request` / `response` / `status`：输入输出契约。
- `rateLimit`：只影响运行期计数，与文档、权限无关。

规则：

- **路径写全**：没有 `group` / `prefix`，`/accounts/:id` 在文件里就能直接搜到。代价是前缀重复；
  收益是「一条路由一个文件、URL 与文件一一对应」，且路由表不再依赖装配顺序拼接。
- **`operationId` 必填且全局唯一**；`method + path` 重复在注册期报错，错误信息带两个 `operationId`。
- **handler 的输入与返回都由 schema 决定**：`request` 里声明了什么，`params` / `query` / `body` 就是什么；
  返回值必须是 `response` 的输出类型（或 `created()` / `raw()`）。写错是编译错误，不是运行期才发现。
- **Router 是纯数据**：`handler` 只是闭包，注册期不执行，因此出文档 / 生成前端类型 / 核对权限目录都只读数组。
- **数组顺序即路由表顺序**，只影响 `testServer.routes` 的呈现与 OpenAPI 的输出顺序，不影响匹配。
- 路径语法就是 Fastify 的 `:param` / `*`；不发明第二套。
- `routes` 是唯一的路由注册面；`plugins` 里注册路由会被 `onRoute` 守卫拒绝。

### 4.3 Handler 的两个参数

```ts
export interface RouteRequest<Params, Query, Body> {
  readonly params: Params
  readonly query: Query
  readonly body: Body
  readonly headers: Record<string, string | undefined>
  readonly method: string
  readonly url: string
  readonly ip: string
  /** 逃生口：需要 Fastify 原生能力时使用 */
  readonly raw: FastifyRequest
}

export interface RouteContext<Uses extends RouteUses> {
  /** 稳定 Proxy 活视图：配置刷新后自动读到新值；只含 `uses` 里声明的 config 单元 */
  readonly configs: ViewOf<Uses, 'config'>
  readonly clients: ViewOf<Uses, 'client'>
  readonly services: ViewOf<Uses, 'service'>
  readonly log: LoggerLike
  readonly requestId: string
  readonly user: AuthUser | undefined
  readonly token: string | undefined
  setCookie(name: string, value: string, options?: CookieSerializeOptions): void
  header(name: string, value: string): void
}
```

- **第一个参数是输入**：`params` / `query` / `body` 的类型由 `request` 里声明的 zod schema 推导，没声明的字段是 `undefined`；schema 与 handler 对不上是编译错误，不是运行期才发现。
- **第二个参数是运行期上下文**：只有 handler 请求期才存在。声明期拿不到，出文档路径也不会构造；三块视图由路由自己的 `uses` 推出（§4.2），`ctx` 上没有 `stores`。
- **返回普通数据**：框架套成功信封、按 `response` schema 序列化；返回值类型就是 `z.infer<typeof response>`。
- **`created(data)`**：HTTP 201，信封仍是 `SUCCESS`；`data` 必须匹配 `response`，返回类型是 `Created<InferSchema<ResponseSchema>>`。
- **`raw(reply => ...)`**：跳过信封与序列化，用于 SSE / 流 / 文件 / 自定义 `content-type` / 204；这是唯一不参与类型校验的返回口。
- **抛错**：`UserError` → 400，`SystemError` → 500，zod → 400，未知 → 500；路由层不自己映射状态码。

两个返回包装的签名：

```ts
export function created<Response>(data: Response): Created<Response>
export function raw(respond: (reply: FastifyReply) => void | Promise<void>): RawResponse
```

`created` 的 `Response` 由调用处的返回类型约束决定：写成 `created(wrongShape)` 时，`Created<wrongShape>` 不是 `HandlerReturn<实际 Response>` 的分支，编译失败。

### 4.4 校验、序列化、信封

每条 Router 在启动期被编译成 Fastify 的 `routeOptions`：

```ts
app.route({
  method,
  url: path,
  schema: {
    operationId,
    summary,
    description,
    // tags 省略时由路径第一段推导，同组路由不用各抄一遍
    tags: tags ?? deriveTags(path),
    // 线格式不变：权限中心读的仍是角色 key 数组 x-permissions
    'x-permissions': toRoleKeys(access),
    params: request?.params,
    querystring: request?.query,
    headers: request?.headers,
    body: request?.body,
    response: { [status ?? 200]: responseEnvelopeSchema(response) },
  },
  config: {
    accessControls: toAccessControls(access),
    rateLimit,
    [ROUTE_BRAND]: true,
  },
  handler: runRouteHandler,
})
```

注册期只有三条归一规则：

```ts
/** tags 缺省时取路径第一段：`/accounts/:id` → `['accounts']` */
function deriveTags(path: string): string[] {
  const segment = path.split('/').find(Boolean)
  return segment ? [segment] : []
}

/** 角色 key 只出现在 `{ roles }` / `{ securityCode }` / `{ ignorePermission }` 里 */
function toRoleKeys(access: RouterAccess): readonly RoleKey[] {
  return typeof access === 'object' ? (access.roles ?? []) : []
}

function toAccessControls(access: RouterAccess): AccessControl[] {
  if (access === 'public') return ['NoLoginRequired']
  if (access === 'authenticated') return []
  if ('securityCode' in access) return ['RequiredSecurityCode']
  if ('ignorePermission' in access) return ['IgnorePermission']
  return []
}
```

- `request` 的四个 schema 直接交给 `fastify-type-provider-zod` 的 validator；校验失败由统一错误处理映射成 400 `INVALID_INPUT`。
- `response` 是**数据 schema**，路由层自动套上 `{ status: 'SUCCESS', message: 'ok', data }` 信封后再交给 serializer。
- 信封与错误映射属于 core，业务不可替换（§6）。
- `operationId` / `summary` / `description` 原样进 schema；`tags` 缺省时按路径推导。`installRouteSchemaGuard` 因此不会因为「业务忘写元信息」而在启动期失败。
- `x-permissions` / `accessControls` 只由 `access` 编译而来，业务不会再手写这两个字段。

### 4.5 权限与访问控制

「谁能调」只有 `access` 一个声明处。注册期按 §4.4 的映射拆成两份交给 Fastify：

| `access` | 需要登录 | `x-permissions` | `accessControls` |
|---|---|---|---|
| `'public'` | 否 | `[]` | `['NoLoginRequired']` |
| `'authenticated'` | 是 | `[]` | `[]` |
| `{ roles }` | 是 | `roles` | `[]` |
| `{ securityCode: true, roles? }` | 是 | `roles ?? []` | `['RequiredSecurityCode']` |
| `{ ignorePermission: true, roles? }` | 是 | `roles ?? []` | `['IgnorePermission']` |

**为什么合并成一个字段**：旧的 `permissions` + `access` 是两个正交的平级字段，能写出互相矛盾的值
（`permissions: []` + `access: 'public'`），读一条路由要在两处拼出完整策略。现在三种「没有角色」的
情形各自有名字——不登录、登录即可、登录但跳过判定——类型上就写不出矛盾组合。

**为什么叫 `roles` 不叫 `permissions`**：同一个 key 在 `definition.roles[].key`、`AuthUser.roles`
里都叫角色，唯独路由上叫 `permissions`，读的人得在脑子里做一次翻译。现在路由上也写 `roles`，
只在写给权限中心的线格式处沿用 `x-permissions`（那是既有协议，不改）。

- `roles` 的元素是**角色 key**，命中后由权限中心完成判定；`[]` 表示不自动绑定任何角色（只有管理员能调）。
- `'authenticated'` 与 `{ roles: [] }` 编译结果完全相同，前者只是给人读的简写。
- 角色元数据只在 `definition.roles` 声明一次；路由上只写 key 引用。
- 权限目录的唯一来源仍是 OpenAPI 文档；路由层保证每条路由都出现在文档里，因此不会出现「接口活着、权限系统里没有」。

### 4.6 限流

- 省略 `rateLimit`：使用 `server` 配置单元里的 `rateLimit`，请求期现读，配置刷新即生效。
- `rateLimit: false`：这条路由不限制。
- `rateLimit: { limit, window, keys? }`：整条覆盖默认，不合并字段。
- 计数状态由框架自持；`reset()` 归零，`close()` 释放定时器。

### 4.7 路由表与 OpenAPI

路由层在注册时收集 `RouteRecord[]`：

```ts
export type RouteAccessMode = 'public' | 'authenticated' | 'securityCode' | 'ignorePermission'

/** 归一后的访问策略：声明期的字符串简写被展开成 mode，角色 key 单独列出 */
export interface RouteAccessRecord {
  readonly mode: RouteAccessMode
  readonly roles: readonly RoleKey[]
}

export interface RouteRecord {
  readonly method: HttpMethod
  readonly path: string
  readonly operationId: string
  readonly access: RouteAccessRecord
  readonly source: 'system' | 'business'
}
```

- `generateOpenApi(server)` 创建一个**最小 Fastify 实例**（`logger: false`，只装 schema + swagger），
  把 `server.routes` 这个静态数组里的每条 Router 编译注册，再注册系统路由，最后 `ready()` + `swagger()`。
- 它**不构造** `stores` / `configs` / `clients` / `services`，也不执行 `plugins`；`handler` 一次都不会被调用。
- 路由声明期读不到运行期依赖（§3.2 第 5 条），所以不需要「读即抛」代理，也不会因为缺配置失败。
- 文档与运行时使用**同一个** `routes` 数组，不存在「生产一套、文档一套」的漂移。
- `testServer.routes` 暴露同一份 `RouteRecord[]`，测试可以直接断言「每条业务路由都有权限声明」。

### 4.8 与 Fastify 的关系

- 路由层只调用 `app.route(...)`；参数匹配、通配符、HTTP 方法处理仍由 Fastify 完成。
- 业务需要 hook / decorator / 自定义插件时，用 `plugins`；需要完全接管响应时，用 `raw`。
- `plugins` **不得注册路由**：core 的 `onRoute` 守卫会检查 `ROUTE_BRAND`，缺失即启动失败
  （`OPTIONS` 与 `HEAD` 按方法豁免，供 CORS 预检与 Fastify 自动派生使用）。
- 第三方插件如果自带路由（静态文件、GraphQL 等），必须适配成路由定义，或在 `plugins` 里明确使用
  `raw` 路径；这是「所有路由都进文档 / 权限目录」的代价。
- 框架内置插件用 `fastify-plugin` 跳出封装，保证钩子覆盖根上下文里的业务路由；业务自写的全局插件同样用
  `fastify-plugin`，这是 Fastify 生态的通行写法。

---

## 5. `plugins`：只挂钩子，不挂路由

```ts
export interface PluginContext<
  Configs extends readonly ConfigUnit[],
  Clients extends readonly ClientUnit[],
  Services extends readonly ServiceUnit[],
> {
  readonly log: LoggerLike
  readonly configs: ViewOf<Configs, 'config'>
  readonly clients: ViewOf<Clients, 'client'>
  readonly services: ViewOf<Services, 'service'>
  onReady(task: () => Promise<void>): void
}
```

- `plugins` 在标准插件之后、路由之前执行；它注册的 `onRequest` / `preHandler` / `onSend` 等钩子覆盖随后注册的全部业务路由。
- `plugins` 可以访问运行期依赖，因此只在 `startServer` / `createTestServer` 路径执行；`generateOpenApi` 跳过它。
- `onReady` 任务在 `ready()` 之后跑一次；`reset()` 会重放，所以必须幂等（写可重建的基线，不是监听器 / 定时器）。
- `plugins` 不能注册路由。需要新端点就写 `routes`；需要流 / 文件就写 `raw`。这条限制让「路由一定在文档里」成为结构事实，而不是纪律。

拆分 `routes` / `plugins` 的直接收益：

1. `routes` 是静态数组，`handler` 只是闭包、注册期不执行，出文档因此不需要任何代理或桩。
2. `plugins` 的副作用与文档无关，不会被出文档路径误触发（例如权限自注册）。
3. 路由注册只有一个入口，`onRoute` 守卫可以严格拒绝旁路。

---

## 6. core 与内置插件

core 是框架机械，**既不能替换也不能修改**：

| core 项 | 固定行为 |
|---|---|
| `schema` | `fastify-type-provider-zod` 的 validator / serializer；`onRoute` 守卫要求每条业务路由带完整元信息 |
| `response` | 成功信封 `{ status: 'SUCCESS', message: 'ok', data }`；错误信封 `{ status: <错误码>, message, data: null }`；`UserError`→400 / `SystemError`→500 / zod→400 / serde→500 / 存储分类器→500 / 未知→500 / 404→`NOT_IMPLEMENTED` |
| `context` | 装配 `request.ctx`（`requestId` / `log` / `user` / `token`）；类型增强总有运行期对应物 |
| `cookie` | `@fastify/cookie`；domain 在请求期从 `server` 配置单元的 `domain` 现读 |
| `openapi` | `@fastify/swagger`，只出文档、不注册路由；`GET /system/openapi` 是唯一出口，原样返回不套信封 |
| `requestId` | 入站 `x-request-id` 复用或 `randomUUID`；回吐响应 header，不进响应体 |
| 系统路由 | `GET /`、`GET /health`、`GET /system/openapi`、`POST /system/health`、`POST /system/info`；与业务路由走同一套路由层 |
| logging | pino 始终开启；敏感字段 redact；请求 / 错误分级 |

内置插件由框架默认安装，顺序固定：

1. `cors`：零配置，一律放行任意源（`origin: true`，`credentials: true`）。
2. `auth`：业务供给 `services.auth`（`AuthClient`）；跳过判定、取凭证、错误归类、权限目录自注册全部固定。缺席时告警跳过，形状不对则启动失败。
3. `requestLimit`：全局默认来自 `server` 配置单元的 `rateLimit`，路由级 `rateLimit` 整条覆盖；计数由框架自持。

错误类型复用 `@taicode/common-base` 的 `UserError` / `SystemError`；框架只做状态码映射与信封，不重复实现错误类。

---

## 7. 启动与关闭

### 7.1 `startServer` 步序

```text
resolveAppEnv(loadEnvironment()) + createApp(logger + requestId + trustProxy)
→ installShutdownHook（先挂，复用同一个可变 units 记录）
→ stores.create（只构造，不建连）→ stores.init（数组顺序，失败即中断）
→ core（schema + 守卫 → requestContext → cookie → response → openapi → requestId）
→ configs.create（逐单元 await 首份）→ 登记 60s 重跑
→ clients.create → clients.init
→ services.create → services.init（`uses` 保证被依赖者已就绪）
→ 系统路由
→ 标准插件（cors → auth → requestLimit）
→ plugins（业务钩子 / 装饰器 / onReady 登记）
→ routes（数组里的每条 Router 编译注册）
→ ready → runReadyTasks
→ testdata（仅 ENV ∈ {development, test}）→ listen(+ signal)
```

`testdata` 的 `load()` 排在 `listen` 之前：端口一旦对外，第一条请求就必须看到完整数据。
`runReadyTasks` 排在 `ready()` 之后、`testdata` 之前：基线任务写的是「服务能正常判定的前提」，不是样本数据。

### 7.2 关闭序（固定四阶段）

| # | 阶段 | 内容 |
|---|---|---|
| 1 | `flushBackground` | 停配置刷新定时器、丢弃待写缓冲 |
| 2 | `disposeServices` | `services` 单元按数组逆序 `dispose()` |
| 3 | `disposeClients` | `clients` 单元按数组逆序 `dispose()` |
| 4 | `disposeStores` | `stores` 单元按数组逆序 `dispose()` |

存储最后断：service 的 `dispose()` 里若还要落库，不会撞死连接；`clients` 夹在中间，因为 service 关闭时可能还要发一次外部调用。

单阶段抛错记录后继续，最后聚合上报；单元级 `dispose` 失败也记录后吞掉，不阻断其他单元。

### 7.3 配置刷新

- 单飞通道：定时器与 `reset()` 末尾的重跑共用同一份状态，并发触发只跑一次工厂。
- 每次成功原子替换整份配置；失败保留上一份，并记录错误。
- 关闭阶段 1 停定时器；之后不再触发。

---

## 8. 测试

### 8.1 唯一构造入口

```ts
const bootstrap = () => createTestServer(server)
let testServer: Awaited<ReturnType<typeof bootstrap>>

beforeAll(async () => {
  testServer = await bootstrap()
})

beforeEach(async () => {
  await testServer.reset()
})

afterAll(async () => {
  await testServer.app.close()
})
```

`createTestServer` 与 `startServer` 走同一套步序，差别只有两处：

1. 装配前的强制检查：env 叠加测试层、环境闸门、schema 闸门、测试连接串只注入本次装配的 env 快照。
2. 不 `listen`、不装信号处理器；用 `app.inject()`。

它没有任何覆盖参数。要替换某个叶子，新组装一份定义，在数组里换掉那个单元，复用同一份 `routes` / `plugins`：

```ts
// 生产
export const server = defineServer(
  { ...definition, services: [accountService, billingService, noticeService] },
  surfaces,
)

// 测试：只把 notice 换成桩，其余单元与路由原样复用
const stubNoticeService = defineService({
  name: 'notice',
  create: () => createNoticeService({ fetchImpl: vi.fn(), now: () => 0 }),
})

export const serverWithStubNotice = defineServer(
  { ...definition, services: [accountService, billingService, stubNoticeService] },
  surfaces,
)
```

- 替换的单元必须保留 `name`，且排在 `uses` 它的消费者之前；`uses` 是对象引用，换位置等于换依赖。
- 如果 `dispatcherService` 也在 `uses: [noticeService]` 里，它拿到的仍是原实例，必须一并重建——
  「换一个叶子」只对真正的叶子成立。

### 8.2 `reset()` 与 `reprovision()`

`reset()`：状态复位，实例不变。

| # | 步 | 做什么 |
|---|---|---|
| 0 | 闸门 | `ENV ∈ {development, test}`，否则抛错 |
| 1 | `cleanServerUnits()` | `stores` → `clients` → `services`，各阶段按数组顺序 `clean()` |
| 1b | `runFrameworkCleanups()` | 限流计数归零等框架自有状态 |
| 2 | 重放 `readyTasks` | 权限目录等基线任务 |
| 3 | `loadTestData()` | 重放 `testdata/` |
| 4 | 重跑 `configs` | 逐单元从复位后的数据重新派生配置 |

它不关闭 app、不重新装配、不重跑 `init()`、不重建连接；`app` / `stores` / `services` 引用跨用例保持同一份。

`reprovision()`：换环境，返回新实例。

1. 闸门。
2. `cleanServerUnits()`（必须在 `app.close()` 之前，连接一断就清不了）。
3. `app.close()`（四阶段关闭）。
4. 用同一份 env 快照重新装配并 `loadTestData()`。

只在变化会换掉装配产物身份（env、连接、路由表、插件链）时使用。旧对象上的 `app` / `stores` / `services` 已失效。

### 8.3 `testdata/`

固定目录 `packages/server/testdata/`，扫描 `.ts` / `.mts` / `.cts` / `.js` / `.mjs` / `.cjs`；`_` 前缀与 `.d.ts` 跳过。

```ts
export default defineTestData({
  dependsOn: ['01-base'],
  async load(ctx) { /* 插入样本数据 */ },
  async cleanup(ctx) { /* 删除自己插入的数据 */ },
})
```

- `load` / `cleanup` 必须同时存在，缺一个在定义期报错。
- 执行序：`dependsOn` 拓扑序，同层按文件名升序；`cleanup` 逆序。
- 坏图（未知依赖 / 自依赖 / 环）直接报错。
- `ctx` = `{ env, stores, configs, clients, services, log }`，四类视图都按 `name` 键控（同 §3.2），不含 `app`；写数据的地方就是被测服务读数据的地方。
- 首选 `stores`；只有必须满足业务不变量时才走 `services`。`clients` 不得产生真实外部副作用。
- 环境闸门：不在 `development` / `test` 里直接失败，不降级成静默跳过。

### 8.4 三类用例，同一个对象

| 用例 | 怎么测 |
|---|---|
| service / store 单元 | `testServer.services.*` / `testServer.stores.*`，真实装配产物 |
| 单路由 / 中间件 | `testServer.app.inject()`，真实 core、真实鉴权、真实限流 |
| 集成 | 多条路由串起来，整台服务 |

不为「测一个 service」手拼 ctx，也不为「测一个路由」建 core-only 假 app。外部叶子从生产工厂的参数缝注入；不用 `vi.mock` 绕过装配链路。

`testServer.routes` 可用于路由表断言：

```ts
expect(
  testServer.routes.every(
    route => route.source === 'system' || route.access.roles.length > 0,
  ),
).toBe(true)
```

### 8.5 认证

- `services.auth` 是 `AuthClient`；服务端只有 auth，没有「sign-in」。
- 提供方实现可选的 `AuthSessionIssuer`：`issueSession(credentials)` / `revoke(session)`。
- 测试用 `testServer.auth.issueSession(TEST_USER)` 拿到 `{ token, user, headers }`，再走真实 `verify` 与真实中间件链。
- 没有签发能力的仓，在组合定义里换掉 `services.auth` 键，注入 `testAuth.createStubAuthClient()`。
- 不提供 `requestUser` / `requestToken` 之类的请求注入；那会绕过鉴权链路。

---

## 9. 不可动契约

| 契约 | 内容 |
|---|---|
| 入口 | `defineServer(definition, { routes, plugins? })`；没有第二套装配 API |
| 槽位 | 每个槽位都是单元数组：`stores` / `configs` / `services` / `routes` 必填（可为空数组），`clients` 可省略 |
| 单元 | `defineStore` / `defineConfig` / `defineClient` / `defineService` 形状一致：`name` + `create` + 可选 `init` / `clean` / `dispose` / `classifyError`；`name` 在同层内唯一，config 可有多份 |
| 模块依赖 | `uses: [otherUnit]`，声明序即依赖序；被依赖者必须排在数组前面；每类 `defineXxx` 的 `uses` 元素类型固定（§3.2） |
| 路由注册 | 只有 `routes`；`plugins` 注册路由即启动失败 |
| 路由声明 | 唯一形态是一条路由一个 `defineRouter` 对象（handler 在对象里）；`access` / `response` / `operationId` / `summary` 必填，`description` / `tags` 可选 |
| 路由类型 | handler 的 `params` / `query` / `body` 与返回值分别由 `request` / `response` 推导；schema 与实现不一致即编译错误 |
| ctx 类型 | 路由 `ctx` 由这条路由的 `uses` 推出：模块按 `kind` 落到 `configs` / `clients` / `services`，键是它的 `name`；没声明的视图与键都不存在。不用全局类型注册表，也没有项目级绑定 |
| 信封 | `{ status, message, data }`；成功 `status: 'SUCCESS'`，错误 `status` 是错误码字符串 |
| 状态码 | `UserError→400`、`SystemError→500`、zod→400、serde→500、存储分类器→500、未知→500、404→`NOT_IMPLEMENTED` |
| 错误判定 | `UserError.is()` / `SystemError.is()`，不用 `instanceof` |
| 文档 | `GET /system/openapi` 是唯一出口；文档与运行时共用同一份路由表 |
| 系统路由 | `/`、`/health`、`/system/openapi`、`/system/health`、`/system/info` |
| 请求 ID | 进日志 + 响应 header `x-request-id`，不进响应体 |
| 关闭序 | `flushBackground → disposeServices → disposeClients → disposeStores`；阶段内逆序 |
| 测试 | 唯一入口 `createTestServer`；`reset()` 是用例间默认复位；没有槽位覆盖参数 |
| 出文档 | 不构造槽位、不执行 `plugins`、不要求配置 / 数据库可用 |

---

## 10. 决策记录

### D1 为什么回到 `defineServer`

- 单服务写法成本最低：一个定义、五段固定顺序、服务不声明平台依赖。
- 平台层顺序是固定的（store → config → client → service），模块只声明自己直接用到谁，不写装配步骤。
- 测试套件是成品：`createTestServer` / `reset()` / `reprovision()` / `testdata/` 一次提供。
- 配置不是特例：它就是一类模块，同样用 `defineConfig` 声明、同样进 `uses`，只是允许有多份。

代价：平台资源是粗粒度替换，不能只换一个 `database`；功能之间的依赖精度靠 `services` 对象。

### D2 为什么抽象路由

- 我们的契约本来就以 schema 为第一要素：守卫要元信息、权限目录读 OpenAPI、响应要序列化。
- 裸 Fastify 让 schema 可选、类型与 schema 分离、元信息散落，三者必然漂移。
- 声明式路由表让「校验 / 类型 / 文档 / 权限」来自同一份数据，出文档也不再需要第二条装配路径。
- 一个对象就是一条路由：元信息与 handler 在同一处，`operationId` 显式唯一，不存在「契约改了实现没改」的错位。
  `Router` 仍是纯数据（handler 只是闭包），所以出文档、生成前端类型、核对权限目录都只读数组。
- handler 的类型从 schema 长出来：`params` / `query` / `body` 由 `request` 推导，返回值由 `response` 推导；
  契约与实现错位是编译错误，而不是等测试或线上才暴露。
- `ctx` 的类型由路由自己的 `uses` 推出，不用项目级工厂、也不用全局类型注册表：声明了什么依赖就有什么视图，
  路由文件 import 的是真实模块而不是纯类型，读文件就能看出上下文来源；`defineXxx` 各自收窄 `uses` 的元素类型，
  写错层（例如路由引用 store）在定义处就是编译错误。
- 「谁能调」是一个 `access` 字段：旧的 `permissions` + `access` 是两个平级字段，既能写出矛盾组合，
  又让同一个角色 key 在两处叫两个名字。
- 元信息是一等字段但只写必要的：`operationId` / `summary` 必填（文档与权限目录的下限），`description` 按需，
  `tags` 缺省由路径推导——不会出现「同一个 `tags: ['account']` 在八个文件里各抄一遍」。
- 抽象的是注册面，不是 HTTP 引擎；路径匹配仍由 Fastify 负责。

代价：多一层学习成本；`defineRouter` 里字段较多，单条路由的书写量略增；路径写全，前缀重复；
自带路由的第三方插件需要适配；`raw()` 是显式逃生口，不是默认写法。

### D3 为什么拆 `routes` / `plugins`

- `routes` 是纯声明，注册期读不到运行期依赖，所以出文档路径可以安全执行。
- `plugins` 的副作用与文档无关，出文档时跳过。
- 路由只有一个注册入口，`onRoute` 守卫可以严格拒绝旁路，保证「接口一定在文档和权限目录里」。

### D4 为什么不再有 `middlewares` / `routers` 槽位

- Fastify 没有中间件，只有插件；`plugins` 就是插件位。
- 路由不是「一段代码」，而是一张表；它需要自己的类型、校验、文档与守卫，不能塞回普通插件。
- 两个槽位合并为「一个路由层 + 一个插件逃生口」。

### D5 明确不做

| 不做 | 原因 |
|---|---|
| 重写 HTTP 服务器 / 自研路由器 | Fastify 的路由匹配与生态已经足够；重写只会增加维护面 |
| 第二套装配 API | 两套表面必然漂移 |
| 运行时动态加路由 | 路由表在 `defineServer` 时冻结，文档 / 权限目录才有唯一来源 |
| `createTestApp` / `createTestDb` / 阶段句柄 | 与 `createTestServer` 争定义；测试要证明的是接线 |
| 给 `createTestServer` 加槽位覆盖 | 覆盖即绕开生产接线，入口失去证明力 |
| `vi.mock` 整个模块 | 绕开真实装配链路；替换走工厂参数缝 |
| 单元 `dependsOn` + 拓扑排序 | `uses` 已经表达了服务间依赖；排序按数组顺序解析，不做图计算。声明序错了就启动期报错，而不是让框架猜 |
| 路由分组 / 前缀拼接 | 路径写全，一条路由一个文件；前缀重复是可接受的代价，换来 URL 与文件一一对应 |

---

## 11. 落地顺序

1. **路由层**：`defineRouter` / `RouterDefinition` / `Router` / `RouteRecord`、Fastify 适配、信封与错误对接、`raw`。
2. **defineServer 槽位**：env、`ModuleDefinition`、四个 `define*`（store / config / client / service）、`ViewOf` 视图、`uses` 的元素类型收窄与启动期校验、四阶段关闭。
3. **core 与标准插件**：schema、response、cookie、openapi、requestId、系统路由、cors / auth / requestLimit。
4. **出文档**：最小实例 + 同一份 `routes`；`generateOpenApi`。
5. **测试套件**：`createTestServer` / `reset()` / `reprovision()` / `testdata/` / 认证辅助。
6. **试点迁移**：选一个服务仓完整迁移，跑通「生产 / 测试 / 文档」三条路径，再推广。

不保留兼容层：旧的 `defineServer` 已从代码中移除，本次是按本文重新实现；旧的 server 装配文档与旁证目录已归档到 git 历史。

---

## 12. 完整示例

一个服务仓最小但完整的形态：一个 `defineServer` 定义 + 三个消费入口（生产 / 测试 / 出文档）。
下面的代码是**同一份定义的不同切面**，不是三套装配。

### 12.1 文件布局

```
packages/account/
  source/
    stores/
      database.ts             # defineStore：prisma
      cache.ts                # defineStore：redis（可选，create 可返回 undefined）
    configs/
      server.ts               # defineConfig：domain / rateLimit，只读 env
      upstream.ts             # defineConfig：uses: [databaseStore]，地址来自库
      notice.ts               # defineConfig：邮件端点
    clients/
      upstream.ts             # defineClient：HTTP，uses: [upstreamConfig]
      mailer.ts               # defineClient：邮件，uses: [noticeConfig]
    services/
      permission.ts           # defineService
      auth.ts
      account.ts
      billing.ts              # uses: [accountService]
      notice.ts
      dispatcher.ts           # uses: [noticeService]，带 init / dispose
    routes/
      get-account.ts          # 一条路由一个文件，元信息 + handler 在一起；uses 决定 ctx
      list-accounts.ts
      create-account.ts
      delete-account.ts
      issue-session.ts
      runtime-clock.ts
      send-notice.ts
      stream-notices.ts
    definition.ts             # 单元数组 + routes / plugins（§12.8 展示如何只换一个叶子）
    server.ts                 # defineServer(definition, surfaces)
    main.ts                   # 生产入口：startServer(server)
    infra/                    # prisma adapter / cache / http client 等实现细节
  testdata/
    01-account.ts             # 基线数据 + 测试用户
    02-billing.ts             # 依赖 01 的基线数据
  test/
    account.test.ts           # 路由测试：真实 core / 真实鉴权 / 真实限流
  scripts/
    openapi.ts                # 出文档：generateOpenApi(server)
```

每个单元一个文件：单元自带 `name`、`create` 与生命周期，在哪都能求值；`definition.ts` 只是把
它们排成数组。

### 12.2 `source/stores/` 与 `source/configs/`

```ts
// stores/database.ts
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { defineStore, SystemError } from '@taicode/common-server'

import { isPrismaError } from '../infra/prisma-errors.js'
import { truncateAll } from '../infra/testing.js'

export const databaseStore = defineStore({
  name: 'database',
  // 只构造，不建连；连接在 init 里
  create: ({ env }) =>
    new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) }),
  init: database => database.$connect(),
  clean: database => truncateAll(database),
  dispose: database => database.$disconnect(),
  classifyError: error => (isPrismaError(error) ? new SystemError('DATABASE_ERROR') : null),
})
```

```ts
// stores/cache.ts
import { defineStore } from '@taicode/common-server'

import { createCache } from '../infra/cache.js'

export const cacheStore = defineStore({
  name: 'cache',
  // 没有 REDIS_URL 时值为 undefined；ctx.stores.cache 的类型就是 Cache | undefined
  create: ({ env }) =>
    env.REDIS_URL ? createCache({ url: env.REDIS_URL, prefix: 'account:' }) : undefined,
  clean: cache => cache.clearAll(),
  dispose: cache => cache.dispose(),
})
```

配置也是模块：同样 `name` + `create`，同样进 `uses`，只是允许有多份。

```ts
// configs/server.ts
import { defineConfig } from '@taicode/common-server'

export const serverConfig = defineConfig({
  name: 'server',
  // 框架内置插件（cookie domain、限流默认值）读的就是这一份
  create: ({ env }) => ({
    domain: env.SERVER_DOMAIN,
    rateLimit: { limit: 300, window: 60 },
  }),
})
```

```ts
// configs/upstream.ts —— 配置本身可以来自 store
import { defineConfig } from '@taicode/common-server'

import { readUpstreamBaseUrl } from '../infra/config-source.js'
import { databaseStore } from '../stores/database.js'

export const upstreamConfig = defineConfig({
  name: 'upstream',
  uses: [databaseStore],
  create: async ({ stores }) => ({
    baseUrl: await readUpstreamBaseUrl(stores.database),
  }),
})
```

```ts
// configs/notice.ts
import { defineConfig } from '@taicode/common-server'

export const noticeConfig = defineConfig({
  name: 'notice',
  create: ({ env }) => ({
    batchSize: 200,
    retry: 3,
    mailEndpoint: env.MAIL_ENDPOINT,
  }),
})
```

### 12.3 `source/clients/`

```ts
// clients/upstream.ts
import { defineClient } from '@taicode/common-server'

import { upstreamConfig } from '../configs/upstream.js'
import { createHttpClient } from '../infra/clients.js'

export const upstreamClient = defineClient({
  name: 'upstream',
  uses: [upstreamConfig],
  create: ({ configs, log }) =>
    createHttpClient({ baseUrl: configs.upstream.baseUrl, log, timeoutMs: 5_000 }),
  dispose: http => http.close(),
})
```

```ts
// clients/mailer.ts
import { defineClient } from '@taicode/common-server'

import { noticeConfig } from '../configs/notice.js'
import { createMailClient } from '../infra/clients.js'

export const mailerClient = defineClient({
  name: 'mailer',
  uses: [noticeConfig],
  create: ({ configs, log }) =>
    createMailClient({ endpoint: configs.notice.mailEndpoint, log, timeoutMs: 3_000 }),
  dispose: mailer => mailer.close(),
})
```

### 12.4 `source/services/`

```ts
// services/account.ts
import { defineService } from '@taicode/common-server'

import { createAccountService } from '../infra/account-service.js'
import { cacheStore } from '../stores/cache.js'
import { databaseStore } from '../stores/database.js'

export const accountService = defineService({
  name: 'account',
  uses: [databaseStore, cacheStore],
  create: ({ stores, log }) =>
    createAccountService({ database: stores.database, cache: stores.cache, log }),
})
```

```ts
// services/billing.ts —— uses 声明依赖，被依赖者排在数组前面
import { defineService } from '@taicode/common-server'

import { createBillingService } from '../infra/billing-service.js'
import { databaseStore } from '../stores/database.js'
import { accountService } from './account.js'

export const billingService = defineService({
  name: 'billing',
  uses: [accountService, databaseStore],
  create: ({ services, stores, log }) =>
    createBillingService({ account: services.account, database: stores.database, log }),
})
```

```ts
// services/dispatcher.ts —— 有后台循环的服务自己带生命周期
import { defineService } from '@taicode/common-server'

import { noticeConfig } from '../configs/notice.js'
import { createNoticeDispatcher } from '../infra/notice-dispatcher.js'
import { noticeService } from './notice.js'

export const dispatcherService = defineService({
  name: 'dispatcher',
  uses: [noticeService, noticeConfig],
  create: ({ services, configs, log }) =>
    createNoticeDispatcher({ notice: services.notice, config: configs.notice, log }),
  init: dispatcher => dispatcher.start(),
  dispose: dispatcher => dispatcher.stop(),
})
```

- `permission` / `auth` / `notice` 三个单元形状相同，只是没有 `uses` 或没有生命周期。
- 同级服务只能通过 `uses` 里写明的 key 取：`create` 的 ctx 上没有未声明的服务。
- `uses` 是对象引用，不是 token：数组里换掉那个对象就是换依赖。

### 12.5 `source/routes/`

一条路由一个文件，元信息与 handler 在同一处；`uses` 既声明依赖，也决定 `ctx` 的类型：

```ts
// routes/get-account.ts
import { defineRouter, z } from '@taicode/common-server'

import { accountSchema } from '../infra/schemas.js'
import { accountService } from '../services/account.js'

export const getAccountRouter = defineRouter({
  method: 'GET',
  path: '/accounts/:id',
  operationId: 'getAccount',
  summary: '读取账户',
  description: '按 id 返回账户详情；不存在时返回 404',
  access: { roles: ['account.basic'] },
  uses: [accountService],
  request: { params: z.object({ id: z.string().uuid() }) },
  response: accountSchema,
  handler: async ({ params }, { services }) => services.account.get(params.id),
})
```

```ts
// routes/list-accounts.ts
import { defineRouter, z } from '@taicode/common-server'

import { accountSchema } from '../infra/schemas.js'
import { accountService } from '../services/account.js'

export const listAccountsRouter = defineRouter({
  method: 'GET',
  path: '/accounts',
  operationId: 'listAccounts',
  summary: '分页查询账户',
  description: '按关键字与状态分页，游标式翻页',
  access: { roles: ['account.admin'] },
  rateLimit: { limit: 60, window: 60 },
  uses: [accountService],
  request: {
    query: z.object({
      keyword: z.string().max(64).optional(),
      status: z.enum(['active', 'frozen']).optional(),
      cursor: z.string().optional(),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    }),
  },
  response: z.object({ items: z.array(accountSchema), nextCursor: z.string().nullable() }),
  handler: async ({ query }, { services }) => services.account.list(query),
})
```

```ts
// routes/create-account.ts
import { created, defineRouter, z } from '@taicode/common-server'

import { accountSchema } from '../infra/schemas.js'
import { accountService } from '../services/account.js'

export const createAccountRouter = defineRouter({
  method: 'POST',
  path: '/accounts',
  operationId: 'createAccount',
  summary: '创建账户',
  description: '创建后返回完整账户',
  access: { roles: ['account.admin'] },
  uses: [accountService],
  request: {
    body: z.object({ email: z.string().email(), password: z.string().min(8).max(72) }),
  },
  response: accountSchema,
  handler: async ({ body }, { services }) => created(await services.account.create(body)),
})
```

```ts
// routes/delete-account.ts —— 204：raw() 跳过信封与序列化
import { defineRouter, raw, z } from '@taicode/common-server'

import { accountService } from '../services/account.js'

export const deleteAccountRouter = defineRouter({
  method: 'DELETE',
  path: '/accounts/:id',
  operationId: 'deleteAccount',
  summary: '删除账户',
  description: '软删除；成功返回 204',
  access: { roles: ['account.admin'] },
  uses: [accountService],
  request: { params: z.object({ id: z.string().uuid() }) },
  response: z.null(),
  handler: async ({ params }, { services }) => {
    await services.account.remove(params.id)
    return raw(reply => reply.code(204).send())
  },
})
```

```ts
// routes/issue-session.ts —— 写 cookie 走 ctx
import { defineRouter, z } from '@taicode/common-server'

import { accountService } from '../services/account.js'

export const issueAccountSessionRouter = defineRouter({
  method: 'POST',
  path: '/accounts/:id/session',
  operationId: 'issueAccountSession',
  summary: '为账户签发会话',
  description: '管理端代登录，写入 httpOnly cookie',
  access: { roles: ['account.admin'] },
  uses: [accountService],
  request: { params: z.object({ id: z.string().uuid() }) },
  response: z.object({ token: z.string() }),
  handler: async ({ params }, { services, setCookie }) => {
    const { token } = await services.account.issueSession(params.id)
    setCookie('session', token, { httpOnly: true, sameSite: 'lax', path: '/' })
    return { token }
  },
})
```

```ts
// routes/runtime-clock.ts —— 公开路由，access 一个字段说清，没有依赖
import { defineRouter, z } from '@taicode/common-server'

export const runtimeClockRouter = defineRouter({
  method: 'GET',
  path: '/runtime/clock',
  operationId: 'getRuntimeClock',
  summary: '读取服务器时间',
  description: '公开接口，用于探活与时钟偏差检查',
  access: 'public',
  response: z.object({ now: z.string().datetime() }),
  handler: async () => ({ now: new Date().toISOString() }),
})
```

```ts
// routes/send-notice.ts
import { defineRouter, z } from '@taicode/common-server'

import { noticeService } from '../services/notice.js'

export const sendNoticeRouter = defineRouter({
  method: 'POST',
  path: '/notices',
  operationId: 'sendNotice',
  summary: '发送通知',
  description: '异步投递，立即返回受理回执',
  access: { roles: ['notice.admin'] },
  uses: [noticeService],
  request: {
    body: z.object({
      accountId: z.string().uuid(),
      title: z.string().max(120),
      body: z.string().max(4_000),
    }),
  },
  response: z.object({ id: z.string().uuid(), acceptedAt: z.string().datetime() }),
  // 只返回受理回执：真正的投递由 services.dispatcher 在后台完成
  handler: async ({ body }, { services }) => services.notice.send(body),
})
```

```ts
// routes/stream-notices.ts —— SSE 完全接管响应
import { defineRouter, raw, z } from '@taicode/common-server'

import { noticeService } from '../services/notice.js'

export const streamNoticesRouter = defineRouter({
  method: 'GET',
  path: '/notices/stream',
  operationId: 'streamNotices',
  summary: '订阅通知流',
  description: 'SSE 长连接；客户端断开即结束',
  access: { roles: ['notice.admin'] },
  uses: [noticeService],
  response: z.null(),
  handler: async (_request, { services, requestId }) =>
    raw(async reply => {
      reply.raw.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        connection: 'keep-alive',
        'x-request-id': requestId,
      })
      await services.notice.stream(reply.raw)
    }),
})
```

### 12.6 `source/definition.ts` + `server.ts`：槽位就是数组

```ts
// definition.ts
import packageJson from '../package.json' with { type: 'json' }

import { mailerClient } from './clients/mailer.js'
import { upstreamClient } from './clients/upstream.js'
import { noticeConfig } from './configs/notice.js'
import { serverConfig } from './configs/server.js'
import { upstreamConfig } from './configs/upstream.js'
import { createAccountRouter } from './routes/create-account.js'
import { deleteAccountRouter } from './routes/delete-account.js'
import { getAccountRouter } from './routes/get-account.js'
import { issueAccountSessionRouter } from './routes/issue-session.js'
import { listAccountsRouter } from './routes/list-accounts.js'
import { runtimeClockRouter } from './routes/runtime-clock.js'
import { sendNoticeRouter } from './routes/send-notice.js'
import { streamNoticesRouter } from './routes/stream-notices.js'
import { accountService } from './services/account.js'
import { authService } from './services/auth.js'
import { billingService } from './services/billing.js'
import { dispatcherService } from './services/dispatcher.js'
import { noticeService } from './services/notice.js'
import { permissionService } from './services/permission.js'
import { cacheStore } from './stores/cache.js'
import { databaseStore } from './stores/database.js'

export const definition = {
  // 身份：进日志、OpenAPI info、/system/info
  app: { service: 'account', title: 'Taicode Account Service', version: packageJson.version },

  // 角色元数据只在这里声明一次；路由上只写 key 引用
  roles: [
    { key: 'account.basic', name: '基础用户', description: '读写自己的账户' },
    { key: 'account.admin', name: '账户管理员', description: '管理全部账户' },
    { key: 'notice.admin', name: '通知管理员', description: '发送与撤回通知' },
  ],

  stores: [databaseStore, cacheStore],

  // 每份配置首份装配期 await，之后框架每 60s 逐单元重跑；返回值被包成稳定 Proxy
  // upstream 要读 database，所以它的 uses 里写了 databaseStore
  configs: [serverConfig, upstreamConfig, noticeConfig],

  clients: [upstreamClient, mailerClient],

  // 声明序即依赖序：billing 排在 account 之后，dispatcher 排在 notice 之后
  services: [
    permissionService,
    authService,
    accountService,
    billingService,
    noticeService,
    dispatcherService,
  ],
} satisfies ServerDefinition<Env, Stores, Configs, Clients, Services>

export const surfaces = {
  // 唯一的路由注册面：数组顺序即路由表 / 文档顺序
  routes: [
    getAccountRouter,
    listAccountsRouter,
    createAccountRouter,
    deleteAccountRouter,
    issueAccountSessionRouter,
    runtimeClockRouter,
    sendNoticeRouter,
    streamNoticesRouter,
  ],

  // 只挂钩子 / 装饰器 / onReady，不得注册路由
  plugins: (app, ctx) => {
    app.addHook('onRequest', async request => {
      request.log.debug(
        { requestId: request.id, method: request.method, url: request.url },
        'incoming',
      )
    })

    app.decorate('clock', () => new Date())

    // 基线任务：reset() 时会被重放，因此必须幂等
    ctx.onReady(async () => {
      await ctx.services.permission.registerOperations()
    })
  },
} satisfies ServerSurfaces<Configs, Clients, Services>
```

```ts
// server.ts
import { defineServer } from '@taicode/common-server'

import { definition, surfaces } from './definition.js'

export const server = defineServer(definition, surfaces)
```

### 12.7 `testdata/`：基线与测试用户

`testdata/ctx` 不含 `app`；写数据的地方就是被测服务读数据的地方。文件按名排序，`dependsOn` 决定跨文件顺序。

```ts
// packages/account/testdata/01-account.ts
import { defineTestData } from '@taicode/common-server'

export const TEST_ACCOUNT_ID = '11111111-1111-4111-8111-111111111111'

export const TEST_USER = {
  id: TEST_ACCOUNT_ID,
  roles: ['account.admin', 'notice.admin'],
}

export default defineTestData({
  async load({ services }) {
    await services.account.create({
      id: TEST_ACCOUNT_ID,
      email: 'demo@taicode.dev',
      password: 'taicode-demo',
    })
  },
  async cleanup({ services }) {
    await services.account.remove(TEST_ACCOUNT_ID)
  },
})
```

```ts
// packages/account/testdata/02-billing.ts
import { defineTestData } from '@taicode/common-server'

import { TEST_ACCOUNT_ID } from './01-account.js'

export default defineTestData({
  dependsOn: ['01-account'],
  async load({ services }) {
    await services.billing.topUp(TEST_ACCOUNT_ID, 1_000)
  },
  async cleanup({ services }) {
    await services.billing.reset(TEST_ACCOUNT_ID)
  },
})
```

`load` / `cleanup` 必须成对；`cleanup` 在 `reset()` 时不会执行——`reset()` 先跑各单元的 `clean()`
（上例的 `truncateAll`）再重放 `load`，所以 `cleanup` 只服务于「整台实例结束」的场景。

### 12.8 `test/account.test.ts`：同一个对象贯穿三类用例

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestServer } from '@taicode/common-server'

import { server } from '../source/server.js'
import { TEST_ACCOUNT_ID, TEST_USER } from '../testdata/01-account.js'

const bootstrap = () => createTestServer(server)
let testServer: Awaited<ReturnType<typeof bootstrap>>

beforeAll(async () => {
  testServer = await bootstrap()
})

beforeEach(async () => {
  // 清数据 + 重放 onReady 任务 + 重放 testdata + 重跑 configs；实例不变
  await testServer.reset()
})

afterAll(async () => {
  await testServer.app.close()
})

describe('GET /accounts/:id', () => {
  it('返回账户并套成功信封', async () => {
    // 走真实签发 + 真实 verify + 真实中间件链
    const { headers } = await testServer.auth.issueSession(TEST_USER)

    const response = await testServer.app.inject({
      method: 'GET',
      url: `/accounts/${TEST_ACCOUNT_ID}`,
      headers,
    })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({
      status: 'SUCCESS',
      message: 'ok',
      data: { id: TEST_ACCOUNT_ID },
    })
  })

  it('未登录被鉴权拦下', async () => {
    const response = await testServer.app.inject({
      method: 'GET',
      url: `/accounts/${TEST_ACCOUNT_ID}`,
    })

    expect(response.statusCode).toBeGreaterThanOrEqual(400)
    expect(response.json().data).toBeNull()
  })
})

describe('路由表', () => {
  it('每条业务路由都有权限声明', () => {
    const business = testServer.routes.filter(route => route.source === 'business')
    expect(business.every(route => route.access.mode === 'public' || route.access.roles.length > 0)).toBe(true)
  })
})

describe('stores / services 单元', () => {
  it('直接测装配产物，不手拼 ctx', async () => {
    await expect(testServer.services.account.get('missing')).rejects.toThrow()
  })
})
```

要换掉一个叶子（例如本仓没有签发能力时的 `auth`），**不给 `createTestServer` 加覆盖参数**，
而是新组一份定义、复用同一份 `surfaces`（§12.6 已把 `definition` / `surfaces` 拆到 `definition.ts`）：

```ts
// packages/account/test/support/server-with-stub-auth.ts
import { defineServer, defineService } from '@taicode/common-server'
import { createStubAuthClient } from '@taicode/test-auth'

import { definition, surfaces } from '../../source/definition.js'
import { accountService } from '../../source/services/account.js'
import { billingService } from '../../source/services/billing.js'
import { dispatcherService } from '../../source/services/dispatcher.js'
import { noticeService } from '../../source/services/notice.js'
import { permissionService } from '../../source/services/permission.js'

const stubAuthService = defineService({
  name: 'auth',
  create: () => createStubAuthClient(),
})

export const serverWithStubAuth = defineServer(
  {
    ...definition,
    services: [
      permissionService,
      stubAuthService,
      accountService,
      billingService,
      noticeService,
      dispatcherService,
    ],
  },
  surfaces,
)
```

路由、插件链、槽位顺序全部不变，只有那个单元被换掉——用例里 `createTestServer(serverWithStubAuth)` 即可。

替换**有消费者**的单元时要注意：`uses` 是对象引用，构造期捕获。换掉 `notice` 就必然要连同
`uses: [noticeService]` 的 `dispatcher` 一起换掉，否则它仍然指向旧实例——这正是「依赖显式可见」
的代价，也是它比隐式 `get()` 更容易在评审时看出来的原因。

### 12.9 `source/main.ts`：生产入口

```ts
import { startServer } from '@taicode/common-server'

import { server } from './server.js'

const app = await startServer(server)

process.once('SIGTERM', () => void app.close())
process.once('SIGINT', () => void app.close())
```

`startServer` 负责 env → app → `stores` → core → `configs` → `clients` → `services` → 系统路由 →
标准插件 → `plugins` → `routes` → `ready` → `onReady` 任务 → testdata（仅 dev / test）→ `listen`。
业务入口不写任何装配步骤。

### 12.10 `scripts/openapi.ts`：出文档不启动服务

```ts
import { writeFile } from 'node:fs/promises'
import { generateOpenApi } from '@taicode/common-server'

import { server } from '../source/server.js'

const document = await generateOpenApi(server)
await writeFile(new URL('../openapi.json', import.meta.url), JSON.stringify(document, null, 2))
```

这条路径不构造 `stores` / `configs` / `clients` / `services`，不执行 `plugins`，不连数据库——
`surfaces.routes` 是静态数组，注册期一个 `handler` 都不会被调用。

### 12.11 这份定义里没写、但框架会自动装的东西

| 装配项 | 谁提供 | 业务侧能否改 |
|---|---|---|
| env 结算（`process.env` 快照 / 测试叠层） | 入口 | 否 |
| Fastify 实例与 `logger` | `startServer` / `createTestServer` | 否 |
| core：schema、response、cookie、openapi、requestId、context | 框架 | 否 |
| 系统路由 `/`、`/health`、`/system/openapi`、`/system/health`、`/system/info` | 框架 | 否 |
| 标准插件 `cors → auth → requestLimit` | 框架 | 否（顺序固定） |
| `configs` 逐单元 60s 刷新 | 框架 | 否 |
| 关闭四阶段 `flushBackground → disposeServices → disposeClients → disposeStores` | 框架 | 否 |
| `testdata/` 装载 | `startServer`（仅 dev / test）与 `reset()` | 由文件决定 |
| 请求 ID 响应头、信封序列化、错误状态码映射 | core | 否 |

业务代码里能出现的只有 §12.6 的 `definition` 那几个键，以及 `surfaces` 的 `routes` / `plugins` 两个面。
