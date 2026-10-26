# `defineServer()` 设计文档：`@taicode/common-server/app`

> 事实来源：本目录 `research/A-response-openapi.md`、`research/B-plugins-auth.md`、`research/C-bootstrap-config.md`、`research/D-modular-architecture.md`（四份报告的行号均来自四个服务仓当前工作区实测）。本文只做汇总与编排，不重新决策。
> 四个服务仓（`account` / `expense` / `notice` / `release`）**全程只读**。
> 文档中所有 `file:line` 引用均从上述四份报告搬入，未新增未验证结论；不确定处一律标注「待确认」。

---

## 1. 背景与目标

四个服务（account / expense / notice / release）的 `packages/server/source/app.ts` 及其 `plugins/*` 存在大量同构代码：Fastify 启动顺序、优雅关闭、`response`/`openapi`/`schema`/`cors` 插件、下游鉴权骨架、env 加载与测试库隔离防御。它们在过去各仓独立演进，产生了三类偏差：**有意差异**、**滞后欠债**、**等价漂移**。

本设计要把公共部分抽进 `@taicode/common-server` 的子路径 **`@taicode/common-server/app`**（在 `packages/server/source/app/` 下新增），提供 `defineServer()` 应用基础框架。

**已拍板的形态约束（不可再议）：**

| # | 约束 |
|---|---|
| 1 | 位置为 `@taicode/common-server/app`（`packages/server/source/app/`），**不新开包**；该包已有 `"./*"` 通配导出（`common/packages/server/package.json` 的 `exports["./*"]` → `./output/*/index.js`），`./app` 会自动映射到 `./output/app/index.js` |
| 2 | `defineServer()` **只负责「初始化顺序 + 生命周期」，不负责业务**；**把原生 Fastify 实例原样返回（不藏不包）** |
| 3 | **内部不要用 `fastify-plugin` 包裹 `defineServer`**（会把封装作用域打穿，出问题极难查） |
| 4 | 保留 escape hatch：`mode: 'openapi-build'`（四家已实现，但跳过集合不同，本设计统一） |
| 5 | **env 加载单独导出**（如 `loadEnvFiles()`），不塞进 `defineServer`——测试和脚本也要用 |
| 6 | **测试库隔离防御不进 `createServer`**：它是 `pnpm test` 的前置步骤（`scripts/check-test-database-isolation.ts`），放进去会让人误以为「服务跑起来就安全」 |
| 7 | **auth 只封机制不封策略**：`createAuthPlugin({ verifyToken, loadPermissions })`；**权限点（permission code）留在各服务** |
| 8 | **模块化装配 + 数据层端口**：`defineServer()` 按模块装配（§3.1）；**各仓生成的 Prisma client（`@prisma/generated/*`）不得从 common 引用**，由各仓经 `database` 模块参数注入；Prisma 作为**默认数据层实现**，允许 common 依赖其类型。非 Prisma 栈通过**跳过 / 整体替换** `database` 模块支持（§3.3、调研 D） |
| 9 | 错误类型判定用 **`UserError.is()`（`Symbol.for`）而非 `instanceof`**（`define()` 返回 `class extends Error`，跨包 `instanceof` 全漏判） |

**目标**：一份可直接执行的文档——包含 API 形态、初始化/关闭次序契约、不可动契约、合并后的欠债清单、分期计划与风险，让实施者无需回读三份报告即可开工。

---

## 2. 现状结论

### 2.1 基准选取（谁是最佳实现）

| 目标文件/区块 | 基准仓 | 理由（带证据） |
|---|---|---|
| `response.ts` | **expense** | 404 也走 `createErrorResponse` 且带可读 message（`expense/.../plugins/response.ts:14-20`）；5 类 Prisma 错误分支齐全、标签统一；配套 `helpers/response` 有错误消息兜底表 + 单测（`expense/.../helpers/response/index.ts:114-118`、`index.test.ts`） |
| `helpers/response`（错误体兜底） | **expense** | 唯一有 `message \|\| ERROR_MESSAGES[type] \|\| 通用兜底`（`expense/.../helpers/response/index.ts:117`） |
| `openapi.ts` | **account** | `servers` 用相对 URL `/`（`account/.../plugins/openapi.ts:22-27`），构建期和运行期都不依赖 env/DB；产物 `"url": "/"`（`account/packages/console/build/openapi.json:32710`） |
| `plugins/schema.ts`（compiler） | **account** | 唯一抽成独立可测插件（`account/.../plugins/schema.ts:8-11`，注册于 `app.ts:109`） |
| `cors.ts` | **notice** | 唯一真消费 `cors.enabled/origins` 配置（`notice/.../plugins/cors.ts:9-19`） |
| `cookie.ts` | **account**（独占） | 只有 account 签发认证 cookie（多级域名 + 多 cookie 名）；下游只读 `request.cookies.token` |
| `rate-limit` | **account**（独占，但需去重） | 唯一有路由级限流；另三家完全无限流 |
| auth（provider 侧） | **account** | 鉴权中心：本地 gateway、支持 API Key、权限/安全码/缓存全在此 |
| auth（下游业务侧） | **notice** | 下游里唯一同时有 OPTIONS 跳过、未匹配路由守卫、未初始化语义、最完整错误码映射 |
| 启动入口 / 优雅关闭信号 | **expense / notice** | 用 `catchIt` 收敛 `app.close()` 错误并区分 exit code（`index.ts:16-26`） |
| `createApp()` 初始化顺序 | **account（顺序）+ expense（覆盖面）** | account「停生产者 → 关服务 → 关 Redis → 关 DB」唯一自洽；expense `Disposer` 覆盖最全（redis/queue/cron/config/clients） |
| 优雅关闭资源释放 | **account 的顺序 + expense 的覆盖面**（合并） | 见 §5 |
| 分层 env 加载 | **account / notice / release**（三份 md5 相同 `4f5c6dd3…`） | `load-env.ts` 外部注入优先 |
| 测试库隔离脚本 | **account / expense / release**（三份 md5 相同 `51e6849f…`） | notice 完全没有 |
| `openapi-build` 模式 | **expense / notice**（最严） | 四家都实现；release 声明 `'test'` 却不处理 |
| `global-config` 实现 | **account** | 唯一有「跨副本 Redis 失效通知 + 启动重试 + 失败抛出」（`account/.../config/global-config.ts:92-207`） |
| 外部客户端初始化 | **expense / notice** | `syncExternalClients` 订阅驱动、可重置、去重拦截器（`clients/index.ts:78-86`） |
| openapi `serverUrl` 注入 | **expense** | 显式参数注入（`app.ts:410`），可测、不依赖 import 时机 |

**一句话总体**：account 是「顺序与配置健壮性」标杆；expense 是「启动骨架覆盖面（queue/cron/redis）」标杆；notice 中性但有 2 处欠债；release 是四家里最落后的一档。

⚠️ 两个基准不可混用：`response.ts` 与 `helpers/response` 的兜底表必须分离——**机制进 common，业务文案表（expense 70+ 条）留各服务**。

### 2.2 同构度量化

| 文件 | 四家行数 | 语义分歧 | 同构度 |
|---|---|---|---|
| `plugins/response.ts` | 195 / 202 / 201 / 176 | 4 处（404、调试日志、UserError 日志字段、Prisma operation 标签） | ≈95% 逐行同构 |
| `plugins/openapi.ts` | 50 / 61 / 55 / 50 | 4 处（servers 来源、version 来源、`openapi` 版本字段、logger） | 高（骨架逐字同构：`createJsonSchemaTransform({skipList:[]})`、swagger transform、`security:[{bearerAuth:[]}]`、`/reference`、`onListen` 两条地址日志） |
| `plugins/schema.ts` | account 有独立插件；另三家内联两行 | 0 | 语义等价 |
| `load-env.ts` | account/notice/release 三份 **md5 相同** | 0 | 完全相同 |
| `check-test-database-isolation.ts` | account/expense/release **md5 相同** | 0 | 完全相同 |
| `vitest.config.ts` | 四家同源（expense 有 8 行 env 加载差异） | 1（env 加载段） | 基本同源 |

**真正的行为鸿沟不在插件本身**，而在两个依赖文件：`helpers/response`（消息兜底）与 `helpers/schema`（错误响应 schema）——release 在这两处的偏差会把 400 变成 500（见 §7 D-R2）。

### 2.3 三类归档汇总（「不同 ≠ 差异」）

**A. 有意差异（业务确实需要，必须参数化，不能统一）**

