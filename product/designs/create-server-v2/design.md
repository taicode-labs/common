# 服务框架重设计（v2.7）：定义 / 启动 / 出文档，三件事分开

> 前置：`../create-server/design.md`（v1）+ `../create-server/research/{A,B,C,D}.md` + 本目录 **`research/{E,F,G,H}.md`**（v2.2 并入仓库，见 §11）。
> 本文**不重复**调研结论，只引用；所有 `file:line` 证据沿用 v1 §2 与八份调研（A–D + E–H）。
> 四个业务仓 + `observai` **全程只读**。
>
> **修订（v2.2）**：本版在 v2.1（`origin/main@90954e6`）基础上按 D1–D20 修订，逐条落在 §1.3 / §2 / §3.1 / §3.2 / §3.4 / §4.1 / §5 / §6.1–§6.3 / §7 / §9 / §10 / §11；修订明细见 PR 描述。核心：新增原则 **D4（配置分层）**、内部步序 **`createServices` 前置到 `registerMiddleware` 之前**、**`cors` 默认收回为「未配置即放行」**、**`globalConfig` 从请求中间件降为生命周期机制 + 生成 typed accessor**、**调研 E–H 并入仓库**。已采纳方向（三入口 API、`defineConfig`+`preset`、内置中间件工厂表 + 固定顺序、统一 `ctx`、7→6 步关闭序）逐条不动。
>
> **修订（v2.3）**：本版在 v2.2（`origin/main@80aa927`）基础上按 **L1–L7** 修订（**可观测性**：请求日志 / 错误日志 / `requestId` 串联），逐条落在 §3.1 / §3.2 / §3.4 / §4.1 / §5 / §5.2 / §5.9 / §5.10 / §7 / §9 / §10 / §11.2；修订明细见 PR 描述。核心：**`createFastify` 内置 logger（不再由 `debug` 关闭）+ 新增 env `LOG_LEVEL`**、**新增 `genReqId`（统一 `requestId` 契约）**、**请求日志分级 + 错误日志统一**、**`requestId` 跨服务透传（`x-request-id`）**。已定稿结论（v2.2 的 D1–D20）逐条不动。
>
> **修订（v2.4）**：本版在 v2.3（`origin/main@b73715c`）基础上按 **R1–R6** 修订，逐条落在 §2 / §3.1 / §3.2 / §4.1 / §5.2 / §5.8 / §5.9 / §5.10 / §7 / §9 / §10 / §11.2；修订明细见 PR 描述。核心：**请求 ID 字段名全篇改为全拼 `requestId`（新增原则 D5：命名不用缩写）**、**D-REDLINE 裁定为「是」——请求 ID 进日志 + 进响应 header `x-request-id`（不进响应体）**、**account SDK 去掉（服务端）——框架内置 auth HTTP 客户端为默认实现、各仓删除 `clients/account`、配置形状归一**。已定稿结论（三入口 API、`defineConfig`+`preset`、内置中间件工厂表 + 固定顺序、统一 `ctx`、6 步关闭序、v2.2 的 D1–D20、v2.3 的 L1–L6）逐条不动。
>
> **修订（v2.5）**：本版在 v2.4（`origin/main@7d4b7d9`）基础上按 **T1–T4** 修订，逐条落在 §2 / §3.2 / §4.3 / §5 / §5.1–§5.10 / §6.1–§6.5 / §8 / §9 / §10 / §11.3；修订明细见 PR 描述。核心：**统一生命周期单元 `LifecycleUnit`（可选 `init()` / `dispose()`）**——**`services` 的每个值可选实现它**（启动按声明序 `await init()`、关闭按逆序 `await dispose()`），**`middleware` 改为与 `services` 同构的构建函数（`(ctx) => MiddlewareUnit`，单元提供 `plugin` + 可选 `init()`/`dispose()`）**；**删除 `ServerConfig.initServices` 与 `disposeServices`**；compose 按「先构建 `services` → 再构建 `middleware` → 注册各 `plugin` → 统一 `init`（services 先、middleware 后）」执行，关闭时**统一逆序 `dispose`**（middleware → services）。已定稿结论（三入口 API、`defineConfig`+`preset`、内置中间件工厂表 + 固定顺序、统一 `ctx`、关闭序框架级步骤、v2.2 的 D1–D20、v2.3 的 L1–L6、v2.4 的 R1–R6）逐条不动。
>
> **修订（v2.6）**：本版在 v2.5（`origin/docs/create-server-v2-v2.5@eca03f0`）基础上按 **U1–U3** 修订，逐条落在 §3.2 / §5 / §5.8 / §6.1 / §6.4 / §8 / §9 / §10 / §11.4；修订明细见 PR 描述。核心：**`middleware` 的键类型去掉闭集联合**——`ServerConfig.middleware` 由 `Partial<Record<MiddlewareName, ...>>` 改为 **`Record<string, false | MiddlewareBuilder>`**，键是**任意标签（string）**，用户可自由加自定义中间件（不必再绕 `configure`）；**`MiddlewareName` 降级为内部类型 `BuiltinMiddlewareName`**（仅描述 `DEFAULT_MIDDLEWARE` / `MIDDLEWARE_ORDER` 的内置项，**不再是用户类型的约束**）；**明确排序规则**——内置键按 `MIDDLEWARE_ORDER` 位置注册（与书写顺序无关）、自定义键接在**所有内置之后**并按**对象声明顺序**注册。已定稿结论（三入口 API、`defineConfig`+`preset`、内置中间件工厂表 + 固定顺序、统一 `ctx`、关闭序框架级步骤、v2.2 的 D1–D20、v2.3 的 L1–L6、v2.4 的 R1–R6、v2.5 的 T1–T4）逐条不动。
>
> **修订（v2.7）**：本版在 v2.6（`origin/docs/create-server-v2-v2.5@cb0f0ee`）基础上按 **V1–V5** 修订，逐条落在 §3.2 / §3.3 / §3.4 / §4.1–§4.3 / §5 / §5.1–§5.10 / §6.1–§6.5 / §8 / §9 / §10 / §11.5；修订明细见 PR 描述。**本版显式取代 v2.6 的 U1–U3**——v2.6 的「`middleware` 按名字索引的映射（`Record<string, ...>`）」方向不够彻底，v2.7 改为**有序数组**模型。核心五点：**V1 签名改有序数组**——`ServerConfig.middleware` 改为 **`middlewares?: (ctx: ServiceContext<Db, C>) => MiddlewareUnit[]`**，框架**严格按返回数组的顺序**注册各项，顺序完全由调用方决定（省略 = 用默认预设）；**V2 删除 `MIDDLEWARE_ORDER` 与「内置规范位置」概念**；**V3 彻底去 Named**——删除 `MiddlewareName` / `BuiltinMiddlewareName` / `DEFAULT_MIDDLEWARE` 映射，新增**默认预设函数 `defaultMiddlewares(ctx)`**（返回标准有序数组）；**V4 移除 `MiddlewareBuilder` 中间层**——`createXxxMiddleware(opts?)` **直接返回 `MiddlewareUnit`**；**V5 生命周期不变**（中间件单元与 service 同构：启动 init 序 services 先 / middlewares 后、关闭逆序 dispose）。**ctx 统一**：`middlewares` 与 `services` 共用**同一个** `ServiceContext<Db, C>`，`MiddlewareContext` 合并撤销（`version` 并入）。已定稿结论（三入口 API、`defineConfig`+`preset`、统一 `ctx`、关闭序框架级步骤、v2.2 的 D1–D20、v2.3 的 L1–L6、v2.4 的 R1–R6、v2.5 的 T1/T3/T4）逐条不动；v2.5 的 **T2**（「工厂 → 构建函数」两层）由 V4 取代。
>
> **修订（v2.1）**：在 v2（`origin/main@b6df099`）基础上按 G1–G10 修订，逐条落在 §1.1 / §1.3 / §3.1 / §3.2 / §4.2 / §5.3 / §6.1–§6.5 / §8.1 / §10；已采纳方向逐条不动。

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
- 版本口径建议：v2 落地为 common **`4.0.0`**（breaking：`modules` / `mode` / `extraPlugins` / `globalConfig` 中间件 移除）。**v2.2 仍落 `4.0.0`**，不新开版本号（D20）。

---

## 2. 设计原则（五条）

| # | 原则 | 落地方式 |
|---|---|---|
| **D1** | **默认就在函数里，不在配置里** | 每个横切能力都是一个工厂函数，**零参数调用就是可用形态**（`createAuthMiddleware()` / `createResponseMiddleware()`）。调用方不需要声明任何配置就能跑；要改行为就传参，不想要就不放进 `middlewares` 数组。**不存在「因为框架还没做完，所以你必须写 false」这种状态** |
| **D2** | **单一 `ctx`，全 hook 统一签名** | 所有生命周期 hook 都是 `(ctx) => ...`，`ctx` 是同一个对象的分阶段视图。加依赖不改签名 |
| **D3** | **声明式配置，不是命令式装配** | `defineConfig({ env, globalConfig })` 用 schema 声明「我要哪些环境变量、哪些全局配置项」，env 加载 / 解析 / 校验 / Prisma 连接串解析 / 全局配置刷新全部自动生成 |
| **D4** | **配置分层：env 管「怎么连」，DB 管「怎么跑」** | ① **基础设施连接（Postgres / Redis / 监听端口）只走 env**（`defineConfig({ env })`），**不进 DB**；② **业务运行配置统一从 DB 加载**（`SystemConfig` 单表 + 统一刷新/重试/失效 + 统一 typed accessor）；③ **`db` / `redis` / `cache` 同时注入中间件与 service**，中间件还能拿到 `services` |
| **D5** | **命名不用缩写** | 标识符一律**全拼**（`requestId`、`database`、`configuration`、`service`…）；HTTP header 用 kebab-case 全拼（`x-request-id`）。**禁止自造缩写**（把全拼词截短的驼峰短名，以及 `cfg` / `mgr` / `svc` / `repo` 等）。例外：第三方既定名（`pino`、`jsonc` 等）不改 |

一句话：**v1 让每个服务「组装一个服务器」；v2 让每个服务「声明一个服务」。**

> **D4（v2.2 新增）**：一句话——`env` 只描述「**这个进程连什么**」，DB 描述「**这个服务怎么运行**」。
> 依据：五家 `config/global-config.ts` **都没有** `getConfig(key)`（调研 F）——把 `globalConfig` 当**请求中间件**是**层次混淆**；它属于**生命周期步骤**（内部步 5 `initGlobalConfig` + 关闭步 2 `unsubscribeConfig`），不是请求中间件。配置经 `defineConfig({ globalConfig })` 声明 + 框架生成的 typed accessor 消费（见 §5.8）。
>
> **D5（v2.4 / R1 新增）**：一句话——**能写全拼就写全拼**。标识符（类型 / 字段 / 变量 / 常量）与 HTTP header 一律全拼；缩写只允许「第三方既定名」。本文档 / 代码 / 日志 / header 中的请求 ID 统一为 **`requestId`**（header `x-request-id`），**全篇不再出现缩写形式**。

---

## 3. 对外 API

使用者只接触三类导出：

1. `defineConfig()`（配置）+ `preset`（schema 构造器）
2. `defineServer()` / `startServer()` / `generateOpenApi()`（定义 / 启动 / 出文档）
3. `createXxxMiddleware()`（中间件工厂，**只在要改默认行为时出现**）

`defineServer()` 不是「启动函数」，它是**纯定义**：拿到一份 `Server` 对象，不建连、不起服务。启动是另一个函数的事。这样同一份定义可以同时喂给「启动」和「出 spec」两个入口，`mode` 参数自然消失。

### 3.1 `defineConfig()` —— 配置层固化

> **（v2.2 / D1）**`env` 声明**只承载基础设施与服务标识**（Postgres / Redis / 监听端口 / `ENV` / 服务名）；**业务配置一律进 DB**（§5.8 `globalConfig`），**不进 `env`**。原则见 §2 D4。

