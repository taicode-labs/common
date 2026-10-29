# 服务框架设计：定义 / 启动 / 出文档，三件事分开

> 本文是**当前有效设计**（不含任何历史版本链）。证据与调研在旁证目录，本文只引用、不复述：
> `research/{A,B,C,D}.md`（v1 调研）、`research/{E,F,G,H}.md`（后续补充）、`proposals/P1-boot-shutdown.md`。
>
> 语义基准：三入口 API（`defineServer` / `startServer` / `generateOpenApi`）、框架**固定加载 env** + 用户提供 `loadConfig(ctx)`、统一 `ServiceContext`、`services` 与 `middlewares` 同构（统一 `LifecycleUnit`）、`middlewares` 为**有序数组并按序注册**、core **锁定**（`schema` / `response` / `cookie` / `openapi` / `logging`）、错误契约**强制**（`UserError` / `SystemError`，不可配置）。
>
> 四个业务仓（`account` / `expense` / `notice` / `release`）+ `observai` **全程只读**。

---

## 1. 目标与要解决的问题

**目标**：把 5 个服务仓重复的 Fastify 启动骨架、横切能力、配置加载抽进 `@taicode/common-server/app`，让每个服务**声明一个服务**，而不是**组装一个服务器**。

**关键实测证据**（详见引用目录；此处只列最关键的 5 条）：

1. `account/packages/server/source/app.ts`（293 行）里约 70 行是纯「联邦税」：`modules: { cors: false, auth: false, schema: false, context: false, openapi: false, response: false, 'rate-limit': false }` + `setupCompilers` + `extraPlugins` —— 框架的施工进度被写进了调用方配置。
2. `response` / `openapi` / `cors` / `schema` 四个插件在 5 仓各有一份近同构实现（约 195 / 50 / 9 / 11 行 × 5）；`release` 的 404 破坏信封、错误响应 schema 过期都是这类漂移的产物。
3. 配置加载未固化：各仓手写 `config/global-config.ts`（294～415 行/仓）与 `config/config.ts`；`load-env.ts` 三仓 md5 相同、`expense` 缺失；`channelPrefix` 写死 `'account'`。
4. hook 上下文碎片化：`createServices({database,redis,globalConfig})` / `initServices({services})` / `backgroundWorkers({database,redis,services,disposer})` / `afterInit({database,redis,globalConfig,services})` 四处签名各不相同 —— 加一个依赖就是破坏性变更。
5. 关闭序不齐：`expense` 把 `redis.disconnect()` 排在 queue consumer 之前（consumer 共享同一 client）；`account` 的 `onClose` 漏 `ldapServerService.stop()`（LDAP 资源泄漏）。

**根因**：把「框架自身如何组织」和「服务如何配置」混在同一个 API 里。`modules` / `mode` / `extraPlugins` 都是这一混淆的产物。本设计要把前者彻底收进框架内部。

---

## 2. 设计原则

| # | 原则 | 落地 |
|---|---|---|
| **D1** | 默认就在函数里，不在配置里 | 每个横切能力都是一个工厂函数，**零参数调用即完整可用**（`createAuthMiddleware()`）。不存在「框架没做完，所以你必须写 `false`」这种状态 |
| **D2** | 单一 `ctx`，全 hook 统一签名 | 所有 hook 都是 `(ctx) => ...`，`ctx` 是同一对象的分阶段视图。加依赖不改签名 |
| **D3** | 配置只给一个方法 | `defineServer` 只要求 `loadConfig: (ctx: ConfigContext<Setup>) => Config`；env 由框架按固定约定加载，`loadConfig` 的加载、失效（**由 Redis 失效通道主动触发，无周期轮询**）与关闭全部由框架管理；`ctx`（`ConfigContext`）是**配置尚未就绪时的可见视图**，= `SetupContext & Live<Setup>`，已含 `setup` 贴入的资源包（如 `database` / `redis` / `cache`）（§3.1 / §3.2 / §6） |
| **D4** | 配置分层：env 管「怎么连」，数据库管「怎么跑」 | 基础设施连接（Postgres / Redis / 端口）只走 env；业务运行配置统一从数据库（`SystemConfig`）加载 |
| **D5** | 命名不用缩写 | 标识符全拼（`requestId` / `database` / `configuration`）；HTTP header 用 kebab-case 全拼（`x-request-id`）。仅第三方既定名（`pino` / `jsonc`）例外；类型参数同样适用（如 `Setup` / `Services` / `Config`） |
| **D6** | 公共契约不接触框架类型 | 中间件单元按**标准接口**实现（`handle` + `init`/`dispose`），由框架内部适配为框架钩子；任何必须依赖框架内部能力的装配归 **core**（§5），且 core 只放框架集成能力（`schema` / `response` / `cookie` / `openapi` / `logging`）、**锁定不可替换与修改** |
| **D7** | 错误契约强制，不可配置 | 框架直接提供并导出 `UserError` / `SystemError`，业务必须抛出二者；状态码映射（`UserError`→400 / `SystemError`→500）与信封由框架固定，不存在错误类工厂或状态码映射配置 |
| **D8** | services 禁止相互依赖，顺序由声明决定 | 生命周期单元只声明可选 `name`（**无 `dependsOn`**）；`services` **不得相互依赖**，顺序语义只有「按对象声明序 `init`、倒序 `dispose`」（`middlewares` 按数组序）；`name` 只用于**错误定位 / 日志跟踪**（§4.1 / §7.1） |
| **D9** | 配置前资源从 env 引导，业务配置可来自数据库 | `DATABASE_URL` / `REDIS_URL` 等连接串由**引导期 helper 在配置前**从 env 读（固定约定；`setup` 里调用），用于构造资源包（如 `database` / `redis`），**不**取自 `loadConfig` 返回值；`loadConfig` 只产出**业务配置值**（可读 env，亦可经资源包里的 `database` 读库），其入参 `ConfigContext` 已贴入资源包（`SetupContext & Live<Setup>`），避免「配置需 database、database 需配置」的循环依赖（§3.1 / §3.2 / §6） |

一句话：**旧设计让每个服务「组装一个服务器」；本设计让每个服务「声明一个服务」。**

### 2.1 概念定位：core 与「服务仓声明的东西」

`create-server` 里只有一条硬分界，判断依据是**谁拥有、能否替换**：

| | 内容 | 谁拥有 | 能否替换 | 何时构造 |
|---|---|---|---|---|
| **core**（框架机械） | `schema` / `response` / `cookie` / `openapi` / `logging`（+ `requestId`） | **框架** | ❌ 既不能替换也不能修改 | `createFastify` 之后立即装配 |
| **服务仓声明的东西** | `setup` 产出的资源（`database` / `redis` / `cache` / 外链客户端等）与 `services` 产出的业务单元 | **服务仓** | ✅ 可整体替换、可增删 | `setup` 在 `loadConfig` **之前**；`services` 在 `loadConfig` **之后** |

**唯一分界**：core 锁定；除此以外的一切都由服务仓自己声明、自己构造，框架只提供工厂与接线位（`setup` / `services` / `middlewares`）。

**`database` / `redis` / `cache` 不在 core 里**：框架不持有它们，只提供**引导期 helper**（`createRedis(ctx)` / `createCache(ctx, redis?)`），由 `setup` 按需调用（§3.1 / §3.2）。

---

## 3. 对外 API

使用者只接触以下几类导出：

1. `defineServer()` / `startServer()` / `generateOpenApi()`（定义 / 启动 / 出文档）
2. `createXxxMiddleware()`（**标准**中间件工厂，只在要改默认行为时出现）
3. `UserError` / `SystemError`（**错误类型**，框架导出；业务抛出二者，§5.1）
4. `loadEnvFiles()`（工具进程显式加载 env；仅 `vitest.config.ts` / `scripts/*.ts` 这类构建工具进程需要）

配置层不再是独立 API：**env 由框架固定加载**，业务配置由 `defineServer({ loadConfig })` 里的一个方法提供（§3.1）。

`defineServer()` 不是启动函数，它是**纯定义**：产出一个 `Server` 对象，不建连、不起服务。启动是另一个函数的事——同一份定义可同时喂给「启动」与「出 spec」。

### 3.1 配置层：框架固定加载 env + 用户提供 `loadConfig`

> 旧设计的 `defineConfig()` / `preset.*` / `ConfigModule` 已**删除**——配置层不再让调用方声明 env schema，也不再产出 `config` 对象。

**① env：框架固定加载（用户不声明）**。框架在 `startServer` **最早阶段**按固定约定加载 env，调用方不介入：

| 行为 | 固化值 |
|---|---|
| 分层 | `.env.dev` < `.env` < `.env.local`，**外部进程注入最高**；`ENV=test` 时追加 `.env.test.local` |
| 解析器 | `dotenv`（多行值 / 引号转义 / `export` 前缀语义与现状逐字一致） |
| 固定读取约定 | `API_PORT`、`LOG_LEVEL`、`ENV` |
| 端口 | 只读 `API_PORT`，**绝不回退 `PORT`**（`PORT` 属 nginx） |
| `debug` | 由 `ENV === 'development'` 派生；**不再控制日志开关**（日志始终开启，级别取 `LOG_LEVEL`，默认 `info`） |
| 工具进程 | `vitest.config.ts` / `scripts/*.ts` 等**构建工具进程**不受 `startServer` 覆盖，须显式调用框架导出的 `loadEnvFiles()` |

**② config：用户只提供 `loadConfig`**。业务运行配置（原 `globalConfig`）统一由 `defineServer` 的 `loadConfig: (ctx: ConfigContext<Setup>) => Config | Promise<Config>` 提供；框架负责调用、**由 Redis 失效通道主动触发的重载**、启动重试，并把结果经 **`ctx.readConfig(key)`** 供消费（§6）。**快照会过时**（失效通道触发的重载会改写它），因此消费点**必须每次调用访问器**，不得把结果缓存到局部变量 / 服务字段。入参 `ctx` 是**配置尚未就绪时的可见视图**（`ConfigContext` = `SetupContext & Live<Setup>`：`log` / `env` / `service` / `disposer` + `setup` 贴入的资源包，如 `database` / `redis` / `cache`），**不含** `config` / `readConfig` / `services` / `app`；函数内可直接读 `process.env`（env 已由框架加载好），也可经资源包里的 `database` 读库。