| 项 | 证据 |
|---|---|
| 错误码集合各服务自定义（`errors.ts`） | 四家都用 `BaseUserError.define()/BaseSystemError.define()`，各服务业务不同（A §2.3） |
| `openapi.ts` 的 title/description | 四家都硬编码自己的服务名，必须参数化（A §3） |
| account cookie 签发（多级域名 + 多 cookie 名） | 只有 account 签发，下游只读（B §3.2） |
| account 用目录形式 auth / 支持 apiKey / 本地 gateway 验证 | account 是鉴权中心，必须支持 API Key 与安全码链路（`account/helpers/gateway/gateway.ts:184-208`、`:324-409`）（B §3.5-1） |
| account 跨副本 Redis 失效通知 | 多副本必须立刻收敛（`account/config/global-config.ts:36-173`）（C #13） |
| notice `emailProcessor.start()` 在 `ready()` 之后 | 避免 ready 阻塞在消费循环上（`notice/app.ts:206→209`）（C §2.2-5） |
| expense 独有 queue/cron，需要 `Disposer` | expense 独有后台资源（C #20） |
| 各服务独有的启动步骤（account cache/LDAP/rate-limit/cookie；expense 11 queue+10 cron+`initMemoryServices`；notice `emailProcessor`） | C §6，必须做成 hook |

**B. 滞后欠债（别家改进了没同步）** → 全部汇总进 §7「欠债清单」。

**C. 等价漂移（写法不同、无语义差别）**

| 项 | 证据 | 处理 |
|---|---|---|
| Prisma `operation` 标签：account `PrismaClientValidation`… vs 其余 `ClientValidation`… | A R5 | 抽进 common 时统一 |
| `schema.ts` 内联 vs 独立插件 | A §2.3、B §3.3 | 统一用 account 形态 |
| `initGlobalConfig → initClients` 的「先 init 再调」vs「订阅回调」 | C §2.2-1 | 语义一致，统一一种 |
| `onRequest` vs `preValidation` hook 时机 | B §3.5-10 | 都在 body 校验前，但对「body 畸形 + 未认证」返回 401/400 顺序不同；统一固定一种 |
| `request.id = verifyResult.data.data.id`（下游三家） | B §3.5-9 | 回声，无语义变化 |
| `routeAccessControlsPatch` / `routerOperationIdPatch` 逐字重复 | B §3.5-7 | 提到 common 常量 |
| account 核心插件注册晚于 cache `connect()`；account `initClients/LDAP` 位置夹在 services 与核心插件之间 | C §2.3 | 无相互依赖，抽取时统一 |
| Scalar 版本（account `^1.48.0` vs 其余 `^1.46.0`）；`fastify-type-provider-zod` 之外的工具版本差 | A O6 | 无 API 用法差 |
| 四家 `index.ts` 信号处理风格（console vs logger vs try/catch） | C #18 | 功能性等价，按 expense/notice 形态统一 |

---

### 2.4 现有能力基线（common `3.7.12`，2026-10-26 复核）

> ⚠️ 三份调研的初稿是在**本地旧 `3.x` 分支（包版本仍是 `3.1.0`）**上做的，缺下面三个模块。
> 基线已定为 `origin/main` `3.7.12`（`8bce3fa`），本地仓 `main` 已 fast-forward 对齐，复核结论如下。

`packages/server/source` 顶层实为 **5 个模块**（`index.ts` 全部再导出）：

| 模块 | 对外能力 | 对设计的影响 |
|---|---|---|
| `schema` | 既有 | 不变 |
| `redis-queue` | 既有 | 不变 |
| `rate-limiter` | `RateLimiter` + `memory-store` + **`redis-store`（`RedisRateLimitStore`）** | account 的本地同名实现已确认与之重复（见 D-A1），删本地、改 import 即可 |
| **`redis-cache`** | `RedisCache` 类（`redis-cache/redis-cache.ts:70`，进程内 L1 LRU + Redis L2 + 跨实例失效）、`createRedisClient()`（`:361`）、`RedisCacheOptions`（`:27`）、`RedisCacheL1Options`（`:11`） | **`createCache` hook 取消**：缓存已是 common 能力，account 直接消费，不再由 `defineServer` 注入 |
| **`context`** | `createContext(request) => { log }`（`context/index.ts`，仅 20 行，带 no-op logger 兜底） | `defineServer` 的请求级日志应**复用它**，不要另造一套 |

**已确认不存在的**：`defineServer` / `createApp` / `createServer` / 任何 bootstrap 骨架（`git grep` 全仓为空）——
核心工作仍是空地，没有被谁先做掉。

---

## 3. `defineServer()` 的 API 形态

### 3.1 模块化装配（模块契约）★ 本次核心形态

> `defineServer()` 不是一个「什么都写死」的骨架，而是**模块化装配器**：框架可拆分，**不需要的模块可以不注册**，**需要覆盖实现的模块可以用自己的代码整体覆盖**（用户拍板原则）。

**模块契约**：每个模块是一个具名单元（`name`），可贡献四类东西：

| 贡献 | 形态 | 落位 |
|---|---|---|
| 初始化步骤实现 | `steps?: Partial<StepImplementations>` | §4.1 的 15 步**既定槽位** |
| Fastify 插件 | `plugins?: FastifyPluginAsync[]` | 第 7 步 `registerCorePlugins` |
| 生命周期 hook | `hooks?: Partial<ServerHooks>` | §4.2 表 |
| 关闭逻辑 | `shutdown?: Partial<ShutdownImplementations>` | §5 的 7 步 |

**硬约束**：骨架 **15 步顺序不可被模块打乱**——模块只能填进既定槽位，**不得新增步骤、不得重排、不得改变 §4.1 的依赖偏序**。模块间依赖用 `dependsOn?: string[]` 声明，装配期做拓扑校验。

**默认模块集**（common 提供）：

| 模块名 | 职责 | 落位槽位 |
|---|---|---|
| `env` | `loadEnvFiles()` 分层加载（独立导出，在骨架之前）；解析器用 **`dotenv`**，与 account/expense/notice/release 四家现状逐字一致（决策 10-4） | 骨架之前 |
| `database` | 数据层端口，默认 Prisma 实现（§3.3）；**P1 起必须由调用方显式提供**（`createPrismaDatabaseModule({...})` 或 `false`），见 §3.2 | 3、§5-7（第 5/6 步归调用方，见决策 10-1） |
| `redis` | Redis 客户端 + `dispose` | 4、§5-6 |
| `context` | 请求级日志（复用 `context/createContext`） | 7 |
| `response` | 成功 + 错误 + 404 信封 | 7 |
| `cors` | CORS 插件 | 7 |
| `schema` | zod compiler（account 形态） | 2 |
| `rate-limit` | 限流插件 | 7 |
| `auth` | 下游鉴权骨架（只封机制，权限点留各服务） | 7、11 |
| `openapi` | openapi 基座 + `/reference` | 7 |

> 模块名是**封闭集合**（上表十项）；不在此列的名字在装配期报错（§3.2）。

### 3.2 跳过 / 覆盖语义（装配期即校验）

| 写法 | 语义 |
|---|---|
| 未在 `modules` 出现 | 注册**默认实现**（仅适用于 `env` / `redis` 这两个有默认实现的模块） |
| `modules: { database: createPrismaDatabaseModule({...}) }` | **必须显式提供**：数据层的唯一合法形态之一 |
| `modules: { database: false }` | 显式声明不需要数据层：**不注册**该模块，其占用的步骤**整段跳过**（例：`database:false` ⇒ 跳过第 3 步与 §5-7；第 5/6 步归调用方，不受影响） |
| 未提供 `database`（既不传模块也不写 `false`） | **装配期报错**：`Module "database" requires createPrismaDatabaseModule({...}) or false` —— 不给「不建连」的空实现兜底，避免静默无 DB 的服务启动成功 |
| `modules: { database: MyDatabaseModule }` | **整体覆盖**：契约相同（同名、同贡献面）即可换实现 |
| 未知模块名（不在十项内） | **装配期报错**：`Unknown module "xxx". Allowed: env, database, redis, context, response, cors, schema, rate-limit, auth, openapi` |
| 重复注册（同键两次 / 覆盖体 `name` 与键不符） | **装配期报错**：`Module "xxx" registered twice` / `Module key "xxx" != module.name "yyy"` |
| `dependsOn` 指向被跳过的模块 | **装配期报错**：`Module "xxx" depends on "yyy" which is disabled` |

> 报错发生在 `defineServer()` **装配阶段**（返回 promise resolve 之前），不拖到 `listen` 才炸。校验顺序：未知名 → 重复 / 键名不符 → 依赖被跳过 / 依赖环 → 未实现模块未显式 `false` → `database` 未提供。
>
> **P1 过渡规则（决策 10-1）**：封闭集合内尚无默认实现的模块（`context` / `response` / `cors` / `schema` / `rate-limit` / `auth` / `openapi`）**必须由调用方显式写 `false`**（或直接提供一个同名的整体覆盖实现），否则装配期按**该模块的真实阶段号**报错：`Module "xxx" is not implemented until P2; pass false to opt out`。阶段号取自提案 §11：`openapi` = **P2**、`auth` = **P4**、其余（`context` / `response` / `cors` / `schema` / `rate-limit`）= **P3**（决策 10-5）。静默 no-op 会让调用方少注册插件却启动成功——报错比静默安全。每个模块落地后就从这份映射里删一个名字。