```ts
import { defineConfig, preset } from '@taicode/common-server/app'

export const {
  config,
  loadPostgresConfig,
  loadTestPostgresConfig,
  databaseUrl,          // v2.2（D11）：字符串，供 prisma.config.ts / prisma db push
  testDatabaseUrl,      // v2.2（D11）：字符串，供 test/global-setup.ts
  globalConfig,
} = defineConfig({
  /** 服务名：权限注册键、cache 前缀、失效通道前缀、日志标签都用它（一处声明） */
  service: 'account',

  /** 环境变量声明：key 即变量名，值即解析规则 + 默认值 + 是否必填 */
  env: {
    ENV: preset.env(['development', 'production', 'test'], 'production'),   // v2.2（D7）：不硬编码三值
    API_PORT: preset.port(8427),
    DATABASE_URL: preset.postgres('postgresql://postgres:password@localhost:5432/taicode-labs?schema=account'),
    TEST_DATABASE_URL: preset.optionalPostgres({ deriveTest: 'DATABASE_URL' }),   // v2.2（D7）：可派生
    REDIS_URL: preset.optionalUrl(),
    REDIS_KEY_PREFIX: preset.string('account'),
    LOG_LEVEL: preset.logLevel(),   // v2.3（L1）：日志级别；默认 info（ENV=test→warn、ENV=development→debug）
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
| `global-config.ts`（294～415 行） | `globalConfig` 声明 + 框架生成的 typed accessor（§5.8）；各仓仅保留服务专属**值 schema**（文件**不删**，收敛为声明；D8） |
| `config/index.ts` 的 `export const config = loadConfig()` | `defineConfig()` 返回值 |

**关键行为固化**（逐条对齐 v1 §6 红线与现状语义）：

| 行为 | 固化值 | 依据 |
|---|---|---|
| env 分层 | `.env.dev` < `.env` < `.env.local`，**外部进程注入最高** | `app/env.ts:35-42`；notice / release `load-env.ts` md5 相同（`4f5c6dd323c868a00a94ba8f0c06409a`）；account 已薄转发至 common；expense 缺失（D-E1） |
| 解析器 | `dotenv`（多行值 / 引号转义 / `export` 前缀语义与现状逐字一致） | v1 决策 10-4 |
| 端口 | 只读 `API_PORT`，**绝不回退 `PORT`**，默认 `8427` | `account/config/config.ts:20-33`（`PORT` 属 nginx） |
| `debug` | 由 `ENV === 'development'` **派生**，不单独声明；**v2.3（L1）：`debug` 不再控制日志开关**（保留该标志仅为兼容；日志始终开启，级别由 `LOG_LEVEL` 决定） | 四家一致；**行为变更**列入 §10 迁移注意 |
| `LOG_LEVEL`（v2.3 / L1 新增） | `preset.logLevel()`：默认 `info`；`ENV=test` → `warn`；`ENV=development` → `debug` | 修「生产 `logger: false` → 请求/错误日志为 0」（§0 证据 1） |
| 未配置 `REDIS_URL` | 返回 `undefined`（**不提供默认值**，退化为进程内缓存） | `account/config/config.ts:85-88` 的注释理由 |
| 未配置 `DATABASE_URL` | 回退到**声明里的默认值**；无默认值时**在消费该配置时**（`loadPostgresConfig()` / `globalConfig` 首次读取 / `startServer()`）抛出聚合错误（不再用占位串静默成功） | 修正：现状占位串掩盖了构建期与运行期配置缺失（D-E14 / D-N9） |

> `preset` 是一组轻量 schema 构造器（`port` / `string` / `bool` / `env` / `url` / `optionalUrl` / `postgres` / `optionalPostgres` / `passthrough` / `optionalGroup` / `discriminatedBy` / `booleanishTrue` / `logLevel`），基于 `zod`。解析失败在**消费该配置时**（`loadPostgresConfig()` / `globalConfig` 首次读取 / `startServer()`）抛出聚合错误（列出所有缺失/非法项），不是运行到一半才炸。

**预设集拆分：`serverConfig()` + `corsConfig()`（v2.2 / D7）**：只有 `server` / `cors` 两个 key 是五家通用的（调研 F）——

- `preset.serverConfig()`、`preset.corsConfig()` —— 通用预设（**取代** v2.1 的 `preset.systemConfig()`）；
- `account` 账号配置**不预设**：它有**两种互不兼容形状**（expense / notice 嵌套 `public.serviceUrl` + `private.*`；release 扁平 `serviceUrl` + `accessKey` + `secretKey`）→ 各仓用 `preset.passthrough()` 自声明。
- **v2.4（R3）更新**：上一条被取代——account 配置形状**归一**为 `{ enabled, serviceUrl, accessKey, secretKey }`，改由**新加入预设集**的 `preset.accountService()` 统一提供，各仓迁移数据形状。详见 §5.9。

**新增 env 原语 4 个（v2.2 / D7）**：

| 原语 | 语义 |
|---|---|
| `optionalGroup(fields)` | 跨字段 **all-or-nothing**：组内要么全给、要么全不给 |
| `discriminatedBy(discriminant, variants)` | 判别式联合；判别键缺失时返回 `null`（不报错） |
| `booleanishTrue()` | 反义布尔：值 `!== 'false'` 即真 |
| `optionalPostgres({ deriveTest })` | `postgres` 可选形态；给 `deriveTest` 时**派生 `TEST_DATABASE_URL`** |

**`ENV` 用 `preset.env([...])`，不硬编码三值（v2.2 / D7）**：现状 `ENV=staging` 合法，把取值固定成 `development|production|test` 是 **breaking**；`preset.env` 允许自定义取值集合。

**env 分层可扩展 + `.env.test.local`（v2.2 / D12）**：`defineConfig({ env: { layers? } })` 允许扩展层；默认 `.env.dev` < `.env` < `.env.local`，`ENV=test` 时**追加 `.env.test.local`**。

**工具进程的 env 缺口（v2.2 / D13）**：`vitest.config.ts` 顶层的 `ENV` 闸门属**构建工具进程**，**不受 `startServer` 校验覆盖**（调研 F 🔴①）→ 工具进程必须显式 `loadEnvFiles()` + `getEnv()` 读取；`scripts/check-test-database-isolation.ts` 的**字符串断言**需改为断言新 API（调研 F ③）。

**`defineConfig()` 返回字符串连接串（v2.2 / D11）**：额外返回 `databaseUrl` / `testDatabaseUrl`（**字符串**，非解析对象），供 `prisma.config.ts` / `prisma db push` / `test/global-setup.ts` 直接消费；§10 列出必须同步改造的 **5 类调用点**。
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
  defaultMiddlewares,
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

  // ── 中间件：有序数组；框架严格按返回顺序注册（省略 = 默认预设 defaultMiddlewares(ctx)）──
  // v2.7（V1/V4）：数组元素由 createXxxMiddleware(opts?) 直接返回（MiddlewareUnit），无「构建函数」中间层。
  // account 是签发方，不校下游：去掉默认预设末尾的 auth，改用 provider 骨架，再追加 rateLimit。
  middlewares: (ctx) => [
    ...defaultMiddlewares(ctx).slice(0, -1),                      // 默认预设去掉 auth（account 用 provider 骨架）
    createProviderAuthMiddleware({ check: authorize }),
    createRateLimitMiddleware({ defaultLimit: { max: 600, windowMs: 60_000 } }),
  ],

  // ── 业务（实现者只需写这三个）───────────────────────────
  /**
   * 返回的每个值**可选实现 `LifecycleUnit`**：框架按声明序 `await init()`（启动）、
   * 按逆序 `await dispose()`（关闭），无需在应用层手写收集逻辑（§6.1 / §6.5）。
   */
  services: (ctx) => createServices(ctx.db, ctx.cache),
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

  // ── 中间件（有序数组；省略 = 默认预设）───────────────────────
  /**
   * v2.7（V1）：返回**有序数组**，框架**严格按返回数组的顺序**注册各项——顺序完全由调用方决定，
   *             框架不再有内置相对顺序魔法（**没有键、没有枚举**）。
   * 省略 `middlewares` → 框架调用**默认预设** `defaultMiddlewares(ctx)`（V3）。
   * 跳过某一项 = 自建数组时不放进它；换实现 = 把 `createXxxMiddleware(...)` 放到对应位置（无每键 `false` 语义）。
   * v2.7（V4）：数组元素由 `createXxxMiddleware(opts?)` **直接返回**（`MiddlewareUnit`，无「构建函数」中间层）。
   * ctx：与 `services` 共用同一个 `ServiceContext<Db, C>`（V4 / §6.3）；
   *      `middlewares` 在 compose 阶段构造（`createServices` 之后），构造期 ctx 含 db / cache / services / globalConfig / config / log（V5）。
   */
  middlewares?: (ctx: ServiceContext<Db, C>) => MiddlewareUnit[]

  // ── 外链客户端（可选；内部步序 = `initGlobalConfig`（await）之后、`createServices` 之前）──
  /**
   * 外链客户端初始化（interceptor 注册 / 下游 SDK 配置）；返回 disposer 则进关闭序第 4 步。
   *
   * 只做「注册 interceptor + 应用配置」，实现留在各仓 `clients/index.ts`（现状 `initClients`）。
   * 红线：**生成的 SDK / Prisma client 不进 common**（沿用 §7）；框架不持有任何下游 client 类型。
   */
  clients?: (ctx: ClientsContext<Db, C>) => void | DisposerFn | Promise<void | DisposerFn>

  // ── 业务（`services` 与 `routers` 必填，其余可选）──────────────
  /**
   * 返回的每个值**可选实现 `LifecycleUnit`**（`init()` / `dispose()`）：
   * 框架按声明序 `await init()`（启动）、按逆序 `await dispose()`（关闭），无需手写收集（§6.1 / §6.5）。
   * v2.5（T1）：删除 v2.4 的 `initServices` / `disposeServices`——初始化 + 回收并入统一单元模型。
   */
  services: (ctx: ServiceContext<Db, C>) => S
  workers?: (ctx: WorkerContext<Db, S, C>) => void | Promise<void>
  routers: (ctx: RouterContext<Db, S, C>) => void | Promise<void>
  onReady?: (ctx: ReadyContext<Db, S, C>) => void | Promise<void>

  // ── 可观测性（v2.3 / L1 / L2）───────────────────────────────
  /** 日志：省略 = 框架内置 pino（level 取 `LOG_LEVEL`）；`false` = 真正关闭（逃生口）；见 §5.10 */
  logging?: { level?: string; redact?: string[]; serializers?: Record<string, unknown> } | false
  /**
   * 请求 ID：入站 `header` 存在且非空 → 复用；否则 `generator()`。
   * 默认 `{ header: 'x-request-id', trustInbound: true, generator: randomUUID }`。
   * v2.4（R2）：**响应统一回吐 `reply.header('x-request-id', request.id)`**（进日志 + 进响应 header；不进响应体，§7）。
   */
  requestId?: { header?: string; trustInbound?: boolean; generator?: () => string }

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

/** 统一生命周期单元（v2.5 / T1）：`services` 的每个值、每个中间件单元都可选实现它 */
export interface LifecycleUnit {
  init?(): void | Promise<void>      // 启动：框架按声明序逐个 await（services 先、middleware 后）
  dispose?(): void | Promise<void>   // 关闭：框架按逆序逐个 await（middleware 先、services 后）
}

export type DisposerFn = () => void | Promise<void>

// ── 中间件（v2.7 / V1）：有序数组，框架严格按返回数组的顺序注册
// v2.7（V3）：`MiddlewareName` / `BuiltinMiddlewareName` / `DEFAULT_MIDDLEWARE` 映射**全部删除**——
//   中间件不再按名字索引，改为**有序数组 + 默认预设函数**（`defaultMiddlewares`）。

/** 中间件单元：一个提交给 Fastify 的插件 + 可选生命周期（与 `services` 的值同构） */
export interface MiddlewareUnit extends LifecycleUnit {
  plugin: FastifyPluginAsync
}

// v2.7（V4）：删除 `MiddlewareBuilder` 中间层——工厂直接返回 `MiddlewareUnit`。
// v2.7（V4）：`MiddlewareContext` **合并进 `ServiceContext<Db, C>`**（`version` 并入），
//   `middlewares` 与 `services` 共用同一个 ctx（§6.3）；全篇不再有两套 ctx 类型。

// v2.7（V4）：工厂**直接返回单元**（不是构建函数）；不传参数 == 默认行为
export function createSchemaMiddleware(opts?: SchemaMiddlewareOptions): MiddlewareUnit
export function createResponseMiddleware(opts?: ResponseMiddlewareOptions): MiddlewareUnit
export function createCorsMiddleware(opts?: CorsMiddlewareOptions): MiddlewareUnit
export function createCookieMiddleware(opts?: CookieMiddlewareOptions): MiddlewareUnit
export function createOpenApiMiddleware(opts?: OpenApiMiddlewareOptions): MiddlewareUnit
export function createContextMiddleware(opts?: ContextMiddlewareOptions): MiddlewareUnit
export function createRateLimitMiddleware(opts?: RateLimitMiddlewareOptions): MiddlewareUnit
// v2.2（D4）：globalConfig 的中间件工厂已删除——它是生命周期机制，不是请求中间件；见 §5.8

/** 默认鉴权：校验下游 token（expense / notice / release / observai 用） */
export function createAuthMiddleware(opts?: AuthMiddlewareOptions): MiddlewareUnit
/** account 专用：只装骨架，真实校验由 `check` 注入 */
export function createProviderAuthMiddleware(opts: ProviderAuthMiddlewareOptions): MiddlewareUnit

/**
 * 默认预设（v2.7 / V3）：省略 `middlewares` 时，框架调用它得到**标准有序数组**。
 * 数组顺序 `schema → response → cors → cookie → openapi → context → auth` 是**预设内容**
 *   （不是框架常量，也不是「规范位置」）——用户可 `...defaultMiddlewares(ctx)` 后替换 / 插入 / 删除任意项。
 * `rateLimit` **不在**预设内（唯一一个默认不装的项）；要装就显式放进 `middlewares` 数组。
 */
export function defaultMiddlewares<Db, C extends ConfigShape>(
  ctx: ServiceContext<Db, C>,
): MiddlewareUnit[] {
  return [
    createSchemaMiddleware(),
    createResponseMiddleware(),
    createCorsMiddleware(),
    createCookieMiddleware(),
    createOpenApiMiddleware(),
    createContextMiddleware(),
    createAuthMiddleware(),
  ]
}

/**
 * 生成 openapi：**不是可选功能，是框架的一等入口**。
 *
 * 与 startServer 共用同一份 Server，框架内部自己决定跳过什么：
 *   跑    createFastify / schema 中间件 / database.createClient（惰性，不建连）
 *         / createServices / registerMiddleware / routers / ready
 *   跳过  redis 连接 / globalConfig 加载 / initClients（= `clients` hook）
 *         / initLifecycleUnits（统一 init） / workers / onReady / listen / 信号处理
 *
 * 不做「ENV=xxx 时偷偷切模式」这种隐式魔法——要不要出 spec 由**调用哪个函数**决定。
 */
export function generateOpenApi<Db, S, C extends ConfigShape>(
  server: Server<Db, S, C>,
): Promise<OpenApiDocument>
```