**连接串在配置前由 `setup` 直接读 env**：`DATABASE_URL` / `REDIS_URL`（及等价连接参数）由 `setup` 在**配置前**直接从 env 读（固定约定；框架只提供 `createRedis(ctx)`，`database` 由各仓自行构造），用于构造资源包，**不**取自 `loadConfig` 返回值；故 `loadConfig` 的 `ctx` 已贴入构造好的资源包（如 `database` / `redis` / `cache`），既不循环依赖，又能让业务配置从数据库加载（D9）。

**③ 各仓现在手写、本设计不再需要的内容**：

| 现状（各仓手写） | 本设计 |
|---|---|
| `load-env.ts`（三仓 md5 相同、`expense` 缺失） | 框架在 `startServer` 最早阶段固定 `loadEnvFiles()` |
| `getPortFromEnv()` / `DEFAULT_INTERNAL_PORT` | 固定读取 `API_PORT`（不回退 `PORT`） |
| `resolveDatabaseUrl()` 等约 70 行连接串解析 | 收敛进 `setup` 自身（从 env 读 `DATABASE_URL` / `REDIS_URL`，在**配置前**引导；框架只提供 `createRedis(ctx)`）；`loadConfig` 只管业务配置值 |
| `resolveRedisUrl()` / `resolveCachePrefix()` | 连接串同上（`createRedis` 从 env 读）；`cache` 前缀改由 `service` 提供（`createCache(ctx, redis?)` 固定前缀 `<service>:`，§3.2） |
| `global-config.ts`（294～415 行/仓） | 由 `loadConfig()` 返回值 `Config` 取代；各服务只留专属值 schema（文件不删） |
| `config/index.ts` 的 `export const config = loadConfig()` | `defineServer({ loadConfig })` |

> **红线**：`generateOpenApi` 全程**不得要求配置有效**——不 `await loadConfig()`、不要求 `DATABASE_URL` / `REDIS_URL` 有效（与 CI / Docker 无 prod 配置一致；结构性保证见 §3.2 规则 A / B）。

重试参数与 Redis 失效通道由**框架固定默认**（配置变更**无周期轮询**，见 §10-13），`defineServer` **不提供**覆盖面（与「core 无参数面」同一口径，已裁定见 §10-2）。

### 3.2 `defineServer()` / `startServer()` / `generateOpenApi()`

| 函数 | 做什么 | 返回 |
|---|---|---|
| `defineServer(config)` | **纯定义**，不建连、不起服务，只把配置包成 `Server` | `Server<Setup, Services, Config>` |
| `startServer(server, options?)` | 真正跑起来：建连接、装装配、listen、装信号 | `Promise<FastifyInstance>` |
| `generateOpenApi(server)` | 只出 spec，跑到能拿到 schema 就停 | `Promise<OpenApiDocument>` |

```ts
import {
  createAuthMiddleware, createCache, createRateLimitMiddleware,
  createRedis, defaultMiddlewares, defineServer, generateOpenApi, startServer,
} from '@taicode/common-server/app'

/** 资源包形状（setup 返回值；⚠️ 必须显式标注返回类型）*/
interface AccountSetup {
  database: DatabaseModule<unknown>
  redis: RedisHandle | undefined
  cache: RedisCache
}

/** 一份定义，两个入口共用 */
export const server = defineServer({
  service: 'account',                         // 权限注册键 / cache 前缀 / 失效通道前缀 / 日志标签（非 env 派生）
  title: 'Taicode Account Service',
  description: 'Basic account services',
  version: pkg.version,                       // 必填；openapi + 权限注册用；建议从 package.json 读入；不得从 env / 数据库推导
  // 统一引导块：构造资源包（取代原 database / clients 两个字段）；在 loadConfig 之前执行
  setup: (ctx): AccountSetup => {             // ⚠️ 返回值必须显式标注返回类型（否则资源实现回调参数吃隐式 any）
    const redis = createRedis(ctx)            // 无 REDIS_URL → undefined（类型写 `RedisHandle | undefined`）
    const connectionString = process.env.DATABASE_URL ?? ''
    const schema = new URL(connectionString).searchParams.get('schema') ?? 'public'
    return {
      // 各仓自行构造（框架不再提供 Prisma 工厂）：适配器经构造参数注入；
      // ⚠️ `?schema=` 是 Prisma 约定，pg 不认、会静默丢弃 → 必须转成 `options: '--search_path=…'`
      database: new PrismaClient({
        adapter: new PrismaPg({ connectionString, options: `--search_path=${schema}` }, { schema }),
      }),
      redis,
      cache: createCache(ctx, redis),
    }
  },
  loadConfig: (ctx) => ({                     // 唯一需要提供的配置方法；ctx: ConfigContext<Setup>（env 已加载、资源包已贴上）
    server: { domain: process.env.SERVER_DOMAIN },
    cors: { origins: [] },
    account: { enabled: true, serviceUrl: process.env.ACCOUNT_SERVICE_URL },
  }),

  // 中间件：有序数组，框架严格按返回顺序注册（省略 = 默认预设 defaultMiddlewares(ctx)）
  // account 是签发方，不校下游：整体替换校验实现（verify），再追加 rateLimit。
  middlewares: (ctx) => [
    ...defaultMiddlewares(ctx).slice(0, -1),
    createAuthMiddleware({ verify: authorize }),
    createRateLimitMiddleware({ defaultLimit: { max: 600, windowMs: 60_000 } }),
  ],

  services: (ctx) => createServices(ctx.database, ctx.cache),
  routers: (ctx) => {
    // 读配置一律走访问器 `ctx.readConfig(key)`：每次调用现读最新值（不得缓存到局部变量 / 服务字段）
    ctx.app.get('/config/domain', () => ({ domain: ctx.readConfig('server').domain }))
    // ... 其余路由
  },
  onReady: async (ctx) => { /* ready 之后的动作 */ },
})
```

```ts
// source/index.ts —— 跑服务
import { startServer } from '@taicode/common-server/app'
import { server } from './server'

startServer(server).catch((error) => { console.error(error); process.exit(1) })
```

```ts
// build/openapi-gen.ts —— 只出 spec（不再需要 createApp + app.swagger()）
import { writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { generateOpenApi } from '@taicode/common-server/app'
import { server } from '../source/server'

const spec = await generateOpenApi(server)
const outputDir = join(process.cwd(), '../console/build')
await mkdir(outputDir, { recursive: true })
await writeFile(join(outputDir, 'openapi.json'), JSON.stringify(spec, null, 2))
```

```ts
// source/routers/*.ts —— 路由内抛出错误（不再在 ServerConfig 配置）
import { UserError, SystemError } from '@taicode/common-server/app'
throw new UserError('INVALID_TOKEN', 'token 无效')          // → 400
throw new SystemError('DATABASE_UNAVAILABLE', '数据库不可用')  // → 500
```

**完整签名**：

```ts
export interface ServerConfig<Setup, Services, Config> {
  // ── 身份（没有 mode）────────────────────────────────────────
  service: string                                   // 权限注册键 / cache 前缀 / 失效通道前缀 / 日志标签；非 env 派生
  title: string
  description: string
  version: string                                   // 必填；openapi + 权限注册用；建议从 package.json 读入；不得从 env / 数据库推导

  // ── 统一引导块（必填；取代原 database / clients 两个字段）────
  // 在 loadConfig **之前**执行；构造但不建连（规则 A）；返回值必须显式标注返回类型
  setup: (ctx: SetupContext) => Setup | Promise<Setup>

  // ── 配置（唯一需要提供的配置方法；env 已加载、资源包已贴上，§3.1 / §6）──
  loadConfig: (ctx: ConfigContext<Setup>) => Config | Promise<Config>

  // ── 装配：标准中间件单元（有序数组；省略 = 默认预设）────────
  middlewares?: (ctx: ServiceContext<Setup, Config>) => MiddlewareUnit<Setup, Config>[]

  // ── 业务（services 与 routers 必填，其余可选）───────────────
  services: (ctx: ServiceContext<Setup, Config>) => Services
  workers?: (ctx: ServicesContext<Setup, Services, Config>) => void | Promise<void>
  routers: (ctx: ServicesContext<Setup, Services, Config>) => void | Promise<void>
  onReady?: (ctx: ServicesContext<Setup, Services, Config>) => void | Promise<void>

  // ── listen 覆盖（极少用）────────────────────────────────────
  host?: string                                     // 默认 '0.0.0.0'
  port?: number                                     // 默认 env.API_PORT
}

export type Server<Setup, Services, Config> = ServerConfig<Setup, Services, Config> & { readonly __brand: 'taicode.server' }

export interface StartServerOptions {
  listen?: boolean                                     // 是否 listen + 装信号；默认 NODE_ENV !== 'test'
  runWorkers?: boolean                                 // 是否启动 workers；默认 NODE_ENV !== 'test'
  shutdown?: (ctx: ShutdownContext) => Promise<void>   // 整体覆盖关闭流程
}

export function defineServer<Setup, Services, Config>(
  config: ServerConfig<Setup, Services, Config>,
): Server<Setup, Services, Config>

/** 返回原生实例：不包 fastify-plugin、不返回包装对象 */
export function startServer<Setup, Services, Config>(
  server: Server<Setup, Services, Config>,
  options?: StartServerOptions,
): Promise<FastifyInstance>

export function generateOpenApi<Setup, Services, Config>(
  server: Server<Setup, Services, Config>,
): Promise<OpenApiDocument>
```

**`setup` 统一引导块（取代原 `database` / `clients` 两个字段）**：