### 3.3 数据层 `database` 模块

**端口（任何实现只要满足它即可整体替换）**：

```ts
export interface DatabaseModule<Db = unknown> {
  name: 'database'
  /** 步骤 3：建立连接。默认 Prisma 实现 = new PrismaClient(...) */
  createClient(params: { config: ConfigModule; postgresConfig: unknown }): Db | Promise<Db>
  /** 错误分类：命中 → SystemError('DATABASE_ERROR', …)；未命中 → null（落回 UNKNOWN_ERROR 兜底） */
  classifyError(error: unknown): SystemError | null
  /** §5-7：释放连接。默认 = db.$disconnect() */
  dispose?(db: Db): Promise<void>
}

/** common 提供的默认实现：Prisma */
export function createPrismaDatabaseModule(params: {
  PrismaClient: new (...args: any[]) => unknown   // 各仓生成的 client 构造函数
  PrismaNamespace: {                              // 各仓生成的命名空间（instanceof 判定用）
    PrismaClientKnownRequestError: new (...a: any[]) => unknown
    PrismaClientUnknownRequestError: new (...a: any[]) => unknown
    PrismaClientValidationError: new (...a: any[]) => unknown
    PrismaClientInitializationError: new (...a: any[]) => unknown
    PrismaClientRustPanicError: new (...a: any[]) => unknown
  }
  operationLabels?: Partial<Record<'known' | 'unknown' | 'validation' | 'initialization' | 'rustPanic', string>>
  // Prisma 7 需在 new PrismaClient({ adapter }) 注入驱动适配器（如 @prisma/adapter-pg）；
  // common 不能依赖它，故由调用方注入构造参数。省略时等价 new PrismaClient()。
  createClientArgs?: (params: { config: ConfigModule; postgresConfig: unknown }) => unknown[]
}): DatabaseModule
```

**三条边界（逐条落实）**：

1. **common 允许依赖 Prisma 类型**——Prisma 是标准技术选型，不必为避嫌把它从 common 里剔干净。
2. **生成的 client 不可从 common 引用**——`@prisma/generated/*` 是各仓产物，只能由各仓经**模块参数**注入；错误分类（`instanceof` / 判码）**必须用各仓自己那份**命名空间（跨包 `instanceof` 不可靠，决策 #9）。
3. **非 Prisma 栈 = 整块替换**——不注册默认模块，注册自己的 `database` 模块（同 port）：
   ```ts
   defineServer({ …, modules: { database: createDrizzleDatabaseModule({ db: drizzleClient }) } })
   ```
   「支持非 Prisma 数据库」靠**模块替换**达成，而不是把 Prisma 从 common 里剔干净。

> **P1 强制（决策 10-6）**：`database` **没有**「不建连」的默认实现——common 无法引用各仓生成的 client（决策 #8），给空实现会埋下「静默无 DB 却启动成功」的雷。因此调用方必须二选一：`createPrismaDatabaseModule({ PrismaClient, PrismaNamespace })` **或** `false`；未提供即**装配期报错** `Module "database" requires createPrismaDatabaseModule({...}) or false`（§3.2）。

### 3.4 `DefineServerOptions`（完整）

```ts
import type { FastifyInstance, FastifyPluginAsync } from 'fastify'

/** 原生 Fastify 实例，原样返回，不包 fastify-plugin、不隐藏 */
export type ServerInstance = FastifyInstance

export type ServerMode = 'production' | 'test' | 'openapi-build'

/** 错误工厂：由各服务 errors.ts 的 define() 产出（class extends Error） */
export interface ErrorFactories {
  UserError: UserErrorFactory
  SystemError: SystemErrorFactory
}

export interface DefineServerOptions<Db = unknown, S = unknown> {
  // ── 身份 / 品牌（有意差异，必填）─────────────────────────
  serviceName: string                 // 'account' | 'expense' | 'notice' | 'release'
  title: string                       // openapi info.title
  description: string                 // openapi info.description
  version?: string                    // 默认取本包 pkg.version；不得从 env/DB 推导（L4）

  // ── 模式 ────────────────────────────────────────────────
  mode?: ServerMode                   // 默认 'production'；统一 release 的死类型（C #1/#2）

  // ── 运行时 ──────────────────────────────────────────────
  serverOptions?: { port: number; host?: string }   // host 默认 '0.0.0.0'
  serverUrl?: string | (() => string | null)        // 默认 '/'；函数在注册时求值（L3）
  openapiVersion?: string             // 默认 '3.0.3'（L9）
  docPath?: string                    // 默认 '/reference'
  log?: Logger                        // 默认 app.log（O4）
  signal?: boolean                    // 是否内置信号处理，默认 true

  // ── 错误契约（跨包判定必须用 .is()）────────────────────
  errors: ErrorFactories
  messages?: Record<string, string>                 // 各服务文案表（业务表留各服务）
  resolveMessage?: (type: string, ctx: unknown, explicit?: string) => string | undefined
  mapStatus?: (type: string) => number | null       // 可选，默认禁用（见 §6 红线）

  // ── 模块装配（见 §3.1–§3.3）─────────────────────────────
  // 键为默认模块集的名字；false = 不注册（其步骤整段跳过）；对象 = 整体覆盖。
  // 未列出的模块按默认注册；未知模块名 / 重复注册 / 依赖被跳过 → 装配期报错。
  modules?: ModuleAssembly

  // ── 生命周期 hook（调用方提供的部分；详见 §4.2 表）──────
  config: ConfigModule
  setupCompilers?: (app: FastifyInstance) => void
  createRedis?: (config: ConfigModule) => { client: RedisLike; dispose: () => Promise<void> } | undefined
  // createCache 已删除：common 3.7.12 自带 `redis-cache`（`RedisCache` + `createRedisClient`），
  // 各服务直接消费该模块，不再由 defineServer 注入缓存实现（见 §2.4）。
  // 请求级日志同理复用 `context/createContext`。
  initGlobalConfig?: (db: Db, opts: { redisUrl?: string; channelPrefix?: string }) => void
  onGlobalConfigChange?: (globalConfig: unknown) => void
  initClients: (ctx: { db: Db; redis?: RedisLike; globalConfig: unknown }) => Promise<void>
  extraPlugins?: FastifyPluginAsync[]
  createServices: (ctx: { db: Db; redis?: RedisLike; globalConfig: unknown }) => S
  initServices?: (ctx: { services: S }) => Promise<void>
  backgroundWorkers?: (ctx: { db: Db; redis?: RedisLike; services: S; disposer: Disposer }) => Promise<void>
  registerRouters: (app: FastifyInstance, ctx: { services: S }) => Promise<void>
  afterInit?: (ctx: { db: Db; services: S }) => Promise<(() => Promise<void>) | void>
  afterReady?: (ctx: { app: FastifyInstance; services: S }) => Promise<void>
  beforeShutdown?: () => Promise<void>
  disposeServices?: (ctx: { services: S }) => Promise<void>
  shutdown?: (signal: string) => Promise<void>     // 覆盖默认关闭流程
}

/** 返回原生 Fastify 实例（未包裹）。mode='openapi-build' 时不 listen，由调用方读 app.swagger() */
export function defineServer<Db = unknown, S = unknown>(options: DefineServerOptions<Db, S>): Promise<ServerInstance>

/** env 加载单独导出（不塞进 defineServer）；解析器用 dotenv（与四家现状一致）
 *  默认 .env.dev < .env < .env.local，外部注入优先 */
export function loadEnvFiles(extraLayers?: readonly string[]): void
```

**要点**

- 返回值就是原生 `FastifyInstance`——调用方可直接 `app.swagger()`、`app.inject()`、`app.decorate()`。**不返回包装对象**。
- `defineServer` **内部不得** `fastify-plugin` 包裹（决策 #3）。
- `mode` 统一三种语义（见 §4 步骤跳过矩阵）：`'test'` 关后台 worker、`'openapi-build'` 跳过一切连库/连 Redis 与集合类初始化的步骤。
- 权限注册所需的 `serviceName` 是注册键的一部分（`account|expense|notice|release`），各服务自带（B §5.2）。
- **模块化**是本设计的核心形态：不需要的模块可 `false` 跳过，需要换实现的模块可整体覆盖（§3.1–§3.2）；数据层 `database` 模块是 **Prisma 实现 `createPrismaDatabaseModule`**，但 **P1 起必须由调用方显式提供**（模块或 `false`，决策 10-6），非 Prisma 栈整块替换（§3.3、调研 D）。
- **env 解析器锁定 `dotenv`**：account/expense/notice/release 四家现状均 `import { config } from 'dotenv'`（design §6 要求 env 解析语义**与现状逐字一致**），故 `loadEnvFiles()` 内部也用 dotenv（分层顺序 `.env.dev < .env < .env.local`、外部注入优先、缺失文件容忍），不用 `node:util` 的 `parseEnv`（两者在多行值 / 引号转义 / `export` 前缀上不等价，且 `parseEnv` 需 Node ≥ 20.12 而本包 `engines.node` 为 `>=16.0.0`）—— 决策 10-4。
- 生成 client（各仓 `@prisma/generated/*`）**不可从 common 引用**，由各仓经 `database` 模块参数注入；错误分类用各仓自己那份命名空间（决策 #8/#9）。`mapDatabaseError` **不再是顶层 hook**，已内化为 `database.classifyError`。
- **`Db` 由 `modules.database` 推断（决策 10-2）**：签名是 `defineServer<Db = unknown, S = unknown>(options: DefineServerOptions<Db, S>)`，`Db` 取自 `database` 模块 `createClient` 的返回类型；因此调用方 `createServices` 里的 `ctx.db` 直接就是各仓 client 类型，**不需要** `as PrismaClient` 强转。