**出 spec 的 cache / redis 语义（写死）**：`ServiceContext` 含 `cache: RedisCache`，而 `generateOpenApi` 跳过 `createRedis`（§6.1 / §3.4）。为让「出 spec 不需要真连 Redis」**结构性成立**，定两条规则：

- **规则 A（惰性包装）**：`redis` / `cache` **一律是惰性包装**——构造时不建连、不 ping，首次真正使用时才建连。因此 `generateOpenApi` **照常注入** `redis` / `cache`（不特殊处理、不置 `undefined`），spec 生成路径上不触发任何连接。
- **规则 B（硬约束）**：`services` / `routers` / `clients` 的**工厂函数**与 `middlewares`（**数组构造**）不得在构造期查库、连 Redis、发网络请求；任何需要真实连接的初始化**一律**放 service 的 `init()` / `workers` / `onReady`。违反此约束会在 `generateOpenApi` **立刻暴露**（而不是静默产出坏 spec）。

> 兜底：若将来出现无法惰性化的例外，`generateOpenApi` 注入的是**抛错代理**——任何真实使用立即失败（不静默、不返回假值）。

**`createFastify` 的内建可观测性（v2.3 / L1 / L2）**：

- **logger 始终注入，不再由 `debug` 开关**：`createFastify` **总是**建 pino logger（`level` 取 `LOG_LEVEL`，`redact` / `serializers` 取 `ServerConfig.logging`）；**`debug` 不再控制日志开关**（§3.1）。要真正关闭用 `logging: false`（逃生口）。
- **默认 `redact`**：`req.headers.authorization`、`req.headers.cookie`、`res.headers["set-cookie"]`、`*.token`、`*.password`、`*.secretKey`、`*.secretValue`。
- **`genReqId`**：入站 `requestId.header`（默认 `x-request-id`）存在且非空 → 复用；否则 `requestId.generator()`（默认 `randomUUID`）→ 写入 `request.id`。`trustInbound: false` 时忽略入站头、一律自生成。
- **契约（v2.4 / R1）**：日志字段统一用**全拼** **`requestId`**（不用缩写，§2 D5）；现状各仓的 `requestId` 键**保持原名**（v2.4 不再改名，§7）。
- **响应回吐（v2.4 / R2）**：每个响应统一 `reply.header('x-request-id', request.id)`——请求 ID **进日志 + 进响应 header**，**不进响应体**（§7）。
- 该能力属 **prepare 阶段**（第 1 步 `createFastify`），**不受入口 / `mode` 影响**（§3.4）；请求 / 错误日志的产出见 §5.10 / §5.2。

### 3.3 三层 API（明确谁用哪层）

| 层 | 内容 | 谁用 | 频率 |
|---|---|---|---|
| **L1** | `defineConfig` + `defineServer({ config, database, errors, services, routers })` + `startServer(server)` | **所有服务**（5/5） | 天天 |
| **L2** | `middlewares: (ctx) => [ ...defaultMiddlewares(ctx), createRateLimitMiddleware({ ... }) ]`（有序数组，按序注册） | 需要改默认行为的服务（account 换签发方鉴权、notice 改 CORS 来源） | 偶尔 |
| **L3** | `configure` / `startServer(server, { listen, runWorkers, shutdown })` | 逃生用 | 极少 |

**模块（`ServerModule`）从公共 API 中彻底删除**——它降级为框架内部实现细节。`MODULE_NAMES` / `PENDING_MODULES` / `ModuleAssembly` / `assemble.ts` 的拓扑校验代码全部移除（约 250 行）。

> **命名与形态说明**：`middlewares` 是一个**返回有序数组的函数**（`(ctx: ServiceContext<Db, C>) => MiddlewareUnit[]`）；数组每项是**一次工厂调用**的产物（`createXxxMiddleware(opts?) => MiddlewareUnit`，与 `services` 同构；单元里的 `plugin` 提交给 Fastify），不是配置对象。
>
> - 为什么不是配置对象（`{ auth: { strategy: 'provider' } }`）：那要求框架预先知道每个中间件接受哪些字段，等于把中间件的参数 schema 固化进框架；每加一个选项都要改两处（中间件 + 框架类型）。
> - 工厂函数把默认值放进**函数签名的默认参数**里：`createAuthMiddleware()` 就是完整可用行为，改行为就传参。加选项不动框架。
> - 为什么叫 `middlewares` 而不是 `plugins`：Fastify 的 plugin 是「任意挂载单元」通用容器，而这里指的是**框架预置的一批横切能力**。叫 `middlewares`（复数，对应有序数组）保留原始概念、语义不外延。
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

两个入口的跳过集合（v2.2：步序已改为 `createServices` 在 `registerMiddleware` 之前——D2）：

| step（v2.2 新序） | `startServer` | `generateOpenApi` |
|---|:---:|:---:|
| `createFastify` / `setupCompilers` | ✅ | ✅ |
| `createFastify` 内置 logger / `genReqId`（v2.3，prepare 阶段，不受 `mode` 影响） | ✅ | ✅ |
| `database.createClient`（构造但**不建连**） | ✅ | ✅ |
| `createRedis` | ✅ | ❌ |
| `initGlobalConfig`（`await`）/ `clients`（= `clients` hook） | ✅ | ❌ |
| `createServices` | ✅ | ✅ |
| `registerMiddleware`（+ `configure`） | ✅ | ✅ |
| `initLifecycleUnits`（统一 init） / `workers` | ✅ | ❌ |
| `routers` | ✅ | ✅ |
| `ready` | ✅ | ✅ |
| `onReady` / `listen` / signal | ✅ | ❌ |

> 这也兑现了 v1 决策 10-3 遗留的 P2 承诺：出 spec 不需要真连 Redis 与 globalConfig。
>
> **v2.3（L1 / L2）**：`createFastify` 的内置 logger 与 `genReqId` 属 **prepare 阶段**（第 1 步 `createFastify`），**不受 `mode` / 入口影响**——上表两列均为 ✅，两个入口（`startServer` / `generateOpenApi`）都照常装上。

---

## 4. 各服务改造后长什么样

### 4.1 `release`（最简单：纯下游 + 无后台）

```ts
// packages/server/source/config/index.ts
export const { config, loadPostgresConfig, databaseUrl, testDatabaseUrl, globalConfig } = defineConfig({
  service: 'release',
  env: {
    ENV: preset.env(['development', 'production', 'test'], 'production'),
    API_PORT: preset.port(8428),
    DATABASE_URL: preset.postgres('postgresql://...?schema=release'),
    TEST_DATABASE_URL: preset.optionalPostgres({ deriveTest: 'DATABASE_URL' }),
    REDIS_URL: preset.optionalUrl(),
    REDIS_KEY_PREFIX: preset.string('release'),
    LOG_LEVEL: preset.logLevel(),   // v2.3（L1）
  },
  globalConfig: { keys: { server: preset.serverConfig(), cors: preset.corsConfig(), account: preset.accountService(), storage: preset.passthrough() } },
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
  services: ({ db, cache }) => createServices(db, cache),   // 服务值可选实现 LifecycleUnit（§6.5）
  routers: ({ app, services }) => {
    app.register(createProductRouter(services))
    app.register(createReleaseRouter(services))
    app.register(createSystemRouter({ services: Object.values(services), systemConfigService }))   // v2.2（D16）：systemConfigService 必填，否则 TS 编译不过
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

**119 行（只算这个文件）→ 约 20 行**，且 `plugins/response.ts`（202 行）、`plugins/openapi.ts`（50 行）、`plugins/cors.ts`（9 行）、`plugins/schema.ts`、`config/config.ts`、`config/load-env.ts` **全部删除**；`config/global-config.ts`（约 150 行）**收敛为 `defineConfig({ globalConfig })` 声明**（只保留服务专属值 schema，文件不删，D8）。

> **`release` 特例（v2.2 / D16）**：
> - `release` 的**公开路由也要 verify 以取 `user`**（`update/router.ts:24,40`、`archive/router.ts:41`）——不能用「含 `NoLoginRequired` 即跳过」的默认 skip。因此 `release` 用 `createAuthMiddleware({ skip })` **显式表达** skip 条件（见 §5.9 默认 skip 集合），**不要依赖默认值**。
> - 原 §4.1 示例是**照抄即错**，本版已修：端口 **8428**（不是 8410）、`globalConfig.keys` 补 `storage`、`env` 补 `TEST_DATABASE_URL`、`createSystemRouter` 的 `systemConfigService` 必填（D16）。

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
  middlewares: (ctx) => [
    ...defaultMiddlewares(ctx),                                  // cors 等用默认行为（cors 默认即读 `globalConfig.cors`）
    createRateLimitMiddleware({ defaultLimit: { max: 300, windowMs: 60_000 } }),   // 预设不含 rateLimit，显式追加
  ],
  services: ({ db, cache }) => createServices(db, cache),   // emailProcessor 实现 LifecycleUnit：init() 启动消费（§6.5）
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
  middlewares: (ctx) => [
    // account 不校验下游 token，它负责签发；线上鉴权逻辑保留在本仓 plugins/auth/
    ...defaultMiddlewares(ctx).slice(0, -1),                      // 默认预设去掉末尾 auth（account 用 provider 骨架）
    createProviderAuthMiddleware({ check: authorize }),
    createRateLimitMiddleware({ defaultLimit: { max: 600, windowMs: 60_000 } }),
  ],
  services: ({ db, cache }) => createServices(db, cache),   // ldapServerService 实现 LifecycleUnit：init() 启、dispose() 停（修 D-A6）
  routers: ({ app, services }) => { /* 20 个 router */ },
})
```

**293 行 → 约 35 行**，`modules: { ...7 个 false }`、`extraPlugins`、`setupCompilers`、`globalConfigReady`、`bootApp` **全部消失**。

---

## 5. 内置中间件清单

v2.7（V1 / V4）：中间件是**有序数组**，不是「按名字索引的映射」。

- `middlewares: (ctx: ServiceContext<Db, C>) => MiddlewareUnit[]`——框架**严格按返回数组的顺序**注册各项，顺序完全由调用方决定；**没有键、没有枚举、没有内置相对顺序魔法**。
- 省略 `middlewares` → 框架调用**默认预设** `defaultMiddlewares(ctx)`（V3），返回标准有序数组 `schema → response → cors → cookie → openapi → context → auth`（`rateLimit` **不在**预设内）。
- 跳过某一项 = 自建数组时不放进它；换实现 = 把 `createXxxMiddleware(...)` 放到数组对应位置；插入 / 追加 = 在数组里增减即可（**无每键 `false` 语义**）。
- 每个中间件都是一次**工厂调用**：`createXxxMiddleware(opts?)` **直接返回 `MiddlewareUnit`**（v2.7 / V4：取消 v2.5 的「工厂 → 构建函数」两层）。

