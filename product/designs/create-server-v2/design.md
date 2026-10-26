# 服务框架重设计（v2.1）：定义 / 启动 / 出文档，三件事分开

> 前置：`../create-server/design.md`（v1）+ `../create-server/research/{A,B,C,D}.md`。
> 本文**不重复**调研结论，只引用；所有 `file:line` 证据沿用 v1 §2 与四份调研。
> 四个业务仓 + `observai` **全程只读**。
>
> **修订（v2.1）**：本版在 v2（`origin/main@b6df099`）基础上按 G1–G10 修订，逐条落在 §1.1 / §1.3 / §3.1 / §3.2 / §4.2 / §5.3 / §6.1–§6.5 / §8.1 / §10；修订明细见 PR 描述。已采纳方向（三入口 API、`defineConfig`+`preset`、内置中间件工厂表 + 固定顺序、统一 `ctx`、7→6 步关闭序、§7 契约）逐条不动。

---

## 1. 为什么重做

v1 的骨架是对的（15 步固定序、7 步关闭序、模块化装配、不可动契约），但**对外 API 的抽象层级选错了**：

它把「框架内部如何组织」暴露成了「调用方如何配置」。

### 1.1 实测证据（account，v1 的 P1 试点）

`account/packages/server/source/app.ts`（293 行）里，**约 70 行是纯粹的联邦税**：

```ts
modules: {
  database: createPrismaDatabaseModule({ /* 30 行 Prisma 细节 */ }),
  cors: false,        // ← 必须写，否则装配期报错
  auth: false,        // ← 「未实现直到 P4」
  schema: false,      // ← 「未实现直到 P3」
  context: false,
  openapi: false,
  response: false,
  'rate-limit': false,
},
setupCompilers: (app) => { bootApp = app; app.register(createSchemaHandler()) },
extraPlugins: [createCors(), createCookie(), createOpenapi(), createResponseHandler()],
```

外加三处**因抽象层级不对而产生的补丁**：

| 补丁 | 根因 |
|---|---|
| `let globalConfigReady: Promise<void>` + 在 `initClients` 里 `await globalConfigReady` | `initGlobalConfig` 槽位被定义成**同步**，而全局配置加载天然是异步 |
| `let bootApp: FastifyInstance \| null` 在步骤 2 捕获，供 `afterInit` 打日志 | 每个 hook 收到的上下文**签名都不一样**，拿不到统一的东西 |
| `signal: false` + `index.ts` 里重写一份信号处理 | 内置信号处理与既有 `index.ts` 的语义不完全一致 |

> 注：`app.ts`（**293 行**）是 **v1 薄壳**（PR #73 后改用 `@taicode/common-server/app` 的 `defineServer()`）；上面这些 `modules: {...false}` / `setupCompilers` / `extraPlugins` 正是薄壳为了在 v1 下注册自有插件而必须写的「联邦税」。原实现（自己编排 Fastify 生命周期）完整保留在同目录 `app.legacy.ts`（**217 行**），**未删除**，`index.ts` 的 import 换回 `'./app.legacy'` 即可回退。

### 1.2 根本问题

| # | v1 的问题 | 后果 |
|---|---|---|
| P-1 | **「未实现的模块」被建模成义务**：`PENDING_MODULES` 要求调用方为 7 个模块各写一行 `false` | 每新增一个服务，必须知道框架的内部路线图（P2/P3/P4）。这些 `false` 是**框架施工噪声**，不是服务的领域知识 |
| P-2 | **共享能力不内置**：`response` / `openapi` / `cors` / `schema` 四个插件在 5 个仓里分别有 195/50/9/11 行×5 份几乎相同的实现 | 每仓各注册一遍、各自漂移（v1 §7 里 D-R1/D-R2/D-R9 全是这种漂移的产物） |
| P-3 | **配置加载没固化**：`RuntimeConfig` 只有 `{debug, port}`；`loadPostgresConfig` / `resolveRedisUrl` / `resolveCachePrefix` / `global-config`（294～415 行/仓）全靠各仓手写 | 5 份 `config/config.ts` + 5 份 `global-config.ts`，漂移包括：expense 缺 `load-env.ts`、account 的 global-config 是唯一带重试+Redis 失效的 |
| P-4 | **hook 上下文碎片化**：`createServices({db,redis,globalConfig})`、`initServices({services})`、`backgroundWorkers({db,redis,services,disposer})`、`afterInit({db,redis,globalConfig,services})` —— 四处不同签名 | 实现者要背「这一步能拿到什么」，且加一个依赖就要改签名（破坏性变更） |
| P-5 | **模块是用户 API**：要换实现必须懂 `ServerModule` 的 4 个贡献面（steps/plugins/hooks/shutdown） | 覆盖成本高到没人会做；实际所有仓都退回「全部 `false` + 自己注册插件」，模块化名存实亡 |
| P-6 | **`database` 强制又冗长**：Prisma 是标准选型，但每仓要写 30 行 `createClientArgs` | 5 份重复的 `new PrismaPg(...)` |
| P-7 | **`mode` 是泄漏的施工开关**：`'openapi-build'` / `'test'` 本质是「跳过哪些内部步骤」，却要求每个 `createApp(options)` 透传一次，`build/openapi-gen.ts` 还得伪造 `{mode:'openapi-build'}` 去骗工厂函数 | 「怎么跑」和「跑什么」耦合在同一个参数里；openapi 生成被当成可选模式而非能力 |

**结论**：v1 把「框架自身的施工进度」和「服务的领域配置」混在同一个 API 里。v2 要把前者彻底收进框架内部。

---

### 1.3 战略定位：v2 必须在 v1 扩散前落地

v1（`@taicode/common-server` `3.8.0`）当前**只有 `account` 一个消费者**，且只是 **P1 薄壳**（§1.1）；`release` / `notice` / `expense` / `observai` 仍停在 `3.7.x`，**均未迁 v1**。

| 仓 | 依赖的 `@taicode/common-server` | 是否已迁 v1 |
|---|---|---|
| `account` | `^3.8.0` | ✅（薄壳） |
| `expense` | `^3.7.11` | ❌ |
| `notice` | `^3.7.11` | ❌ |
| `release` | `^3.7.11` | ❌ |
| `observai` | `^3.7.13` | ❌ |

因此：

- **若先铺 v1 再上 v2 = 重复劳动**（四家要迁两次）。目标**直接定 v2**：v1 的模块层**不铺开**，`account` 从薄壳直迁 v2（回退靠既有 `app.legacy.ts`）。
- 版本口径建议：v2 落地为 common **`4.0.0`**（breaking：`modules` / `mode` / `extraPlugins` 移除）。

---

## 2. 设计原则（三条）

| # | 原则 | 落地方式 |
|---|---|---|
| **D1** | **默认就在函数里，不在配置里** | 每个横切能力都是一个工厂函数，**零参数调用就是可用形态**（`createAuthMiddleware()` / `createResponseMiddleware()`）。调用方不需要声明任何配置就能跑；要改行为就传参，不想要就 `false`。**不存在「因为框架还没做完，所以你必须写 false」这种状态** |
| **D2** | **单一 `ctx`，全 hook 统一签名** | 所有生命周期 hook 都是 `(ctx) => ...`，`ctx` 是同一个对象的分阶段视图。加依赖不改签名 |
| **D3** | **声明式配置，不是命令式装配** | `defineConfig({ env, globalConfig })` 用 schema 声明「我要哪些环境变量、哪些全局配置项」，env 加载 / 解析 / 校验 / Prisma 连接串解析 / 全局配置刷新全部自动生成 |

一句话：**v1 让每个服务「组装一个服务器」；v2 让每个服务「声明一个服务」。**

---

## 3. 对外 API

使用者只接触三类导出：

1. `defineConfig()`（配置）+ `preset`（schema 构造器）
2. `defineServer()` / `startServer()` / `generateOpenApi()`（定义 / 启动 / 出文档）
3. `createXxxMiddleware()`（中间件工厂，**只在要改默认行为时出现**）

`defineServer()` 不是「启动函数」，它是**纯定义**：拿到一份 `Server` 对象，不建连、不起服务。启动是另一个函数的事。这样同一份定义可以同时喂给「启动」和「出 spec」两个入口，`mode` 参数自然消失。

### 3.1 `defineConfig()` —— 配置层固化