---

## 4. 初始化 15 步骨架 + hook 清单

> 骨架顺序**不可被 hook 打乱**，hook 只能注入到下表标注的位置。步骤名沿用 C 报告 §7.1/§7.2。
> **`loadEnvFiles()` 不属于这 15 步**——它是独立导出，必须在任何 config 读取之前调用（决策 #5）。

### 4.1 固定 15 步

| # | 步骤（hook 名） | 内容 | 模式跳过 | 来源 |
|---|---|---|---|---|
| 1 | `createFastify` | `Fastify({ logger: config.debug, trustProxy: true })` | — | C §7.1 |
| 2 | `setupCompilers` | 默认 zod（`setValidatorCompiler` + `setSerializerCompiler`）；可被 hook 覆盖 | — | account `plugins/schema.ts:8-11` |
| 3 | `database.createClient` | 默认 Prisma 实现：`new PrismaClient` with `loadPostgresConfig()`（生成的 client 由**模块参数**注入；**P1 起须调用方显式提供，见决策 10-6 / §3.3**） | openapi-build（**P1 不跳过，沿用四家现状；P2 起跳过 — 决策 10-3**） | C §7.1、§3.3 |
| 4 | `createRedis`（可选） | 返回 `{ client, dispose }` 或 `undefined` | openapi-build（**P1 不跳过 — 决策 10-3**） | expense `app.ts:385` |
| 5 | `initGlobalConfig(db, {redisUrl, channelPrefix})` | **仅 `!openapi-build`；必须先于第 6 步** | openapi-build | C §2.2-1 |
| 6 | `initClients({db, redis, globalConfig})` | **仅 `!openapi-build`；强依赖第 5 步** | openapi-build | C §2.2-1 |
| 7 | `registerCorePlugins` | `cors` / `openapi({ serverUrl })` / `response` + `extraPlugins` | —（含 openapi-build，保证 `.swagger()` 完整） | C §7.5 |
| 8 | `createServices({db, redis, globalConfig})` | 建业务 services | — | C §7.1 |
| 9 | `initServices({services})`（+ `afterInit` tail） | 常驻内存 service `.init()`；`afterInit`（account LDAP）挂此步尾部并返回 disposer | openapi-build | expense `app.ts:416-418`、account `app.ts:146-155` |
| 10 | `backgroundWorkers({db, redis, services, disposer})` | 11 queue consumer + 10 cron；返回时把 disposer 注册进 `Disposer` | openapi-build、test | expense `app.ts:182-255` |
| 11 | `registerRouters(app, {services})` | 注册业务路由（**固定最后**，因为部分 router 依赖已连接的 redis） | — | C §2.2-4 |
| 12 | `app.addHook('onClose', shutdown)` | 注册关闭流程（次序见 §5） | — | C §7.1 |
| 13 | `await app.ready()` | — | — | C §7.1 |
| 14 | `afterReady({app, services})` | notice `emailProcessor.start()` 落这里 | openapi-build、test | notice `app.ts:206→209` |
| 15 | `listen` + 信号处理（内置） | `listen({ port: config.port, host: '0.0.0.0' })`；默认内置信号处理，可 `signal:false` 关掉 | openapi-build | C §7.1 |

> 上表每步都有**归属模块**（§3.1 默认模块集）：模块只能填自己那一步的**实现**，不能新增 / 重排步骤。第 3 步与第 7 步的错误分类由 **`database` 模块**提供（§3.3）。

**依赖偏序（写死，不靠调用方自觉）**

1. `initGlobalConfig` **必须先于** `initClients`/`syncExternalClients` —— 客户端从 global config 读 `account`/`notice` 段（C §2.2-1，四家语义一致）。
2. `initGlobalConfig` **必须先于**核心插件注册（C §2.2-2）——骨架已保证（5 在 7 之前）。
3. `new Disposer()` **必须在任何 `addDisposer` 之前**（expense `386`、notice `160`），否则清理函数丢失。
4. `backgroundWorkers` **必须在 `registerRouters` 之前**（expense `421 → 426`），因为部分 router 依赖 `services.redis` 已连接。
5. notice `emailProcessor.start()` **在 `ready()` 之后**（有意差异，第 14 步）。

### 4.2 Hook 清单（C 报告 §7.2）

> 下表 hook 分两类来源：**模块提供**（由 §3.1 默认模块集实现，装配时用同名模块**整体覆盖**）与**调用方提供**（各服务在 `defineServer({...})` 里传）。**模块提供的 hook 不再作为顶层选项**。

| hook | 签名（建议） | 谁用 | 注入步骤 | 来源 |
|---|---|---|---|---|
| `config` | `ConfigModule`（`loadConfig/loadPostgresConfig/resolveRedisUrl?/resolveCachePrefix?`） | 全部 | 全程 | 调用方 |
| `setupCompilers` | `(app) => void` | 覆盖默认 zod | 2 | `schema` **模块**（默认 zod；调用方可覆盖） |
| `database.createClient` | `(params) => Db`；默认 Prisma 实现 `new PrismaClient(...)`，**生成的 client 经模块参数注入** | 全部 | 3 | `database` **模块** |
| `createRedis` | `(config) => { client, dispose } \| undefined` | expense | 4 | `redis` **模块** |
| `database.classifyError` | `(error: unknown) => SystemError \| null`；各仓用**自己那份**生成的 Prisma 命名空间判 `instanceof`（跨包不可靠，决策 #9），命中转 `SystemError('DATABASE_ERROR', …)`，未命中返回 `null` | 全部 | 7（`response` 错误处理） | `database` **模块**（原 `mapDatabaseError` 已内化，不再是顶层 hook） |
| `context`（请求级日志） | 复用 `context/createContext` | 全部 | 7 | `context` **模块** |
| ~~`createCache`~~ | **已取消**——common 3.7.12 自带 `redis-cache`，account 改为直接消费（§2.4） | — | — | — |
| `initGlobalConfig` | `(db, {redisUrl, channelPrefix}) => void` | 需覆盖行为时 | 5 | 调用方 |
| `onGlobalConfigChange` | `(config) => void` | expense / notice（`syncExternalClients`） | 5 之后回调 | 调用方 |
| `initClients` | `({db, redis, globalConfig}) => Promise<void>` | 全部 | 6 | 调用方 |
| `extraPlugins` | `FastifyPluginAsync[]` | account（cookie / rate-limit） | 7 | 调用方 |
| `createServices` | `({db, redis, globalConfig}) => S` | 全部 | 8 | 调用方 |
| `initServices` | `({services}) => Promise<void>` | expense（`initMemoryServices`） | 9 | 调用方 |
| `backgroundWorkers` | `({db, redis, services, disposer}) => Promise<void>` | expense（queue/cron） | 10 | 调用方 |
| `registerRouters` | `(app, {services, ctx}) => void` | 全部 | 11 | 调用方 |
| `afterInit` | `({db, services, ctx}) => Promise<disposer>` | account（LDAP；**必须补 `stop()`**） | 9 尾部 | 调用方 |
| `afterReady` | `({app, services}) => Promise<void>` | notice（`emailProcessor.start`） | 14 | 调用方 |
| `beforeShutdown` | `() => Promise<void>` | 需要时 | §5 之前 | 调用方 |
| `disposeServices` | `({services}) => Promise<void>` | 覆盖默认 `allSettled` | §5-4 | 调用方 |
| `shutdown` | `(signal) => Promise<void>` | 覆盖信号处理 | 12/15 | 调用方 |
| `serverOptions` | `{ port, host='0.0.0.0' }` | 全部（端口来自 `config.port`） | 15 | 调用方 |
| `mode` | `'production' \| 'test' \| 'openapi-build'` | 统一（消除 release 死类型） | 全程 | 调用方 |

**各服务独有步骤落位（决策 #12，逐条落入）**