**`MiddlewareUnit`**（与 `services` 的值同构）：

```ts
export interface MiddlewareUnit extends LifecycleUnit {
  plugin: FastifyPluginAsync          // 提交给 Fastify 的插件
  // init?(): void | Promise<void>     // 启动：services 之后，按数组序 await
  // dispose?(): void | Promise<void>  // 关闭：关闭步 3 按数组逆序 await
}
```

- `opts` 只能是**策略与行为**（`verify` / `check` / `origins` / `defaultLimit`）——它们在 `server.ts` 顶层就已知；
- 需要运行时数据的单元（`openapi` 读 `version`、`cors` / `cookie` / `auth` / `rateLimit` 读 `globalConfig` / `cache` / `services`）在**注册期**从框架注入的 `ServiceContext` 读取（框架 `registerMiddleware` 逐个把单元注册进实例，并附上同一份 ctx）；
- **ctx 统一**：该 `ctx` 与 `services` 用的是**同一个** `ServiceContext<Db, C>`（v2.7 / V4；`MiddlewareContext` 已合并撤销，`version` 并入 `ServiceContext`）；`middlewares` 在 compose 阶段构造（`createServices` 之后），构造期 ctx 含 `db` / `cache` / `services` / `globalConfig` / `config` / `log`（V5；§6.3）；
- `init()` / `dispose()` 与 `services` 走**同一条统一生命周期**（注册序见 §6.1、关闭序见 §6.4）；**注册序 = 数组序**；
- `createProviderAuthMiddleware({ check })` 的 `check` 仍在请求期拿到 `ctx`（见 §5.9）——`opts` 与注册期 `ctx` 是两层，互不取代。

> 不用「名字 + 配置对象」的映射表，也不做「按名字索引的数组」：那需要框架预先知道每个中间件接受什么形状的参数，等于把中间件的配置 schema 固定进框架。工厂函数把「默认值就在函数签名里」，加参数不动框架。

**没有「内置规范位置」（v2.7 / V2）**：`MIDDLEWARE_ORDER` 与「内置键按规范位置、自定义键接在后面」的规则**全部删除**——注册顺序**完全等于 `middlewares` 返回的数组顺序**。预设数组里 `schema → … → auth` 的书写顺序只是**预设内容**；自建数组时需自行保证下面这类**相对顺序约束**（它们来自能力依赖，不再是框架常量）：

- `cookie` 早于 `auth`（auth 读 cookie）；
- `auth` 早于 `rateLimit`（限流键依赖 `request.user`）。

> （v2.2：`globalConfig` 已从中间件移除，原「`globalConfig` 早于 `auth`」约束随之消失——配置在 `registerMiddleware` **之前**就已加载，见 §6.1。）

> **v2.3（L3）**：请求 / 错误日志（§5.10）**不是请求中间件**——它没有工厂、不进中间件数组 / 预设，由 `createFastify` 内置（logger / `genReqId`，§3.2）+ `onResponse` / `onError` 钩子实现。故本节中间件清单**不新增 logging 项**。

### 5.1 `schema`（zod compiler）

```ts
createSchemaMiddleware(opts?: { compilers?: { validator?, serializer? } }): MiddlewareUnit
```

| | |
|---|---|
| 默认 | `validatorCompiler` + `serializerCompiler`（`fastify-type-provider-zod`），在第 2 步设置 |
| 传参 | `compilers` 替换编译实现 |
| 跳过 | 自建数组时不放进它（默认预设已含 `createSchemaMiddleware()`） |
| 合并来源 | account/expense/notice/release/observai 五份 `plugins/schema.ts`（v1 D-C7 未插件化） |
| 修正 | 修 `release` 的错误响应 schema 过期（D-R2）：**响应 schema 由框架统一生成**（`responseSchema(z.enum(UserError.types), z.enum(SystemError.types))`），各仓不再手写 |

### 5.2 `response`（信封 + 错误处理 + 404）

```ts
createResponseMiddleware(opts?: {
  messages?: Record<string, string>
  mapStatus?: (error) => number        // 默认不提供 = 禁用
  envelope?: { success?, error? }      // 极少用
}): MiddlewareUnit
```

| | |
|---|---|
| 默认 | ① 成功 `createSuccessResponse` / 错误 `createErrorResponse`；② `setNotFoundHandler` → 404 + `SystemError('NOT_IMPLEMENTED')`，并落 **`warn`** 日志（v2.3 / L4：404 常见，不刷 `error`）；③ `setErrorHandler` 分支序：`UserError.is()` → 400 / `SystemError.is()` → 500 / zod 校验错 → 400 / 响应序列化错 → 500 / `database.classifyError()` → 500 / 未知 → 500 |
| 默认 | **错误日志分级（v2.3 / L4）**：`setErrorHandler` **每条错误都落**结构化日志 `{ requestId, method, url, statusCode, err }`（键名用 `requestId`，§7）；`UserError` / zod 校验错 → **`warn`**；`SystemError` / Prisma（`database.classifyError()`）/ 未知 → **`error`**（**带 stack**） |
| 默认 | **`mapStatus` 不传 = 禁用**：不按 `error.type` 细分状态码（v1 §6 红线，前端依赖「业务错误 = 400」） |
| 传参 | `messages`（业务文案表，落在各服务）、`mapStatus`（需要 429/404 时才传） |
| 跳过 | 自建数组时不放进它（默认预设已含 `createResponseMiddleware()`） |
| 合并来源 | 五份 `plugins/response.ts`（176～202 行）+ `helpers/response` |
| 修正 | 修 `release` D-R1（404 破坏信封）；统一 `data: null`、错误码字面量、message 兜底表（D-C8）；**删 `release` 的 `'用户错误'` 特殊文案，统一 message 常量（v2.3 / L4）**；`requestId` **进日志 + 进响应 header `x-request-id`**（v2.4 / R2；**不进响应体**） |

### 5.3 `cors`

```ts
createCorsMiddleware(opts?: {
  origins?: string[] | '*'          // 不传 → 读 globalConfig.cors；未配置 → 放行任意源
  credentials?: boolean
}): MiddlewareUnit
```

> 默认行为就是**读 `globalConfig.cors`**，因此不提供「声明读取来源」的字符串 selector（如 `originsFrom`）——它等于默认值、属噪声；**只有要改变来源时才传 `origins`**。

| | |
|---|---|
| 默认 | `@fastify/cors`；读 `globalConfig.cors`：① key 不存在或 `enabled=false` → **放行任意源**（`origin: true`，对齐现状四家）；② `enabled=true` → 按 `origins` 白名单。**未配置时启动 warn 一次** |
| 传参 | `origins` / `credentials` |
| 跳过 | 自建数组时不放进它（默认预设已含 `createCorsMiddleware()`） |
| 合并来源 | notice 的配置驱动形态（唯一真消费配置的） |
| 修正 | 修 expense D-E10（忽略配置）、notice D-N6（默认全开）、D-R7（OPTIONS 先于 auth 跳过） |

**v2.2（D5）：默认改为「未配置即放行 + warn」**（取代 v2.1 里「无配置时回退同源、并 warn」的旧默认）。理由（调研 C Q2）：移除 CORS 头会**掉跨源 console**、代价过大；且与 v1 决策「配置未启用＝全放行，收紧留独立变更」**直接矛盾**。

**迁移注意（D5）**：`cors` 从此**开始读配置**（原 D-E10 是「忽略配置」缺陷）→ 各仓迁移前**必须人工核对该环境 `systemConfig.cors` 行**（调研 C 未能在仓内 grep 到 seed/migration，属部署侧信息）；此条已列入 §10 迁移前置条件。**首个迁移版本建议显式写 `createCorsMiddleware()`**（=放行），把**行为变更**与**迁移**解耦。

### 5.4 `cookie`

```ts
createCookieMiddleware(opts?: {
  names?: string[]                  // 不传 → 读 globalConfig.server.cookieNames
  domainFrom?: 'globalConfig.server.domain'
  sameSite?: 'lax' | 'strict' | 'none'   // 默认 'lax'（修 D-A2）
  secure?: boolean                        // 默认 ENV === 'production'
}): MiddlewareUnit
```

| | |
|---|---|
| 默认 | `@fastify/cookie`；cookie 名 / domain 从 globalConfig 取；**显式设 `sameSite` + `secure`**（现状实现都漏了 → D-A2） |
| 传参 | `names` / `domainFrom` / `sameSite` / `secure` |
| 跳过 | 自建数组时不放进它（默认预设已含 `createCookieMiddleware()`） |
| 合并来源 | `account/plugins/cookie.ts` + `observai/plugins/cookie.ts`（仅这两家有；v1 里 account 把它塞进 `extraPlugins`） |
| 顺序 | 必须早于 `auth`（auth 读 cookie）——**由 `middlewares` 数组顺序决定**（默认预设已按 `cookie → … → auth` 书写）；框架不再代为保证，自建数组需自行保证（§5） |

### 5.5 `openapi`

```ts
createOpenApiMiddleware(opts?: {
  docPath?: string                  // 默认 '/reference'
  specVersion?: '3.0.3' | '3.1.0'   // 默认 '3.0.3'
  servers?: { url: string }[]       // 默认 [{ url: '/' }]（构建期不依赖 env/DB）
  transform?: (doc: OpenApiDocument) => OpenApiDocument   // v2.2（D6）：逐级 $ref 修复（observai schemaRegistry）
}): MiddlewareUnit
```

| | |
|---|---|
| 默认 | `@fastify/swagger` + `@scalar/fastify-api-reference`；`/reference` 与 `/reference/openapi.json`；`servers: [{ url: '/' }]`（相对地址，构建期不依赖 env/DB）；`securitySchemes.bearerAuth`；`version` 取 `ServiceContext.version`（= `ServerConfig.version`） |
| 默认 | `onListen` 打印两条 URL（用 `listen` 实际地址，不用 `http://localhost:${port}` 拼） |
| **固化** | **`generateOpenApi(server)` 导出能力**——模板里不再有 `build/openapi-gen.ts` 的 30 行胶水，只剩 4 行 `writeFile`。这是「openapi 不是可选功能」的落地：运行时插件的注册与构建期产物的生成，用的是**同一份注册代码** |
| 传参 | `docPath` / `specVersion` / `servers` / `transform` |
| 跳过 | 自建数组时不放进它（极少用；不放就没有 `/reference`） |
| 合并来源 | account 的 `servers: [{url:'/'}]` 形态 |
| 修正 | 修 D-R3（`SERVER_URL`）、D-R4（version 取 config）、D-E11/D-R11（版本号）、D-E14/D-N9（build 期 localhost） |

**v2.2（D6）**：

- **`createOpenApiMiddleware()` 零参可用**：`version` 不再要求调用方声明，由框架从 `ServerConfig.version` 经统一 `ServiceContext.version` 注入（D3）。
- **但必须支持 `transform`**：observai 的 `schemaRegistry` 需**逐级 `$ref` 修复**，否则生成的 doc 指向不存在的 `schema0`。
- **`servers` 默认 `[{ url: '/' }]`**：构建期不依赖 env / DB。
- **console 消费方式（调研 C Q3）**：**同仓 console** 读**构建期落盘的** `packages/console/build/openapi.json`（非活服务）；**跨服务 client** 读**活服务 URL**。
- 保留 v2.1 的 D-R3 / D-R4 修正（`SERVER_URL` 移除、`version` 取 `pkg.version`）。

### 5.6 `context`（请求级上下文）

```ts
createContextMiddleware(opts?: { decorateAs?: string }): MiddlewareUnit   // 默认 'ctx'
```

| | |
|---|---|
| 默认 | `decorateRequest('ctx', () => createContext(request))`；`app.log` 降级兜底 |
| 跳过 | 自建数组时不放进它（默认预设已含 `createContextMiddleware()`） |
| 复用 | 直接消费已有 `context/createContext`（`packages/server/source/context/index.ts`） |

### 5.7 `rateLimit`

```ts
createRateLimitMiddleware(opts?: {
  store?: 'redis' | 'memory'         // 默认 'redis'（未配 Redis 时自动降级 memory + warn）
  defaultLimit?: { max: number, windowMs: number }
}): MiddlewareUnit
```