```ts
import { defineConfig, preset } from '@taicode/common-server/app'

export const { config, loadPostgresConfig, loadTestPostgresConfig, globalConfig } = defineConfig({
  /** 服务名：权限注册键、cache 前缀、失效通道前缀、日志标签都用它（一处声明） */
  service: 'account',

  /** 环境变量声明：key 即变量名，值即解析规则 + 默认值 + 是否必填 */
  env: {
    ENV: preset.enum(['development', 'production', 'test'], 'production'),
    API_PORT: preset.port(8427),
    DATABASE_URL: preset.postgres('postgresql://postgres:password@localhost:5432/taicode-labs?schema=account'),
    TEST_DATABASE_URL: preset.optionalPostgres(),
    REDIS_URL: preset.optionalUrl(),
    REDIS_KEY_PREFIX: preset.string('account'),
  },

  /** 全局配置（数据库 SystemConfig 表）声明：key + 值 schema + 刷新策略 */
  globalConfig: {
    keys: {
      server: preset.passthrough(),
      cors: preset.passthrough(),
      admin: preset.passthrough(),
      ldap: preset.passthrough(),
      email: preset.passthrough(),
      githubOAuth: preset.passthrough(),
    },
    refreshIntervalMs: 60_000,
    startupRetries: 3,
    redisInvalidation: true,
  },
})

export type Config = typeof config
```

**`defineConfig()` 的边界（写死）**：它**只做两件事**——① 登记声明（`env` / `globalConfig` 的 schema、默认值、刷新策略）；② 加载 env 文件（`loadEnvFiles()`）。**不做必填校验、不建连、不推导连接串**。

必填 / 合法性校验一律发生在**消费点**：`loadPostgresConfig()` / `loadTestPostgresConfig()` / `globalConfig` 首次读取 / `startServer()`。原因是 `build/openapi-gen.ts` 会 `import` `server.ts` → 触发 `defineConfig`；若此刻做必填校验，无 prod `DATABASE_URL` 的 CI / Docker 会直接炸。

> **红线**：**`generateOpenApi` 全程不得要求 `DATABASE_URL` / `REDIS_URL` 有效**（与 CI / Docker 无 prod 配置一致；结构性保证见 §3.2 规则 A/B）。

**`defineConfig` 内部自动完成**（各仓现在手写的全部内容）：

| 现状（各仓手写） | v2 |
|---|---|
| `load-env.ts`（account 8 行**薄转发**至 common / **expense 缺失**（D-E1 成立）/ notice 39 行 / release 39 行，notice 与 release md5 相同） | 导入 `defineConfig` 时**自动**执行 `loadEnvFiles()` |
| `loadConfig()`、`getPortFromEnv()`、`DEFAULT_INTERNAL_PORT` | `env` 声明生成 |
| `resolveDatabaseUrl()` / `resolveTestDatabaseUrl()` / `getPostgresSchema()` / `setPostgresSchema()` / `loadPostgresConfigFromConnectionString()`（约 70 行） | `preset.postgres()` + `loadPostgresConfig()` 生成 |
| `resolveRedisUrl()` / `resolveCachePrefix()` | `env` 声明生成 |
| `global-config.ts`（294～415 行） | `globalConfig` 声明 + 内置实现（§5.8） |
| `config/index.ts` 的 `export const config = loadConfig()` | `defineConfig()` 返回值 |

**关键行为固化**（逐条对齐 v1 §6 红线与现状语义）：

| 行为 | 固化值 | 依据 |
|---|---|---|
| env 分层 | `.env.dev` < `.env` < `.env.local`，**外部进程注入最高** | `app/env.ts:35-42`；notice / release `load-env.ts` md5 相同（`4f5c6dd323c868a00a94ba8f0c06409a`）；account 已薄转发至 common；expense 缺失（D-E1） |
| 解析器 | `dotenv`（多行值 / 引号转义 / `export` 前缀语义与现状逐字一致） | v1 决策 10-4 |
| 端口 | 只读 `API_PORT`，**绝不回退 `PORT`**，默认 `8427` | `account/config/config.ts:20-33`（`PORT` 属 nginx） |
| `debug` | 由 `ENV === 'development'` **派生**，不单独声明 | 四家一致 |
| 未配置 `REDIS_URL` | 返回 `undefined`（**不提供默认值**，退化为进程内缓存） | `account/config/config.ts:85-88` 的注释理由 |
| 未配置 `DATABASE_URL` | 回退到**声明里的默认值**；无默认值时**在消费该配置时**（`loadPostgresConfig()` / `globalConfig` 首次读取 / `startServer()`）抛出聚合错误（不再用占位串静默成功） | 修正：现状占位串掩盖了构建期与运行期配置缺失（D-E14 / D-N9） |

> `preset` 是一组轻量 schema 构造器（`port` / `string` / `bool` / `enum` / `url` / `optionalUrl` / `postgres` / `optionalPostgres` / `passthrough`），基于 `zod`。解析失败在**消费该配置时**（`loadPostgresConfig()` / `globalConfig` 首次读取 / `startServer()`）抛出聚合错误（列出所有缺失/非法项），不是运行到一半才炸。
>
> **`zod` 的依赖口径（决策：升为 `dependencies`）**：`common-server` 现状把 `zod` 放在 `peerDependencies`（`^4.1.0`）+ devDependencies；但 `preset` 会在**运行期** `import { z } from 'zod'`，这是**框架自身的运行期能力**，不该让消费者承担版本对齐。故建议**升为 `dependencies`**。四家业务仓现状各自声明 `zod ^4.3.6`（`account` / `expense` / `notice` / `release` / `observai` 一致），升为 `dependencies` 后消费者无需再为框架的 schema 能力单独对齐版本。
> 若坚持 peer，则必须写明「`zod` 是硬前置，消费者必装」，并接受上述版本对齐负担。

### 3.2 `defineServer()` / `startServer()` / `generateOpenApi()` —— 定义、启动、出文档

三个函数，一份定义：

| 函数 | 做什么 | 返回 |
|---|---|---|
| `defineServer(config)` | **纯定义**。不建连、不起服务，只把配置包成一个 `Server` 对象 | `Server<Db, S, C>` |
| `startServer(server)` | 真正跑起来：建连接、装中间件、listen、装信号处理 | `Promise<FastifyInstance>` |
| `generateOpenApi(server)` | 只出 spec，跑到能拿到 schema 就停 | `Promise<OpenApiDocument>` |

```ts
import {
  createPrismaDatabaseModule,
  createProviderAuthMiddleware,
  createRateLimitMiddleware,
  defineServer,
  generateOpenApi,
  startServer,
} from '@taicode/common-server/app'

/** 一份定义，两个入口共用 */
export const server = defineServer({
  // ── 身份 ────────────────────────────────────────────────
  title: 'Taicode Account Service',
  description: 'Basic account services',
  version: pkg.version,                       // 默认 '0.0.0'；不得从 env/DB 推导

  // ── 配置（来自 defineConfig）─────────────────────────────
  config,

  // ── 数据层（唯一必填的「基础设施」）──────────────────────
  database: createPrismaDatabaseModule({
    PrismaClient,
    PrismaNamespace: Prisma,
    adapter: (pg) => new PrismaPg(pg, { schema: pg.schema }),
  }),

  // ── 错误契约 ────────────────────────────────────────────
  errors: { UserError, SystemError },
  messages: ACCOUNT_ERROR_MESSAGES,           // 可选：业务文案表

  // ── 中间件：省略 = 默认；这里只覆盖 account 实际要改的两项 ─────────
  middleware: {
    auth: createProviderAuthMiddleware({ check: authorize }),   // account 是签发方，不校下游
    rateLimit: createRateLimitMiddleware({ defaultLimit: { max: 600, windowMs: 60_000 } }),
  },

  // ── 业务（实现者只需写这四个）───────────────────────────
  services: (ctx) => createServices(ctx.db, ctx.cache),
  initServices: async (ctx) => { /* 常驻内存 service 初始化 */ },
  routers: (ctx) => { /* 注册路由 */ },
  onReady: async (ctx) => { /* ready 之后的动作 */ },
})
```

跑服务和出 spec 各一行：

```ts
// source/index.ts —— 跑服务
import { startServer } from '@taicode/common-server/app'
import { server } from './server'

startServer(server).catch((error) => { console.error(error); process.exit(1) })
```

```ts
// build/openapi-gen.ts —— 只出 spec
import { writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { generateOpenApi } from '@taicode/common-server/app'
import { server } from '../source/server'

const spec = await generateOpenApi(server)
const outputDir = join(process.cwd(), '../console/build')
await mkdir(outputDir, { recursive: true })
await writeFile(join(outputDir, 'openapi.json'), JSON.stringify(spec, null, 2))
```

测试同理，`startServer(server, { listen: false })` 或不 listen 直接 `app.inject()`。

**为什么分成两个函数**（这正是 `mode` 消失的原因）：