| 仓 | 独有步骤 | 位置 | 落到哪个 hook |
|---|---|---|---|
| account | `createAccountCache({redisUrl,prefix})` + `cache.connect()` | `app.ts:95-103` | **改消费 common `RedisCache`**（`redis-cache/redis-cache.ts:70`），不再走 hook（§2.4） |
| account | LDAP server 启动 | `app.ts:146-155` | `afterInit`（9；**必须补 `stop()`**，见 D-A6） |
| account | `RedisRateLimitStore` 限流插件 | `app.ts:165-168` | `extraPlugins`（7） |
| account | `createCookie()` 插件 | `app.ts:106` | `extraPlugins`（7） |
| expense | `createClient({url: config.redisUrl})` | `app.ts:385` | `createRedis`（4） |
| expense | 11 个 queue consumer 连接 | `app.ts:182-228` | `backgroundWorkers`（10） |
| expense | 10 个 cron 启动 | `app.ts:230-255` | `backgroundWorkers`（10） |
| expense | `initMemoryServices(services)` | `app.ts:158-167` | `initServices`（9） |
| expense | `subscribeGlobalConfig → syncExternalClients` | `app.ts:392-402` | `onGlobalConfigChange`（5 之后） |
| notice | `emailProcessor` 创建 / `start()` / `stop()` | `app.ts:190,209,199` | `createWorkers`/`afterReady`（14）/ 关闭流程 |
| notice | 显式二次 `syncExternalClients` | `app.ts:178-180` | 由 `initClients` 覆盖，无需单独暴露 |
| release | `initClients()`（仅 account 客户端） | `app.ts:56-58` | 归入统一 `initClients`（6） |

### 4.3 `openapi-build` 统一语义（决策 #4）

固定：`isOpenapiBuild ⇒ 跳过 [3,4,5,6,9,10,14,15] 与一切连库/连 Redis 的动作，但仍注册 [7,8,11] 以保证 app.swagger() 完整`（C §7.5）。

> **P1 例外（决策 10-3）**：P1 的 `defineServer()` 在 `openapi-build` 模式下**不跳过第 3/4 步**（沿用四家现状——它们都建了懒连接的 Prisma client，且 `createServices(db)` 依赖它），跳过集合仅为 `[5,6,9,10,14,15]`；第 3/4 步的跳过留 P2 统一切到本节。

- account 额外跳过 GitHub OAuth 路由（`app.ts:189`）→ 统一为「路由自判」或 hook 开关。
- release 需补 `'test'` 的 `isTestMode` 判定（对齐 expense/notice 的 `app.ts:373/148`）。
- 现状跳过集合：account（db 初始化配置+clients+LDAP+GitHub OAuth，`73/96/142/189`）、expense（配置+内存服务+后台，`392/416/421`）、notice（配置+后台，`166/148`）、release（配置+clients，`51/56`）——四家都实现，只是跳过集合不同（C #3，等价）。

---

## 5. 关闭 7 步次序

> 采用 **account 的顺序骨架 + expense 的 Disposer 覆盖面**（合并）。hook 只能插入，不能重排。

| # | 步骤 | 内容 | 修正点 |
|---|---|---|---|
| 1 | `stopProducers` | `cron.stop()` / `workers.disconnect()` / `emailProcessor.stop()` / 限流定时器；`afterInit`（LDAP）disposer 也进此步 | 补 account LDAP 泄漏（D-A6） |
| 2 | `unsubscribeConfig` | `unsubscribeGlobalConfig()` + `resetExternalClients()` | expense `app.ts:399-402` |
| 3 | `disposeConfig` | `disposeGlobalConfig()`（停 60s 刷新） | 去重 notice 的重复调用（D-N2） |
| 4 | `disposeServices` | `services[].dispose()`（`Promise.allSettled`） | account `app.ts:200-212` |
| 5 | `disposeClients` | 外链客户端 interceptors 清理 | expense 覆盖面 |
| 6 | `disposeRedis` | `cache.dispose()` / `redis.disconnect()` | **Redis 必须晚于 queue/cache 消费者**（修 expense 次序瑕疵 D-E6） |
| 7 | `disposeDb` | `db.$disconnect()` | — |

**关键修正（相对现状）**

- **Redis 必须晚于 queue / cache 消费者**：expense 现状把 `redis.disconnect()`（第 3 位）排在 `consumers.disconnect()`（第 4 位）之前，而 consumer 共享同一 `redis` client（`expense/app.ts:182-228`），关闭后 consumer 的 disconnect 可能报错（被 `Disposer` 内部 catch 吞掉，`common-base/disposer.ts:19-23`）。
- **LDAP 等 afterInit 资源必须进第 1 步**（account 现状 `onClose`（`app.ts:200-212`）未调用 `ldapServerService.stop()`，方法确实存在：`account/.../modules/auth/ldap/server-service.ts:78`）。

**现状对照**：account `app.ts:200-212`（config→services→cache(redis)→db，漏 LDAP）；expense `app.ts:429-441`（disposer(redis→consumers→crons)→services→db，次序有瑕疵）；notice `app.ts:196-204`（emailProcessor→disposer→db，`disposeGlobalConfig` 重复）；release `app.ts:102-115`（config→services→db，覆盖最少）。

---

## 6. 不可动的契约清单（回归红线）

以下为公共契约，抽取时**一个字都不能改**：

| 契约 | 内容 | 证据 |
|---|---|---|
| 响应信封 | `{ status, message, data }`；**错误时 `data: null`** | `helpers/response/index.ts:14-16`（四家一致） |
| `status` 字段语义 | 放的是**错误码字符串**（如 `NOT_IMPLEMENTED`、`INVALID_TOKEN`），**不是** `"ERROR"` | A §4.5-2 |
| 状态码粗粒度映射 | `UserError → 400`、`SystemError → 500`、zod 校验失败 → 400、响应序列化失败 → 500、5 类 Prisma 错误 → 500、未知 → 500、未匹配路由 → 404。**没有任何按 `error.type` 细分状态码的逻辑**——即使 `TOO_MANY_REQUESTS` 实际也是 400（`account/plugins/rate-limit/plugin.ts:95-102`）。大量前端逻辑依赖「业务错误=400」，**不得细化** | A §2.1、A §4.5-2 |
| 文档路径 | `/reference` 与 `/reference/openapi.json` 两条路径 | `notice/build/openapi-gen.ts:41`、`release/build/openapi-gen.ts:39` 构建期硬编码拉取 |
| 各服务错误码字面量 | `INVALID_TOKEN`、`SECURITY_CODE_REQUIRED` 等被下游用作重新登录/二次验证触发条件，**不得重命名** | A §4.5-4 |
| 各服务 service 名 | `account` / `expense` / `notice` / `release`（权限注册键的一部分） | B §5.2 |
| 请求 ID | 只进日志，**不进响应体也不进 header**（四家都没有 `genReqId` / `reply.header` / `onSend`） | A §2.1 |
| 错误类型判定 | 用 `UserError.is()`（`Symbol.for`），**不用 `instanceof`** | 决策 #9；`common/packages/base/source/error/error.ts` |
| Prisma 访问 | **生成的 client 不得从 common 引用**：common 不 `import ... from '@prisma/generated/*'`；由各仓经 `database` 模块参数注入其生成 client 与自己那份命名空间。Prisma 作为**默认数据层实现**，common 允许依赖其类型 | 决策 #8、§3.3、调研 D |
| 权限点 | permission code 必须留在各服务，common 只提供机制 | 决策 #7；B §3.5 证据链 |

**权限点证据链（决定「只封机制」）**：各服务在 `onReady` 里 `extractPermissionOperations(app.swagger())` 取 `operationId`，推给 account 入库——account `auth.ts:190-205`（本地 `permissionService.registerPermissionOperation`）、expense `auth.ts:315-344`、notice `:318-347`、release `:239-268`（HTTP 调）；四家都 `if (operations.length === 0) return` 且 `mode !== 'openapi-build'` 才跑。入库点 `account/.../modules/permission/service.ts:499-534`（`upsert({service, operation})`）。**拓扑上不存在共享静态注册表**。

**保留的 escape hatch**：`mapStatus?`——可选、默认不启用，仅保留未来 429/404 能力；**现在不要改**，否则客户端契约破裂（A §4.2）。

---

## 7. 欠债清单（A/B/C 三份报告「滞后」条目合并去重）

> 列：编号 | 仓 | 什么坏 | 影响 | 修它要改哪 | 来源。

### 7.1 release（欠债最多，建议作风险项试点）