| | |
|---|---|
| 默认 | 路由级限流 + **Redis store**（多副本才全局生效）；`TOO_MANY_REQUESTS` 仍映射 **400**（v1 §6 红线，`account/plugins/rate-limit/plugin.ts:95-102`） |
| 传参 | `store` / `defaultLimit`；按路由 `config.rateLimit` 覆盖 |
| 跳过 | 自建数组时不放进它（预设不含它，默认本就不装） |
| **装配默认** | **不装**（**不在默认预设 `defaultMiddlewares(ctx)` 内**）—— 现状 4 家里只有 account 有，默认开启会引入行为变更；要装就显式放进 `middlewares` 数组 |
| 合并来源 | account（去重：common 已自带 `RedisRateLimitStore`，修 D-A1） |

> 注意区分两个「默认」：**工厂的 `opts` 默认值**（不传参数就是 `store: 'redis'`）与**装配层面的默认**（不在 `middlewares` 数组里就不装）。前者是函数签名，后者是服务声明。

### 5.8 `globalConfig`（全局配置：**生命周期机制，不是中间件**）

> **v2.2（D4）**：`globalConfig` **不是请求中间件**——它是**生命周期步骤**（内部步 5 `initGlobalConfig` + 关闭步 2 `unsubscribeConfig`）。把 `globalConfig` 当中间件是**层次混淆**：`getConfig(key)` 在五家 `config/global-config.ts` 里**都不存在**（调研 F），它属于另一层。因此**该中间件工厂已删除**，`globalConfig` 不出现在任何中间件清单里（v2.7 / V3：中间件已改**有序数组 + 默认预设**，不存在「键类型 / 名字」概念，自然也无 `globalConfig` 项）。配置经 `defineConfig({ globalConfig })` 声明 + 框架生成的 typed accessor 消费（D4）。
>
> **v2.5（T1/T2）**：`globalConfig` 同样**不是 `LifecycleUnit` 单元**——它由框架在 compose 内部步 5 加载，**早于** `services` / `middlewares` 的构造，因此 `middlewares(ctx)` 可直接在 `ctx.globalConfig` 读到已加载的配置（§5 头部）。

```ts
// defineConfig 里的声明形态（不是中间件参数）
globalConfig: {
  keys: {
    server: preset.serverConfig(),     // 通用预设（D7）
    cors:   preset.corsConfig(),       // 通用预设（D7）
    account: preset.accountService(),  // v2.4（R3）：形状归一为 { enabled, serviceUrl, accessKey, secretKey }
    // ...
  },
  refreshIntervalMs: 60_000,
  startupRetries: 3,
  redisInvalidation: true,
  accessors: { /* 可选：生成的 typed accessor 命名 */ },
}
```

**刷新语义（统一五家，D8）**：

| 场景 | 行为 |
|---|---|
| 启动加载 | `systemConfig.findMany()` + **retry（默认 3，500ms 间隔）** → 失败**抛出**（对齐 account；修 expense / observai 启动静默，调研 F 额外发现 2） |
| 后台定时刷新 | 默认 60s；失败**打日志 + 保留旧值**（不静默、不中断） |
| 显式刷新 | `refreshGlobalConfig()` **失败必须抛**（供 account `refreshGlobalConfigAndVerifyAdmin` / `/system/setup` 用）；成功后刷新本进程并广播 |
| 跨副本失效 | Redis Pub/Sub（`${prefix}:global-config:invalidate`）；未配 Redis 时降级为纯定时刷新 + warn |
| `subscribe(cb, opts?)` | `opts.immediate` 默认**仅变更**（现状语义）；`immediate: true` 时注册即回调一次 |
| `channelPrefix` | 由 `config.service` **派生**（修 `account/config/global-config.ts:144` 写死 `'account'`，D15-6） |
| typed accessor | 由框架从 `keys` 声明生成（`getServerUrl()` / `getCookieNames()` / `getCorsOrigins()` / `isCorsEnabled()` / `getConfig(key)` …）；各仓只保留服务专属**值 schema** |

**`global-config.ts` 文件不删、收敛为声明（D8）**：v2.1 写的「`global-config.ts` 全部删除」是错的——调研 F 显示有 **6 个服务专属 getter 被业务直接消费**。改为：`global-config.ts` **收敛为 `defineConfig({ globalConfig: { keys, accessors } })` 声明 + 框架生成的类型安全 accessor**，各仓只保留「服务专属的**值 schema**」。§4.1 / §4.2 / §4.3 与 §10 的对应表述已同步改为「收敛为声明」。

> `globalConfig` 的值 **schema 校验后使用**：非法配置在启动期就 warn 到具体 key + 原因，而不是等到业务代码里 `undefined.slice()`。
> **消除的重复**：五份 `config/global-config.ts`（294～415 行/仓）→ 一份声明 + 框架实现。

### 5.9 `auth`（两个工厂，不是三个策略）

**默认（默认预设里的 `auth` 就是它）**：`createAuthMiddleware()` — 校验下游 token，4/5 服务用。

```ts
createAuthMiddleware(opts?: {
  /** 默认：框架内置 account HTTP 客户端（见下方「account SDK 去掉」）；传入即整体替换 */
  verify?: (input: VerifyInput & { ctx: ServiceContext<Db, C> }) => Promise<VerifyResult>
  cookieNames?: string[]                                  // 默认读 globalConfig.server.cookieNames
  registerPermissions?: boolean                           // 默认 true（onReady 推送 operationId）
  skip?: (request: FastifyRequest, ctx: ServiceContext<Db, C>) => boolean   // v2.2（D9）：加 ctx，可读 runtime 上下文
  /** v2.4（R3）：覆盖框架默认错误映射（**默认无** = 用框架一套）；仅自家错误码需特殊归类时传 */
  mapError?: (error: unknown) => UserError | SystemError
}): MiddlewareUnit
```

| | |
|---|---|
| 默认 | ① cookie `onRequest` 解析；② `preValidation` 钩子：跳过 `OPTIONS` → 跳过**未匹配路由**（`!request.routeOptions.url`）→ 跳过 `accessControls: ['NoLoginRequired']` → 跳过 `docPath` → **account 未配置 `serviceUrl` 时放行**（对齐 release 引导页需求，调研 H B2）→ 校验 account 已配置（否则 `SYSTEM_NOT_INITIALIZED` 400）→ `verify({service, operation, resource, accessControls, requestContext})`；③ 完整错误码映射（`INVALID_TOKEN` / `AUTH_FAILED` / `SECURITY_CODE_REQUIRED` / `PROHIBITED_BY_PERMISSION` → `UserError`，其余 → `SystemError`）；④ `decorateRequest('user' / 'token')`；⑤ `onReady` 自动 `extractPermissionOperations(app.swagger())` + `registerPermissionOperation({ service, version, operations })` |
| 传参 | `verify`（换掉内置 account 客户端）、`cookieNames`、`registerPermissions`、`skip` |
| 跳过 | 自建数组时不放进它（不需要鉴权的内部服务） |

**默认 `skip` 集合（统一，v2.2 / D9）**：`OPTIONS` → **未匹配路由（`!request.routeOptions.url`）** → `NoLoginRequired` → `docPath` → **account 未配置 `serviceUrl` 时放行**。

**修现状 bug（调研 E / H）**：

- **expense 缺未匹配路由跳过**（`expense/plugins/auth.ts:224-232`）：会把 404 变 500（D15-3）；
- **release 的 skip 语义**（`NoLoginRequired && !serviceUrl`）由 `skip` **显式表达**，不依赖默认值（调研 H B2 / D16）。

**account SDK 去掉（服务端）——框架内置 auth HTTP 客户端（v2.4 / R3）**：

> **证据（已实测）**：`expense` / `notice` / `release` 的 `packages/server/source/clients/account`（**17,205 / 19,241 / 19,233 行**，三家同形、各 16 个文件）**仅**被以下位置引用，**无业务代码使用**：
> - `plugins/auth.ts`（`gatewayVerify` + `registerPermissionOperation`）
> - `clients/index.ts`（account interceptor / `baseUrl` / 凭证装配）
> - `test/app.ts`、`plugins/auth.test.ts`
> - `build/openapi-gen.ts`（仅 generator 的 `output: 'source/clients/account'` 输出路径，非使用）
>
> → **删除安全**。

- **默认实现内置**：`createAuthMiddleware()` 不再依赖各仓生成的 SDK，而是**框架内置 account HTTP 客户端**——直接发 `POST /gateway/verify` + `POST /permission/operation/register` 并做**信封解析**（`{ status, message, data }`）。各仓因此**删除服务端生成的 account SDK**（`packages/server/source/clients/account`）。
- **配置形状归一**：现状 **4 种**形状（expense / notice 嵌套 `public.serviceUrl` + `private.secretKey/secretValue`；release 扁平 `serviceUrl` + `accessKey` + `secretKey`；observai 走 env）→ 统一为 **`globalConfig.account = { enabled, serviceUrl, accessKey, secretKey }`**，由 **`preset.accountService()`** 提供；各仓迁移到该形状（**取代** §3.1 里「account 形状不预设」的旧结论——归一后可预设）。
- **错误映射统一**：框架一套——`INVALID_TOKEN` / `AUTH_FAILED` / `SECURITY_CODE_REQUIRED` / `PROHIBITED_BY_PERMISSION` / `USER_SUSPENDED` → `UserError`；其余（含不可达 / 非 JSON / 无 error body）→ `SystemError`。各仓可用 `mapError` 覆盖（**默认无**）。
- **provider 侧注入**：`account` 用 `createProviderAuthMiddleware({ check })`，`check` 经 **`ServiceContext.services`** 拿 8 个 service + cache（v2.2 的 D2/D3 已解）。

**边界**：

- **console 侧生成的 account SDK 不动**（`packages/*/console/source/clients/account/**`，前端 API 客户端）；
- `observai` 服务端本就是**手写**客户端（`packages/core/source/clients/account/index.ts`）→ **收敛为框架内置实现**；
- `account` 仓自身**没有**该 SDK（它是提供方），不受影响。

**requestId 跨服务透传（v2.3 / L5）**：auth 内置的 account 客户端（以及各仓 `clients` 钩子里的出站客户端 interceptor）**必须带上当前 `requestId` 作为 `x-request-id`** → 与 §3.2 的 `requestId.trustInbound` 配对，实现跨服务串联。这是**新增行为**，属 §10 M2 / M3 范围。

**account 专用**：`createProviderAuthMiddleware({ check })` — 它不校验下游，负责签发。带 `check` 就必填，因为没有默认实现可给。

```ts
createProviderAuthMiddleware(opts: {
  /** input 自带 runtime ctx（db / cache / globalConfig），account 原鉴权逻辑整体搬进来 */
  check: (input: { ctx: ServiceContext<Db, C>; request: FastifyRequest }) => Promise<AuthResult>
  cookieNames?: string[]
  skip?: (request: FastifyRequest, ctx: ServiceContext<Db, C>) => boolean   // v2.2（D9）
}): MiddlewareUnit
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

### 5.10 `logging`（请求 / 错误日志，**不是请求中间件**）

> **v2.3（L3）**：本小节**没有工厂函数**，也**不进中间件数组 / 默认预设**——它属 `createFastify` 内置能力（logger + `genReqId`，§3.2）外加两个 Fastify 钩子，是 **core** 而不是请求中间件（故 §5 的中间件清单**不新增**此项）。

| | |
|---|---|
| 请求日志 | **依赖 Fastify 内建**：保持 `disableRequestLogging: false`（默认）→ 自动输出 `incoming request`（含 `requestId` / `method` / `url`）与 `request completed`（含 `requestId` / `statusCode` / `responseTime`） |
| 分级 | `onResponse`：`statusCode >= 500` → **`error`**；`>= 400` → **`warn`**（内建按 level 只输出一条，分级由框架补） |
| 失败 | `onError`：`log.error({ requestId, method, url, err }, 'request failed')` |
| 开关 | **始终开启**（§3.1：不再由 `debug` 关闭）；级别取 `LOG_LEVEL`；真正关闭用 `ServerConfig.logging: false` |
| 不做 | **不**自定义 access log 格式去替换内建（避免重复输出）；要自定义走 `ServerConfig.logging.serializers`（§3.2） |

---

## 6. 生命周期（内部固定，对外只暴露 hook 序）

### 6.1 内部 15 步（保留 v1 骨架，**由 `startServer` 执行，使用者不需要知道**）

```text
prepare:  createFastify → setupCompilers → database.createClient → createRedis
compose:  initGlobalConfig（await）→ clients → createServices → registerMiddleware(+configure)
          → initLifecycleUnits（统一 init：services 先 → middleware 后）→ workers → routers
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
| 6 | **`createServices` 提到 `registerMiddleware` 之前**（v2.2 / D2） | ① account 的 auth 中间件需要 **8 个 service + cache**（调研 E §4）；② 用户要求「中间件也可能访问 db/redis」。`services` 先建、中间件后注册后，中间件即可通过 `ctx.services` 访问（`ctx` 定义见 §6.3） |
| 7 | compose 第 9 步由 `initServices` 改为 **`initLifecycleUnits`**（v2.5 / T1/T3）：按声明序 `await` 各 service 的 `init()`，再按注册序 `await` 各中间件单元的 `init()` | 初始化 + 回收收敛为**同一个** `LifecycleUnit`；删除 `initServices` / `disposeServices`（§6.5）；`init` 序为 **services 先、middleware 后**（auth 等中间件依赖 services，§3.2 D2） |