- **签名**：`setup: (ctx: SetupContext) => Setup | Promise<Setup>`，**必填**；在 **`loadConfig` 之前**执行（§7.1）。框架把资源包（`Setup`）经 `Live<Setup>` 贴到后续每个阶段的 `ctx`：`ConfigContext<Setup> = SetupContext & Live<Setup>`，`BaseContext` / `ServiceContext` / `ServicesContext` / `MiddlewareContext` 同步由 `Setup` 泛型贯穿。
- **`SetupContext`** 只含**引导期存在的**框架设施：`log` / `env`（`ConfigEnv`）/ `service` / `disposer`。资源由 `setup` 自己构造（经引导期 helper，规则 A）。
- **保留键**：`SetupContext` 成员（`log` / `env` / `service` / `disposer`）与框架 ctx 成员（`app` / `readConfig` / `onConfigChange` / `version` / `services`）为**保留名**，资源包键不得占用（类型上交叉成 `never`，运行时框架字段胜出）。
- **约定键（契约）**：`redis`（`createRedis(ctx)` 的返回值）→ 用作配置**失效通道客户端**；资源错误分类器由**每个资源各自**通过 `ctx.registerClassifyError(classifier)` 注册（一个资源一个，各管各的错误域；按注册顺序短路，全未命中落 `UNKNOWN_ERROR`，见下）。

**三条硬约束**：

1. **`setup` 返回值必须显式标注返回类型**（如 `setup: (ctx): AccountSetup => ...`）——否则资源实现里的回调参数吃**隐式 `any`**（推断退化）。
2. **缺省资源 = 显式可选 → `T | undefined`**——「没有该资源」用 `redis: RedisHandle | undefined` 表达（键**存在**，值为 `undefined`），**不是**「键不存在」。
3. **`false` = 编译期静态开关**——资源包里写 `cache: false` 表示**静态关闭**（`Live<Setup>` 里该键不存在，访问直接编译失败；运行时 `liveResources()` 同样剔除，保证两者一致），**不能**用它做运行时条件；运行时条件用 `T | undefined`。

**资源错误分类（每个资源各自注册）**：框架自己不再持有 `DatabaseModule`；**每个资源各自注册自己的 classifyError**（如 `prisma` → `DATABASE_ERROR`、`cache`/`redis` → 缓存类错误码），只认领自己错误域内的底层错误，认领不了返回 `null` 交给下一个——这正好对应“每个资源都可能抛自己底层的错误”。`bootServer` 在 `resources(ctx)` 里收集各资源的 `ctx.registerClassifyError(...)`（零个 → `classifyResourceError` 取 `undefined`；多个 → 按注册顺序串成链短路，取第一个非 `null`），再以 `classifyResourceError?: ErrorClassifier` 交给 `registerResponse` / `registerCore`；全部未命中则错误落 `UNKNOWN_ERROR` 兜底（与删除 `database` 字段前 `database: false` 行为一致）。**不做资源包形状探测**。

**无默认值**：框架不再提供 `DEFAULT_VERSION` 兜底，缺 `version` 直接编译失败（`version` 必填、无默认）。

> **错误契约（不再配置）**：框架导出 `UserError` / `SystemError`，业务**必须**抛出二者；状态码映射由框架固定（`UserError`→400、`SystemError`→500），无 `errors` 配置项、无 `mapStatus`（§5.1 / §8）。

**为什么拆成两个函数（这就是 `mode` 消失的原因）**：`mode` 原本表达「跳过哪些内部步骤」，但「定义」与「启动」若同一函数，跳过集就只能塞进参数。拆开后 `defineServer` 不做任何事，跳过集由 `startServer` / `generateOpenApi` 各自内部固定，调用方无法也不需要声明状态。

**两个入口的跳过集**（内部步序见 §7）：

| 内部步骤 | `startServer` | `generateOpenApi` |
|---|:---:|:---:|
| `createFastify`（含内置 logger / `requestId`） | ✅ | ✅ |
| `setup`（统一引导块：构造资源包但**不建连**，规则 A） | ✅ | ✅ |
| core 装配（`schema` → `cookie` → `response` → `openapi`） | ✅ | ✅ |
| `loadConfig`（await） | ✅ | ❌ |
| `createServices` | ✅ | ✅ |
| `registerMiddleware`（标准中间件） | ✅ | ✅ |
| `initLifecycleUnits`（统一 init，setup 资源包 → services 声明序 → middlewares 数组序）+ `workers` | ✅ | ❌ |
| `routers` / `ready` | ✅ | ✅ |
| `onReady` / `listen` / signal | ✅ | ❌ |

**出 spec 的 cache / redis 语义（写死）**：两条规则让「出 spec 不需要真连 Redis」**结构性成立**——

- **规则 A（惰性包装）**：`setup(ctx)` 在**两个入口都执行**（含出 spec 路径），但只**构造**资源包、**不建连**；`redis` / `cache` 一律是惰性包装（`createRedis(ctx)` / `createCache(ctx, redis?)`），构造时不建连、不 ping，首次真正使用才建连，故 spec 路径不触发任何连接。
- **规则 B（硬约束）**：`setup` / `services` / `routers` 的**工厂函数**与 `middlewares`（**数组构造**）不得在构造期查库 / 连 Redis / 发网络请求；一切需要真实连接的初始化放 service 的 `init()` / `workers` / `onReady`。违反会在 `generateOpenApi` **立刻暴露**。
- **规则 B 补充（`readConfig` 在出 spec 路径抛错）**：`generateOpenApi` 不调 `loadConfig`，因此该路径下 `ctx.readConfig(key)` **一律抛 `SystemError('CONFIG_UNAVAILABLE')`**；任何单元（含 core）都**不得在构造期读配置**（与规则 B 一致），需要在请求期 / 单元 `init()` 之后**现读**。spec 路径无请求，正常不会触发。

### 3.3 三层 API

| 层 | 内容 | 谁用 |
|---|---|---|
| **L1** | `defineServer({ service, setup, loadConfig, services, routers })` + `startServer(server)` | 所有服务（5/5） |
| **L2** | `middlewares: (ctx) => [ ...defaultMiddlewares(ctx), createRateLimitMiddleware({ ... }) ]`（换实现 = 把对应 `createXxxMiddleware(...)` 放到数组对应位置） | 需要改默认行为的服务 |
| **L3** | `startServer(server, { listen, runWorkers, shutdown })` | 逃生用 |

**模块（`ServerModule`）从公共 API 彻底删除**——`MODULE_NAMES` / `PENDING_MODULES` / `assemble.ts` 拓扑校验（约 250 行）全部移除。顶层 `plugins` 参数不提供：需要非预置挂载单元时，仓内在 `routers(ctx)` 里用 `ctx.app.register(...)` 自行注册。

---

## 4. 装配单元：`services` 与 `middlewares`

两者同构：都是 `(ctx) => ...`，产物都实现**统一生命周期单元 `LifecycleUnit`**。

### 4.1 统一生命周期单元（`LifecycleUnit`）

```ts
/** 带可选名字的单元基类：名字用于错误定位 / 日志跟踪 */
export interface NamedUnit {
  name?: string                       // 可选：错误定位 / 日志跟踪，不影响注册 / 启动顺序
}

/** services 单元：NamedUnit + init/dispose（不得声明 dependsOn） */
export interface LifecycleUnit extends NamedUnit {
  init?(): void | Promise<void>       // 启动：框架按声明序逐个 await
  dispose?(): void | Promise<void>    // 关闭：框架按声明逆序逐个 await
}
```

**能力分级（类型层面，§4.2）**：`LifecycleUnit` 与 `MiddlewareUnit` 都只继承 `NamedUnit`（仅 `name`），**都不暴露 `dependsOn`** —— `services` 之间不得相互依赖，顺序语义只有「对象声明序 / 数组序」。

**有效名字（确定性退路，不要求用户命名）**：

| 集合 | 有效名字 | 说明 |
|---|---|---|
| `services` | `unit.name ?? 对象键` | 对象键在 JS 对象内天然唯一，默认零配置可用 |
| `middlewares` | `unit.name ?? '<service>:middleware[<index>]'` | 数组无键，退路用「服务名 + 序号」 |

**顺序规则**：

- **名字用途**：`name` 用于**报错定位 / 日志跟踪**（§7.1）；有效名字同时出现在报错与逐单元日志里，只影响展示与日志，不变任何注册 / 启动顺序。
- **顺序只由声明决定**：`services` 按**对象声明序** `init()`、**倒序** `dispose()`；`middlewares` 按**数组序** `init()`、**逆序** `dispose()`（§4.2 注册序亦严格等于数组序）。`name` 与顺序无关。
- **不得声明依赖**：`services` 之间**不得相互依赖**——`dependsOn` 已从契约与类型中移除（D8），顺序只由声明序决定。
- **边界**：不递归进嵌套对象、不识别 `Symbol.dispose`、数组元素自带的 `dispose()` 不认——保持单一约定，让「谁被关了」可预测。持有常驻资源（timer / consumer / client）直接放进 `dispose()`。
- 不再有 `initServices` / `disposeServices` 独立 hook：初始化 + 回收收敛为同一个模型。

### 4.2 `middlewares`：有序数组 + 标准接口

```ts
middlewares?: (ctx: ServiceContext<Setup, Config>) => MiddlewareUnit<Setup, Config>[]
```

- 返回**有序数组**，框架**严格按数组顺序**注册每一项：**没有键、没有枚举、没有内置相对顺序魔法**。顺序完全由调用方决定。
- 省略 `middlewares` → 框架调用**默认预设** `defaultMiddlewares(ctx)`（§5.2）。
- 跳过某一项 = 自建数组时不放进它；换实现 = 把对应 `createXxxMiddleware(...)` 放到数组对应位置。**不再有每键 `false` 语义**。
- 数组在 compose 阶段（`createServices` 之后）构造，构造期 `ctx.services` 已就绪。
- **单元一律不得声明 `dependsOn`**：中间件的依赖关系就是数组顺序（`auth` 早于 `rateLimit` 等）；**类型层面 `MiddlewareUnit` 不暴露 `dependsOn`**（它只继承 `NamedUnit`，§4.1）。**中间件可声明 `name`，用于日志定位**（注册 / init / dispose 逐单元日志，§7.1）；**建议给自定义中间件命名，内置四个已自带（`cors` / `context` / `auth` / `rateLimit`）**；不命名时走退路 `<service>:middleware[index]`。