| 编号 | 什么坏 | 影响 | 修它要改哪 | 来源 |
|---|---|---|---|---|
| D-R1 | 404 直接 `reply.code(404).send(error)`，body 为 `{name,type,context}`，无 `status/message/data` | **唯一一个响应信封被打破**的地方；前端/生成客户端按 `status` 分支拿到 `undefined` | `release/.../plugins/response.ts:14-15` 改为 `createErrorResponse(new SystemError('NOT_IMPLEMENTED', {feature:url}, \`接口不存在：${method} ${url}\`))` | A L1 |
| D-R2 | 错误码清单 + 错误响应 schema 双重过期：`userErrorStatus` 多 6 个 / 漏 9 个码（`helpers/response/index.ts:56-76`）；schema 缺 `data`、`message: z.string().min(1)`（`helpers/schema/index.ts:75-83`） | serializer `safeParse` 失败 → 套了该 schema 的 400/500 body **被 strip 掉 `data` 字段**；`SYSTEM_ALREADY_INITIALIZED`（`modules/system/setup/service.ts:103`）序列化失败 → 客户端收到 **500 而非 400** | 删本地 `responseSchema`/`userErrorStatus`/`systemErrorStatus` + `declare module` 死代码（`helpers/response/index.ts:18-54`），改用 `@taicode/common-server` 的 `responseSchema(t, z.enum(UserError.types), z.enum(SystemError.types))` | A L2 |
| D-R3 | `openapi.ts:13` 用 `process.env.SERVER_URL`，绕过 global config（`getServerUrl()` 已存在不用）；build 与运行期都错（`.env*` 无此变量，grep 零命中）；注释与代码不符（`openapi.ts:12-13` 称「运行时会从数据库读取」实际没有） | spec 的 `servers` 恒为 `http://localhost:3000` | `release/.../plugins/openapi.ts:13,25` 改走 `getServerUrl() \|\| '/'` | A L3、C #16 |
| D-R4 | `info.version` 取 `config.version`（`openapi.ts:19` + `config/config.ts:49`，默认 `3.0.0-beta.10`）而非 `pkg.version`（`3.0.0-beta.17`） | 产物版本号错误（`release/packages/console/build/openapi.json:4`） | `release/.../plugins/openapi.ts:19` 改用 `pkg.version`；`config.version` 若要留应默认取 `package.json` | A L4 |
| D-R5 | openapi 日志用 `console.info`（`openapi.ts:46-47`） | 绕过 logger 配置，无结构化字段 | 改用 `app.log`（O4 基准） | A O4 |
| D-R6 | `fastify-type-provider-zod` 落后大版本（`^5.1.0` vs 另三家 `^6.1.0`）；`fastify` `^5.7.4` 落后 account `^5.8.1` | common 的 openapi/response 插件在 release 上编译/运行前提不同 | 抽 common 前先把 release 升级 | A L8 |
| D-R7 | auth 不跳过 `OPTIONS`，且 auth 注册在 cors 之前（`app.ts:63` vs `:68`）、auth 又是 `onRequest`（`auth.ts:160`） | 预检请求先落到 auth，被误判 | `release/.../plugins/auth.ts:160` 补 OPTIONS 跳过 + 调整注册顺序 | B §3.5-4 |
| D-R8 | 无未匹配路由守卫 | 未匹配路径 → `expectOperationIdFromRequest` 抛错 → **404 变 500**（notice 注释指名「生产 /api/* 就踩过这个坑」） | `release/.../plugins/auth.ts` 补守卫（对齐 notice `auth.ts:240-243`） | B §3.5-3 |
| D-R9 | 无 `response == null` 判空（`auth.ts:172` 直接 `.status`） | account 不可达时抛 `TypeError` | 补判空（对齐 expense `:238`、notice `:261`） | B §3.5-4 |
| D-R10 | 缺 `SECURITY_CODE_REQUIRED` 映射 | 二次验证场景错误码缺失 | `release/.../plugins/auth.ts:198-222` 补映射 | B §3.5-4 |
| D-R11 | 未知状态兜底成 `UserError('AUTH_FAILED')`（`auth.ts:224-228`） | 上游 5xx 被错判成用户 400 | 改为兜底 `SystemError`（对齐 notice `:304`） | B §3.5-4 |
| D-R12 | 无任何限流；`TOO_MANY_REQUESTS` 码已定义（`errors.ts:52`）却从未使用 | 安全缺口（最大） | 接入 common 限流插件 | B §3.4、B 落后清单 |
| D-R13 | `CreateAppOptions` 声明 `'test'`（`app.ts:20-22`）但函数体不处理（只查 openapi-build，`51/56`） | 死类型；test 模式无法关后台 | `release/.../app.ts` 补 `isTestMode` 判定 | C #1/#2 |
| D-R14 | 无 `subscribeGlobalConfig`；`initClients()`（`clients/index.ts:11-38`）无 reset、整体 try/catch 全吞（`35-37`） | 配置变更无法增量收敛；错误被掩盖 | 接入 `onGlobalConfigChange` hook | C #14/#15 |
| D-R15 | `global-config.ts:34-48` 无重试、无变更检测，刷新失败仅靠 timer catch | 配置刷新失败静默 | 对齐 account 重试策略（`global-config.ts:92-207`） | C #12 |
| D-R16 | `modules/system/router.ts:110` 硬编码 `cookieNames:['token']`，未接 `runtimeInfo` | 与配置脱节 | 补 `runtimeInfo`（对齐 expense `app.ts:335-338`） | C #17 |

### 7.2 expense

| 编号 | 什么坏 | 影响 | 修它要改哪 | 来源 |
|---|---|---|---|---|
| D-E1 | 无 `source/config/load-env.ts`，`config.ts:4` 直接 `config()` | 只认 `.env`，无「外部注入优先」保障、无 `.env.local` 覆盖层 | 引入 `loadEnvFiles()` | C #6 |
| D-E2 | 未提交 `.env.dev`（`git ls-files` 只有 `.env.example`） | **新克隆无法开箱 `pnpm dev`**（无 `DATABASE_URL`）；本机靠被 gitignore 的 `.env` | 提交 `.env.dev` | C #5 |
| D-E3 | `prisma.config.ts:1` 用 `import 'dotenv/config'` | 迁移与运行时可能读到不同的库 | 改用 `loadEnvFiles()` | C #7 |
| D-E4 | `vitest.config.ts:8` 用 `config({path:[...]})` | 缺「外部注入优先」保证（无 EXTERNAL_ENV 快照） | 改用 `loadEnvFiles(['.env.test.local'])` | C #8 |
| D-E5 | `global-config.ts:73` 刷新失败被静默吞掉（`if (!configs.isError())`） | 配置刷新失败无感知 | 对齐 account 抛 + 重试 | C #12 |
| D-E6 | 关闭顺序 `redis.disconnect()` 排在 `consumers.disconnect()` 之前 | consumer 共享同一 redis client，关闭后 disconnect 可能报错（被 catch 吞） | 按 §5 固定次序（Redis 晚于消费者） | C #19、§5 |
| D-E7 | auth 无未匹配路由守卫（`auth.ts:224-236`） | 未匹配路径 → 500 而非 404 | 补守卫 | B §3.5-3 |
| D-E8 | 无任何限流 | 安全缺口 | 接入 common 限流插件 | B 落后清单 |
| D-E9 | 不传 apiKey（`auth.ts:145-159`，只塞 `token`） | 下游无法用 API Key 认证（**待确认**是否业务需要） | 补 `apiKey` 字段（对齐 `GatewayVerifyRequestSchema` `gateway.ts:44-58`） | B §3.5-2 |
| D-E10 | cors 忽略 `cors.enabled/origins`（`cors.ts:6-8` 恒 `origin:true`） | 配置形同虚设 | 改用 notice 版（`cors.ts:9-19`） | B §3.1 |
| D-E11 | `openapi.ts:21` 硬钉 `openapi: '3.0.0'` | 产物是 `3.0.0`，另三家 `3.0.3`（无注释说明） | 删该字段或统一 `3.0.3` | A L9 |
| D-E12 | schema compiler 未插件化（内联 `app.ts:389-390`） | 纯结构性欠债，行为无差 | 用 account `plugins/schema.ts` 形态 | A L10 |
| D-E13 | 错误入口调试日志 `log.info({error})`（`response.ts:24`） | 常态 400 也刷一份完整错误对象 | 删除；排障用 `debug` 级别 | A L7 |
| D-E14 | build 期把 `http://localhost:3000` 固化进 spec（`openapi.ts:16,29`） | 构建产物 `servers` 为占位值（运行期正确） | 默认 `'/'`（account 基准） | A L3 |

### 7.3 notice

| 编号 | 什么坏 | 影响 | 修它要改哪 | 来源 |
|---|---|---|---|---|
| D-N1 | 缺 `scripts/check-test-database-isolation.ts`，`package.json` 的 `test` 仅 `vitest run`（无 `check:test-isolation`） | 运行时闸门还在，但**没有防「闸门被改弱」的自检**（防御纵深缺口） | 下沉共享脚本并挂回 `check:test-isolation` | C #9 |
| D-N2 | `app.ts:202` `disposeGlobalConfig()` 与 disposer 内同名调用重复 | 幂等但冗余 | 按 §5 第 3 步去重 | C §5 |
| D-N3 | 无 committed `REDIS_URL`（`.env.dev` 未含） | 无 queue/cron，暂不构成问题 | 暂不处理 | C |
| D-N4 | 不传 apiKey（`auth.ts:137-151`） | 下游无法用 API Key 认证（**待确认**） | 补 `apiKey` | B §3.5-2 |
| D-N5 | 无任何限流 | 安全缺口 | 接入 common 限流插件 | B 落后清单 |
| D-N6 | cors 默认仍全放行（`isCorsEnabled()` 默认 `false`，`global-config.ts:175-177`） | 领先的是「配置生效」而非「默认收紧」；`credentials:true` + 反射任意源需收敛 | 抽到 common 时做成显式选项并收紧默认 | B §3.1 |
| D-N7 | schema compiler 未插件化（内联 `app.ts:163-164`） | 纯结构性 | 用 account 形态 | A L10 |
| D-N8 | 错误入口调试日志（`response.ts:24`） | 同 D-E13 | 删除 | A L7 |
| D-N9 | build 期 `localhost:3000`（`openapi.ts:16,28`） | 同 D-E14（运行期正确） | 默认 `'/'` | A L3 |

### 7.4 account

| 编号 | 什么坏 | 影响 | 修它要改哪 | 来源 |
|---|---|---|---|---|
| D-A1 | `rate-limit/{rate-limiter,memory-store,types}.ts` 与 `@taicode/common-server` **3.7.12 已发布版**重复（`rate-limiter.ts`/`memory-store.ts` 逐行同源；common 侧另有 `rate-limiter/redis-store.ts`）**——已在 3.7.12 基线上确认** | 代码漂移、双份维护 | 删除重复文件，改 import common；`RateLimitKeyType`/`RateLimitRule`（`types.ts:38-50`）并入 common | B §3.4 |
| D-A2 | `setAuthCookie` 未设 `sameSite`/`secure` 默认，调用点只传 `expires`（`modules/auth/basic/router.ts:86-88,198-200`、`email/router.ts:193`、`cross/router.ts:115`） | 安全缺口 | 在 common 层补可配置的 `sameSite`/`secure` 策略 | B §3.2 |
| D-A3 | `accessControls` 类型 optional（`:41-43`），另三家 required | 契约不一致 | 统一为 required | B §3.5 |
| D-A4 | `rate-limit/types.ts:32-42` 注释重复粘贴 | 可读性 | 顺手清理 | B §3.4 |
| D-A5 | 启动日志用 `console.*` 而非 `common-base/logger`（`index.ts:12-45`） | 风格落后，无结构化字段 | 改用 logger（expense/notice 形态） | C #18 |
| D-A6 | **LDAP server 启动后未释放**：`ldapServerService.start()`（`app.ts:152`）但 `onClose`（`200-212`）未调 `stop()`（方法存在：`server-service.ts:78`） | 进程/端口泄漏风险（有 `process.exit(0)` 兜底，**待确认**实际影响） | LDAP disposer 进 §5 第 1 步 | C 落后清单 |
| D-A7 | system router 未传 `runtimeInfo`（`app.ts:197`） | 硬编码 `cookieNames:['token']` | 补 `runtimeInfo` | C #17 |
| D-A8 | 404 message 为空（`response.ts:14-16` 只传 type + context） | body 为 `{"status":"NOT_IMPLEMENTED","message":"","data":null}` | 抄 expense `14-20` 的第三参 | A L6 |
| D-A9 | 错误消息无兜底（`helpers/response/index.ts:14-16`） | 大量抛错不传 message（如 `modules/organization/service.ts:58,186,292`）→ 线上 400 body `message` 为空串 | common 统一兜底（`explicit \|\| map \|\| generic`） | A L5 |

### 7.5 四家共有

| 编号 | 什么坏 | 影响 | 修它要改哪 | 来源 |
|---|---|---|---|---|
| D-C1 | `routeAccessControlsPatch` / `routerOperationIdPatch`（针对 `@scalar/fastify-api-reference` 的 `/reference` 特判）逐字重复（account `:75-78,93-96`、expense `:58-64,81-84`、notice `:52-57,74-76`、release `:71-74,89-92`） | 重复维护 | 提到 common 常量 | B §3.5-7 |
| D-C2 | hook 时机不统一：`onRequest`（account `:172`、release `:160`）vs `preValidation`（expense `:224`、notice `:232`） | 对「body 畸形 + 未认证」返回 401/400 顺序不同 | 统一固定一种 | B §3.5-10 |
| D-C3 | `expectOperationIdFromRequest` 抛错类型：account 抛类型化 `SystemError('CONFIGURATION_ERROR')`（`:110`）；其余抛裸 `Error`（expense `:98`、notice `:90`、release `:106`） | 被 response handler 兜成 500，行为接近 | 统一为类型化 | B §3.5-8 |
| D-C4 | 公开接口在文档里也被标 `bearerAuth`（如 `/auth/email/sign-up`；根 `security:[{bearerAuth:[]}]`，`op.security=undefined`） | 文档误导 | 统一路由级 security 声明 | A O7 |
| D-C5 | `@taicode/auth-sdk` `1.0.8`（下游）vs account `1.0.9` | 轻微滞后（**待确认**有无行为差异） | 统一版本 | B §3.6 |
| D-C6 | 跨服务调用配置字段名不一（expense `private.accessKey/secretKey`、notice `private.secretKey/secretValue`、release `accountConfig.accessKey/secretKey`） | 漂移 | 抽 common 时统一 | B §3.6 |
| D-C7 | schema compiler 未插件化（expense/notice/release，见 D-E12/D-N7） | 纯结构性 | 统一 account 形态 | A L10 |
| D-C8 | 四家错误消息无兜底（除 expense，见 D-A9/D-N/D-R） | 空 message | common 统一兜底 | A L5 |

---

## 8. 分期实施计划（P1~P4）

> 通用节奏（决策 #16）：**每期先在 notice（最小）验证，再推 account**；**限流/错误响应这类风险项拿 release 试点**（它欠债最多，变好方向明确）。

### P1 — boot / shutdown

- **改什么**：新建 `packages/server/source/app/`，落 `defineServer()` 的 15 步骨架 + 7 步关闭次序 + `loadEnvFiles()` 独立导出；**先只搬「机制」**，hook 默认实现与现状逐字对齐。
- **风险**：顺序偏差会牵动全部四家（锁步，见 §9）；`loadEnvFiles` 与既有 `config()` 并存期可能双重加载。
- **验收方式**：notice 与 account 用 `defineServer()` 替换 `app.ts` 后，`pnpm test` 全绿 + 启动/关闭日志与现状逐步骤一致；openapi-build 产物不变。
- **试点仓**：**notice**（最小、资源少）→ **account**。
- **依赖**：需先确认发布基线（§10-1）。
- **P1 落地决策（已拍板，对应提案 §10）**：**10-1** `database` 只占第 3 步 + §5-7（第 5/6 步归调用方）；封闭集合内无默认实现的模块（`context`/`response`/`cors`/`schema`/`rate-limit`/`auth`/`openapi`）须由调用方显式 `false`。**10-2** 签名 `defineServer<Db = unknown, S = unknown>(options: DefineServerOptions<Db, S>)`，`Db` 由 `database` 模块 `createClient` 返回类型推断，调用方不写 `as PrismaClient`。**10-3** `openapi-build` 在 P1 不跳过第 3/4 步（沿用现状），P2 再切 §4.3。**10-4** `loadEnvFiles()` 的解析器用 `dotenv`（与四家现状逐字一致），不用 `node:util` 的 `parseEnv`。**10-5** 过渡期报错按模块**真实阶段号**（`openapi`=P2、`auth`=P4、其余=P3），`PENDING_MODULES` 是 `名字 → 阶段号` 映射。**10-6** `database` 强制显式提供（`createPrismaDatabaseModule({...})` 或 `false`），无空实现兜底。

### P2 — `openapi-build` 与 openapi 生成

- **改什么**：统一 `mode: 'openapi-build'` 跳过集合（§4.3）；落 openapi 基座（transform、`securitySchemes.bearerAuth`、`/reference` + `/reference/openapi.json`、`onListen` 日志）+ `serverUrl` 默认 `'/'`（修 D-E14/D-N9/D-R3）；`version` 默认 `pkg.version`（修 D-R4）。
- **风险**：改 `servers` 语义会影响 console 的 try-it 与生成客户端（A §4.4-4）；release 的 console 产物与 source 是否同源未验证。
- **验收方式**：四家 `console/build/openapi.json` 的 `servers[0].url` 与 `info.version` 符合预期；`/reference` 与 `/reference/openapi.json` 两条路径可拉取；无 DB 依赖可构建。
- **试点仓**：**notice** → **account**；**release 作为「openapi 生成错误」的试点**（它 build/运行期都错）。

### P3 — response / cors / schema

- **改什么**：`response.ts`（expense 基准）+ 错误消息兜底机制（修 D-A9 等）+ 404 骨架（修 D-R1/D-A8）+ `database` 模块（默认 Prisma 实现，生成 client 经模块参数注入；错误分类内化为模块 `classifyError`，见 §3.3/调研 D）+ `schema` compiler 插件（account 形态，修 D-E12/D-N7/D-C7）+ `cors`（notice 基准，修 D-E10/D-N6）。
- **风险**：错误响应是外部契约（§6）；release 的 D-R2（400 变 500）与 D-R1（信封破坏）是**最高风险项**；`cors` 收紧默认可能改变现网行为（D-N6）。
- **验收方式**：错误响应 body 字节级与基准一致（先保持兜底表留空）；单测覆盖「无 message 的 UserError → 兜底文案」；四家 `status` 分支客户端回归；cors 行为仅在配置启用时生效。
- **试点仓**：**release 试点 response/错误响应/限流**（欠债最多、变好方向明确，可一次性修 D-R1/D-R2/D-R12/D-R13）；cors/schema 先 **notice** → **account**。

### P4 — auth（只抽机制）

- **改什么**：抽下游 auth 骨架（notice 版为基准）：`extractTokenFromRequest`、`expectAccessControlsFromRequest`（含 `/reference` 补丁常量，修 D-C1）、`expectOperationIdFromRequest`、`getGatewayVerifyRequest`、hook 时机统一（修 D-C2）、`decorateRequest('user'/'token')`、错误码映射、`onReady` 自注册；暴露为 `createAuthPlugin({ verifyToken, loadPermissions })`，**权限点留在各服务**。
- **风险**：hook 时机统一会改变 401/400 顺序；apiKey 是否下发给下游未定（D-E9/D-N4，**待确认**）；account 是 provider，必须支持 API Key / 安全码链路，不能被「统一」抹平（B §3.5-1）。
- **验收方式**：notice 的 OPTIONS 跳过 / 未匹配路由守卫 / 未初始化语义可回归；release 替换后 5 处守卫/映射缺陷（D-R7/D-R8/D-R9/D-R10/D-R11）全部消除；`auth.test.ts` 通过（account `auth.test.ts:216`、notice `auth.test.ts:30,50,72`）。
- **试点仓**：**release 试点**（落后最多，替换即补齐 5 处缺陷）→ **notice** → **account**；限流插件（修 D-R12/D-E8/D-N5）同以 release 试点。

### P3/P4 内部迁移顺序（风险从低到高，A §4.4 + B §5.3 合并）

1. `schema.ts`（零行为变化）
2. `cors`（以 notice 为基准；先保持「配置未启用＝全放行」现状语义，收紧留独立变更）
3. `createSuccessResponse` / `createErrorResponse`（先保持字节级输出不变，兜底表留空）
4. `response` 404 + error handler（此时才引入 `database` 模块的默认 Prisma 错误分类）
5. `rate-limit`（先让 account 用 common core 去重 D-A1，再把插件下发给另外三家——**目前最大的安全缺口**）
6. `auth` 下游骨架（先 release 试点）
7. `openapi`（最后做，因改 `servers` 语义影响 console try-it 与生成客户端）
8. 统一 `/reference` 补丁常量与 hook 时机

---

## 9. 风险与缓解

### 9.1 「锁步升级」：改错四个一起挂（主风险）

| 风险 | 缓解 |
|---|---|
| `defineServer()` 有 bug → 四个服务同时故障 | 四期均**先在 notice 验证再推 account**；每仓保留旧 `app.ts` 直到该期验收通过再切 |
| 顺序契约（15 步 / 7 步）被 hook 打乱 | 骨架顺序写死不可 hook 重排；hook 只能注入到 §4.1 标注位置 |
| 契约漂移（信封/状态码/路径） | §6 红线 + 契约测试（错误响应字节级比对、`/reference` 拉取、生成客户端 `status` 分支回归） |
| 立即回滚能力 | 保留 escape hatch：各服务可临时不用 `defineServer`（因为返回原生 Fastify 实例，替换粒度可控）；`mapStatus` 默认关闭 |
| ~~版本线混乱~~ **已解决** | 基线定为 `origin/main` `3.7.12`；本地仓已更新对齐（§10-1）。教训：抽取前必须先确认「源码树」与「服务实际解析到的版本」是否同一线 |

### 9.2 其它风险

| 风险 | 缓解 |
|---|---|
| 生成 client 跨仓不可从 common 引用（决策 #8） | `database` 模块**默认 Prisma 实现** + 生成 client 经模块参数注入；错误分类用各仓自己那份命名空间（§3.3、调研 D）；先在 P3 response 落地时验证 |
| `UserError.is()` vs `instanceof`（决策 #9） | common 内部统一 `.is()`；加单测覆盖「跨包定义类 + common 捕获」 |
| `fastify-plugin` 包裹打穿封装（决策 #3） | code review 强制：`defineServer` 内不出现 `fastify-plugin` |
| release D-R2 已把 400 变 500，不修则 P3 验收被污染 | **P3 前置**：先修 D-R1/D-R2 再验 response |
| cors 收紧默认改变现网 | 先保持「配置未启用＝全放行」，收紧留独立变更（B §5.3-2、D-N6） |
| release 版本落后一个大版本（D-R6） | 抽 common 前先升级 release 的 `fastify-type-provider-zod` / `fastify` |
| 权限点被误抽进 common | 严守决策 #7；common 只提供「扫 swagger → 调 registerPermissionOperation + `config.accessControls` 契约」机制 |
| env 与既有 `config()` 并存双重加载 | `loadEnvFiles()` 与各仓 `config.ts` 迁移同步进行；P1 验收涵盖 env 解析结果比对 |

---

## 10. 待确认事项（三份报告合并）

> **P1 落地决策已拍板（详 §8 P1 节）**：10-1 `database` 只占第 3 步 + §5-7，无默认实现的模块须显式 `false`；10-2 `Db` 由 `database` 模块推断；10-3 `openapi-build` 在 P1 不跳过第 3/4 步；10-4 env 解析器用 `dotenv`；10-5 过渡期报错按模块真实阶段号（P2/P3/P4）；10-6 `database` 强制显式提供（模块或 `false`）。

| # | 待确认 | 来源 |
|---|---|---|
| 1 | ✅ **已解决（2026-10-26 复核）**：基线取 **`origin/main` `3.7.12`（`8bce3fa`）**，不是本地旧 `3.x` 分支（`68d986c`，包版本仍 `3.1.0`，且该分支 107 个「独有」提交几乎全是 auto-task 健康检查文档噪音）。本地 `main` 已 ff 对齐。3.1.0 树缺 `redis-cache` / `context` / `rate-limiter/redis-store`，相关结论已按 **§2.4** 修正 | A §5、B §6、C §8-1 |
| 2 | `release` 的 `console/build/openapi.json` 与 `source` 是否同一次构建产物未验证（版本号与 `config.ts:49` 默认值一致，倾向同源，但严格只能说「产物与源码默认值一致」） | A §5 |
| 3 | 四家 `openapi-build` 模式是否还有别处依赖 DB（本次只核对 `initGlobalConfig`/`initClients`/cache 三处，auth 的 `onReady` 已确认会跳过） | A §5 |
| 4 | expense/notice/release 不向网关下发 `apiKey`：业务上确实不需要，还是只是没同步？（倾向滞后） | B §3.5-2、B §6 |
| 5 | `@taicode/auth-sdk` `1.0.8`（下游）vs `1.0.9`（account）是否存在行为差异 | B §6、B §3.6 |
| 6 | release 的 `NoLoginRequired` 短路写法（`auth.ts:162-167`：只在 account 未配置时才短路，与其余三家语义不同）是刻意为之还是历史遗留 | B §3.5-4、B §6 |
| 7 | account 未在 `onClose` 调 LDAP `stop()` 是否会真正导致进程/端口泄漏（`index.ts` 有 `process.exit(0)` 兜底，未实际起服验证） | C §8-2、C 落后清单 |
| 8 | release `initClients` 的 try/catch 是否掩盖了「配置缺失」的真实故障（未追调用点） | C §8-3 |
| 9 | release `userErrorStatus` 里残留的旧码（`INVALID_VERSION_FORMAT`/`CONTENT_NOT_FOUND` 等 `errors.ts` 已不存在的码）是否属「旧码残留」（需查 git 历史）——报告标注「此处置信度：高」 | A L2 |
| 10 | ✅ **已解决（2026-10-26）**：采用**模块化装配**——数据层是一个**可跳过、可整体替换**的 `database` 模块，**默认实现为 Prisma**；common 允许依赖 Prisma 类型，但**生成的 client 由各仓经模块参数注入**、错误分类用各仓**自己那份**命名空间（跨包 `instanceof` 不可靠，决策 #9）。非 Prisma 栈不注册默认模块、注册自己的 `database` 模块（同 port）。**不再采用**早前「`mapDatabaseError` 顶层唯一 hook / 否掉 Prisma 命名空间」的作废结论。详见 `research/D-modular-architecture.md` | A §4.2、本文 §3、**调研 D** |

---

## 附：文件清单

- 本设计：`product/designs/create-server/design.md`
- 事实来源：`product/designs/create-server/research/{A-response-openapi,B-plugins-auth,C-bootstrap-config,D-modular-architecture}.md`
- 目标新增：`packages/server/source/app/`（映射导出 `@taicode/common-server/app` → `packages/server/output/app/index.js`）
- 只读对象：`/home/openclaw/Project/taicode/{account,expense,notice,release}`（全程未改动）