> **v2.7（V1–V5）**：第 8 步 `registerMiddleware` 先把 `middlewares(ctx)` **构造为有序数组**（`ctx` = 与 `services` 同一个 `ServiceContext`），再**严格按数组序**注册每个单元的 `plugin`（无键、无 `MIDDLEWARE_ORDER`、无「内置 / 自定义」之分）；第 9 步 `initLifecycleUnits` 按**注册序（= 数组序）** `await unit.init()`，关闭时第 3 步按**数组逆序** `await unit.dispose()`（§5 / §6.4）。

### 6.2 使用者可见的 hook 序

| 序 | hook | `ctx` 可见字段 | 必填 |
|---|---|---|---|
| 1 | `configure(app)` | `app` | 否 |
| 2 | `clients(ctx)` | `app, log, config, db, redis, cache, globalConfig` | 否（`generateOpenApi` 时跳过） |
| 3 | `services(ctx)` | `app, log, config, db, redis, cache, globalConfig` | **是** |
| 4 | `workers(ctx)` | + `services, globalConfig, disposer` | 否（`runWorkers: false` 时跳过） |
| 5 | `routers(ctx)` | 同上 | **是** |
| 6 | `onReady(ctx)` | 同上 | 否（`listen: false` 时跳过） |

> **v2.5（T1）**：原第 4 行 `initServices(ctx)` **已删除**（v2.4 及以前为 `initServices`）——服务的初始化改由 `services` 返回值的 `init()` 承担，无需独立 hook。`init()` / `dispose()` **不是**「使用者可见 hook」，而是**框架在 compose 后统一 await 的单元方法**（§6.1 / §6.5），故不出现在本表。

`configure` 虽然排第 1，但它的执行时机是 **`registerMiddleware` 之后**：内置中间件先装好，`configure` 里的自定义注册才能安全地复用它们装饰出来的东西。

`clients` 同理：它列在 `configure` 之后、`services` 之前，但实际执行在内部第 6 步（`initClients`）——`initGlobalConfig`（已 `await`）之后、`createServices` / `registerMiddleware` / `configure` 之前。因此 `clients(ctx)` 能拿到 `globalConfig`，但拿不到 `services`。

> **v2.2（D2）步序变化**：内部序由 `initGlobalConfig → clients → registerMiddleware → createServices` 改为 **`initGlobalConfig → clients → createServices → registerMiddleware`**。因此 `services(ctx)` 钩子在 `registerMiddleware` **之前**执行，中间件（在 `ctx` 里）能拿到 `services`；`configure` 仍在 `registerMiddleware` 之后。原「对齐现状 `initGlobalConfig → initClients → registerMiddleware → createServices`」不再成立——框架为满足「中间件需要 services」**有意**把 `createServices` 前置。
>
> **v2.7（V1 / V4）**：`middlewares` **不是**使用者可见的 hook——它是 `ServerConfig.middlewares(ctx)`，在 compose 阶段（`createServices` 之后）构造为**有序数组**；其 `ctx` 与 `services(ctx)` 用的是**同一个** `ServiceContext<Db, C>`（v2.7 合并撤销 `MiddlewareContext`，§6.3）。本表因此不列 `middlewares`。

`signal` 不再是独立开关：只有 `listen: true` 时才装信号处理（不 listen 的进程本来也不需要优雅退出信号）。

**服务的初始化 / 回收不再需要独立 hook（v2.5 / T1）**：`services` 每个值实现 `LifecycleUnit` 的 `init()` / `dispose()` 即可；框架按声明序 `await init()`（compose 第 9 步 `initLifecycleUnits`）、按逆序 `await dispose()`（关闭步 3）。原「`initServices` 返回 disposer → `disposer.addDisposer` → 关闭步 1」的机制**已删除**：持有常驻资源（timer / consumer / client）直接放进 service 的 `dispose()`（修 D-A6 LDAP 泄漏不再依赖人记得）。