- `mode` 原本表达的是「跳过哪些内部步骤」。但只要「定义」与「启动」是同一个函数，「跳过什么」就只能塞进参数。
- 拆开后，`defineServer` **不做任何事**，跳过集合完全由 `startServer` / `generateOpenApi` 各自内部固定，调用方无法也不需要声明状态。
- `server` 是普通对象，可以在测试里反复 `startServer`，也可以只拿去出 spec。

配套的 `package.json`（5 个仓同一个形状，`openapi-gen.ts` 只剩写文件）：

```jsonc
{
  "scripts": {
    "dev": "node --watch source/index.ts",
    "build": "tsc && node build/openapi-gen.ts",
    "openapi": "node build/openapi-gen.ts"
  }
}
```

**完整签名**：

```ts
/** 定义期的入参；`defineServer` 只读它，不做副作用 */
export interface ServerConfig<Db, S, C extends ConfigShape> {
  // ── 身份（**没有 mode**）────────────────────────────────────
  title: string
  description: string
  version?: string                                  // 默认 '0.0.0'

  // ── 配置 ────────────────────────────────────────────────────
  /** `defineConfig()` 的返回值；service 名、端口、env 全部从它取 */
  config: ConfigModule<C>

  // ── 数据层（必填，或 `false`）────────────────────────────────
  database: DatabaseModule<Db> | false

  // ── 错误契约（跨包判定必须用 `.is()`）────────────────────────
  errors: ErrorFactories
  messages?: Record<string, string>

  // ── 中间件（全部可省略 = 全默认）────────────────────────────
  /**
   * 省略某个 key → 用该中间件的默认行为
   * 写 `false`    → 不装
   * 写工厂返回值 → 替换实现（工厂参数不传就是默认值）
   */
  middleware?: Partial<Record<MiddlewareName, false | Middleware>>

  // ── 外链客户端（可选；内部步序 = `initGlobalConfig`（await）之后、`createServices` 之前）──
  /**
   * 外链客户端初始化（interceptor 注册 / 下游 SDK 配置）；返回 disposer 则进关闭序第 4 步。
   *
   * 只做「注册 interceptor + 应用配置」，实现留在各仓 `clients/index.ts`（现状 `initClients`）。
   * 红线：**生成的 SDK / Prisma client 不进 common**（沿用 §7）；框架不持有任何下游 client 类型。
   */
  clients?: (ctx: ClientsContext<Db, C>) => void | DisposerFn | Promise<void | DisposerFn>

  // ── 业务（`services` 与 `routers` 必填，其余可选）──────────────
  /** 返回的每个值只要带 `dispose()`，框架会在关闭序自动调用（无需手写清理） */
  services: (ctx: ServiceContext<Db, C>) => S
  /** 是否自动扫描 `services` 上的 `dispose()`；默认 true（§6.5） */
  disposeServices?: boolean
  /** 返回的函数自动进关闭序第 1 步（用于服务内部启动的常驻资源） */
  initServices?: (ctx: InitServicesContext<Db, S, C>) => void | DisposerFn | Promise<void | DisposerFn>
  workers?: (ctx: WorkerContext<Db, S, C>) => void | Promise<void>
  routers: (ctx: RouterContext<Db, S, C>) => void | Promise<void>
  onReady?: (ctx: ReadyContext<Db, S, C>) => void | Promise<void>

  // ── escape hatch（L3，极少用）───────────────────────────────
  /** createFastify 之后立即执行：自定义 Fastify 选项 / 替换 instance */
  configure?: (app: FastifyInstance) => void
  host?: string                                     // 默认 '0.0.0.0'
  port?: number                                     // 默认 config.API_PORT
  log?: LoggerLike                                  // 默认 app.log
}

/** `defineServer()` 的产物：就是那份定义本身加个品牌，无生命周期、无连接 */
export type Server<Db, S, C extends ConfigShape> = ServerConfig<Db, S, C> & {
  readonly __brand: 'taicode.server'
}

/** 启动期的运行开关（与定义无关，所以放在这里） */
export interface StartServerOptions {
  /** 是否 listen + 装信号处理；默认 `NODE_ENV !== 'test'`。设 false 时 signal 自动跟随 */
  listen?: boolean
  /** 是否启动 `workers`；默认 `NODE_ENV !== 'test'` */
  runWorkers?: boolean
  /** 整体覆盖关闭流程 */
  shutdown?: (ctx: ShutdownContext) => Promise<void>
}

/** 纯定义：不建连、不起服务、无副作用（只做参数校验） */
export function defineServer<Db, S, C extends ConfigShape>(
  config: ServerConfig<Db, S, C>,
): Server<Db, S, C>

/** 启动：唯一会真正跑起来的入口 */
export function startServer<Db, S, C extends ConfigShape>(
  server: Server<Db, S, C>,
  options?: StartServerOptions,
): Promise<FastifyInstance>   // ← 原生实例，不包 fastify-plugin、不返回包装对象

/** 关闭时会被框架自动调用的服务（§6.5） */
export interface Disposable {
  dispose(): void | Promise<void>
}

export type DisposerFn = () => void | Promise<void>

// ── 中间件：全部是工厂函数，参数可省略 ─────────────────────────
export type MiddlewareName =
  | 'schema' | 'response' | 'cors' | 'cookie' | 'openapi'
  | 'context' | 'globalConfig' | 'auth'
  | 'rateLimit'                     // 唯一一个默认不装的

export type Middleware = FastifyPluginAsync<MiddlewareContext>

/** 框架注册中间件时注入的运行时上下文（工厂拿不到 db/redis，靠这里） */
export interface MiddlewareContext {
  config: ResolvedConfig<ConfigShape>
  log: LoggerLike
  db: unknown
  redis?: RedisHandle
  cache: RedisCache
  globalConfig: GlobalConfigApi
}

// 全部返回 Middleware；不传参数 == 默认行为
export function createSchemaMiddleware(opts?: SchemaMiddlewareOptions): Middleware
export function createResponseMiddleware(opts?: ResponseMiddlewareOptions): Middleware
export function createCorsMiddleware(opts?: CorsMiddlewareOptions): Middleware
export function createCookieMiddleware(opts?: CookieMiddlewareOptions): Middleware
export function createOpenApiMiddleware(opts?: OpenApiMiddlewareOptions): Middleware
export function createContextMiddleware(opts?: ContextMiddlewareOptions): Middleware
export function createRateLimitMiddleware(opts?: RateLimitMiddlewareOptions): Middleware
export function createGlobalConfigMiddleware(opts?: GlobalConfigMiddlewareOptions): Middleware

/** 默认鉴权：校验下游 token（expense / notice / release / observai 用） */
export function createAuthMiddleware(opts?: AuthMiddlewareOptions): Middleware
/** account 专用：只装骨架，真实校验由 `check` 注入 */
export function createProviderAuthMiddleware(opts: ProviderAuthMiddlewareOptions): Middleware

/**
 * 「省略 key 时用什么」——这是框架唯一的一张默认表，不是调用方的义务。
 * 表里没写的名字（rateLimit）不装。想装就显式写。
 */
export const DEFAULT_MIDDLEWARE = {
  schema:       createSchemaMiddleware,
  response:     createResponseMiddleware,
  cors:         createCorsMiddleware,
  cookie:       createCookieMiddleware,
  openapi:      createOpenApiMiddleware,
  context:      createContextMiddleware,
  globalConfig: createGlobalConfigMiddleware,
  auth:         createAuthMiddleware,
} as const

/**
 * 生成 openapi：**不是可选功能，是框架的一等入口**。
 *
 * 与 startServer 共用同一份 Server，框架内部自己决定跳过什么：
 *   跑    createFastify / schema 中间件 / database.createClient（惰性，不建连）
 *         / services / routers / ready
 *   跳过  redis 连接 / globalConfig 加载 / initClients（= `clients` hook）
 *         / initServices / workers / onReady / listen / 信号处理
 *
 * 不做「ENV=xxx 时偷偷切模式」这种隐式魔法——要不要出 spec 由**调用哪个函数**决定。
 */
export function generateOpenApi<Db, S, C extends ConfigShape>(
  server: Server<Db, S, C>,
): Promise<OpenApiDocument>
```

**出 spec 的 cache / redis 语义（写死）**：`ServiceContext` 含 `cache: RedisCache`，而 `generateOpenApi` 跳过 `createRedis`（§6.1 / §3.4）。为让「出 spec 不需要真连 Redis」**结构性成立**，定两条规则：