**标准接口（公共契约，不含任何框架内部类型）**：

```ts
export type NextFunction = () => Promise<void>

/** 标准请求视图：框架提供的只读投影 */
export interface RequestView {
  readonly method: string
  readonly url: string
  readonly headers: Readonly<Record<string, string | string[] | undefined>>
  readonly requestId: string
  user?: unknown                     // 认证后由 auth 单元填充
  token?: unknown
}

/** 标准响应视图 */
export interface ReplyView {
  header(name: string, value: string): void
  status(code: number): ReplyView
  send(body?: unknown): void         // 结束响应
}

/** 中间件单元：与 services 的值同构；是标准接口，由框架内部适配为框架钩子 */
export interface MiddlewareUnit<Setup = unknown, Config = unknown> extends NamedUnit {   // 只带 `name`，不得声明 `dependsOn`
  handle(input: MiddlewareInput<Setup, Config>, next: NextFunction): void | Promise<void>
  init?(): void | Promise<void>
  dispose?(): void | Promise<void>
}

export interface MiddlewareInput<Setup, Config> {
  request: RequestView
  reply: ReplyView
  ctx: MiddlewareContext<Setup, Config>
}

/** 与 services 共用**同一个** ctx 实例；中间件侧只给去掉 `app` 的投影 */
export type MiddlewareContext<Setup, Config> = Omit<ServiceContext<Setup, Config>, 'app'>
```

- **适配**：框架把每个单元的 `handle` 注册为框架的对应阶段钩子（默认 `preValidation`），并桥接 `next`；`handle` 返回而不调用 `next` 即**终止链**（由框架收尾响应）。
- **内置单元 vs 自定义单元**：内置标准单元（`cors` / `context`）内部可绑定到框架阶段（`cors` 走全局插件、`context` 走 `decorateRequest`），由**框架内部适配器**负责；自定义单元走通用 `handle` → 默认阶段钩子路径。适配器**不进公共契约**。
- **不暴露框架类型**：公共契约里不出现 `FastifyInstance` / `FastifyRequest` / `FastifyPluginAsync`；需要框架内部能力的装配一律归 core（§5）。
- **`opts` 只承载策略与行为**（`verify` / `check` / `origins` / `defaultLimit`），它们在 `server.ts` 顶层即已知；需要运行时数据的单元在**注册期**从框架注入的 `ctx` 读取。

工厂**直接返回单元**，无中间层：

```ts
export function createCorsMiddleware(opts?: CorsMiddlewareOptions): MiddlewareUnit
export function createContextMiddleware(opts?: ContextMiddlewareOptions): MiddlewareUnit
export function createRateLimitMiddleware(opts?: RateLimitMiddlewareOptions): MiddlewareUnit
export function createAuthMiddleware(opts?: AuthMiddlewareOptions): MiddlewareUnit
```

### 4.3 `services`

```ts
services: (ctx: ServiceContext<Setup, Config>) => Services
```

- 返回一个扁平对象；**每个值可选实现 `LifecycleUnit`**，无需在应用层手写收集。**对象键即该单元的有效名字**（§4.1）；框架按**对象声明序** `init()`、**倒序** `dispose()`。`services` 之间**不得相互依赖**（`dependsOn` 已移除，§4.1）。
- 框架只遍历自身可枚举属性，检查 `typeof value.init / value.dispose === 'function'`。

```ts
export function createEmailProcessor(deps): EmailProcessor & LifecycleUnit { /* init() 启、dispose() 停 */ }
```

---

## 5. 框架内置装配（core）与可插拔标准中间件

**分层规则（为满足「不接触框架内部」而做的取舍）**：

- **必须依赖框架内部能力**的装配归 **core**：`schema` / `response` / `cookie` / `openapi` / `logging`（+ `requestId`）。它们是**框架集成能力**，用户**既不能替换也不能修改**——需要的值由框架自身从 env（如 `LOG_LEVEL`）与 `ctx.readConfig(key)`（如 cookie 经 `readConfig('server')` 取 domain 来源）**现读数据**，不暴露成用户选项。信封与错误 / 404 映射由 `response` 决定，因错误类型已被强制（§5.1），故 `response` 无需可替换。
- **能用标准接口表达**的能力才作为**标准中间件单元**暴露：`cors` / `context` / `auth` / `rateLimit`——放进 `middlewares` 数组，顺序自定。

### 5.1 core（内置装配，锁定）

core = `schema` / `response` / `cookie` / `openapi` / `logging`（+ 既有 `requestId`）：**框架集成能力，禁止替换与修改**。原 `ServerConfig.core?: CoreOptions` **已删除**——既然禁止修改，就不应存在用户可覆盖的参数面；这些项的行为参数由框架自身决定（需要的值从 env 与 `ctx.readConfig(key)` **现读数据**，而非暴露成选项）。

| core 项 | 框架固定行为 |
|---|---|
| `schema` | `fastify-type-provider-zod` 的 validator / serializer compiler；响应 schema 由框架统一生成（修 `release` 错误响应 schema 过期） |
| `response` | 信封 `{ status, message, data }`（错误时 `data: null`，`status` 放错误码字符串）；`setNotFoundHandler` → 404 + `NOT_IMPLEMENTED`（落 `warn`）；`setErrorHandler` 固定分支：`UserError.is()`→400 / `SystemError.is()`→500 / zod→400 / serde→500 / Prisma→500 / 未知→500。其中 **Prisma→500 分支来自每个资源各自经 `ctx.registerClassifyError` 注册的分类器**（`registerResponse` / `registerCore` 接受 `classifyResourceError?: ErrorClassifier`；无则落 `UNKNOWN_ERROR` 兜底，§3.2）。错误日志分级：`UserError` / zod → `warn`，其余 → `error`（带 stack）。**用户不可替换**；错误只给稳定**码**，文案不归框架（§10-6），不改信封与状态码 |
| `openapi` | `@fastify/swagger` + `@scalar/fastify-api-reference`；`/reference` 与 `/reference/openapi.json`；`servers: [{ url: '/' }]`（构建期不依赖 env / 数据库）；`version` 取 `ServerConfig.version`（必填，无默认）；`securitySchemes.bearerAuth`；`onListen` 打印实际地址；逐级 `$ref` 修复由框架内置 |
| `cookie` | `@fastify/cookie`；cookie 名 / domain 经 `ctx.readConfig('server')` **请求期现读**（不得缓存，刷新后即生效）；显式设 `sameSite`（默认 `lax`）与 `secure`（默认 `ENV === 'production'`）；注册在 `auth` 之前（框架内置序），故 `auth` 读 cookie 无需用户保证 |
| `logging` | `createFastify` **总是**建 pino logger（level 取 `LOG_LEVEL`，默认 `info`）；默认 `redact`：`authorization` / `cookie` / `set-cookie` / `*.token` / `*.password` / `*.secretKey` / `*.secretValue`；请求 / 错误日志分级。**始终开启**（原 `logging: false` 开关随 `CoreOptions` 一并删除），不再由 `debug` 控制 |
| `requestId` | 入站 header（固定 `x-request-id`）存在且非空 → 复用，否则用 `randomUUID` 写入 `request.id`；**响应统一回吐 `reply.header('x-request-id', request.id)`**（进日志 + 进响应 header，**不进响应体**，§8）；出站客户端须带同一 `x-request-id` 实现跨服务串联 |

**错误类型强制**：`UserError` / `SystemError` 由框架直接提供并导出，业务**必须**抛出二者；响应映射固定（`UserError`→400、`SystemError`→500）。`ServerConfig.errors` 与 `mapStatus` **已删除**，错误类型与状态码不可配置。

**框架自身的错误码**（`status` 字段取值，稳定不重命名）：

| 码 | 类型 | 触发 |
|---|---|---|
| `CONFIG_UNAVAILABLE` | `SystemError` | 配置未就绪时调用 `readConfig(key)`（§3.2 / §6） |

> `zod` 为框架**运行期 `dependencies`**：core 的 `schema`（`fastify-type-provider-zod`）在运行期 `import { z } from 'zod'`，属框架自身运行期能力，不应让每个消费者自行对齐版本。

### 5.2 标准中间件单元（可插拔）

单元清单：`cors` / `context` / `auth` / `rateLimit`（均可替换；`rateLimit` 仍不在默认预设内）。`response` 已收回 core（§5.1），不再作为可替换单元。

| 单元 | 签名（要点） | 默认 / 说明 |
|---|---|---|
| `createCorsMiddleware` | `{ origins?: string[] \| '*'; credentials?: boolean }` | 不传 → **每次请求现读** `ctx.readConfig('cors')`（配置刷新后立即生效，不得缓存）；**未配置即放行任意源 + 首次请求 warn 一次**（对齐现状四家；构造期不读配置，规则 B）；迁移前须核对各环境 `cors` 行 |
| `createContextMiddleware` | `{ decorateAs?: string }`（默认 `'ctx'`） | `decorateRequest('ctx', ...)`，消费既有 `context/createContext` |
| `createAuthMiddleware` | `{ verify?; cookieNames?; registerPermissions?; skip?; mapError? }` | 校验下游 token（4/5 服务用）。默认 `skip`：`OPTIONS` → 未匹配路由 → `NoLoginRequired` → `docPath`。默认 `verify` 为**框架内置 account HTTP 客户端**（`POST /gateway/verify` + 信封解析），可经 `verify` 整体替换——account `serviceUrl` 门槛**仅作用于内置 verify**，提供自定义 `verify` 时不做该门槛。`registerPermissions` **默认 `true`**：`startServer` 的 `onReady` 阶段读**框架路由注册表**（core 装配期 root `onRoute` 采集，`readRegisteredOperations` / `toPermissionOperations`；模块 `source/app/permission-operations.ts`，框架内置，**不进公共面**）提取操作，非空则 `POST ${account.serviceUrl}/permission/operation/register`，体 `{ service, version, operations }`（`service` = `ctx.service`，`version` = `ServerConfig.version`，**必填，不再有 `'0.0.0'` 默认值**）；成功判定与 `/gateway/verify` 同口径（HTTP ok **且** 信封 `status === 'SUCCESS'`）。**跳过**：`registerPermissions === false`；`ctx.readConfig('account')` 无 `serviceUrl`（自然排除 account 自身）；出 spec 路径（`generateOpenApi` 不调 `loadConfig`，配置不可用）。**失败不致命**：`log.error` 后继续启动，不中断 `startServer` |
| `createRateLimitMiddleware` | `{ store?: 'redis' \| 'memory'; defaultLimit?: { max; windowMs } }` | 路由级限流 + Redis store（未配 Redis 自动降级 memory + warn）；`TOO_MANY_REQUESTS` 仍映射 **400**。**不在默认预设内**，要装就显式放进数组 |