> **关闭机制统一为一个模型（v2.5 / T1）**：`services` 的值与中间件单元都实现 `LifecycleUnit`——**同一个 `dispose()` 兼担「停止生产 + 释放资源」**（单元内部自行编排 teardown）；关闭步 3 按**逆序**（middleware → services）逐个 `await dispose()`。原「第 3 步 `services.dispose()`：释放资源」与「`initServices` 返回的 disposer：停生产」两套机制中后者**已删除**；`workers` 经 `ctx.disposer` 注册的生产者仍走关闭步 1（§6.4）。
>
> **旧的独立关闭钩子已删除**：其场景已被 `LifecycleUnit.dispose()` / 关闭序 6 步覆盖，无独立用例。要整体覆盖关闭流程用 `startServer(server, { shutdown })`（L3 逃生）。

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
// v2.7（V4）：`services` 与 `middlewares` 共用**同一个** ServiceContext——原 `MiddlewareContext` 合并撤销
//   （`version` 等中间件需要的字段并入本类型），全篇不再有两套 ctx 类型。
//   阶段语义：构造 `services` 自身时 `services` 字段尚未就绪（占位）；构造 `middlewares` 时（createServices 之后）
//   为**已建 services**（V5）——「中间件能拿到 services」由此实现（v2.2 的 D2/D3 时序问题）。
export type ServiceContext<Db, C extends ConfigShape> = BaseContext<Db, C> & {
  globalConfig: GlobalConfigApi
  version: string                    // v2.2（D3）：供 openapi 用，取 ServerConfig.version（v2.7：并入统一 ctx）
  services: unknown                  // 阶段相关：services 构造期未就绪；middlewares 构造期=已建 services
}
// v2.2（D10）：ServiceContext 含 globalConfig；但 services/routers/clients 工厂
//   不得在构造期查库 / 连 Redis（规则 B 不动），「可以」读 globalConfig。
// v2.5（T1）：InitServicesContext 因 initServices 删除而更名为 ServicesContext（ctx 含已建 services）
// v2.7（V4）：ServicesContext 仍是 workers/routers/onReady 的**强类型 services 视图**（`services: S`）。
export type ServicesContext<Db, S, C> = BaseContext<Db, C> & { services: S; globalConfig: GlobalConfigApi }
export type WorkerContext<Db, S, C> = ServicesContext<Db, S, C>
export type RouterContext<Db, S, C> = ServicesContext<Db, S, C>
export type ReadyContext<Db, S, C> = ServicesContext<Db, S, C>
export type ShutdownContext = BaseContext<unknown, ConfigShape> & { services: unknown; globalConfig: GlobalConfigApi }
```

**关键点**：`ctx.log` 从第 1 步起就可用（`createFastify` 后即为 `app.log`），**不需要** `bootApp` 捕获（P-4 根因）。

> **v2.2（D2/D10）**：`services` 在 `registerMiddleware` **之前**创建（新序：`initGlobalConfig → clients → createServices → registerMiddleware`），故中间件可通过 `ctx.services` 访问（§3.2）；`ServiceContext` 同时拿到 `globalConfig`（D10）。构造期限制不变：`services` / `routers` / `clients` 工厂不得查库 / 连 Redis（规则 B）。
>
> **v2.7（V4）**：`MiddlewareContext` **合并进 `ServiceContext`**——`services` 与 `middlewares` 共用同一类型（不再有两套 ctx）。构造 `services` 时 `ctx.services` 未就绪（占位，服务工厂不得依赖它）；构造 `middlewares` 时（`createServices` 之后）`ctx.services` = 已建 services。`ServicesContext<Db, S, C>` 仍是 workers / routers / onReady 的强类型 services 视图。

### 6.4 关闭序（7 步 → 6 步）

| # | 步 | 内容 |
|---|---|---|
| 1 | `stopProducers` | `disposer.dispose()`——`workers` 经 `ctx.disposer` 注册的常驻生产者停止（cron / queue consumer / 常驻定时器） |
| 2 | `unsubscribeConfig` | `globalConfig.subscribe` 的回调全部退订 + 失效通道退订 + 停刷新定时器 |
| 3 | `disposeLifecycleUnits` | **统一逆序 dispose 生命周期单元**：中间件单元（**按 `middlewares` 返回数组的逆序** → `unit.dispose()`）→ `services`（声明序逆序 → `service.dispose()`）；每步 `Promise.allSettled`，失败记日志、不阻断后续（**吸收原「第 3 步 `disposeServices`」，并覆盖全部中间件单元**；v2.7 / V1–V5） |
| 4 | `disposeClients` | 调 `clients` 钩子返回的 disposer（若有）+ 框架已知的 interceptor 复位点（各仓 `clients` 实现里的 `resetExternalClients`） |
| 5 | `disposeRedis` | `redis.dispose()` / `cache.dispose()` —— **晚于一切消费者**（修 D-E6） |
| 6 | `disposeDb` | `db.$disconnect()` |

单步抛错记录后继续，最后聚合上报（v1 已定）。

### 6.5 `services` / 中间件的统一生命周期（`LifecycleUnit`）

现状：service 工厂返回的对象里有 `emailProcessor`、`ldapServerService` 这类**持有运行时资源**的东西，但工厂返回类型只是普通对象，框架没法知道谁需要初始化 / 关闭。于是每个仓都在启动逻辑里手写一遍初始化、又在关闭逻辑里（`disposer` / 自行编排的关闭钩子）**手工重复收集**一遍。

v2.5（T1）把「初始化 + 回收」收敛为**同一个**约定优于配置的规则：

```ts
/** 统一生命周期单元（§3.2）：可选实现 init() / dispose() */
export interface LifecycleUnit {
  init?(): void | Promise<void>
  dispose?(): void | Promise<void>
}
```

- `services(ctx)` 返回对象，值**可选**实现 `LifecycleUnit`；框架遍历**自身可枚举属性**，检查 `typeof value.init / value.dispose === 'function'`；
- **启动**：按 `services` 声明序对每个值 `await value.init?.()`（compose 第 9 步 `initLifecycleUnits`，§6.1）；
- **关闭**：按**声明逆序** `await value.dispose?.()`（关闭步 3，`Promise.allSettled` 收集，失败记日志、不阻断 redis / db 关闭）；
- **中间件单元用同一接口**（§5 / §6.4）：`MiddlewareUnit`（来自 `middlewares(ctx)` 的**有序数组**）的 `init()` / `dispose()` 与 service 一视同仁——按**数组序**在 services 之后 `init()`、在关闭步 3 按**数组逆序**（middleware 后建先关）`dispose()`。

```ts
// 各仓只需保证服务对象自带 init() / dispose()，无需在 app 层写任何启动 / 清理代码
export function createEmailProcessor(deps): EmailProcessor & LifecycleUnit { /* init() 启、dispose() 停 */ }
```

**边界**：不递归进嵌套对象（`services.a.b.dispose()` 不认），不识别 `Symbol.dispose`（保持单一约定）；数组里元素带 `dispose()` 也不认。理由：递归匹配会让「谁被关了」变得不可预测，而 services 是一层扁平对象，这个约束成本极低。

**已删除（v2.5 / T1）**：`initServices`（初始化 hook）与 `disposeServices`（关闭自动扫描开关）**均删除**——初始化 + 回收并入 `LifecycleUnit`。原「第 1 步 stop-producers / 第 3 步 dispose-resources」的两套机制收敛为**关闭步 3 的统一逆序 dispose**（单元内部自行编排「先停生产、再释放资源」）。

---

## 7. 不可动契约（沿用 v1 §6；**v2.4 / R2 起「请求 ID」行按裁定更新**，其余逐条不变）

| 契约 | 内容 |
|---|---|
| 响应信封 | `{ status, message, data }`；错误时 `data: null`；`status` 放**错误码字符串** |
| 状态码映射 | `UserError → 400`、`SystemError → 500`、zod → 400、serde → 500、Prisma → 500、未知 → 500、未匹配路由 → 404。**禁止按 `error.type` 细分** |
| 文档路径 | `/reference`、`/reference/openapi.json` |
| 错误码字面量 | `INVALID_TOKEN` / `SECURITY_CODE_REQUIRED` / `NOT_IMPLEMENTED` 等不得重命名 |
| 服务名 | `account` / `expense` / `notice` / `release` / `observai`（权限注册键） |
| 请求 ID | **进日志 + 进响应 header `x-request-id`**；**不进响应体** |
| 请求日志字段 | **日志中必须存在 `requestId` 字段**（键名统一为**全拼** `requestId`，§2 D5）；与上一行并存——请求 ID **进响应 header、不进响应体**（v2.4 / R2） |
| 错误判定 | `UserError.is()`（`Symbol.for`），**不用 `instanceof`** |
| Prisma | **生成的 client 不得从 common 引用**；各仓经 `database` 模块参数注入 |
| 权限点 | permission code 留在各服务，common 只提供机制 |
| 返回值 | `startServer()` 返回**原生 `FastifyInstance`**；不包 `fastify-plugin`、不返回包装对象 |
| fastify 类型增强 | v2.2（D14）：`request.user` / `request.token` / `request.id`、`routeOptions.config.accessControls` 的 `declare module 'fastify'` 由 **common 统一提供**（`app/types/fastify.d.ts`），各仓删除自建声明；`User` 类型由框架导出（调研 H B4） |

---

## 8. v1 → v2 差异对照

| v1 | v2 | 说明 |
|---|---|---|
| `modules: { x: false \| module }` | `middlewares: (ctx) => MiddlewareUnit[]`（有序数组，按数组序注册） | 装配器 → 工厂函数产物；`ServerModule` 的 4 个贡献面从公共 API 移除；不再有「名字 → 配置对象」/「名字 → 单元」的映射；v2.5（T2）：单元与 `services` 同构；**v2.7（V1/V3/V4）：`createXxxMiddleware(opts?)` 直接返回 `MiddlewareUnit`，省略则用默认预设 `defaultMiddlewares(ctx)`；顺序 = 数组序，无内置顺序常量、无 `MiddlewareName`** |
| `MODULE_NAMES` + `PENDING_MODULES` + `assemble.ts` 拓扑校验（约 250 行） | **删除** | 「未实现模块必须写 false」的错误机制整体不存在了 |
| `serviceName` | 从 `config.service` 取 | 一处声明 |
| `config: ConfigModule` 手写 | `defineConfig({ env, globalConfig })` 生成 | 5 份 `config/*` 收敛为声明 |
| `RuntimeConfig = { debug, port }` | `ResolvedConfig<C>`（强类型、含 `service`、`debug` 派生） | — |
| 15 步对使用者是文档的一部分 | 15 步是**内部实现**，文档只给 7 个 hook | — |
| hook 签名 4 种 | 统一 `(ctx)` | — |
| `initGlobalConfig` 同步槽位 | `await` | 修 `globalConfigReady` 补丁 |
| `extraPlugins`（顶层） | **删除** | 内置中间件恒先于业务插件；特殊场景单独设计（§11-3） |
| 服务无生命周期约定 | `services` 返回值可选实现 `LifecycleUnit`（`init()` + `dispose()`），框架统一按序调用 | 初始化 + 回收同一模型；不需要在应用层手写收集逻辑（见 §6.5） |
| `signal` | 删除 | 由 `listen` 派生（不 listen 就不装信号） |
| `setupCompilers` | 删除 | `schema` 内置；要换就自建 `middlewares` 数组，用 `createSchemaMiddleware({ compilers })` 替换默认项（v2.7） |
| `createRedis` | 删除 | `redis` 内置；要换就在 `defineConfig` 里给 redis 实现 |
| `afterInit` / `afterReady` / `initServices` / `backgroundWorkers` 四件 | `workers` / `onReady`（+ `LifecycleUnit` 的 `init()` / `dispose()`） | 语义合并；服务的初始化 + 回收改由 `LifecycleUnit` 承担（v2.5 删 `initServices`） |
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
    start-server.ts          # startServer：15 步编排（序：… → createServices → registerMiddleware → initLifecycleUnits …）+ 关闭序（统一逆序 dispose）
    openapi-gen.ts           # generateOpenApi：共享注册代码，跳过运行期步骤
    define-config.ts         # env / postgres / globalConfig 声明式解析
    preset.ts                # 轻量 schema 构造器
    context.ts               # 统一 ctx 类型
    logging.ts               # v2.3（L1/L3）：createFastify 内置 logger（level 取 LOG_LEVEL、redact）+ genReqId + onResponse/onError 分级
    types.ts
    types/fastify.d.ts       # v2.2（D14）：declare module 'fastify'（request.user/token/id、accessControls）；各仓删自建声明
    steps.ts                 # 内部步骤名（不导出）
    shutdown.ts
    signal.ts
    database.ts              # createPrismaDatabaseModule（adapter 简化为函数）
    middleware/               # 内置中间件：每个文件导出一个 createXxxMiddleware 工厂
      index.ts                # 汇总导出 + 默认预设 defaultMiddlewares(ctx)（返回标准有序数组）；无名字映射、无顺序常量（v2.7 / V3）
      types.ts                # MiddlewareUnit / 各 Options 类型（无 MiddlewareBuilder / MiddlewareContext / 名字类型；v2.7 / V3/V4）
      schema.ts               # createSchemaMiddleware
      response.ts             # createResponseMiddleware
      cors.ts                 # createCorsMiddleware
      cookie.ts               # createCookieMiddleware
      openapi.ts              # createOpenApiMiddleware
      context.ts              # createContextMiddleware
      rate-limit.ts           # createRateLimitMiddleware
      # v2.2（D4）：global-config 不再是中间件 → 见下方 app/global-config/
      auth/
        index.ts              # createAuthMiddleware（默认：下游校验）/ createProviderAuthMiddleware
        gateway.ts            # 下游 verify 实现（4/5 服务用这个）
        account-client.ts     # v2.4（R3）：框架内置 account HTTP 客户端（POST /gateway/verify + /permission/operation/register + 信封解析）；取代各仓生成的 SDK
        provider.ts           # account 骨架（需传 check）
    global-config/            # v2.2（D4/D8）：全局配置生命周期机制（非中间件）
      index.ts                # initGlobalConfig / refreshGlobalConfig / subscribe
      accessors.ts            # 由 keys 声明生成的 typed accessor
      invalidation.ts         # Redis Pub/Sub
    lifecycle.ts              # 统一生命周期单元调度：compose 统一 init（services → middleware）/ 关闭逆序 dispose（§6.1 / §6.4 / §6.5）
    *.test.ts
  context/  schema/  redis-cache/  redis-queue/  rate-limiter/   # 既有能力不动
```

> **v2.4（R3 / R6）**：**各仓删除** `packages/server/source/clients/account/**`（expense **17,205** 行 / notice **19,241** 行 / release **19,233** 行；无业务代码引用，证据见 §5.9），改由框架侧内置 `app/middleware/auth/account-client.ts` 承担；各仓 `clients/index.ts` **去掉 account interceptor**（`baseUrl` / 凭证装配 / `resetExternalClients` 里的 account 复位点）。**`account` 仓无该目录**（提供方）；**`observai` 手写客户端收敛**；**console 侧** `packages/*/console/source/clients/account/**` **保留不动**。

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

**每阶段前置条件（v2.2 / D5）**：迁移前**人工核对目标环境 `systemConfig.cors` 行**（`cors` 从此开始读配置，属部署侧信息，调研 C 未能在仓内 grep 到 seed/migration）。

**迁移注意（v2.3 / L1）**：`createFastify` 从此**始终**注入 logger（不再由 `debug` 关闭）→ **生产环境会开始输出请求 / 错误日志**（此前 `logger: false`，日志为 0）。迁移前需确认各环境**日志采集 / 轮转**并就位，并注入新增 env `LOG_LEVEL`（默认 `info`）。如需临时静默，用 `ServerConfig.logging: false`（逃生口），**不要**去改 `debug`。

**迁移注意（v2.4 / R3）**：各仓服务端生成的 account SDK 删除后，account 调用改由**框架内置 HTTP 客户端**（默认实现）承担——**对 account 的 verify / register 请求体与响应解析逐字不变**，仅传输实现变化；account 配置形状**归一**为 `globalConfig.account = { enabled, serviceUrl, accessKey, secretKey }`（`preset.accountService()`），需各仓迁移 `global-config` 数据形状。**console 侧 SDK 不动**（前端 API 客户端）。**删除后必须 `tsc` + 测试全绿。**

**迁移注意（v2.7 / V1–V5）**：`middleware`（按名字索引的映射）**改为 `middlewares`（有序数组）**——调用点由 `middleware: { auth: ..., rateLimit: ... }` 改为 `middlewares: (ctx) => [ ...defaultMiddlewares(ctx), createRateLimitMiddleware({ ... }) ]`；**顺序即注册顺序**，需自行保证 `cookie` 早于 `auth`、`auth` 早于 `rateLimit`。`false` 语义**删除**（不装某项 = 不放进数组）；`MiddlewareName` / `BuiltinMiddlewareName` / `MIDDLEWARE_ORDER` / `DEFAULT_MIDDLEWARE` / `MiddlewareBuilder` **全部删除**，默认行为由 `defaultMiddlewares(ctx)` 承担。`MiddlewareContext` 合并进 `ServiceContext`（`middlewares` 与 `services` 同 ctx）。**三个示例（§4.1–§4.3）已同步。**

**迁移注意（v2.5 / T1/T2）**：`ServerConfig` 删除 `initServices` 与 `disposeServices`——各仓的「服务初始化」逻辑改由 **service 的 `init()`** 承担、「回收」逻辑改由 **`dispose()`** 承担（`LifecycleUnit`，§6.5）；`middleware` 每项一度从「工厂返回 plugin」改为「工厂返回**构建函数** `(ctx) => MiddlewareUnit`」——**该「构建函数」层已由 v2.7 / V4 取消**（工厂直接返回 `MiddlewareUnit`；若各仓有**自定义**中间件工厂，按 v2.7 模型返回 `{ plugin, init?, dispose? }`）。**三个示例（§4.1–§4.3）已同步。**

**首个落点 `release`（v2.2 / D19）**：调研 H 列出的 6 个 P0 都是**设计缺口**——已分别由 **D2**（`createServices` 前置）、**D9**（skip 可读 ctx + 统一默认 skip）、**D10**（`ServiceContext.globalConfig`）、**D11**（`defineConfig` 返回连接串）、**D14**（fastify 类型增强归 common）解决，**不是无法克服**。

| 阶段 | 内容 | 验收 |
|---|---|---|
| **M0** | common 落地 `defineConfig` / `preset` / `middleware/*` / 统一 `ctx`；删除 `module.ts` 装配层、`assemble.ts`、`PENDING_MODULES`；把 `defineServer` 拆成 `defineServer` + `startServer` + `generateOpenApi`；**按 §10.1 先修现状 bug（尤其 `GLOBAL_CONFIG_REFRESH_MS` 的 `NaN` 与启动静默，D15）**；落地 D11（`databaseUrl`/`testDatabaseUrl`）、D12（`.env.test.local`）、D13（工具进程 env）、D14（fastify 类型增强） | common 单测全绿；`release` 先迁（最落后，作为风险探针）；**测试用例数不减少、全绿** |
| **M1** | `release` + `notice` 迁移（纯下游，只用默认 `createAuthMiddleware()`）；**删除 `packages/server/source/clients/account`**（release 净减 **19,233** 行 / notice 净减 **19,241** 行）+ 改 `clients/index.ts`（去掉 account interceptor）+ 改 `test/app.ts`（去掉生成类型 import） | 两仓 `server.ts` ≤ 30 行；`plugins/{response,openapi,cors,schema,cookie,auth}.ts` 与 `config/{config,load-env,global-config}.ts` 删除；**删除后 `tsc` + 测试全绿**；**auth 行为不变**（对 account 的 verify / register 请求体与响应解析**逐字不变**，仅传输由框架内置实现承担）；openapi 产物 `diff` 只有预期差异（`servers`/`version` 修正）；**测试用例数不减少、全绿** |
| **M2** | `expense` + `observai` 迁移（有 11 queue consumer / 10 cron / gateway 协议插件，走 L2/L3）；**删除 `expense/packages/server/source/clients/account`**（净减 **17,205** 行）+ 改 `clients/index.ts` + 改 `test/app.ts` / `plugins/auth.test.ts`；**`observai` 手写客户端**（`packages/core/source/clients/account/index.ts`）**收敛为框架内置实现** | 后台 worker 启停计数不变；cron 停止不报错；**删除后 `tsc` + 测试全绿**；**auth 行为不变**（verify / register 请求体与响应解析**逐字不变**）；**测试用例数不减少、全绿** |
| **M3** | `account` 迁移（`auth: createProviderAuthMiddleware({ check })`）；`account` 仓**无** `packages/server/source/clients/account`（它是提供方，**不受 R3 删除影响**）→ **无删除任务**，只需确认框架内置 account HTTP 客户端接管全部下游 verify / register 传输（§5.9） | 登录/API Key/安全码/LDAP/GitHub OAuth 全链路回归；`server.ts` ≤ 40 行；**`tsc` + 测试全绿**；**auth 行为不变**；**测试用例数不减少、全绿** |

### 10.1 现状 bug 清单（v2.2 新增，先修；D15）

以下为调研发现、需在 M0 随框架一起修正的**现状 bug**，均带 `file:line` 证据：

| # | bug | 证据 | 处置 |
|---|---|---|---|
| 1 | `GLOBAL_CONFIG_REFRESH_MS` 用 `Number()` 解析 → 非法值 `NaN` → `setInterval(NaN)` 被当 **1ms** 每毫秒查库 | `account/config/global-config.ts:47,180` | 校验为合法正整数；见 §5.8 |
| 2 | expense / observai 启动加载失败**完全静默** | 调研 F | §5.8 ①：失败 retry 后**抛出** |
| 3 | expense 缺未匹配路由 skip → 404 变 500 | `expense/plugins/auth.ts:224-232` | §5.9 默认 skip 统一含未匹配路由 |
| 4 | release 缺 `SECURITY_CODE_REQUIRED` 分支 → 降级 `AUTH_FAILED` | `release/plugins/auth.ts` | §5.9 错误码映射统一 |
| 5 | expense 缺 `.env.dev`、observai 缺 `.env.dev` | 调研 F | §3.1 env 分层 + §10 迁移 |
| 6 | `channelPrefix` 写死 `'account'` | `account/config/global-config.ts:144` | §5.8：由 `config.service` 派生 |
| 7 | observai schema 缺省值三处不一致（占位串 `observai` / `getPostgresSchema='public'` / `loadPostgresConfig='observai'`）→ `DATABASE_URL` 无 `?schema=` 时 app 与 test 打到不同 schema | 调研 F | `preset.postgres` 统一 schema 解析 |
| 8 | release 404 破信封 | D-R1 | §5.2 response 中间件统一 |
| 9 | observai `STORAGE_*` 判别式联合无法用 env 声明 | 调研 F | 用 `preset.discriminatedBy` 或 parse 逃生口（§3.1） |

**v2.2 新增：必须同步改造的调用点（D11）**（`defineConfig` 返回字符串连接串后）：

1. `prisma.config.ts`
2. `vitest.config.ts`
3. `test/global-setup.ts`
4. `test/prisma.ts`
5. `scripts/seed-*.ts`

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
| `cors` 默认行为改为「未配置即放行 + warn」（v2.2 / D5，取代 v2.1 的旧默认） | 这是**有意修正**；且 `cors` 从此**开始读配置**（原 D-E10 是忽略配置）→ M1 上线前**必须人工核对**每个仓目标环境 `systemConfig.cors` 行；首个迁移版本建议显式 `createCorsMiddleware()` 解耦 |
| `rateLimit` 默认关闭 | 保持现状；account 显式打开（现状已有），其余仓按需 |
| 现有 `createApp({ mode: 'test' })` 调用点（`expense/.../app.test.ts` ×2） | `createApp` 换成 `server` 对象后，测试直接 `startServer(server, { listen: false, runWorkers: false })`（或依赖 `NODE_ENV=test` 默认值）；M2 一次性改完，不留兼容参数 |

---

## 11. 结论与待拍板

### 11.1 已裁定（v2.2）

| v2.1「待确认」 | 裁定 |
|---|---|
| §11-1：是否为 `server` / `cors` / `account` 提供通用预设集？ | **已裁定（D7）**：只提供 `preset.serverConfig()` + `preset.corsConfig()` 两个通用预设（五家通用的仅此两 key，调研 F）；`account` 有**两种互不兼容形状**，**不预设**，用 `passthrough()` 自声明。**（v2.4 / R3 更新：account 形状归一 → 改由 `preset.accountService()` 提供，通用预设共三个；见 §5.9。）** |
| §11-2：`createAuthMiddleware()` 的内置 account 客户端？ | **已裁定（D9 / 调研 E）**：内置 HTTP **传输 + 信封解析**作为默认值，`createAuthMiddleware({ verify })` 整体覆盖；**配置读取（4 种形状）与错误码映射（4 套）必须参数化**；`VerifyInput` / `VerifyResult` 补判别联合（调研 E Q2）；`MiddlewareContext` 增 `services` 解决 account 的 8-service 时序问题（D2/D3；v2.7：该 `MiddlewareContext` 已合并进 `ServiceContext`，§6.3）。 |
| §11-3：`observai` 的 gateway 协议插件？ | **已裁定**：**不纳入本框架**——场景特殊需求，在本仓内部自行注册（可借 `configure(app)` 拿实例），不为它给公共 API 加 `plugins` 参数。 |
| §11-4：`generateOpenApi` 是否需要产物校验？ | **已裁定**：**不进框架**，由 M1 脚本一次性验证（对比上一次产物，只允许 info/servers 有差异）。 |

### 11.2 待人工拍板（部署侧 / 数据侧，仓内无法证实）

以下**只能在部署环境 / 数据侧**证实，仓内只读无法定论，列出供拍板（**v2.4：其中「account SDK 去留」与「D-REDLINE」两项已裁定，见下**）：

- **调研 F 的 U1–U8**：① release `account` 扁平形状能否数据迁移；② 是否存在 `ENV=staging`；③ `subscribe` 时机；④ `GLOBAL_CONFIG_REFRESH_MS` 是否保留可配；⑤ observai `getPostgresSchema` 缺省是否 bug；⑥ `STORAGE_*` 是否进 env 声明；⑦ account 的 `admin/ldap/email/githubOAuth` 是否自管；⑧ D-A2 关联项。
- **调研 H 的 B6 → 已裁定（v2.4 / R3）：去掉**——**删除各仓服务端生成的 account SDK**（expense 17,205 行 / notice 19,241 行 / release 19,233 行），由**框架内置 auth HTTP 客户端**（`createAuthMiddleware()` 默认实现）承担；**console 侧 SDK 不动**，**observai 手写客户端收敛**，`account` 仓本身无该 SDK。证据与细节见 §5.9。
- **调研 C 的部署侧未知项**：各环境 `systemConfig.cors` 行、`serverUrl` 真值、生产是否注入 `REDIS_URL`。
- **D-REDLINE（v2.3 / L7）→ 已裁定（v2.4 / R2）：是**——`requestId` **回吐到响应 header（`x-request-id`）**以方便前端 / 客服排查；§7 契约已同步更新（「请求 ID」行 = 进日志 + 进响应 header；**不进响应体**），并由 §3.2 `ServerConfig.requestId` 契约 + `reply.header('x-request-id', request.id)` 落地。
- **traceId / OpenTelemetry（v2.3 / L7）**：**本版只做 `requestId`**，暂不引入 traceId / OTel 集成。

### 11.3 已裁定（v2.5）

| 问题 | 裁定 |
|---|---|
| T1：`services` 的初始化 / 回收接口？ | **已裁定**：统一 `LifecycleUnit`（可选 `init()` / `dispose()`）。启动按声明序 `await init()`、关闭按逆序 `await dispose()`；**删除** `initServices` 与 `disposeServices`（§3.2 / §6.1 / §6.5）。 |
| T2：`middleware` 是否与 `services` 同构？ | **已裁定**：是——中间件单元与 `services` 同构（单元提供 `plugin` + 可选 `init()` / `dispose()`）。**（v2.7 / V4 取代**：「工厂 → 构建函数」两层取消，工厂直接返回 `MiddlewareUnit`；`DEFAULT_MIDDLEWARE` 表删除，改默认预设 `defaultMiddlewares(ctx)`；`false` 语义删除——§5 / §6.1 / §6.4。） |
| T3：统一 init / dispose 的步序？ | **已裁定**：compose 先构建 `services`、再构建 `middleware` 并注册各 `plugin`，随后**统一 init**（services 先、middleware 后）；关闭时**统一逆序 dispose**（middleware → services）（§6.1 / §6.4）。 |

### 11.4 已裁定（v2.6）

> **已被 §11.5 取代（v2.7）**：以下 U1–U3 描述的「键类型 / 排序锚点 / `BuiltinMiddlewareName`」旧模型已被 **有序数组 + 默认预设** 取代（`middleware` → `middlewares`）；本节仅作历史留存。

| 问题 | 裁定 |
|---|---|
| U1：`middleware` 的键类型？ | **已裁定**：放开为 **`Record<string, false \| MiddlewareBuilder>`**——键是**任意标签（string）**，不再是闭集联合；用户可直接加自定义中间件，不必再绕 `configure`。现有调用写法不变（§3.2 / §5）。 |
| U2：注册顺序？ | **已裁定**：**内置键**按 `MIDDLEWARE_ORDER` 位置注册（与书写顺序无关）；**自定义键**接在**所有内置之后**、按**对象声明顺序**；键名仅作标签 / 排序锚点，不要求来自任何枚举；用户自定义键与内置键同名时按内置键处理。要插在「内置之间」走 `configure` 或覆盖对应内置键（§5）。 |
| U3：`MiddlewareName` 的定位？ | **已裁定**：降级为**内部类型 `BuiltinMiddlewareName`**，仅描述 `DEFAULT_MIDDLEWARE` / `MIDDLEWARE_ORDER` 的内置项，**不再出现**在公共键类型中（`BuiltinMiddlewareName` 不含 `globalConfig`）；其键名不是用户类型的约束（§3.2 / §5.8）。 |

### 11.5 已裁定（v2.7）

> 本节**取代 v2.6 的 U1–U3**（以及 v2.5 T2 的「工厂 → 构建函数」两层）：`middleware` 的「按名字索引的映射」方向不够彻底，v2.7 改为**有序数组**——**没有键、没有枚举、顺序即注册顺序**。

| 问题 | 裁定 |
|---|---|
| V1：`middlewares` 的形态？ | **已裁定**：`ServerConfig.middlewares?: (ctx: ServiceContext<Db, C>) => MiddlewareUnit[]`——**返回有序数组，框架严格按返回顺序注册**；无键、无枚举、顺序即注册顺序；省略 → **默认预设** `defaultMiddlewares(ctx)`。每键 `false` 语义**删除**（不装某项 = 不放它；跳过内置项 = 自建数组）（§3.2 / §5）。 |
| V2：排序常量？ | **已裁定**：**删除 `MIDDLEWARE_ORDER`** 与「内置键按规范位置、自定义键接在后面」的全部表述——顺序完全由数组决定（§5）。 |
| V3：Named 与默认值？ | **已裁定**：**彻底去 Named**——删除 `MiddlewareName` / `BuiltinMiddlewareName` / `DEFAULT_MIDDLEWARE` 映射；新增**默认预设函数 `defaultMiddlewares(ctx)`** 返回标准有序数组（`schema → response → cors → cookie → openapi → context → auth`，`rateLimit` **不在内**）；用户可 `...defaultMiddlewares(ctx)` 后替换 / 插入 / 删除任意项（§3.2 / §5 / §9）。 |
| V4：`MiddlewareBuilder` 与 ctx？ | **已裁定**：**移除 `MiddlewareBuilder` 中间层**——`createXxxMiddleware(opts?)` **直接返回 `MiddlewareUnit`**（`{ plugin, init?, dispose? }` extends `LifecycleUnit`）；`MiddlewareContext` **合并进 `ServiceContext<Db, C>`**（`version` 并入），`middlewares` 与 `services` 共用同一个 ctx（§3.2 / §5 / §6.3）。 |
| V5：生命周期？ | **已裁定**：**不变**——中间件单元与 service 同构；启动 init（services 先、middlewares 后）、关闭逆序 dispose（middlewares → services）；`middlewares` 在 compose 阶段构造（`createServices` 之后），构造期 ctx 含 `db` / `cache` / `services` / `globalConfig` / `config` / `log`（§6.1 / §6.4 / §6.5）。 |