- **规则 A（惰性包装）**：`redis` / `cache` **一律是惰性包装**——构造时不建连、不 ping，首次真正使用时才建连。因此 `generateOpenApi` **照常注入** `redis` / `cache`（不特殊处理、不置 `undefined`），spec 生成路径上不触发任何连接。
- **规则 B（硬约束）**：`services` / `routers` / `clients` 的**工厂函数不得在构造期查库、连 Redis、发网络请求**；任何需要真实连接的初始化**一律**放 `initServices` / `workers` / `onReady`。违反此约束会在 `generateOpenApi` **立刻暴露**（而不是静默产出坏 spec）。

> 兜底：若将来出现无法惰性化的例外，`generateOpenApi` 注入的是**抛错代理**——任何真实使用立即失败（不静默、不返回假值）。

### 3.3 三层 API（明确谁用哪层）

| 层 | 内容 | 谁用 | 频率 |
|---|---|---|---|
| **L1** | `defineConfig` + `defineServer({ config, database, errors, services, routers })` + `startServer(server)` | **所有服务**（5/5） | 天天 |
| **L2** | `middleware: { auth: createAuthMiddleware({ ... }) }` | 需要改默认行为的服务（account 换签发方鉴权、notice 改 CORS 来源） | 偶尔 |
| **L3** | `configure` / `startServer(server, { listen, runWorkers, shutdown })` | 逃生用 | 极少 |

**模块（`ServerModule`）从公共 API 中彻底删除**——它降级为框架内部实现细节。`MODULE_NAMES` / `PENDING_MODULES` / `ModuleAssembly` / `assemble.ts` 的拓扑校验代码全部移除（约 250 行）。

> **命名与形态说明**：`middleware` 的每一项都是**工厂函数返回的 Fastify plugin**，不是配置对象。
>
> - 为什么不是配置对象（`{ auth: { strategy: 'provider' } }`）：那要求框架预先知道每个中间件接受哪些字段，等于把中间件的参数 schema 固化进框架；每加一个选项都要改两处（中间件 + 框架类型）。
> - 工厂函数把默认值放进**函数签名的默认参数**里：`createAuthMiddleware()` 就是完整可用行为，改行为就传参。加选项不动框架。
> - 为什么叫 `middleware` 而不是 `plugins`：Fastify 的 plugin 是「任意挂载单元」通用容器，而这里指的是**框架预置的一批横切能力**。叫 `middleware` 保留原始概念、语义不外延。
>
> 顶层 `plugins?: FastifyPluginAsync[]` **不提供**。谁需要非预置的挂载单元，自己写个工厂函数返回 plugin 也行，但那属于仓内需求（observai 的 gateway 协议插件，见 §11-3）。

### 3.4 `mode` 的消失

v1 里 `mode` 承担三件事，v2 把它们**拆开归位**，于是参数本身不再需要：

| v1 用 `mode` 表达的事 | 实际语义 | v2 的承载方式 |
|---|---|---|
| `'openapi-build'` | 「我只想要 spec，不要跑服务」 | 换函数：`generateOpenApi(server)` |
| `'test'` | 「我只要一个能 `app.inject()` 的实例，不要 listen / worker」 | 换参数：`startServer(server, { listen: false, runWorkers: false })`；默认按 `NODE_ENV` 派生，测试里通常不用写 |
| 隐式默认 `'production'` | 「正常跑」 | `startServer(server)` 唯一行为 |

关键点：**`mode` 原本是一个"告诉框架请跳过哪些步骤"的开关**，这类"条件跳过"极易长成 `PENDING_MODULES` 那样的泄漏。拆开"定义 / 启动"之后：

- 「跑还是出 spec」由**调用哪个函数**决定（`startServer` / `generateOpenApi`）——静态、代码可搜索、不需要在定义里透传。
- 「测试下要不要 listen / 起 worker」是**启动期选项**，写在 `startServer` 上，不污染 `defineServer` 的定义。
- `server` 对象本身**没有行为**，`build/openapi-gen.ts` 拿它出 spec，`index.ts` 拿它启动，两者互不影响。

两个入口的跳过集合（共享前 5 步中的 4 步）：

| step | `startServer` | `generateOpenApi` |
|---|:---:|:---:|
| `createFastify` / `setupCompilers` / `registerMiddleware` | ✅ | ✅ |
| `database.createClient`（构造但**不建连**） | ✅ | ✅ |
| `createRedis` / `initGlobalConfig` / `initClients`（= `clients` hook） | ✅ | ❌ |
| `services` / `initServices` / `workers` | ✅ | `services` ✅，其余 ❌ |
| `routers` | ✅ | ✅ |
| `ready` | ✅ | ✅ |
| `onReady` / `listen` / signal | ✅ | ❌ |

> 这也兑现了 v1 决策 10-3 遗留的 P2 承诺：出 spec 不需要真连 Redis 与 globalConfig。

---

## 4. 各服务改造后长什么样

### 4.1 `release`（最简单：纯下游 + 无后台）

```ts
// packages/server/source/config/index.ts
export const { config, loadPostgresConfig, globalConfig } = defineConfig({
  service: 'release',
  env: {
    ENV: preset.enum(['development', 'production', 'test'], 'production'),
    API_PORT: preset.port(8410),
    DATABASE_URL: preset.postgres('postgresql://...?schema=release'),
    REDIS_URL: preset.optionalUrl(),
    REDIS_KEY_PREFIX: preset.string('release'),
  },
  globalConfig: { keys: { server: preset.passthrough(), cors: preset.passthrough(), account: preset.passthrough() } },
})

// packages/server/source/server.ts   ← 只有定义
import { defineServer } from '@taicode/common-server/app'

export const server = defineServer({
  title: 'Taicode Release Service',
  description: 'Release management services',
  version: pkg.version,
  config,
  database: createPrismaDatabaseModule({ PrismaClient, PrismaNamespace: Prisma, adapter: prismaPgAdapter }),
  errors: { UserError, SystemError },
  services: ({ db, cache }) => createServices(db, cache),
  routers: ({ app, services }) => {
    app.register(createProductRouter(services))
    app.register(createReleaseRouter(services))
    app.register(createSystemRouter({ services: Object.values(services) }))
  },
})
```

```ts
// packages/server/source/index.ts   ← 全部内容
import { startServer } from '@taicode/common-server/app'
import { server } from './server'

startServer(server).catch((error) => { console.error(error); process.exit(1) })
```

```ts
// packages/server/build/openapi-gen.ts   ← 全部内容（不再需要 createApp + app.swagger()）
import { writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

import { generateOpenApi } from '@taicode/common-server/app'
import { server } from '../source/server'

const spec = await generateOpenApi(server)
const outputDir = join(process.cwd(), '../console/build')
await mkdir(outputDir, { recursive: true })
await writeFile(join(outputDir, 'openapi.json'), JSON.stringify(spec, null, 2))
```

**119 行（只算这个文件）→ 约 20 行**，且 `plugins/response.ts`（202 行）、`plugins/openapi.ts`（50 行）、`plugins/cors.ts`（9 行）、`plugins/schema.ts`、`config/global-config.ts`（约 150 行）、`config/config.ts`、`config/load-env.ts` **全部删除**。

> `mode` 从「三处各传一次」变成「零处」：`server` 是个纯对象，`startServer` 和 `generateOpenApi` 各取所需。

### 4.2 `notice`（需要定制 CORS 与后台 worker）

```ts
export const server = defineServer({
  title: 'Taicode Notice Service',
  description: 'Notification services',
  version: pkg.version,
  config,
  database: createPrismaDatabaseModule({ PrismaClient, PrismaNamespace: Prisma, adapter: prismaPgAdapter }),
  errors: { UserError, SystemError },
  middleware: {
    // cors 用默认行为（默认即读 `globalConfig.cors`）——不再需要写出来表达意图
    rateLimit: createRateLimitMiddleware({ defaultLimit: { max: 300, windowMs: 60_000 } }),
  },
  services: ({ db, cache }) => createServices(db, cache),
  onReady: async ({ services }) => { services.emailProcessor.start() },
  routers: ({ app, services }) => { /* 15 个 router */ },
})
```

### 4.3 `account`（鉴权中心：唯一需要 L2 覆盖 auth 的服务）

```ts
export const server = defineServer({
  title: 'Taicode Account Service',
  description: 'Basic account services',
  version: pkg.version,
  config,
  database: createPrismaDatabaseModule({ PrismaClient, PrismaNamespace: Prisma, adapter: prismaPgAdapter }),
  errors: { UserError, SystemError },
  middleware: {
    // account 不校验下游 token，它负责签发；线上鉴权逻辑保留在本仓 plugins/auth/
    auth: createProviderAuthMiddleware({ check: authorize }),
    rateLimit: createRateLimitMiddleware({ defaultLimit: { max: 600, windowMs: 60_000 } }),
  },
  services: ({ db, cache }) => createServices(db, cache),
  initServices: async ({ db, services }) => {
    // LDAP server 启停：返回的 disposer 自动进关闭序第 1 步（修 D-A6）
    return async () => { await ldapServerService.stop() }
  },
  routers: ({ app, services }) => { /* 20 个 router */ },
})
```