> `auth` 各字段契约（`AuthVerifyInput` / `AuthVerifyResult` / `AuthSkip` / `AccountIntegrationConfig` / `AuthMiddlewareOptions`）见 §5.2.1。

**默认预设**（省略 `middlewares` 时使用）：

```ts
export function defaultMiddlewares<Setup, Config>(ctx: ServiceContext<Setup, Config>): MiddlewareUnit<Setup, Config>[] {
  return [
    createCorsMiddleware(),        // 默认每次请求现读 ctx.readConfig('cors')
    createContextMiddleware(),
    createAuthMiddleware(),
  ]
}
```

- 预设顺序 `cors → context → auth` 只是**预设内容**，不是框架常量：可 `...defaultMiddlewares(ctx)` 后替换 / 插入 / 删除任意项。
- `rateLimit` **不在**预设内（唯一一个默认不装的项）。
- **相对顺序**：`response` / `cookie`（均 core）由框架内置序自动早于中间件单元；**仅剩一条需调用方自行保证**：`auth` 早于 `rateLimit`（限流键依赖 `request.user`）。

#### 5.2.1 `auth` 契约（逐字对齐 `source/app/middleware/auth.ts`）

下列类型均由 `@taicode/common-server/app` 以 `export type` 直接导出，字段名 / 可选性与实现原文一致。

```ts
/** 传给 `verify` 的请求元信息（不参与鉴权判定，仅供下游审计 / 日志） */
export interface AuthVerifyMetadata {
  requestId?: string
  method?: string
  url?: string
  ip?: string
  ips?: string[]
  userAgent?: string
  referrer?: string
}

/** 传给 `verify` 的校验入参（不含 `service`，由中间件补齐，见下） */
export interface AuthVerifyInput {
  token?: string
  apiKey?: string
  operation?: string
  resource?: Record<string, unknown>
  accessControls?: string[]
  metadata?: AuthVerifyMetadata
}

/** `verify` 的返回：只回填 `request.user` / `request.token` 两个装饰位 */
export interface AuthVerifyResult {
  user?: unknown
  token?: unknown
}

/** 自定义跳过条件：返回 `true` 即放行（`undefined` 与 `false` 同义） */
export type AuthSkip = (
  request: FastifyRequest,
  ctx: MiddlewareContext<unknown, unknown>,
) => boolean | undefined

/** `ctx.readConfig('account')` 的形状（框架内置 account HTTP 客户端目前只消费 `serviceUrl`） */
export interface AccountIntegrationConfig {
  enabled?: boolean
  serviceUrl?: string
  accessKey?: string
  secretKey?: string
}

export interface AuthMiddlewareOptions<Setup = unknown, Config = unknown> {
  /** 整体替换校验实现（缺省走框架内置 account HTTP 客户端）；提供后不做 account `serviceUrl` 门槛 */
  verify?: (
    input: AuthVerifyInput & { service: string },
    ctx: MiddlewareContext<Setup, Config>,
  ) => Promise<AuthVerifyResult>
  /** 读取 token 的 cookie 名（缺省现读 `ctx.readConfig('server').cookieNames`） */
  cookieNames?: string[]
  /** 是否在 `startServer` 的 `onReady` 阶段向 account 自注册权限操作（默认 `true`） */
  registerPermissions?: boolean
  /** 跳过条件（返回 true 即放行）；缺省为框架默认 skip 集合 */
  skip?: AuthSkip
  /** 错误映射（缺省：非 `UserError` / `SystemError` 一律 → `SystemError('EXTERNAL_SERVICE_ERROR')`） */
  mapError?: (error: unknown) => Error
}
```

**请求期语义（逐条对齐实现）**：

- **凭证提取顺序**：`Authorization: Bearer <token>` → `Authorization: apikey-<key>` → 依次尝试 `cookieNames` 中的 cookie（取首个非空值）；三者皆无 → `UserError('INVALID_TOKEN', '缺少访问凭证')`。
- **`cookieNames` 缺省**：未传或传空数组时，请求期现读 `ctx.readConfig('server').cookieNames`；仍为空则回落 `['token']`。
- **`operation` / `accessControls` / `resource` / `metadata`**：由中间件自动填入，调用方无需传。`operation` 优先取匹配路由 `schema.operationId`，未声明时回落 `request.routeOptions.url`；`accessControls` 取 `request.routeOptions.config.accessControls`；`resource` 取 `request.params`（路由参数）；`metadata` 取 `{ requestId, method, url, ip, ips, userAgent, referrer }`（依次来自 `request.id` / `request.method` / `request.url` / `request.ip` / `request.ips` / `request.headers['user-agent']` / `request.headers.referer`）。
- **`service`**：中间件自动补为 `ctx.service`，故 `verify` 的实际入参是 `AuthVerifyInput & { service: string }`。
- **默认 `skip`**（`defaultAuthSkip`，同属公共导出）：`OPTIONS` → 未匹配路由（无 `routeOptions.url`）→ `docPath` 前缀 → 路由配置含 `NoLoginRequired`，任一命中即放行。**account `serviceUrl` 门槛不在 `skip` 内**：它由 `preValidation` 钩子承担，且**仅在使用内置 verify 时**生效（`!options.verify && !account?.serviceUrl` 时放行）；提供自定义 `verify` 时仍照常校验。
- **默认 `verify`**（框架内置 account HTTP 客户端）：`POST ${account.serviceUrl}/gateway/verify`，体 `{ token, apiKey, service, operation, resource, accessControls, metadata }`；成功判定 = HTTP ok **且** 信封 `status === 'SUCCESS'`，否则抛 `UserError(status ?? 'AUTH_FAILED', message)`；成功时 `request.user = result.user`、`request.token = result.token`（默认实现回填 `data.token ?? 入参 token`）。account 未配置 `serviceUrl` 时抛 `SystemError('CONFIG_UNAVAILABLE')`（不再 `new URL(path, undefined)` 抛 `TypeError`）；提供自定义 `verify` 时不受该门槛约束。
- **`mapError` 缺省**：`UserError` / `SystemError` 原样抛出，其余（网络失败 / 非 JSON / 未知异常）→ `SystemError('EXTERNAL_SERVICE_ERROR', { cause })`。
- **`registerPermissions`**：跳过条件与「失败不致命」见上表 `createAuthMiddleware` 行与 §10-11。

---

## 6. 统一 `ctx`

```ts
/** 框架在配置前固定加载的 env（固定读取约定，§3.1） */
export interface ConfigEnv {
  ENV: string                          // debug 由 ENV === 'development' 派生
  API_PORT: string                     // 只读 API_PORT，绝不回退 PORT
  LOG_LEVEL: string                    // 默认 'info'
}

/** 剔掉值为 `false` 的键：编译期静态开关（`false` = 该键在 `ctx` 上不存在） */
export type Live<T> = { [K in keyof T as T[K] extends false ? never : K]: T[K] }

/** `setup(ctx)` 的入参：**只含引导期确实存在的框架设施** */
export interface SetupContext {
  log: LoggerLike
  env: ConfigEnv                       // 已由框架加载；如 ENV / API_PORT / LOG_LEVEL
  service: string                      // 权限注册键 / cache 前缀 / 失效通道前缀 / 日志标签
  disposer: Disposer
}

/** loadConfig 阶段视图：`SetupContext` + 资源包（`Live<Setup>`）；不含 `config` / `services` / `app` */
export type ConfigContext<Setup> = SetupContext & Live<Setup>

/** 配置已就绪后的基础视图：资源包（`Live<Setup>`）+ 框架设施 */
export type BaseContext<Setup, Config> = Live<Setup> & {
  app: FastifyInstance
  log: LoggerLike
  service: string                      // 权限注册键 / cache 前缀 / 失效通道前缀 / 日志标签（中间件与服务均需）
  readConfig<Key extends keyof Config>(key: Key): Config[Key]
                                       // 读**最新**配置的某个键（**每次调用现读，不得缓存**；快照未就绪 → 抛 CONFIG_UNAVAILABLE）
  disposer: Disposer
  onConfigChange(listener: (next: Config) => void): () => void   // 订阅刷新（仅用于副作用）；关闭步 unsubscribeConfig 统一退订
}

/** services 与 middlewares 共用**同一个** ctx 类型 */
export type ServiceContext<Setup, Config> = BaseContext<Setup, Config> & {
  version: string                      // 取 ServerConfig.version（必填，无默认；openapi 用）
  services: unknown                    // 阶段相关：services 构造期未就绪；middlewares 构造期 = 已建 services
}

/** 中间件侧投影：与 services 共用同一 ctx 实例，仅去掉 `app` */
export type MiddlewareContext<Setup, Config> = Omit<ServiceContext<Setup, Config>, 'app'>

/** workers / routers / onReady 的强类型 services 视图 */
export type ServicesContext<Setup, Services, Config> = BaseContext<Setup, Config> & { services: Services }
export type ShutdownContext = BaseContext<unknown, unknown> & { services: unknown }
```