**293 行 → 约 35 行**，`modules: { ...7 个 false }`、`extraPlugins`、`setupCompilers`、`globalConfigReady`、`bootApp` **全部消失**。

---

## 5. 内置中间件清单

每个中间件都是一个**工厂函数**：

- 不写 key → 框架用 `DEFAULT_MIDDLEWARE` 里对应工厂的**零参数**结果；
- `middleware.x = false` → 不装；
- `middleware.x = createXxxMiddleware({ ... })` → 传参覆盖默认值（**参数不传就是默认**）。

> 不用「名字 + 配置对象」的映射表，因为那需要框架预先知道每个中间件接受什么形状的参数，等于把中间件的配置 schema 固定进框架。工厂函数把「默认值就在函数签名里」，加参数不动框架。

**工厂在 `server.ts` 顶层调用，此时 db / redis / globalConfig 都还不存在。** 所以：

- 工厂参数只能是**策略与行为**（`verify` / `check` / `origins` / `defaultLimit`），**不能是 `db`**；
- 返回的 plugin 在注册期才收到 `MiddlewareContext`（里面才有 `db` / `cache` / `globalConfig`）；
- 这也是为什么 `createProviderAuthMiddleware({ check })` 里的 `check` 签名是 `(input) => ...`，`input` 自带 `ctx`（见 §5.9）。

**注册顺序**（内部固定常量 `MIDDLEWARE_ORDER`，与 `middleware` 对象的 key 书写顺序无关）：

```text
schema → response → cors → cookie → openapi → context → globalConfig → auth → rateLimit
```

三条约束决定它：

- `cookie` 早于 `auth`（auth 读 cookie）；
- `globalConfig` 早于 `auth`（auth 读 `globalConfig.server`）；
- `auth` 早于 `rateLimit`（限流键依赖 `request.user`）。

### 5.1 `schema`（zod compiler）

```ts
createSchemaMiddleware(opts?: { compilers?: { validator?, serializer? } }): Middleware
```

| | |
|---|---|
| 默认 | `validatorCompiler` + `serializerCompiler`（`fastify-type-provider-zod`），在第 2 步设置 |
| 传参 | `compilers` 替换编译实现 |
| 关闭 | `middleware.schema = false` |
| 合并来源 | account/expense/notice/release/observai 五份 `plugins/schema.ts`（v1 D-C7 未插件化） |
| 修正 | 修 `release` 的错误响应 schema 过期（D-R2）：**响应 schema 由框架统一生成**（`responseSchema(z.enum(UserError.types), z.enum(SystemError.types))`），各仓不再手写 |

### 5.2 `response`（信封 + 错误处理 + 404）

```ts
createResponseMiddleware(opts?: {
  messages?: Record<string, string>
  mapStatus?: (error) => number        // 默认不提供 = 禁用
  envelope?: { success?, error? }      // 极少用
}): Middleware
```

| | |
|---|---|
| 默认 | ① 成功 `createSuccessResponse` / 错误 `createErrorResponse`；② `setNotFoundHandler` → 404 + `SystemError('NOT_IMPLEMENTED')`；③ `setErrorHandler` 分支序：`UserError.is()` → 400 / `SystemError.is()` → 500 / zod 校验错 → 400 / 响应序列化错 → 500 / `database.classifyError()` → 500 / 未知 → 500 |
| 默认 | **`mapStatus` 不传 = 禁用**：不按 `error.type` 细分状态码（v1 §6 红线，前端依赖「业务错误 = 400」） |
| 传参 | `messages`（业务文案表，落在各服务）、`mapStatus`（需要 429/404 时才传） |
| 关闭 | `middleware.response = false` |
| 合并来源 | 五份 `plugins/response.ts`（176～202 行）+ `helpers/response` |
| 修正 | 修 `release` D-R1（404 破坏信封）；统一 `data: null`、错误码字面量、message 兜底表（D-C8）；`requestId` 只进日志（v1 §6） |

### 5.3 `cors`

```ts
createCorsMiddleware(opts?: {
  origins?: string[] | '*'          // 不传 → 读 globalConfig.cors → 同源
  credentials?: boolean
}): Middleware
```

> 默认行为就是**读 `globalConfig.cors`**，因此不提供「声明读取来源」的字符串 selector（如 `originsFrom`）——它等于默认值、属噪声；**只有要改变来源时才传 `origins`**。

| | |
|---|---|
| 默认 | `@fastify/cors`；origin 来源**按优先级**：opts.origins → `globalConfig.cors`（`{enabled, origins}`）→ 同源（`origin: false`）+ 启动期 warn |
| 传参 | `origins` / `credentials` |
| 关闭 | `middleware.cors = false` |
| 合并来源 | notice 的配置驱动形态（唯一真消费配置的） |
| 修正 | 修 expense D-E10（忽略配置）、notice D-N6（默认全开）、D-R7（OPTIONS 先于 auth 跳过） |

### 5.4 `cookie`

```ts
createCookieMiddleware(opts?: {
  names?: string[]                  // 不传 → 读 globalConfig.server.cookieNames
  domainFrom?: 'globalConfig.server.domain'
  sameSite?: 'lax' | 'strict' | 'none'   // 默认 'lax'（修 D-A2）
  secure?: boolean                        // 默认 ENV === 'production'
}): Middleware
```

| | |
|---|---|
| 默认 | `@fastify/cookie`；cookie 名 / domain 从 globalConfig 取；**显式设 `sameSite` + `secure`**（现状实现都漏了 → D-A2） |
| 传参 | `names` / `domainFrom` / `sameSite` / `secure` |
| 关闭 | `middleware.cookie = false` |
| 合并来源 | `account/plugins/cookie.ts` + `observai/plugins/cookie.ts`（仅这两家有；v1 里 account 把它塞进 `extraPlugins`） |
| 顺序 | 必须早于 `auth`（auth 要读 cookie），由框架固定的注册顺序保证，与 `middleware` 的 key 书写顺序无关 |

### 5.5 `openapi`

```ts
createOpenApiMiddleware(opts?: {
  docPath?: string                  // 默认 '/reference'
  specVersion?: '3.0.3' | '3.1.0'   // 默认 '3.0.3'
  servers?: { url: string }[]       // 默认 [{ url: '/' }]
}): Middleware
```

| | |
|---|---|
| 默认 | `@fastify/swagger` + `@scalar/fastify-api-reference`；`/reference` 与 `/reference/openapi.json`；`servers: [{ url: '/' }]`（相对地址，构建期不依赖 env/DB）；`securitySchemes.bearerAuth`；`version` 取 `options.version` |
| 默认 | `onListen` 打印两条 URL（用 `listen` 实际地址，不用 `http://localhost:${port}` 拼） |
| **固化** | **`generateOpenApi(options)` 导出能力**——模板里不再有 `build/openapi-gen.ts` 的 30 行胶水，只剩 4 行 `writeFile`。这是「openapi 不是可选功能」的落地：运行时插件的注册与构建期产物的生成，用的是**同一份注册代码** |
| 传参 | `docPath` / `specVersion` / `servers` |
| 关闭 | `middleware.openapi = false`（极少用；关了就没有 `/reference`） |
| 合并来源 | account 的 `servers: [{url:'/'}]` 形态 |
| 修正 | 修 D-R3（`SERVER_URL`）、D-R4（version 取 config）、D-E11/D-R11（版本号）、D-E14/D-N9（build 期 localhost） |

### 5.6 `context`（请求级上下文）

```ts
createContextMiddleware(opts?: { decorateAs?: string }): Middleware   // 默认 'ctx'
```

| | |
|---|---|
| 默认 | `decorateRequest('ctx', () => createContext(request))`；`app.log` 降级兜底 |
| 关闭 | `middleware.context = false` |
| 复用 | 直接消费已有 `context/createContext`（`packages/server/source/context/index.ts`） |

### 5.7 `rateLimit`

```ts
createRateLimitMiddleware(opts?: {
  store?: 'redis' | 'memory'         // 默认 'redis'（未配 Redis 时自动降级 memory + warn）
  defaultLimit?: { max: number, windowMs: number }
}): Middleware
```

| | |
|---|---|
| 默认 | 路由级限流 + **Redis store**（多副本才全局生效）；`TOO_MANY_REQUESTS` 仍映射 **400**（v1 §6 红线，`account/plugins/rate-limit/plugin.ts:95-102`） |
| 传参 | `store` / `defaultLimit`；按路由 `config.rateLimit` 覆盖 |
| 关闭 | `middleware.rateLimit = false` |
| **装配默认** | **不装**（`middleware` 里不写这个 key 就不装）—— 现状 4 家里只有 account 有，默认开启会引入行为变更 |
| 合并来源 | account（去重：common 已自带 `RedisRateLimitStore`，修 D-A1） |

> 注意区分两个「默认」：**工厂的 `opts` 默认值**（不传参数就是 `store: 'redis'`）与**装配层面的默认**（`middleware` 里不写 key 就不装）。前者是函数签名，后者是服务声明。

### 5.8 `globalConfig`（全局配置）

```ts
createGlobalConfigMiddleware(opts?: {
  keys?: Record<string, ZodType>
  refreshIntervalMs?: number         // 默认 60_000
  startupRetries?: number            // 默认 3
  redisInvalidation?: boolean        // 默认 true
}): Middleware
```

| | |
|---|---|
| 默认 | ① 启动 `systemConfig.findMany()` + **3 次重试**（500ms 间隔），失败抛出；② 60s 定时刷新；③ Redis Pub/Sub 跨副本失效（`${prefix}:global-config:invalidate`）；④ 未配 Redis 时降级为纯定时刷新 + warn；⑤ 定时刷新失败**必须打日志**（不可静默）；⑥ `refreshGlobalConfig()` 刷新本进程后广播 |
| 传参 | `keys`（含每 key 的值 schema）、`refreshIntervalMs`、`startupRetries`、`redisInvalidation` |
| 关闭 | `middleware.globalConfig = false` |
| 合并来源 | account 的实现（唯一有重试 + 失效广播的），接口取五家并集：`getGlobalConfig()` / `getConfig(key)` / `subscribe(cb)` / `refreshGlobalConfig()` / `getServerUrl()` / `getCookieNames()` / `getCorsOrigins()` / `isCorsEnabled()` |
| 修正 | 修 D-R14（release 无 subscribe，用 `subscribe(cb)` 统一）、D-R15（无重试）、D-A2（cookie 无 sameSite/secure）、D-R16/D-A6 相关配置漂移 |

> `globalConfig` 的值 **schema 校验后使用**：非法配置在启动期就 warn 到具体 key + 原因，而不是等到业务代码里 `undefined.slice()`。

### 5.9 `auth`（两个工厂，不是三个策略）

**默认（不写 key 就是它）**：`createAuthMiddleware()` — 校验下游 token，4/5 服务用。

```ts
createAuthMiddleware(opts?: {
  /** 默认：内置 HTTP 客户端调 account（见 §11-2）；传入即整体替换 */
  verify?: (input: VerifyInput & { ctx: MiddlewareContext }) => Promise<VerifyResult>
  cookieNames?: string[]                                  // 默认读 globalConfig.server.cookieNames
  registerPermissions?: boolean                           // 默认 true（onReady 推送 operationId）
  skip?: (request: FastifyRequest) => boolean             // 默认: OPTIONS / 未匹配 / NoLoginRequired / docPath
}): Middleware
```

| | |
|---|---|
| 默认 | ① cookie `onRequest` 解析；② `preValidation` 钩子：跳过 `OPTIONS` → 跳过未匹配路由 → 跳过 `accessControls: ['NoLoginRequired']` → 跳过 `docPath` → 校验 account 已配置（否则 `SYSTEM_NOT_INITIALIZED` 400）→ `verify({service, operation, resource, accessControls, requestContext})`；③ 完整错误码映射（`INVALID_TOKEN` / `AUTH_FAILED` / `SECURITY_CODE_REQUIRED` / `PROHIBITED_BY_PERMISSION` → `UserError`，其余 → `SystemError`）；④ `decorateRequest('user' / 'token')`；⑤ `onReady` 自动 `extractPermissionOperations(app.swagger())` + `registerPermissionOperation({ service, version, operations })` |
| 传参 | `verify`（换掉内置 account 客户端）、`cookieNames`、`registerPermissions`、`skip` |
| 关闭 | `middleware.auth = false`（不需要鉴权的内部服务） |

**account 专用**：`createProviderAuthMiddleware({ check })` — 它不校验下游，负责签发。带 `check` 就必填，因为没有默认实现可给。

```ts
createProviderAuthMiddleware(opts: {
  /** input 自带 runtime ctx（db / cache / globalConfig），account 原鉴权逻辑整体搬进来 */
  check: (input: { ctx: MiddlewareContext; request: FastifyRequest }) => Promise<AuthResult>
  cookieNames?: string[]
  skip?: (request: FastifyRequest) => boolean
}): Middleware
```

| | |
|---|---|
| 只装骨架 | cookie 解析 + `decorateRequest` + `accessControls` 约定 + 错误码映射；**具体校验全由 `check` 提供** |
| 为何必填 | 没有合理的默认值。给一个「什么都不校验」的默认实现 = 默认不鉴权，属于危险默认 |

**不变量**（v1 §6 红线，逐条固化）：

- 权限点（permission code）**留在各服务**，common 只提供「提取 operationId + 推送」的机制；
- `service` 名从 `config.service` 取，**不再单独传**；
- 错误码字面量不重命名；
- `accessControls` 约定不变（`'NoLoginRequired' | 'IgnorePermission' | 'RequiredSecurityCode'`），`/reference` 与 `docPath` 自动带 `NoLoginRequired`（修 D-C4）。

**消除的重复**：`notice`（最完整，349 行）、`expense`（270 行）、`release`（346 行）→ **0 行**；`observai` 的 `plugins/auth/` 同步收敛。

---

## 6. 生命周期（内部固定，对外只暴露 hook 序）

### 6.1 内部 15 步（保留 v1 骨架，**由 `startServer` 执行，使用者不需要知道**）

```text
prepare:  createFastify → setupCompilers → database.createClient → createRedis
compose:  initGlobalConfig → initClients → registerMiddleware → createServices
          → initServices → workers → routers
activate: onClose → ready → onReady → listen(+signal)
```

> 第 6 步 `initClients` 在 v2.1 升为**使用者可见钩子** `clients`（§3.2）：各仓现状的 `initClients` 逻辑（注册 interceptor / 配置下游 SDK）正是它。执行时机不变——`initGlobalConfig`（已 `await`）之后、`createServices` 之前；`generateOpenApi` 跳过它。

改动（相对 v1 的 15 步）：

| # | 改动 | 原因 |
|---|---|---|
| 1 | `initGlobalConfig` 改为 **`await`**（step 变为 async） | 修 account 的 `globalConfigReady` 补丁（P-4） |
| 2 | 新增 `generateOpenApi()` 作为独立入口（同 options，不同跳过集合） | 消除 `mode` 入参；openapi 生成是必需能力 |
| 3 | `SKIP_BY_MODE` 删除，改为每个入口自带 `SkipSet`（`startServer` 由 `listen`/`runWorkers` 计算，`generateOpenApi` 用固定集） | 跳过规则从「用户声明状态」变成「框架内部事实」 |
| 4 | `registerCorePlugins` 拆成 `registerMiddleware` + `configure`（内部两步，同一序号区间） | 保证内置中间件先于 `configure` 中的自定义注册 |
| 5 | `disposeConfig` 合并进 `unsubscribeConfig` | 两者永远成对出现，拆开只会让调用方漏一个（D-N2） |

### 6.2 使用者可见的 hook 序

| 序 | hook | `ctx` 可见字段 | 必填 |
|---|---|---|---|
| 1 | `configure(app)` | `app` | 否 |
| 2 | `clients(ctx)` | `app, log, config, db, redis, cache, globalConfig` | 否（`generateOpenApi` 时跳过） |
| 3 | `services(ctx)` | `app, log, config, db, redis, cache` | **是** |
| 4 | `initServices(ctx)` | + `services, globalConfig` | 否 |
| 5 | `workers(ctx)` | + `disposer` | 否（`runWorkers: false` 时跳过） |
| 6 | `routers(ctx)` | 同上 | **是** |
| 7 | `onReady(ctx)` | 同上 | 否（`listen: false` 时跳过） |

`configure` 虽然排第 1，但它的执行时机是 **`registerMiddleware` 之后**：内置中间件先装好，`configure` 里的自定义注册才能安全地复用它们装饰出来的东西。