- `ConfigContext` 是 `loadConfig(ctx)` 的入参视图：= `SetupContext & Live<Setup>`——`SetupContext` 只含**引导期确实存在的设施**（`log` / `env` / `service` / `disposer`），资源包（如 `database` / `redis` / `cache`）由 `setup` 贴入。**不含** `config` / `readConfig`（配置尚未就绪）、`services`（尚未构造）、`app`——故 `loadConfig` 不能依赖它们（§3.1 / D9 / §10-10）。
- `ctx.log` 从第 1 步起即可用（`createFastify` 后即 `app.log`），无需捕获实例。
- `ctx` 是**同一个对象的分阶段视图**：`services` 构造期 `ctx.services` 未就绪；`middlewares` 构造期（`createServices` 之后）已就绪 → 中间件可读 `ctx.services`。
- `ctx.app` 只出现在服务侧类型；中间件侧类型 `MiddlewareContext` = `Omit<ServiceContext, 'app'>`（满足 D6）。
- 阶段视图保留 6 个名字（+ `ShutdownContext`）：`SetupContext` / `ConfigContext` / `BaseContext` / `ServiceContext` / `MiddlewareContext` / `ServicesContext`。资源包（`Live<Setup>`）是 `ConfigContext` / `BaseContext` 及其派生的共同底座；`workers` / `routers` / `onReady` 用 `ServicesContext`（强类型 services 视图）；不再保留 `clients` 阶段与 `ClientsContext` / `WorkerContext` / `RouterContext` / `ReadyContext` 这类纯别名。
- `ctx.services` 的**键恒等于 `services` 工厂返回对象的键**：`name` 只影响报错里的展示名与逐单元日志（§7.1），不改键名（避免运行期取值错位）。
- 配置**不以快照字段暴露**：`BaseContext` 只有访问器 `readConfig<Key extends keyof Config>(key): Config[Key]`——**每次调用都现读最新快照**（框架完成 `loadConfig` / Redis 失效通道触发的重载后立即生效）；**不得缓存返回值**（把结果存进局部变量 / 服务字段会拿到陈值）。需要感知变更、重建**派生状态 / 客户端**等**副作用**时，用 `ctx.onConfigChange(listener)` 订阅（退订函数在关闭步 `unsubscribeConfig` 统一调用，§7.3）——但**读值仍一律走 `readConfig`**。
- `generateOpenApi` **不调 `loadConfig`**，故该路径下 `ctx.readConfig(key)` **一律抛 `SystemError('CONFIG_UNAVAILABLE')`**：任何单元不得在**构造期**读取配置（与规则 B 一致），需在请求期 / `init()` 之后现读。spec 路径无请求，正常不会触发。
- 构造期限制（规则 B）：`setup` / `services` / `routers` / `middlewares` 不得在构造期查库 / 连 Redis。

---

## 7. 生命周期步序与关闭序

### 7.1 内部步序（由 `startServer` / `generateOpenApi` 执行，使用者不需要知道）

```text
prepare:  createFastify(+ 内置 logger/requestId)
          → setup(统一引导块；构造资源包但不建连，规则 A)
          → core 装配(schema→cookie→response→openapi)
compose:  loadConfig(await) → createServices → registerMiddleware
          → initLifecycleUnits(setup 资源包 → services 声明序 → middlewares 数组序) → workers → routers
activate: onClose → ready → onReady → listen(+ signal)
```

要点：

- `setup` 是**统一引导块**，排在 **`loadConfig` 之前**（连 core 装配之前）：`await server.setup(SetupContext)` 只**构造**资源包（**不建连**，规则 A），其入参 `SetupContext` 只含 `log` / `env` / `service` / `disposer`；返回的资源包（`Live<Setup>`）被贴到后续每个阶段的 `ctx`。
- `loadConfig` 是 **`await`** 的异步步骤：`await ctx.loadConfig(ConfigContext)` + 启动刷新（修「配置加载同步槽位」的历史补丁）。其 `ConfigContext` 由 `prepare` 的 `setup` 资源包 + 框架设施投影而来；资源包里的 `database` / `redis` / `cache` 已在 `setup` 里构造（连接串由引导期 helper 从 env 读），故 `loadConfig` 的 `ctx` 已含它们（§3.1 / §3.2 / §6 / D9）。
- **`createServices` 前置到 `registerMiddleware` 之前**：① account 的 auth 需要 8 个 service + cache；② 用户要求「中间件也可能访问 database / cache / services」。故中间件可经 `ctx.services` 访问。
- `registerMiddleware`：先把 `middlewares(ctx)` 构造为有序数组，再**严格按数组序**注册每项（无键、无顺序常量、无「内置 / 自定义」之分）。
- **逐单元日志**：框架在**中间件注册**（每个单元注册后一条 `debug`，字段 `{ service, unit, stage: 'middlewares' }`）与**生命周期 `init` / `dispose`**（逐单元 `debug` 开始 / 完成，失败 `error`，字段 `{ service, unit, stage, phase }`）**按单元打日志**；`unit` = 有效名字（§4.1 退路），`stage` ∈ `setup` / `services` / `middlewares`，`phase` ∈ `init` / `dispose`（全拼，D5）。逐单元用 `debug` 以避免启动日志爆炸，失败一律 `error`。
- `disposeConfig` 合并进 `unsubscribeConfig`（两者永远成对）。
- **实现文件划分**（框架内部，不进公共面）：`boot.ts` = 编排（`resolvePort` / `bootServer` + `BOOT_PHASE_*` / `DEFAULT_HOST`）；`middleware-adapter.ts` = 标准中间件单元 → 框架钩子的适配与注册（`createStandardUnitHook` / `registerMiddlewares`）；`config-maintenance.ts` = 启动加载重试 + Redis 失效通道（无周期轮询）；`lifecycle.ts` = init / dispose 序（含关闭步 `disposeLifecycleUnits`，setup 资源包 → services → middlewares）；`redis.ts` = 引导期 helper（`createRedis` / `createCache`，供 `setup` 调用）。

### 7.2 使用者可见 hook

| 序 | hook | `ctx` 可见字段 | 必填 |
|---|---|---|---|
| 0 | `setup(ctx)`（`SetupContext`；在 `loadConfig` **之前**） | `log, env, service, disposer` | **是** |
| 1 | `services(ctx)` | `app, log, service, readConfig, disposer` + 资源包（`database, redis, cache, …`） | **是** |
| 2 | `workers(ctx)` | 同上 + `services` | 否 |
| 3 | `routers(ctx)` | 同上 | **是** |
| 4 | `onReady(ctx)` | 同上 | 否 |

> 原 `clients(ctx)` hook 已删除：外链客户端等资源统一收进 `setup` 资源包（§3.2）。

> `middlewares` **不是**使用者可见 hook——它是 `ServerConfig.middlewares(ctx)`，在 compose 阶段构造为有序数组。`init()` / `dispose()` 也不是 hook，而是框架统一 await 的单元方法。
> `signal` 不是独立开关：仅 `listen: true` 时装信号处理。

### 7.3 关闭序（3 步）

| # | 步 | 内容 |
|---|---|---|
| 1 | `stopProducers` | `disposer.dispose()` —— `workers` 经 `ctx.disposer` 注册的常驻生产者停止（cron / queue consumer / 常驻定时器） |
| 2 | `unsubscribeConfig` | `config` 订阅回调（`ctx.onConfigChange` 的退订函数）退订 + 失效通道退订（无刷新定时器） |
| 3 | `disposeLifecycleUnits` | **统一逆序 dispose**：中间件单元（数组逆序）→ `services`（**对象声明序逆序**）→ `setup` 资源包（**逆序**，地基最后释放）；逐单元 `debug`（开始 / 完成）+ 失败 `error`（带 `service` + `unit`，§7.1）；每步 `Promise.allSettled`，失败不阻断后续 |

**「Redis / 数据库晚于一切消费者释放」语义的承接**：框架自己不再持有 `redis` / `database`（原第 5 / 6 步 `disposeRedis` / `disposeDatabase` 删除）。该语义改由 `setup` 资源包里的 `LifecycleUnit` 承接——资源项排在 `disposeLifecycleUnits` 的**末位**（中间件 → services → setup 资源包逆序），故 `redis` / `database` 仍晚于一切消费者释放。

单步抛错记录后继续，最后聚合上报。

---

## 8. 不可动契约（回归红线）

| 契约 | 内容 |
|---|---|
| 响应信封 | `{ status, message, data }`；错误时 `data: null`；`status` 放**错误码字符串** |
| 状态码映射 | `UserError→400`、`SystemError→500`、zod→400、serde→500、Prisma→500、未知→500、未匹配路由→404。**禁止按 `error.type` 细分** |
| 文档路径 | `/reference`、`/reference/openapi.json` |
| 错误码字面量 | `INVALID_TOKEN` / `SECURITY_CODE_REQUIRED` / `NOT_IMPLEMENTED` 等不得重命名 |
| 服务名 | `account` / `expense` / `notice` / `release` / `observai`（权限注册键） |
| 请求 ID | **进日志 + 进响应 header `x-request-id`**；**不进响应体**；日志字段键名统一为全拼 `requestId` |
| 错误判定 | `UserError.is()`（`Symbol.for`），**不用 `instanceof`** |
| Prisma | 生成的 client 不得从 common 引用；各仓在 `setup` 里**自行构造**（作为资源包的一个值），框架不再提供 Prisma 工厂 |
| 权限点 | permission code 留在各服务，common 只提供机制 |
| 返回值 | `startServer()` 返回**原生 `FastifyInstance`**；不包 `fastify-plugin`、不返回包装对象 |
| 类型增强 | `request.user` / `request.token` / `request.id`、`routeOptions.config.accessControls` 的 `declare module 'fastify'` 由 common 统一提供；各仓删除自建声明 |

---

## 9. 迁移要点

一步到位，**不保留兼容层**（`modules` / `PENDING_MODULES` / `extraPlugins` 不做别名）。

- **通用改造**：每仓在 `source/server.ts` 写 `defineServer`（含 `service` + `setup` + `loadConfig`，目标 ≤ 30–40 行）+ `source/index.ts`（`startServer`）+ `build/openapi-gen.ts`（`generateOpenApi`）。原 `database` / `clients` 字段的职责统一收进 `setup` 资源包（`database` / `redis` / `cache` / 外链客户端）。删除 `plugins/{response,openapi,cors,schema,cookie,auth}.ts` 与 `config/{config,load-env,global-config}.ts`（`response` 收回 core（§5.1）；业务配置全部收敛进 `loadConfig()`，只留服务专属值 schema）。错误抛出统一改为框架导出的 `UserError` / `SystemError`。
- **权限操作自注册收归框架（§5.2 / §10-11）**：删除各仓自写的 `extractPermissionOperations` 与对 account SDK `registerPermissionOperation` 的调用（`release` / `notice` / `observai` 各有一份；`expense` 同理），改由 `createAuthMiddleware` 内置（`registerPermissions` 默认 `true`）。account 自身因无 `serviceUrl` 自动跳过。
- **`account`**：`auth` 用 `createAuthMiddleware({ verify })` **整体替换校验实现**，原鉴权逻辑整体搬进 `verify`。本仓是提供方，无下游 SDK 删除任务。
- **`release` / `notice` / `expense`**：删除服务端生成的 account SDK（`packages/server/source/clients/account`）；改 `clients/index.ts`（去 account interceptor）与 `test/app.ts`。`console` 侧 SDK 不动；`observai` 手写客户端收敛为框架内置实现。
- **后台资源仓（`expense` / `observai`）**：queue consumer / cron 经 `LifecycleUnit.init()/dispose()` 或 `workers` + `ctx.disposer` 承接。
- **`release` 特例**：公开路由也要 verify 取 `user`，用 `createAuthMiddleware({ skip })` 显式表达 skip，不依赖默认值。
- **数据形状**：`loadConfig()` 返回值里的 `account` 归一为 `{ enabled, serviceUrl, accessKey, secretKey }`。
- **必须同步改造的调用点**（env 改由框架固定加载、配置改由 `loadConfig` 提供后）：`prisma.config.ts`、`vitest.config.ts`（显式 `loadEnvFiles()`）、`test/global-setup.ts`、`test/prisma.ts`、`scripts/seed-*.ts`。
- **测试**：`config.mock.ts` 改为注入 `loadConfig`，测试进程用 `loadEnvFiles()` 加载 env；`createApp({ mode: 'test' })` 全部改为 `startServer(server, { listen: false, runWorkers: false })`。每阶段验收统一加一条：**测试用例数不减少、全绿**。
- **迁移注意（行为变更）**：① 日志**始终开启**（此前 `logger: false`），需确认各环境日志采集 / 轮转并就位，并注入 `LOG_LEVEL`；② `cors` 从此**开始读配置**，迁移前人工核对目标环境 `systemConfig.cors` 行；③ 中间件由「按名字索引的映射」改为「有序数组」，顺序即注册顺序（自建数组需保证 `auth` 早于 `rateLimit`）。
- **落点顺序**：`M0`（common 落地，含修现状 bug）→ `M1`（`release` + `notice`）→ `M2`（`expense` + `observai`）→ `M3`（`account`）。每仓独立 PR，不跨仓合批。回退靠既有 `account/app.legacy.ts`（保留到 M3 通过）。

---

## 10. 决策记录

> 本轮原有裁定均已完成，无遗留未决项；实现期新出现的问题另开记录。

1. **`service` 身份放哪（已裁定）**：放 `defineServer` **顶层字段**，**不进** `loadConfig` 返回值。理由：权限注册键 / cache 前缀 / 失效通道前缀 / 日志标签均**非 env 派生**，且 `generateOpenApi` **不调 `loadConfig`** 也需用到（§3.2 签名已为顶层）。`defineServer` 不提供第二处声明。
2. **刷新参数（已裁定）**：重试次数 / 间隔与 Redis 失效通道由**框架固定默认**，`defineServer` **不提供**覆盖面（与「core 无参数面」同一口径，§3.1 / §5.1）；配置变更**无周期轮询**（§10-13）。
3. **`services` 禁止相互依赖（已裁定，改写原「依赖声明化」）**：
   - **事实前提**：我们的 service **不允许相互依赖**。故 `LifecycleUnit` **删除 `dependsOn`**，只保留 `name`（继承 `NamedUnit`）+ `init?()` + `dispose?()`（§4.1）。
   - **顺序语义只有一条**：按**对象声明序** `init`、**倒序** `dispose`（`middlewares` 按数组序 / 逆序）；不再有拓扑排序、环检测、缺目标 / 自依赖 / 重名校验，`validateLifecycleDependencies` 与 `LifecycleDependencyError`（`LIFECYCLE_DEPENDENCY_INVALID`）一并删除。
   - **未命名单元仍走确定性退路**：`services` 用对象键，`middlewares` 用 `<service>:middleware[index]`；`name` 只用于报错定位 / 日志跟踪（§7.1 / §10-12）。
4. **core 与标准中间件的分层（已裁定）**：core 锁 `schema` / `response` / `cookie` / `openapi` / `logging`（+ `requestId`），**禁止替换与修改**；`cors` / `context` / `auth` / `rateLimit` 作为标准中间件单元，**可替换**；错误类型**强制**（`UserError` / `SystemError`，不可配置）。—— 本次已按此定稿（§5）。
5. **core 是否完全不留参数（已裁定）**：保持删除 `CoreOptions`，core **完全不留参数面**——`openapi` 的 `docPath` / `specVersion` / `servers` / `transform`、`requestId` 的 `header` / `trustInbound` / `generator`、`logging` 开关等一律**不下位**，全部固化；core **也不提供逃生口**，用户如确需变更，只能在框架层新增能力（§3.1 / §5.1）。
6. **错误只给稳定码，框架不承载文案（已裁定，删除 `messages`）**：**错误只给稳定码**（`status` 放错误码字符串），**文案归前端 / i18n**；框架**不再承载 `messages`**（`ServerConfig.messages` 已删除）。曾考虑保留 `messages`（纯数据字段，码 → 文案，不碰信封 / 状态码），现删除：文案不该由每个服务各写一份、也不该由框架承担。错误信封的 `message` 仅在错误自带 `message` 时透出，否则回落框架兜底文案。
7. **`loadConfig` 接收 `ConfigContext<Setup>`（已裁定）**：`ServerConfig.loadConfig` 签名为 `(ctx: ConfigContext<Setup>) => Config | Promise<Config>`；`ConfigContext = SetupContext & Live<Setup>`——`SetupContext` 是配置尚未就绪时的可见视图（`log` / `env` / `service` / `disposer`），资源包（如 `database` / `redis` / `cache`）由 `setup` 贴入，**不含** `config` / `services` / `app`，使业务配置**可从数据库加载**。资源包里 `database` / `redis` 的连接串由**引导期 helper 在配置前从 env 读**（`DATABASE_URL` / `REDIS_URL`，固定约定），**不**取自 `loadConfig` 返回值，避免「配置需 database、database 需配置」的循环依赖（§3.1 / §3.2 / §6 / D9）。
8. **实现裁定（差异定稿）**：实现期发现 5 处「实现 vs 设计」差异，本轮统一定稿（能对齐设计的改代码，属实现细节的写回设计稿）——① **空白 `x-request-id` 归一**：入站 header 经 `trim` 后为空视为缺失、重新 `randomUUID`，非空则 `trim` 后复用，且入口 `request.id`、日志字段 `requestId`、响应 header 回吐三者一致（§5.1）；② **内置单元适配器**：内置标准单元（`cors` / `context`）经**框架内部适配器**绑定到框架阶段，适配器不进公共契约（§4.2）；③ **`BaseContext` 补 `service`**（§6）；④ **`createRedis` 两个入口都构造惰性包装、均不建连**（§3.2 跳过集表 / 规则 A）；⑤ **`generateOpenApi` 不调 `loadConfig`**，该路径 `ctx.readConfig(key)` 抛 `CONFIG_UNAVAILABLE`、任何单元不得在构造期读取（§3.2 / §6）。
9. **`configure` 已删除（已裁定）**：公共契约不再提供 `configure(app)` 逃生口（§3.2 签名、§3.3 L3、§7.2 hook 表均已移除）。替代路径：需要非预置挂载单元（如 `@fastify/websocket`）时，在 `routers(ctx)` 里用 `ctx.app.register(...)` 自行注册。注意 `routers` 在 `workers` 之后执行，故插件的装饰器必须在与路由**同一个 `routers` 函数内**先注册，**不能跨阶段依赖**（`middlewares` / `services` / `workers` 均排在 `routers` 之前，无法安全复用该装饰）。
10. **配置消费统一走 `readConfig(key)`（已裁定）**：`BaseContext` **删除** `config: Config` 快照字段，改为访问器 `readConfig<Key extends keyof Config>(key): Config[Key]`——**每次调用都现读最新快照，不得缓存返回值**。理由：配置由框架经 **Redis 失效通道主动触发的重载**持续改写，任何「构造时把配置拷到局部变量」的写法都会拿到**陈值**；访问器让消费点在配置变化时立即取到新值。`ctx.onConfigChange(listener)` **保留**，但**仅用于副作用**（派生状态重建 / 客户端重建等），**读值一律走 `readConfig`**。`ConfigContext`（`loadConfig` 入参）**不**加 `readConfig`（此时配置尚未就绪）。**出 spec 路径**（`generateOpenApi` 不调 `loadConfig`）下 `readConfig` 一律抛 `SystemError('CONFIG_UNAVAILABLE')`，故任何单元不得在构造期读配置（规则 B）；`cors` 的 origins 因此改为**请求期现读**（未配置时首个请求 warn 一次），`cookie` 的 domain / 名称仍为请求期惰性现读（§6 / §3.2 / §5.2）。