`clients` 同理：它列在 `configure` 之后、`services` 之前，但实际执行在内部第 6 步（`initClients`）——`initGlobalConfig`（已 `await`）之后、`registerMiddleware` / `configure` / `createServices` 之前，对齐现状 `initGlobalConfig → initClients → registerMiddleware → createServices`。因此 `clients(ctx)` 能拿到 `globalConfig`，但拿不到 `services`。

`signal` 不再是独立开关：只有 `listen: true` 时才装信号处理（不 listen 的进程本来也不需要优雅退出信号）。

`initServices` 返回函数 ⇒ 自动 `disposer.addDisposer(fn)`，进关闭序第 1 步（修 D-A6 LDAP 泄漏不再依赖人记得）。

> **关闭机制收敛为两套**：`services[].dispose()`（第 3 步，释放资源）与 `initServices` 返回的 disposer（第 1 步，停止生产）。何时用哪套一句话：**先停生产（第 1 步：timer / consumer / worker），再释放资源（第 3 步：连接 / client）**。
>
> **`onShutdown` 已删除**：其场景已被 `services.dispose()` / `initServices` 返回的 disposer / 关闭序 6 步覆盖，无独立用例。要整体覆盖关闭流程用 `startServer(server, { shutdown })`（L3 逃生）。

### 6.3 统一 `ctx` 定义

```ts
export interface BaseContext<Db, C extends ConfigShape> {
  app: FastifyInstance
  log: LoggerLike
  config: ResolvedConfig<C>          // 含 `service`、派生好的 `debug`
  db: Db
  redis?: RedisHandle
  cache: RedisCache
  disposer: Disposer
}

export type ClientsContext<Db, C extends ConfigShape> = BaseContext<Db, C> & { globalConfig: GlobalConfigApi }
export type ServiceContext<Db, C> = BaseContext<Db, C>
export type InitServicesContext<Db, S, C> = BaseContext<Db, C> & { services: S; globalConfig: GlobalConfigApi }
export type WorkerContext<Db, S, C> = InitServicesContext<Db, S, C>
export type RouterContext<Db, S, C> = InitServicesContext<Db, S, C>
export type ReadyContext<Db, S, C> = InitServicesContext<Db, S, C>
export type ShutdownContext = BaseContext<unknown, ConfigShape> & { services: unknown; globalConfig: GlobalConfigApi }
```

**关键点**：`ctx.log` 从第 1 步起就可用（`createFastify` 后即为 `app.log`），**不需要** `bootApp` 捕获（P-4 根因）。

### 6.4 关闭序（7 步 → 6 步）

| # | 步 | 内容 |
|---|---|---|
| 1 | `stopProducers` | `disposer.dispose()`（cron / queue consumer / emailProcessor / LDAP / 限流定时器 / `initServices` 返回的 disposer） |
| 2 | `unsubscribeConfig` | `globalConfig.subscribe` 的回调全部退订 + 失效通道退订 + 停刷新定时器 |
| 3 | `disposeServices` | 自动扫描 `services` 的每个值，凡有 `dispose()` 就调用（**按创建逆序**，`Promise.allSettled`） |
| 4 | `disposeClients` | 调 `clients` 钩子返回的 disposer（若有）+ 框架已知的 interceptor 复位点（各仓 `clients` 实现里的 `resetExternalClients`） |
| 5 | `disposeRedis` | `redis.dispose()` / `cache.dispose()` —— **晚于一切消费者**（修 D-E6） |
| 6 | `disposeDb` | `db.$disconnect()` |

单步抛错记录后继续，最后聚合上报（v1 已定）。

### 6.5 `services` 的自动 dispose

现状：service 工厂返回的对象里有 `emailProcessor`、`ldapServerService` 这类**持有运行时资源**的东西，但工厂返回类型只是普通对象，框架没法知道谁需要关。于是每个仓都在关闭逻辑里（`disposer` / 自行编排的 `onShutdown`）**手工重复收集**一遍。

v2 定一条**约定优于配置**的规则：

```ts
/** 只要形如这样，就被框架接管 */
export interface Disposable {
  dispose(): void | Promise<void>
}
```

- `services(ctx)` 返回对象，框架遍历**自身可枚举属性**，检查 `typeof value.dispose === 'function'`；
- 命中的在关闭序第 3 步调用，**按创建顺序的逆序**，`Promise.allSettled` 收集（一个失败不影响其他）；
- `dispose()` 的失败会记日志并计入聚合错误，但**不阻断**后续 redis / db 关闭；
- `initServices` 返回的函数走 `disposer`（第 1 步），与 `services` 的 `dispose()` 分属两个时机：前者是**停止生产**（停 timer / 停消费），后者是**释放资源**（关连接 / 关客户端）。**先停生产，再释放资源**这个顺序不能反。

```ts
// 各仓只需保证服务对象自带 dispose()，无需在 app 层写任何清理代码
export function createEmailProcessor(deps): EmailProcessor & Disposable { /* ... */ }
```

**边界**：不递归进嵌套对象（`services.a.b.dispose()` 不认），不识别 `Symbol.dispose`（保持单一约定）；数组里元素带 `dispose()` 也不认。理由：递归匹配会让「谁被关了」变得不可预测，而 services 是一层扁平对象，这个约束成本极低。

**可选严格模式**：`defineServer({ ...config, disposeServices: false })` 关掉自动扫描（给「同名 `dispose` 但不是生命周期方法」的罕见场景兜底）；默认 `true`。（它属于关闭流程而不是请求中间件，所以不进 `middleware`。）

---

## 7. 不可动契约（沿用 v1 §6，逐条不变）

| 契约 | 内容 |
|---|---|
| 响应信封 | `{ status, message, data }`；错误时 `data: null`；`status` 放**错误码字符串** |
| 状态码映射 | `UserError → 400`、`SystemError → 500`、zod → 400、serde → 500、Prisma → 500、未知 → 500、未匹配路由 → 404。**禁止按 `error.type` 细分** |
| 文档路径 | `/reference`、`/reference/openapi.json` |
| 错误码字面量 | `INVALID_TOKEN` / `SECURITY_CODE_REQUIRED` / `NOT_IMPLEMENTED` 等不得重命名 |
| 服务名 | `account` / `expense` / `notice` / `release` / `observai`（权限注册键） |
| 请求 ID | 只进日志，**不进响应体也不进 header** |
| 错误判定 | `UserError.is()`（`Symbol.for`），**不用 `instanceof`** |
| Prisma | **生成的 client 不得从 common 引用**；各仓经 `database` 模块参数注入 |
| 权限点 | permission code 留在各服务，common 只提供机制 |
| 返回值 | `startServer()` 返回**原生 `FastifyInstance`**；不包 `fastify-plugin`、不返回包装对象 |

---

## 8. v1 → v2 差异对照

| v1 | v2 | 说明 |
|---|---|---|
| `modules: { x: false \| module }` | `middleware: { x: createXxxMiddleware(...) }` | 装配器 → 工厂函数产物；`ServerModule` 的 4 个贡献面从公共 API 移除；不再有「名字 → 配置对象」的映射 |
| `MODULE_NAMES` + `PENDING_MODULES` + `assemble.ts` 拓扑校验（约 250 行） | **删除** | 「未实现模块必须写 false」的错误机制整体不存在了 |
| `serviceName` | 从 `config.service` 取 | 一处声明 |
| `config: ConfigModule` 手写 | `defineConfig({ env, globalConfig })` 生成 | 5 份 `config/*` 收敛为声明 |
| `RuntimeConfig = { debug, port }` | `ResolvedConfig<C>`（强类型、含 `service`、`debug` 派生） | — |
| 15 步对使用者是文档的一部分 | 15 步是**内部实现**，文档只给 7 个 hook | — |
| hook 签名 4 种 | 统一 `(ctx)` | — |
| `initGlobalConfig` 同步槽位 | `await` | 修 `globalConfigReady` 补丁 |
| `extraPlugins`（顶层） | **删除** | 内置中间件恒先于业务插件；特殊场景单独设计（§11-3） |
| 服务无生命周期约定 | `services` 返回值中的 `dispose()` 被框架自动调用 | 不需要在应用层手写一遍收集逻辑（见 §6.5） |
| `signal` | 删除 | 由 `listen` 派生（不 listen 就不装信号） |
| `setupCompilers` | 删除 | `schema` 内置；要换就 `middleware: { schema: createSchemaMiddleware({ compilers }) }` |
| `createRedis` | 删除 | `redis` 内置；要换就在 `defineConfig` 里给 redis 实现 |
| `afterInit` / `afterReady` / `initServices` / `backgroundWorkers` 四件 | `initServices` / `workers` / `onReady` | 语义合并；`initServices` 可返回 disposer |
| `mode` 参数 | **删除** | 见 §3.4 |
| `defineServer()` 一个函数干到底（定义 + 启动） | `defineServer()`（定义，返回 `Server`）+ `startServer()`（启动） | 「跳过什么」不再由参数声明，而由**调用哪个函数**决定 |