11. **权限操作自注册内置（已裁定）**：`createAuthMiddleware` 新增 `registerPermissions?: boolean`（**默认 `true`**），在 `startServer` 的 `onReady` 阶段由**框架内置 account HTTP 客户端**向 `${account.serviceUrl}/permission/operation/register` 提交本次启动可见的操作目录，体 `{ service, version, operations }`（`service` = `ctx.service`，`version` = `ServerConfig.version`）。`extractPermissionOperations` 一并内置（`source/app/permission-operations.ts`，**不进公共面**）。**跳过**：显式 `registerPermissions: false`；`ctx.readConfig('account')` 无 `serviceUrl`（自然排除 account 自身）；出 spec 路径（`generateOpenApi` 不调 `loadConfig`）。成功判定与 `/gateway/verify` 同口径（HTTP ok **且** 信封 `status === 'SUCCESS'`）；**失败不致命**（`log.error` 后继续启动）。理由：§5.2 早已写明「默认实现为框架内置 account HTTP 客户端（`POST /gateway/verify` + `/permission/operation/register`）」，实现此前只做了 verify，权限自注册缺位，各仓重复自写提取与注册调用、口径易漂移。**`version` 必填**：`ServerConfig.version` 为必填字段，删除 `DEFAULT_VERSION`；权限注册与 openapi 均直接取该值。

12. **中间件名字正式化 + 逐单元日志（已裁定）**：① **类型层面**拆出 `NamedUnit { name?: string }`——`LifecycleUnit` 与 `MiddlewareUnit` 都只继承 `NamedUnit`、**都不暴露 `dependsOn`**（任何单元都不得声明依赖，§4.1 / §4.2）。② **逐单元日志**：中间件**注册**每个单元一条 `debug`；生命周期 **init / dispose** 逐单元 `debug`（开始 / 完成），失败 `error`；字段名固定为全拼（D5）`{ service, unit, stage }`（init / dispose 另加 `phase: 'init' | 'dispose'`），`unit` = 有效名字、`stage` ∈ `setup` / `services` / `middlewares`。理由：用户要「middleware 也允许有自己的名字，这样日志容易跟踪」——`name` 此前只在报错里用，注册与整套生命周期没有逐单元日志，名字没起到跟踪作用；逐单元用 `debug` 以避免启动日志爆炸，失败一律 `error`。

13. **配置变更改由 Redis 失效通道主动触发（已裁定，删除 60 秒轮询）**：删除 `config-maintenance.ts` 的 `setInterval` 周期刷新与 `CONFIG_REFRESH_INTERVAL_MS`（及其仅服务于轮询的参数 / 类型 / 死代码）。**保留**：`readConfig(key)`「每次现读最新快照」语义不变；**Redis 失效通道订阅**（`CONFIG_INVALIDATION_CHANNEL_SUFFIX` → 收到失效后重新加载配置并通知 `onConfigChange` 监听者）；启动期 `loadConfigWithRetry`（3 次 / 500ms 退避）不变。设计口径：**配置变更由 Redis 失效通道主动触发；无周期轮询**（§3.1 / §7.3）。

14. **删除 `messages`（已裁定）**：见 §10-6。`ServerConfig.messages` 与其下游（core `response` 的码 → 文案映射）一并删除；错误只给稳定**码**，文案归前端 / i18n，框架不再承载 `messages`。

15. **`createProviderAuthMiddleware` 删除（已裁定）**：该函数与 `ProviderAuthMiddlewareOptions` 从设计中**彻底移除**（§3.2 示例、§4.2 工厂清单、§5.2 表格均已不再出现）。理由：`createAuthMiddleware({ verify })` 已可**整体替换校验实现**（`verify(input, ctx) => Promise<AuthVerifyResult>`，§5.2.1），无需另立一套骨架；account 接入 v2 时用 `createAuthMiddleware({ verify })` + 默认 `skip` / `error` 映射即可。

16. **删除装配期依赖守卫（已裁定）**：删除装配期守卫（连同其专用错误码；原「装配期守卫」整节删除，§5.1 / §7.1 同步）。理由：`dependsOn` 已从契约与类型中移除（§10-3），**对要求不存在的东西做运行期检查没有意义**；类型层已足够，框架不再为「甩 JS / `as any`」额外设护栏。

17. **引入 `setup` 统一引导，取代 `database` / `clients`（已裁定）**：`ServerConfig.setup: (ctx: SetupContext) => Setup | Promise<Setup>` **必填**，在 `loadConfig` **之前**（连 core 装配之前）执行；`SetupContext` 只含引导期存在的 `log` / `env` / `service` / `disposer`。资源包经 `Live<T>`（剔 `false` 键）类型安全地贴到后续每个阶段的 ctx：`ConfigContext<Setup> = SetupContext & Live<Setup>`，`BaseContext` / `ServiceContext` / `ServicesContext` / `MiddlewareContext` 同步改由 `Setup` 泛型贯穿（不再写死 `database: Database`）。**三条硬约束**：① `setup` **返回值必须显式标注返回类型**（否则资源实现里的回调参数吃隐式 `any`）；② **缺省资源 = 显式可选 → `T | undefined`**（不是「键不存在」）；③ **`false` = 编译期静态开关**（不能做运行时条件；`Live<T>` 与运行时 `liveResources()` 双向剔除，保证二者一致）。框架只提供引导期 helper `createRedis(ctx)` / `createCache(ctx, redis?)`（从 env 读 `REDIS_URL`、前缀用 `ctx.service`，保持惰性包装规则 A），`createPrismaDatabaseModule` **已删除**（连同其专属 helper / 单测，见 §11-2）。**保留键**：`SetupContext` 成员（`log` / `env` / `service` / `disposer`）与框架 ctx 成员（`app` / `readConfig` / `onConfigChange` / `version` / `services`）为保留名，资源包键不得占用。**约定键**：`redis`（`createRedis(ctx)` 返回值）→ 配置失效通道客户端（无则失效通道不启用）；数据层错误分类器由**每个资源各自**通过 `resources(ctx)` 的 `ctx.registerClassifyError(...)` 注册（一个资源一个，各管各的错误域；缺省落 `UNKNOWN_ERROR`）。**关闭序 6 步 → 3 步**：`stopProducers` → `unsubscribeConfig` → `disposeLifecycleUnits`（中间件逆序 → services 逆序 → **setup 资源包逆序**）；「Redis / 数据库晚于一切消费者释放」语义由资源包的 `LifecycleUnit` 承接（原 `disposeRedis` / `disposeDatabase` / `disposeClients` 删除）。

18. **框架缺口修复：swagger 时序 / 路由注册表 / operation / serviceUrl 门槛 / `adapter` 去重 / verify 入参（已裁定）**：① **swagger 时序**：`registerOpenApi` 改 async，注册 swagger / scalar 后 `await app.after()`，**确定性**保证 swagger 的 root `onRoute` 钩子在任何路由注册之前就位（不再依赖「cors 恰好顺带冲刷队列」这种隐式巧合）；core 装配期另挂 root `onRoute` 采集**框架路由注册表**（`{ method, url, operationId, summary, description, tags }`，跳过 Fastify 为 GET 自动生成的 HEAD，与 swagger 同口径），`auth` 的权限自注册改读该表（`readRegisteredOperations` / `toPermissionOperations`），**不再依赖 `app.swagger()`**（swagger 只负责出文档）；`extractPermissionOperations` 保留导出。② **`operation` 取值**：`routeOptions.schema.operationId ?? routeOptions.url`（与权限目录同源、稳定、与 url 解耦；未声明 `operationId` 的路由不 fail-closed 到空）。③ **account `serviceUrl` 门槛只作用于内置 verify**：从 `defaultAuthSkip` 拆出，改为钩子内 `!options.verify && !account?.serviceUrl` 时放行；`defaultVerify` 缺 `serviceUrl` 时抛 `SystemError('CONFIG_UNAVAILABLE')`（不再 `new URL(path, undefined)` 抛 `TypeError`）；`onReady` 自注册的 `serviceUrl` 门槛**保留**（它真的要 POST）。④ **删除重复的 `adapter`**：`PrismaDatabaseModuleParams` 只保留 `createClientArgs`（返回**构造参数数组**，Prisma 7 适配器经构造参数注入）。⑤ **`AuthVerifyInput` 补 `resource` / `metadata`**：`resource` = 路由参数（`request.params`），新增 `AuthVerifyMetadata`（`requestId` / `method` / `url` / `ip` / `ips` / `userAgent` / `referrer`），内置 verify 的 POST body 一并带上二者。

---

## 11. 文档维护约定

> 面向 `design.md` 本身与旁证目录（`proposals/*` / `research/*`）的维护规则，防止「已否决方案」以活规格形式残留、误导落地。

1. **提案被否决 → 正文删规格，不留横幅糊弄**。被否决的 `proposals/*` / `research/*`：正文**不得保留任何可照着实现的规格**（类型定义、字段表、代码块、步骤清单、报错文案）。只保留三类内容：① 否决理由；② 仍然有效的现状事实对比；③ 不依赖被删概念的结论。历史由 git 保存，文档不是历史存档。
2. **已删除概念不得以活规格出现**。凡属已裁定删除者（`database` / `clients` 字段（由 `setup` 取代） / `dependsOn` / `ServerModule` / `ModuleAssembly` / `CoreOptions` / `ResponseUnit` / `DEFAULT_VERSION` / `messages` / `mapStatus` / `configure(app)` / `ctx.config` 快照 / 60 秒周期轮询 / `validateLifecycleDependencies` / 装配期依赖守卫及其错误码 / `createProviderAuthMiddleware` / `createPrismaDatabaseModule` 等），只能以「已删除 / 已否决 / 不得声明」的**陈述**出现，**不得**出现在代码块、类型签名或表格的规格列中。
3. **结论变更要改口径，不要双份并存**。若某结论被推翻，**直接改结论本身**并注明现行做法（例如 `createProviderAuthMiddleware` → `createAuthMiddleware({ verify })`，§10-15 / §5.2.1），不得让同一文件里旧结论与新注记并存、自相矛盾。
4. **`design.md` 的修改只在 `design/create-server` 分支 commit + push**（常驻设计分支；见 §10 各条裁定）。