### 8.1 对 v1 已记录决策的取代与保留

本节**取代** v1 决策 10-1 的模块级约定；其内核保留——`database` 必须显式给 module 或 `false`，不得静默缺失。

| v1 决策 | v2.1 处置 |
|---|---|
| **10-1**（`database` 只占第 3 步；无默认实现的模块须显式 `false`，`PENDING_MODULES` 报错） | **取代**：模块层整体移除（`MODULE_NAMES` / `PENDING_MODULES` / `assemble.ts`，约 250 行）；**内核保留**——`database` 仍必须显式给 module 或 `false`，不得静默缺失 |
| **10-2**（`defineServer<Db, S>`，`Db` 由模块推断，禁 `as PrismaClient`） | **保留** |
| **10-3**（openapi 出 spec 不连 Redis / globalConfig） | **保留**，并由 §3.2（规则 A/B）/ §6.1 兑现（P2 承诺） |
| **决策 #8**（common 可依赖 Prisma 类型，生成 client 不得引用） | **保留** |

---

## 9. 目录结构

```text
packages/server/source/
  app/
    index.ts                 # 唯一入口：defineServer / startServer / generateOpenApi / defineConfig / preset / 类型
    define-server.ts         # defineServer：纯定义（不建连）
    start-server.ts          # startServer：15 步编排 + 关闭序
    openapi-gen.ts           # generateOpenApi：共享注册代码，跳过运行期步骤
    define-config.ts         # env / postgres / globalConfig 声明式解析
    preset.ts                # 轻量 schema 构造器
    context.ts               # 统一 ctx 类型
    types.ts
    steps.ts                 # 内部步骤名（不导出）
    shutdown.ts
    signal.ts
    database.ts              # createPrismaDatabaseModule（adapter 简化为函数）
    middleware/               # 内置中间件：每个文件导出一个 createXxxMiddleware 工厂
      index.ts                # 汇总导出 + DEFAULT_MIDDLEWARE 默认表 + 固定注册顺序
      types.ts                # Middleware / MiddlewareContext / 各 Options 类型
      schema.ts               # createSchemaMiddleware
      response.ts             # createResponseMiddleware
      cors.ts                 # createCorsMiddleware
      cookie.ts               # createCookieMiddleware
      openapi.ts              # createOpenApiMiddleware
      context.ts              # createContextMiddleware
      rate-limit.ts           # createRateLimitMiddleware
      global-config/
        index.ts              # createGlobalConfigMiddleware
        invalidation.ts       # Redis Pub/Sub
      auth/
        index.ts              # createAuthMiddleware（默认：下游校验）/ createProviderAuthMiddleware
        gateway.ts            # 下游 verify 实现（4/5 服务用这个）
        provider.ts           # account 骨架（需传 check）
    services-dispose.ts       # 扫描 services 的 dispose()（§6.5，属关闭流程，不是中间件）
    *.test.ts
  context/  schema/  redis-cache/  redis-queue/  rate-limiter/   # 既有能力不动
```

`definePrismaAdapter` 简化为一个函数（替代 v1 的 `createClientArgs`）：

```ts
createPrismaDatabaseModule({
  PrismaClient,
  PrismaNamespace: Prisma,
  adapter: (pg) => new PrismaPg(pg, { schema: pg.schema }),   // ← 5 份重复变 1 行
})
```

---

## 10. 迁移计划（一步到位，不保留兼容层）

> 用户原则：**不为兼容冗余设计**。`modules` 装配、`PENDING_MODULES`、`extraPlugins` **不做兼容别名**，直接改。

| 阶段 | 内容 | 验收 |
|---|---|---|
| **M0** | common 落地 `defineConfig` / `preset` / `middleware/*` / 统一 `ctx`；删除 `module.ts` 装配层、`assemble.ts`、`PENDING_MODULES`；把 `defineServer` 拆成 `defineServer`（定义）+ `startServer`（启动）+ `generateOpenApi`（出文档） | common 单测全绿；`release` 先迁（它最落后，作为风险探针）；**测试用例数不减少、全绿** |
| **M1** | `release` + `notice` 迁移（纯下游，只用默认 `createAuthMiddleware()`） | 两仓 `server.ts` ≤ 30 行；`plugins/{response,openapi,cors,schema,cookie,auth}.ts` 与 `config/{config,load-env,global-config}.ts` 删除；openapi 产物 `diff` 只有预期差异（`servers`/`version` 修正）；**测试用例数不减少、全绿** |
| **M2** | `expense` + `observai` 迁移（有 11 queue consumer / 10 cron / gateway 协议插件，走 L2/L3） | 后台 worker 启停计数不变；cron 停止不报错；**测试用例数不减少、全绿** |
| **M3** | `account` 迁移（`auth: createProviderAuthMiddleware({ check })`） | 登录/API Key/安全码/LDAP/GitHub OAuth 全链路回归；`server.ts` ≤ 40 行；**测试用例数不减少、全绿** |

**测试基础设施改造（随迁移同步）**：

- 四家的 `config.mock.ts`（`account` / `expense` / `notice` / `release`）随 `defineConfig` 改造：mock 落点从 `config/index.ts` 移到 `defineConfig` 的 `env` 声明。
- `global-config` 相关测试随内置实现改造：`account/config/global-config.test.ts`（唯一持有该测试的仓）与 `release/config/global-config.mock.ts` 一并重写为消费 `globalConfig` 的 `keys` 声明。
- `createApp({ mode: 'test' })` 调用点全部改为 `startServer(server, { listen: false, runWorkers: false })`：`expense/packages/server/source/app.test.ts` ×2（第 53 / 134 行）、`notice/packages/server/source/plugins/auth.test.ts` 的 `createAuth({ mode: 'test' })` ×2（第 56 / 77 行）等。
- 每阶段验收统一加一条：**测试用例数不减少、全绿**。

**回退**：`account/app.legacy.ts` 保留到 M3 验收通过，`index.ts` 的 `if (!app.server.listening)` 守卫对两版都成立（v1 已做）。其他仓不保留 legacy（已过 P1 稳期）。

**风险与缓解**：

| 风险 | 缓解 |
|---|---|
| 锁步升级：改错 5 个仓一起挂 | 按 M0→M1→M2→M3 串行；每仓独立 PR，不跨仓合批 |
| `generateOpenApi` 不建 Redis/globalConfig 连接，可能暴露「`services` 依赖真实连接」的隐式假设 | `createServices` 只做工厂，不查库；Prisma client 构造本身不建连。若某仓在 `services` 里发请求，`openapi-gen` 会立即失败暴露 |
| 内置 `auth` 与 account 现有 346 行逻辑差异 | `createProviderAuthMiddleware` 只装骨架，account 原逻辑作为 `check` **整体注入**，行为零变更 |
| `cors` 默认从「全开」改为「同源 + warn」 | 这是**有意修正**（D-N6）；M1 上线时对每个仓核对 `globalConfig.cors.origins` 是否已在生产配置好 |
| `rateLimit` 默认关闭 | 保持现状；account 显式打开（现状已有），其余仓按需 |
| 现有 `createApp({ mode: 'test' })` 调用点（`expense/.../app.test.ts` ×2） | `createApp` 换成 `server` 对象后，测试直接 `startServer(server, { listen: false, runWorkers: false })`（或依赖 `NODE_ENV=test` 默认值）；M2 一次性改完，不留兼容参数 |

---

## 11. 待确认

1. `preset.passthrough()` 之外，是否为常用的 `server` / `cors` / `account` 全局配置项提供通用 zod schema（避免每仓重写）？**倾向提供 `preset.systemConfig({...})` 预设集**。
2. `createAuthMiddleware()` 的 `account` 客户端是否也内置（`clients/account` 现在各仓手写一份），还是继续由各仓注入 `verify` 实现？**倾向：内置 HTTP 实现作为默认值，`createAuthMiddleware({ verify })` 覆盖**。
3. `observai` 的 gateway 协议插件**不纳入本框架**：它属于场景特殊需求，在本仓内部自行注册（可借用 `configure(app)` 拿到实例），不因此给公共 API 加 `plugins` 参数。
4. `generateOpenApi` 是否需要产物校验（对比上一次产物，只在 info/servers 上有差异）？**倾向 M1 时以脚本一次性验证，不进框架**。
