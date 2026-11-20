# 服务框架设计：定义 / 启动 / 出文档，三件事分开

> 本文是**当前有效设计**（不含任何历史版本链）。证据与调研在旁证目录，本文只引用、不复述：
> `research/{A,B,C,D}.md`（v1 调研）、`research/{E,F,G,H}.md`（后续补充）、`proposals/N1-define-server-slots.md`、`proposals/N2-define-server-interface-types.md`、`proposals/P1-boot-shutdown.md`（已废弃）。
>
> **语义基准（与 `packages/server/source/core/types.ts` 逐字一致）**：三入口 API（`defineServer` / `startServer` / `generateOpenApi`）、框架**固定加载 env** + 用户提供 `config(ctx)`、`ServerConfig` **一个身份块 `app: AppIdentity` + 六个工厂槽位（`resources` / `config` / `clients` / `services` / `middlewares` / `routers`）**、`routers` **必填**、`middlewares` 为**有序数组（数组位置即注册序，`MiddlewareUnit` 自带名字）**、core **锁定**（`schema` / `response` / `cookie` / `openapi` / `logging`）、错误契约**强制**（复用 `@taicode/common-base` 的 `UserError` / `SystemError`，框架只做状态码映射，不可配置）。
>
> 四个业务仓（`account` / `expense` / `notice` / `release`）+ `observai` **全程只读**。

---

## 1. 目标与要解决的问题

**目标**：把 5 个服务仓重复的 Fastify 启动骨架、横切能力、配置加载抽进 `@taicode/common-server`，让每个服务**声明一个服务**，而不是**组装一个服务器**。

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
| **D1** | 默认就在函数里，不在配置里 | 每个横切能力都是一个工厂函数，**零参数或仅需 ctx 调用即完整可用**（`createCorsMiddleware(ctx)`）；不存在「框架没做完，所以你必须写 `false`」这种状态 |
| **D2** | 单一 `ctx`，全 hook 统一签名 | 所有槽位都是 `(ctx) => ...`，`ctx` 是同一对象的分阶段视图。加依赖不改签名 |
| **D3** | 配置只给一个方法 | `defineServer` 只要求 `config: (ctx: ConfigContext<NoInfer<R>>) => C`；env 由框架按固定约定加载，`config` 的调用、**重跑（自动刷新）**与释放登记全部由框架管理（**首份在装配期加载，之后由框架按内部固定节拍（60s）自动重跑，或由 `refreshConfig(app)` 手动触发；每次成功都原子替换整份配置，`ctx.config` 是稳定的 Proxy 活视图**，见 §10-13）；`ctx`（`ConfigContext`）是**配置尚未就绪时的可见视图**，= `env + log + disposer + ctx.resources`（资源包挂在 `ctx.resources` 上）（§3.1 / §3.2 / §6） |
| **D4** | 配置分层：env 管「怎么连」，数据库管「怎么跑」 | 基础设施连接（Postgres / Redis / 端口）只走 env；业务运行配置统一从数据库（`SystemConfig`）加载 |
| **D5** | 命名不用缩写 | 标识符全拼（`requestId` / `database` / `configuration` / `resources`）；HTTP header 用 kebab-case 全拼（`x-request-id`）。仅第三方既定名（`pino` / `jsonc`）例外；类型参数同样固定为 `R` / `C` / `S` 三名 |
| **D6** | 公共契约不接触框架内部 | 结构上：公共 ctx 只提供 `AppInstance`（带 `ZodTypeProvider` 的 `FastifyInstance` 别名，见 §3.2）与 `LoggerLike`；中间件以 `(app: AppInstance) => void \| Promise<void>` 实现，注册后不再暴露内部钩子名 |
| **D7** | 错误契约强制，不可配置 | 错误类型**复用 `@taicode/common-base` 的 `UserError` / `SystemError`**（单一来源，业务从 base 导入），框架**不重复实现错误类**；框架只负责**状态码映射**（`UserError`→400 / `SystemError`→500）与响应信封，不存在错误类工厂或状态码映射配置 |
| **D8** | services 禁止相互依赖，顺序由声明决定 | 生命周期单元只声明可选 `name`（**无 `dependsOn`**）；`services` **不得相互依赖**，顺序语义只有「按对象声明序 `init`、倒序 `dispose`」（`middlewares` 按**数组位置**）；`name` 只用于**错误定位 / 日志跟踪**（§4.1 / §7.1） |
| **D9** | 配置前资源从 env 引导，业务配置可来自数据库 | `DATABASE_URL` / `REDIS_URL` 等连接串由**引导期 helper 在配置前**从 env 读（固定约定；`resources` 里调用），用于构造资源包（如 `database` / `redis`），**不**取自 `config` 返回值；`config` 只产出**业务配置值**（可读 env，亦可经资源包里的 `database` 读库），其入参 `ConfigContext` 已带资源包（`ctx.resources`），避免「配置需 database、database 需配置」的循环依赖（§3.1 / §3.2 / §6） |

一句话：**旧设计让每个服务「组装一个服务器」；本设计让每个服务「声明一个服务」。**

### 2.1 概念定位：core 与「服务仓声明的东西」

`create-server` 里只有一条硬分界，判断依据是**谁拥有、能否替换**：

| | 内容 | 谁拥有 | 能否替换 | 何时构造 |
|---|---|---|---|---|
| **core**（框架机械） | `schema` / `response` / `cookie` / `openapi` / `logging`（+ `requestId` + 5 条系统路由） | **框架** | ❌ 既不能替换也不能修改 | `createFastify` 之后立即装配 |
| **服务仓声明的东西** | `resources` 产出的资源（`database` / `redis` / `cache`）、`clients` 产出的外部客户端、与 `services` 产出的业务单元 | **服务仓** | ✅ 可整体替换、可增删 | `resources` 在 `config` **之前**；`clients` / `services` 在 `config` **之后** |

**唯一分界**：core 锁定；除此以外的一切都由服务仓自己声明、自己构造，框架只提供工厂与接线位（`resources` / `config` / `clients` / `services` / `middlewares` / `routers`）。

**`database` / `redis` / `cache` 不在 core 里**：框架不持有它们；`redis` / `cache` / `database` 客户端均由各仓在 `resources` 中自行构造（§3.1 / §3.2）。**外部服务客户端也不在 core 里**：由各仓在 `clients` 中自行构造（它们需要 `config` 才能拿到地址 / 凭证）。

**「框架提供的工厂」不等于 core**：core 的判据是「框架替你**强制**、你**不能**替换」，不是「框架写了这段代码」。所以查询 / 列表 / 统计 / 信封这些 zod 工厂尽管也在本包里，却**不在 core**（`source/schema/`，§3-8）——业务完全可以不用它们、自己写 zod schema，不会有任何机制失效。住进 core 的唯一后果是让人误以为必须照抄。

---

## 3. 对外 API

使用者只接触以下几类导出（包根 `packages/server/source/index.ts` = `core` + `schema` + `redis` + `redis-queue` 四个出口的并集；`core/index.ts` 逐项列举，不写 `export *`）：

1. `defineServer()` / `startServer()` / `generateOpenApi()`（定义 / 启动 / 出文档）+ `refreshConfig(app)`（手动重跑 `config` 工厂，§10-13）
2. **测试入口**：`createTestServer()` ——**唯一**的测试对象构造器。测试连哪个库、跑哪几道闸门、按什么顺序结算、store 预置数据怎么装载与重置，全部是它内部的步骤，调用方只拿结果（`app` / `env` / `stores` / `configs` / `clients` / `services` / `log` / `reset` / `reprovision`）
3. `createCorsMiddleware()` / `createAuthMiddleware()` / `createRateLimitMiddleware()`（**标准**中间件工厂，只在要改默认行为时出现）；`defineResource()`（给第三方资源对象包一层 `setup` / `dispose`，§4.4）；`createRedis()` / `createCache()`（请求期 Redis / 缓存 helper，在 `resources` 里自行构造；它们由**包根**的 `redis` 出口提供，不在 `core` 出口里）
4. **错误类型不在本包导出**：`UserError` / `SystemError` 复用 `@taicode/common-base`，业务直接从 base 导入并抛出二者（框架只负责状态码映射与信封，§5.1）
5. `loadRuntimeEnvironment()`（`startServer` / `createTestServer` 覆盖不到的**工具进程**的唯一 env 出口，如 `prisma.config.ts` / `scripts/*.ts`；层名 / 顺序 / 覆盖规则不导出）
6. `@taicode/auth-sdk`：服务凭证签名用它的 `signToken`（**不转出、不复刻**：签名是跨仓契约，account 验签用同一套实现，框架自己再写一份就是多一处需要同步的副本）。**鉴权提供方的路径与地址同样不在导出里**——它们是业务契约，由各仓自己的 `AuthClient` 实现持有
7. 类型：分阶段 ctx（`ResourcesContext` / `ServiceContext` / `MiddlewareContext`）、中间件（`MiddlewareUnit`）、资源单元（`ResourceUnit`）、请求上下文（`RequestContext`）、鉴权（`AuthClient` / `AuthVerifyMetadata`）、路由 schema 契约（`RouterSchemaTypeRegistry` / `RouterPermission` / `RouterPermissionItem` / `BuiltInPermissionKey`）
   - `RouterSchemaTypeRegistry` 是**唯一「没人 import 但必须导出」**的名字：业务仓用 `declare module '@taicode/common-server'` 做接口扩展，声明合并要求它出现在根 `.d.ts` 里。
   - 其余装配期形状（`AppEnv` / `AppInstance` / `ClientsView` / `ConfigContext` / `LoggerLike` / `Middleware` / `MiddlewareEntry` / `PermissionsConfig` / `PermissionRoleDefinition` / `ResourcesView` / `RouterContext` / `AuthVerifyInput` / `AuthVerifyResult` / `AuthVerifyPayload` / `RegisterPermissionOperationsPayload` / `AuthMiddlewareOptions` / `TestServiceContextOptions`）**不再导出**：业务永远只是「把字面量交给框架函数」，从不手写这些类型。
8. **路由 schema 工厂分两处**，判据见 §2.1：
   - `routerSchema()` 属 **core**（`core/modules/schema/router-schema.ts`）：它是 `installRouteSchemaGuard` 的**对偶**——守卫强制每条路由带 `x-permissions`，而只有它会产出该字段。把生产者挪出 core，守卫就变成「只提要求、不提供手段」。
   - 查询 / 列表 / 统计 / 模糊检索与响应信封（`queryParamsSchema` / `queryResultSchema` / `listParamsSchema` / `listResultSchema` / `rangeQueryParamsSchema` / `rangeQueryResultSchema` / `statisticQueryParamsSchema` / `statisticQueryResultSchema` / `fuzzQueryParamsSchema` / `fuzzQueryResultSchema` / `responseSchema`）属 **`schema` 出口**（`source/schema/`，subpath `@taicode/common-server/schema`）：纯 zod 约定，**零运行时机制**，业务不用它们、自己写 zod schema 不会让任何机制失效。`core` 的语义是「不可替换」，把可选约定塞进去会让人误以为必须照抄。
   - 两者都从**包根**转出，所以下游 `import { queryParamsSchema } from '@taicode/common-server'` 的写法不受影响；`responseDataSchema` 是 `responseSchema` 的内部积木，**两个出口都不导出**。
  - subpath 取名为 `./schema`（与既有的 `./redis` / `./redis-queue` 对齐），**不叫 `defined-schema`**：后者是英语过去分词，读起来像「已被定义的 schema」，描述的是一份产物而不是一类约定。

> **导出原则**：只导出调用方**真的需要握在手里的东西**。能被封装成「一个函数做完」的步骤，就不要拆成若干个函数导出——一旦导出，调用方就要负责调用时机与顺序，而**顺序本身就是安全属性**。测试库的闸门、schema 派生、`DATABASE_URL` 回写都属于这种情况：它们是 `createTestServer()` 的内部步骤。

> 出口**逐项列举**，不写 `export *`：`export *` 会把「顺手多写一个辅助函数」自动升格成公开 API，而且没人会注意到。列举之后新增导出必然是一次显式编辑，写的人得先回答「谁会 import 它」。框架内部互相消费的（`createErrorResponse` / `ResponseEnvelope` / `SuccessResponse`、`extractPermissionCatalog` / `extractPermissionOperations` / `PermissionCatalog` / `PermissionOperation`、`responseDataSchema`、`CompiledStoreSeedDefinition`、`types.ts` 里的装配期形状）一律不出现——它们在各自模块里照常可用，只是不再对外承诺。`core/index.ts` 因此**不转出 `schema` 出口的任何一个工厂**：它的导出就是「core 拥有什么」的清单，把别人的东西列进来等于虚报边界。

> barrel 只再导出**被业务代码实际 `import` / `export … from` 过**的符号。其余此前导出过的名字（`isServer` / `SERVER_BRAND` / `defaultMiddlewares` / `createContextMiddleware` / `loadRuntimeEnvFiles` / `resolveConfigEnv` / `DEFAULT_LOG_LEVEL` / `REQUEST_ID_HEADER` / `DOC_SPEC_ROUTE` / `signServiceToken`，以及 `ServerConfig` / `Server` / `AppIdentity` / `RouterSchema` 等内部类型）**不再**从包根再导出；需要的仓内自行实现或从内部模块引用。

配置层不再是独立 API：**env 由框架固定加载**，业务配置由 `defineServer({ config })` 里的一个方法提供（§3.1）。

`defineServer()` 不是启动函数，它是**纯定义**：产出一个 `Server` 对象，不建连、不起服务。启动是另一个函数的事——同一份定义可同时喂给「启动」与「出 spec」。

### 3.1 配置层：框架固定加载 env + 用户提供 `config`

> 旧设计的 `defineConfig()` / `preset.*` / `ConfigModule` 已**删除**——配置层不再让调用方声明 env schema，也不再产出 `config` 对象。

**① env：框架固定加载（用户不声明）**。框架在 `startServer` **最早阶段**按固定约定加载 env，调用方不介入：

| 行为 | 固化值 |
|---|---|
| 分层 | `.env.dev` < `.env` < `.env.local`，**外部进程注入最高**；`ENV=test` 时追加 `.env.test` < `.env.test.local`；`createTestServer` **无条件**叠加测试层（§7.4） |
| 解析器 | `dotenv`（多行值 / 引号转义 / `export` 前缀语义与现状逐字一致） |
| 固定读取约定 | `ENV` / `API_PORT` / `LOG_LEVEL` / `DATABASE_URL` / `REDIS_URL`（`ConfigEnv` 无索引签名，拼错即编译错误） |
| 端口 | 只读 `API_PORT`，**绝不回退 `PORT`**（`PORT` 属 nginx） |
| `debug` | 由 `ENV === 'development'` 派生（不读 env，也不控制日志开关） |
| 出 spec | `generateOpenApi` **不加载 .env 文件**，只用 `resolveConfigEnv()` 读进程已注入的值 |
| 工具进程 | `prisma.config.ts` / `scripts/*.ts` 等**构建工具进程**不受 `startServer` 覆盖，须显式调用 `loadRuntimeEnvironment()` |

**② config：用户只提供 `config`**。业务运行配置（原 `globalConfig`）统一由 `defineServer` 的 `config: (ctx: ConfigContext<NoInfer<R>>) => C` 提供；框架负责调用（仅 `startServer` 路径）并把结果**直接作为 `ctx.config`** 交给 `services` / `middlewares`（`routers` 拿不到配置，见 §6）。**配置是可刷新的快照**：首份在装配期加载，之后由框架按**内部固定节拍**（60s，应用不可配置）自动重跑 `config` 工厂，或由调用方 `refreshConfig(app)` 手动触发；每次成功的重跑**原子替换**整份配置值，因此 `services` / `middlewares` 通过 `ctx.config`（**稳定的 Proxy 活视图**）读到的永远是最新一份（§10-13）。入参 `ctx` 是**配置尚未就绪时的可见视图**（`ConfigContext` = `env` / `log` / `disposer` / `resources`），**不含** `config` / `services` / `app`；函数内可直接读 `process.env`（env 已由框架加载好），也可经 `ctx.resources.database` 读库。

**连接串在配置前由 `resources` 直接读 env**：`DATABASE_URL` / `REDIS_URL`（及等价连接参数）由 `resources` 在**配置前**直接从 env 读（固定约定；`redis` / `database` 客户端均由各仓在 `resources` 内自行构造），用于构造资源包，**不**取自 `config` 返回值；故 `config` 的 `ctx` 已带上构造好的资源包，既不循环依赖，又能让业务配置从数据库加载（D9）。

**③ 各仓现在手写、本设计不再需要的内容**：

| 现状（各仓手写） | 本设计 |
|---|---|
| `load-env.ts`（三仓 md5 相同、`expense` 缺失） | 框架在 `startServer` 最早阶段固定加载 env |
| `getPortFromEnv()` / `DEFAULT_INTERNAL_PORT` | 固定读取 `API_PORT`（不回退 `PORT`） |
| `resolveDatabaseUrl()` 等约 70 行连接串解析 | 收敛进 `resources` 自身（从 env 读 `DATABASE_URL` / `REDIS_URL`，在**配置前**引导）；`config` 只管业务配置值 |
| `resolveRedisUrl()` / `resolveCachePrefix()` | 连接串同上（各仓在 `resources` 内从 env 读）；`cache` 前缀由调用方给出（惯例 `<service>:`，§3.2） |
| `global-config.ts`（294～415 行/仓） | 由 `config()` 返回值 `C` 取代；各服务只留专属值 schema（文件不删） |
| `config/index.ts` 的 `export const config = loadConfig()` | `defineServer({ config })` |

> **红线**：`generateOpenApi` 全程**不得要求配置有效**——不 `await config()`、不要求 `DATABASE_URL` / `REDIS_URL` 有效（与 CI / Docker 无 prod 配置一致；结构性保证见 §3.2 规则 A / B）。

`config` 的调用由框架固定（首份加载 + 自动重跑节拍 + 手动 `refreshConfig`；无重试参数面、无自定义轮询实现，见 §10-2 / §10-13），`defineServer` **不提供**覆盖面——**连节拍本身也是框架内部的**，应用侧没有任何旋钮（与「core 无参数面」同一口径）。

### 3.2 `defineServer()` / `startServer()` / `generateOpenApi()`

| 函数 | 做什么 | 返回 |
|---|---|---|
| `defineServer(config)` | **纯定义**，不建连、不起服务，只把配置包成 `Server` | `Server<R, C, S>` |
| `startServer(server)` | 真正跑起来：构造资源、加载配置、建服务、装中间件、注册路由、ready、**listen**、装信号 | `Promise<FastifyInstance>` |
| `generateOpenApi(server)` | 只出 spec，跑到能拿到 schema 就停 | `Promise<OpenApiDocument>` |
| `refreshConfig(app)` | **立刻**重跑一次 `config` 工厂（自动节拍之外的显式入口）；成功原子替换、失败抛给调用方；非本框架装配的实例 / 出 spec 实例抛 `SystemError('CONFIG_UNAVAILABLE')`（§10-13） | `Promise<void>` |
| `createTestServer(server)` | 与 `startServer` **同一套步序**，只差三处：装配前的防生产运行强制检查（env 强制叠加测试层 + 两道 DB 闸门 + 改写连接串）、**不 listen**（用 `inject`）、**装载 store `seeds` 预置数据并给出 `reset()` / `reprovision()`** | `Promise<TestServer>` |

```ts
import { createAuthMiddleware, createCorsMiddleware, defineServer, generateOpenApi, startServer } from '@taicode/common-server'

/** 资源包形状（resources 返回值；⚠️ 必须显式标注返回类型）*/
interface AccountResources {
  database: PrismaClient
  cache: AccountCache
}

/** 一份定义，两个入口共用；泛型 R / C / S 全部由工厂返回类型推导 */
export const server = defineServer({
  app: {
    service: 'account',                       // 权限注册键 / cache 前缀 / 日志标签（非 env 派生）
    title: 'Taicode Account Service',
    version: pkg.version,                     // 必填；openapi + 权限注册用；建议从 package.json 读入；不得从 env / 数据库推导
  },
  // 统一引导块：构造资源包（仓内 `createResources(ctx)`：读 env、惰性包装 redis / Prisma，只构造不建连）；在 config 之前执行
  // ⚠️ 返回值必须显式标注返回类型（否则资源实现回调参数吃隐式 any）
  // ⚠️ 各仓自行构造 Prisma 客户端（框架不提供 Prisma 工厂）：适配器经构造参数注入；
  //    `?schema=` 是 Prisma 约定，pg 不认、会静默丢弃 → 必须转成 `options: '--search_path=…'`
  resources: (ctx): AccountResources => createResources(ctx),
  config: (ctx) => ({                     // 唯一需要提供的配置方法；ctx: ConfigContext<R>（env 已加载、资源包已在 ctx.resources）
    server: { domain: process.env.SERVER_DOMAIN },
    cors: { origins: [] },
    // 本仓是签发方，没有下游 account：不配 `account` 键
  }),

  // 中间件：**有序数组**，数组位置即注册序（**必填**，无默认预设）；标准工厂返回具名单元
  // account 是签发方：实现 `AuthClient` 走进程内调用（不绕 HTTP 回自己），注入给 `auth`。
  middlewares: (ctx) => [
    createCorsMiddleware(ctx),
    createAuthMiddleware(ctx, { client: createInProcessAuthClient(ctx) }),
  ],

  services: (ctx) => createServices(ctx.resources.database, ctx.resources.cache),
  routers: (ctx) => {
    ctx.app.get('/config/domain', () => ({ domain: 'example.com' }))
    // ... 其余业务路由
  },
})
```

```ts
// source/index.ts —— 跑服务
import { startServer } from '@taicode/common-server'
import { server } from './server'

startServer(server).catch((error) => { console.error(error); process.exit(1) })
```

```ts
// build/openapi-gen.ts —— 只出 spec（不再需要 createApp + app.swagger()）
import { writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { generateOpenApi } from '@taicode/common-server'
import { server } from '../source/server'

const spec = await generateOpenApi(server)
const outputDir = join(process.cwd(), '../console/build')
await mkdir(outputDir, { recursive: true })
await writeFile(join(outputDir, 'openapi.json'), JSON.stringify(spec, null, 2))
```

```ts
// source/routers/*.ts —— 路由内抛出错误（错误类复用 base，不在 ServerConfig 配置）
import { UserError, SystemError } from '@taicode/common-base'
throw new UserError('INVALID_TOKEN', undefined, 'token 无效')          // → 400
throw new SystemError('DATABASE_UNAVAILABLE', undefined, '数据库不可用')  // → 500
```

**完整签名（逐字取自 `packages/server/source/core/types.ts`）**：

```ts
export interface AppIdentity {
  readonly service: string   // 权限注册键 / cache 前缀 / 失效通道前缀 / 日志标签
  readonly title: string
  readonly version: string   // openapi `info.version` + 权限操作自注册；建议从 package.json 读入；必填、无默认
}

/** defineServer() 入参：一个身份块 + 六个工厂槽位（键顺序=分层） */
export interface ServerConfig<R, C, CL, S, E = object> {
  app: AppIdentity
  resources: ResourcesFactory<R, E>                                                 // (ctx: ResourcesContext<E>) => R
  config: ConfigFactory<NoInfer<R>, C, E>                                           // (ctx: ConfigContext<NoInfer<R>, E>) => C
  clients: ClientsFactory<NoInfer<R>, NoInfer<C>, CL>                                // (ctx: ClientsContext<R, C>) => CL
  services: (ctx: ServiceContext<NoInfer<R>, NoInfer<C>, NoInfer<CL>>) => S & ServicesShape<S>
  middlewares: MiddlewaresFactory<NoInfer<C>, NoInfer<S>, NoInfer<CL>>              // (ctx: MiddlewareContext<C, S, CL>) => MiddlewareEntry[]
  routers: RoutersFactory<NoInfer<S>, NoInfer<CL>>                                  // (ctx: RouterContext<S, CL>) => void | Promise<void>
}

export const SERVER_BRAND = 'taicode.server'
export type Server<R, C, CL, S, E = object> = ServerConfig<R, C, CL, S, E> & { readonly __brand: typeof SERVER_BRAND }

export function defineServer<R, C, CL, S, E = object>(config: ServerConfig<R, C, CL, S, E>): Server<R, C, CL, S, E>
export function isServer(value: unknown): value is Server<unknown, unknown, unknown, unknown>
export function startServer<R, C, CL, S, E>(server: Server<R, C, CL, S, E>): Promise<FastifyInstance>
export function generateOpenApi<R, C, CL, S, E>(server: Server<R, C, CL, S, E>): Promise<OpenApiDocument>
export function createTestServer<R, C, CL, S, E>(
  server: Server<R, C, CL, S, E>,
): Promise<TestServer<R, C, CL, S, E>>

// 测试入口只有**一个**参数：没有 options，也就没有「半个生产」的配置入口
export interface TestServer<R, C, CL, S, E> {
  readonly app: FastifyInstance          // 原生实例（已 ready()，用 inject）
  readonly env: AppEnv<E>                // 装配后的 env 快照（DATABASE_URL 已是 *_test）
  readonly resources: ResourcesView<R>
  readonly config: Awaited<C>            // **稳定 Proxy 活视图**：现读槽位，不是快照
  readonly clients: ClientsView<CL>
  readonly services: Awaited<S>
  readonly log: LoggerLike
  reset(): Promise<void>                             // 清数据 → 重放基线（实例与连接不变）
  reprovision(): Promise<TestServer<R, C, CL, S, E>>  // 清数据 → 关旧实例 → 重新装配（仅内存态复位）
}
```

> **不带 `testData` / `flushServices` / `cleanServerData`**：前者（脚本名单）是定义的一部分，挂在返回对象上等于把「我该自己编排装载顺序」变成公开契约；后两者的能力分别归 `app.close()` 的逐单元 `dispose()` 与 `reprovision()` 的内部步骤。

- **`reprovision()` 同时取代 `resetTestData()` 与 `cleanServerData()`**：它先过环境闸门，再 `cleanServerUnits()`（资源在前、服务在后），再 `app.close()`（八步关闭自带逐单元 `dispose()`，缓冲落盘归它），最后用同一份 `env` 快照重新装配。`clean()` 必须在 `close()` **之前**——连接一断就清不了；这条顺序决定了它只能是「一个入口里的一个步骤」，不能是第二个方法。

- **`refreshConfig(app)` 与 `reprovision()` 是两件事，且 `refreshConfig` 不在 `TestServer` 上**：前者（**生产入口**的函数）只重跑 `config` 工厂并原子替换槽位（自动刷新的手动入口，用于「写完库想让当前实例看到新值」），后者是关实例重装配（只在确实要清内存态时用）。用 `reprovision()` 模拟一次配置更新会连带清库、重建服务，既慢又掩盖真实时序。测试对象上**不**提供同名方法：两处各有一个「立即刷新」会让「用哪个」变成需要记的事，而测试里要的正是与生产同一个函数。

- **签名只有一个必填参数**。不开 `listen` / `appDatabaseUrl` / `env` 之类的入参：一旦允许传入，测试就能绕开生产接线，本入口随即失去证明力。测试库结算全程是内部步骤（§7.4）。

- **`routers` 必填**：七槽位（`app` + 六个工厂）结构恒定，不存在「可省略」分支；没有业务路由也写 `routers: () => {}`。5 条系统路由（`/` / `/health` / `/system/openapi` / `/system/health` / `/system/info`）由框架**自动**注册，且在业务路由**之前**，应用侧不需要 `createSystemRouter`。`clients` 同理必填，无外部客户端时写 `clients: () => ({})`。
- **推导顺序**：`R`（resources 返回）→ `C`（config 返回，ctx 已绑定 R）→ `CL`（clients 返回，ctx 已绑定 R/C）→ `S`（services 返回，ctx 已绑定 R/C/CL）→ 下游 ctx 全部就位。**零手写泛型**；`NoInfer` 让 `R` / `C` / `CL` / `S` 只从产出侧（`resources` / `config` / `clients` / `services`）推导，不被下游 ctx 反向干扰。
- **`ServicesShape<S>` 闸门**：`services` 的返回类型写成 `S & ServicesShape<S>` —— 原始类型值（`string` / `number` / `boolean`）塌成 `never` → **编译失败**（§4.3）。
- **`Awaited<>` 归一**：工厂一律写 `(ctx) => R`（不是 `R | Promise<R>`），下游一律 `Awaited<R>` / `Awaited<C>` / `Awaited<CL>` / `Awaited<S>`；`async (ctx) => {...}` 与同步写法类型完全等价。
- **`startServer` 返回原生 `FastifyInstance`**：不包 `fastify-plugin`、不返回包装对象。
- **`Server` 品牌**：`__brand` 让 `Server` 与裸 `ServerConfig` 不可互换（防「忘了 `defineServer` 直接传对象」）。

**`resources` 统一引导块**：

- **签名**：`ResourcesFactory<R> = (ctx: ResourcesContext) => R`，**必填**；在 **`config` 之前**执行（§7.1）。资源包挂在 `ctx.resources`（`ResourcesView<R>`，即 `Live<Awaited<R>>`）。
- **`ResourcesContext`** 只含**引导期存在的**框架设施：`env`（`ConfigEnv`）/ `log` / `disposer` / `registerClassifyError`。资源由 `resources` 自己构造（经引导期 helper，规则 A）。
- **无保留键问题**：资源包不再摊平到 ctx，一律挂在 `ctx.resources` 下，键冲突从根上消失。

**三条硬约束**：

1. **`resources` 返回值必须显式标注返回类型**（如 `resources: (ctx): AccountResources => ...`）——否则资源实现里的回调参数吃**隐式 `any`**（推断退化）。
2. **缺省资源 = 显式可选 → `T | undefined`**——「没有该资源」用 `redis: RedisHandle | undefined` 表达（键**存在**，值为 `undefined`），**不是**「键不存在」。
3. **`false` = 编译期静态开关**——资源包里写 `cache: false` 表示**静态关闭**（`Live<Awaited<R>>` 里该键不存在，访问直接编译失败，运行时 `liveResources()` 同样剔除，保证两者一致），**不能**用它做运行时条件；运行时条件用 `T | undefined`。

**资源错误分类（每个资源各自注册）**：框架自己不再持有 `DatabaseModule`；**每个资源各自注册自己的 classifyError**（如 `prisma` → `DATABASE_ERROR`、`cache`/`redis` → 缓存类错误码），只认领自己错误域内的底层错误，认领不了返回 `null` 交给下一个。`buildResources`（`boot/steps.ts`）在 `resources(ctx)` 里收集各资源的 `ctx.registerClassifyError(...)`（零个 → 分类器为 `undefined`；多个 → 按注册顺序串成链短路，取第一个非 `null`），再交给 `registerCore`；全部未命中则错误落 `UNKNOWN_ERROR` 兜底。**不做资源包形状探测**。

**无默认值**：框架不再提供 `DEFAULT_VERSION` 兜底，缺 `version` 直接编译失败（`version` 必填、无默认）。

> **错误契约（不再配置）**：错误类型**复用 `@taicode/common-base` 的 `UserError` / `SystemError`**（业务从 base 导入；框架不重复实现错误类），业务**必须**抛出二者；状态码映射由框架固定（`UserError`→400、`SystemError`→500），无 `errors` 配置项、无 `mapStatus`（§5.1 / §8）。

**`clients` 外部服务块**：

- **签名**：`ClientsFactory<R, C, CL> = (ctx: ClientsContext<R, C>) => CL`，**必填**；在 **`config` 之后、`services` 之前**执行。客户端包挂在 `ctx.clients`（`ClientsView<CL>`，即 `Live<Awaited<CL>>`）。
- **`ClientsContext`** 与 `ServiceContext` **同一依赖集**：`log` / `disposer` / `resources` / `config`。❗没有 `env`（运行期不得读 env）、没有 `services`（此时尚未构造）、没有 `app`（拿不到 app 就不可能注册路由）。
- **它解决什么**：`services` 之间**禁止互依**（`ServiceContext` 故意无 `services`，§10-3），因此多个 service / middleware 无共享通道。客户端必须 `config` 之后才能构造（地址 / 凭证来自业务配置），又必须被多个 service 共享 → 只能自成一阶段。
- **语义分界**：`resources` = **我们拥有的基础设施**（DB / Redis，连接串来自 env）；`clients` = **我们调用的外部服务**（地址 / 凭证来自业务配置）。后者必然依赖 `config`，所以**结构上就不可能收进 `resources`**（§9）。
- **框架不消费它**：框架一个字节都不读 `clients`（只持有一个 `Disposer`）。它靠「排序需要」立身，而不是「框架能力需要」——这是与 `resources` / `config` / `services` 唯一的区别，也是它唯一的减分项。
- **什么时候写 `clients: () => ({})`**：客户端地址完全由 env 决定（→ 放 `resources`）、或每个 service 各用自己的客户端且不需共享（→ 放 service 内部私有构造）、或只有 `auth` 需要（`AuthClient` 已在 `middlewares` 槽位注入，框架侧无需新增任何东西）。

**为什么拆成两个函数（这就是 `mode` 消失的原因）**：`mode` 原本表达「跳过哪些内部步骤」，但「定义」与「启动」若同一函数，跳过集就只能塞进参数。拆开后 `defineServer` 不做任何事，跳过集由 `startServer` / `generateOpenApi` 各自内部固定，调用方无法也不需要声明状态。

**「各自内部固定」必须落到两个入口自己身上，不能落到共享装配器上**：曾有一个内部函数 `bootServer({ server, env, phase, listen })`，由 `phase` 决定跳过哪些步骤。那等于把刚删掉的 `mode` 改个名字塞回框架内部——「跑哪几步」不再能从入口函数上读出来，而要在一张跳过着表 + 一个参数 + 若干 `if (isStart)` 之间来回对照，且每加一个入口就多一个分支。现在：

- `core/boot/steps.ts` 只提供**单步实现**（`createBootContext` / `createDocumentContext` / `buildResources` / `registerCoreStep` / `registerDocumentCoreStep` / `buildConfig` / `buildClients` / `buildServices` / `registerMiddlewares` / `registerSystemRoutesStep` / `registerRouters` / `installShutdownHook`），**不含任何 `phase` / `mode` / 跳过集**；
- `startServer` 与 `generateOpenApi` 在 `core/entries.ts` 里**各自写完自己的步序**（两段顺序代码，肉眼可 diff）；
- **没有入口标记**：不需要「我现在在哪个入口」这种判断，因为两个入口装配的**能力集**本身就不同——出文档路径不装中间件，有外部副作用的钩子（`auth` 的 `onReady` 权限目录自注册）根本不会被构造，副作用随能力一起消失。

**出文档路径只装「能出文档」的最小集合**：文档 = 路由声明 + zod → JSON Schema 变换，因此不启动服务、不装 logger / `requestId` / `trustProxy` / `cookie` / `response` / `requestContext`、**也不装中间件**，**并且不构造 `resources` / `config` / `clients` / `services`**。

**文档来源只有两处：`routers` 与系统路由。** 这是结构事实，不是约定：只有 `middlewares` 与 `routers` 的 ctx 带 `app`，`resources` / `config` / `clients` / `services` 的 ctx 里**没有 `app`**，所以它们**根本无法注册路由**——执行它们也发现不了任何接口。于是出文档路径只跑这两处，并给路由槽位传一个**只读空占位 `services` / `clients`**（`DOCUMENT_UNITS = Object.freeze({})`）。

代价是一条与规则 B 同类的契约：**`routers` / 系统路由在注册期不得读取 `services` / `clients`**，只能把它们捕获进 handler、在**请求期**使用（构建期一条请求都不会发，该占位对象永远不会被读到）。这与「构造期不得查库 / 建连 / 发请求」完全同源。

**两个入口的步序差**（两段代码在 `core/entries.ts` 同一个文件里，此表只作索引）：

| 内部步骤 | `startServer` | `generateOpenApi` |
|---|:---:|:---:|
| 实例 | `createFastify`（logger + `requestId` + `trustProxy`） | `createDocumentFastify`（`logger: false`，其余不装） |
| `resources`（统一引导块：构造资源包但**不建连**，规则 A） | ✅ | ❌ |
| `setupResourceUnits`（resources 单元按声明序 `setup()`） | ✅ | ❌ |
| core 装配 | `registerCore`：`schema` + 守卫 → `requestContext` → `cookie` → `response` → `openapi` → `requestId` | `registerDocumentCore`：`schema` + 守卫 → `openapi` |
| `config`（await） | ✅ | ❌ |
| `clients`（构造，需 `config`） | ✅ | ❌（传空占位） |
| `services`（构造） | ✅ | ❌（传空占位） |
| `initServiceUnits`（services 按声明序 `init()`） | ✅ | ❌ |
| `middlewares`（构造 + 按**数组顺序**注册） | ✅ | ❌（不注册任何路由，只影响请求处理） |
| 5 条系统路由 | ✅ | ✅ |
| `routers`（业务路由） | ✅ | ✅ |
| `onClose` 关闭流程（八步 flush） | ✅ | ❌ |
| `ready` | ✅ | ✅ |
| `listen` / 信号 | ✅ | ❌ |
| `close()` | 由调用方/信号触发 | ✅（`finally` 里，仅为释放 Fastify 自身句柄） |

**出 spec 的 cache / redis 语义（写死）**：两条规则让「出 spec 不需要真连 Redis」**结构性成立**——

- **规则 A（惰性包装）**：`resources(ctx)` 只在**运行期入口**执行，且只**构造**资源包、**不建连**；`redis` / `cache` 一律是惰性包装，构造时不建连、不 ping，首次真正使用才建连。（出文档路径**根本不构造 `resources`**，比惰性更强。）需要「构造之后必须做一次」的动作（如建表 / 迁移 / 预热）写进 `defineResource(value, { setup })`——它由框架在 `resources` 之后、`config` 之前自动执行（§4.4），仍然不违反「工厂不建连」。
- **规则 B（硬约束）**：`resources` / `clients` / `services` / `routers` / `middlewares` 的工厂**不得在构造期查库 / 连 Redis / 发网络请求**；一切需要真实连接的初始化放 service 的 `init()`。违反会在 `generateOpenApi` **立刻暴露**。**`routers` / 系统路由另加一条**：注册期**不得读取 `services` / `clients`**（只能捕获进 handler、请求期使用），因为出文档路径传的是只读空占位。
- **规则 B 补充（`ctx.config` 在出 spec 路径抛错）**：`generateOpenApi` 不跑 `config` / `clients` 槽位，故该路径下 `ctx.config`（`services` / `middlewares` 的 Proxy 活视图）**一律抛 `SystemError('CONFIG_UNAVAILABLE')`**；任何单元都**不得在构造期读配置**（与规则 B 一致）。`routers` 的 ctx 既没有 `config` 也没有真实 `services`，结构性不受影响。spec 路径无请求，空占位也永不被读到。

### 3.3 三层 API

| 层 | 内容 | 谁用 |
|---|---|---|
| **L1** | `defineServer({ app, resources, config, clients, services, middlewares, routers })` + `startServer(server)`；需要「写完配置立刻生效」时 `refreshConfig(app)` | 所有服务（5/5） |
| **L2** | `middlewares: (ctx) => [createCorsMiddleware(ctx), createAuthMiddleware(ctx, { client })]`（换实现 = 换成自己的实现，摆到同一位置） | 所有服务（`middlewares` 必填，无默认预设） |
| **L3** | `createTestServer(server)` | 测试入口（不 listen，用 `inject`；关闭流程固定八步，不可覆盖） |

**模块（`ServerModule`）从公共 API 彻底删除**——`MODULE_NAMES` / `PENDING_MODULES` / `assemble.ts` 拓扑校验（约 250 行）全部移除。顶层 `plugins` 参数不提供：需要非预置挂载单元时，仓内在 `routers(ctx)` 里用 `ctx.app.register(...)` 自行注册。

---

## 4. 装配单元：`services` 与 `middlewares`

两者同构：都是 `(ctx) => ...`；`services` 的名字来自**对象键**，`middlewares` 的顺序来自**数组位置**；`services` 的单元另可实现 `init()` / `dispose()`。

### 4.1 统一生命周期单元

```ts
/**
 * services 单元：一个**结构约定**（无同名导出类型）——每个值可选实现以下成员：
 *   name?: string                       // 可选：错误定位 / 日志跟踪，不影响注册 / 启动顺序
 *   init?(): void | Promise<void>       // 启动：框架按声明序逐个 await
 *   dispose?(): void | Promise<void>    // 关闭：框架按声明逆序逐个 await
 * 框架只做 duck-typing：检查 `typeof value.init / value.dispose === 'function'`。
 */

/** 一个已构造好的中间件：接收 app 的注册函数；不参与生命周期 */
export type Middleware = (app: AppInstance) => void | Promise<void>
```

**能力分级**：两者**都不暴露 `dependsOn`** —— `services` 之间不得相互依赖，顺序语义只有「对象声明序 / 数组位置」。

**有效名字（都来自对象键，不需要用户另起名）**：

| 集合 | 有效名字 | 说明 |
|---|---|---|
| `services` | 对象键 | 对象键在 JS 对象内天然唯一，默认零配置可用 |
| `middlewares` | `MiddlewareUnit.name`（标准工厂已内置）；裸函数退路 `middleware[i]` | 仅日志用，不影响注册序 |

**顺序规则**：

- **名字用途**：名只用于**报错定位 / 日志跟踪**（§7.1），只影响展示与日志，不变任何注册 / 启动顺序。
- **顺序只由声明决定**：`services` 按**对象声明序** `init()`、**倒序** `dispose()`；`middlewares` **严格按数组位置**注册。
- **不得声明依赖**：`dependsOn` 已从契约与类型中移除（D8）。
- **边界**：不递归进嵌套对象、不识别 `Symbol.dispose`、数组元素自带的 `dispose()` 不认——保持单一约定，让「谁被关了」可预测。持有常驻资源（timer / consumer / client）直接放进 `dispose()`/`ctx.disposer`。

### 4.2 `middlewares`：**有序数组** + 标准接口

```ts
export type Middleware = (app: AppInstance) => void | Promise<void>

export interface MiddlewareUnit {
  readonly name: string            // 仅用于注册期日志 / 报错定位，不影响注册序
  readonly register: Middleware
}

export type MiddlewareEntry = MiddlewareUnit | Middleware

/** middlewares 返回有序数组 —— 数组位置即注册序 */
export type MiddlewaresFactory<C, S, CL = unknown> = (ctx: MiddlewareContext<C, S, CL>) => MiddlewareEntry[]
```

- 返回**数组**，框架按**数组下标顺序**逐项注册：`数组位置即注册序`。`middlewares` **必填**（七槽位恒定）。
- **为什么不是对象**：注册序是中间件的核心语义（`cors` 必须在 `auth` 之前、`auth` 必须在限流之前），而对象枚举序由 JS 引擎决定——用「顺序由引擎定」的结构承载「必须严格有序」的东西自相矛盾。数组把顺序交还给书写顺序，且没有纯数字键被引擎重排的坑。
- **名字不参与排序**：`MiddlewareUnit.name` 只用于报错定位 / 注册期日志（§7.1）；裸注册函数由框架补占位名 `middleware[i]`（`i` 为下标）。
- **没有默认预设**：`defaultMiddlewares` 已删除。跳过某一项 = 不放进数组；换实现 = 换成自己的实现。**没有每键 `false` 语义**。
- 数组在 `services` 之后构造，构造期 `ctx.services` / `ctx.config` 已就绪（readonly）。
- **单元一律不得声明 `dependsOn`**：中间件的依赖关系就是**数组位置**（`auth` 早于 `rateLimit` 等）。

**标准接口**：

```ts
export type Middleware = (app: AppInstance) => void | Promise<void>
```

- **适配**：中间件只拿 `ctx.app`（`AppInstance`，带 `ZodTypeProvider`）做注册；内置三个（`cors` 走全局插件、`rateLimit` / `auth` 走 `preValidation`）全部经同一 `(app) => …` 契约实现，适配逻辑在内部，不进公共契约。
- **不暴露框架内部类型**：公共契约只出现 `AppInstance` / `LoggerLike`；需要框架内部能力的装配一律归 core（§5）。

工厂**返回具名单元 `MiddlewareUnit`**（带默认名字，调用方摆进数组即可，不必自己起名）：

```ts
export function createCorsMiddleware(ctx: MiddlewareContext<C, S>): MiddlewareUnit
export function createRateLimitMiddleware(ctx: MiddlewareContext<C, S>, options?: RateLimitMiddlewareOptions): MiddlewareUnit
export function createAuthMiddleware(ctx: MiddlewareContext<C, S>, options: AuthMiddlewareOptions): MiddlewareUnit
```

### 4.3 `services`

```ts
services: (ctx: ServiceContext<NoInfer<R>, NoInfer<C>>) => S & ServicesShape<S>
```

- 返回一个扁平对象；**每个值可选实现 `init?(): void | Promise<void>` / `dispose?(): void | Promise<void>`（§4.1 的结构约定，无同名导出类型）**，无需在应用层手写收集。**对象键即该单元的有效名字**（§4.1）；框架按**对象声明序** `init()`、**倒序** `dispose()`。`services` 之间**不得相互依赖**（`dependsOn` 已移除）。
- **形状闸门 `ServicesShape<S>`**：原始类型值（`string` / `number` / `boolean`，防把配置塞进 services）在类型上塌成 `never` → **该值编译失败**。
- 框架只遍历自身可枚举属性，检查 `typeof value.init / value.dispose === 'function'`。
- `services` 是唯一以**对象**承载顺序的槽位：**对象键序即声明序**，需避开「**纯数字键被引擎重排到最前**」（键名用标识符）。

```ts
export function createEmailProcessor(deps): EmailProcessor & { init(): void | Promise<void>; dispose(): void | Promise<void> } { /* init() 启、dispose() 停 */ }
```

### 4.4 `resources`：单元外壳 `defineResource`

`resources` 的返回值有两种写法：**裸对象**（原样，无生命周期）与**单元外壳**（要 `setup` / `dispose` 时）：

```ts
export interface ResourceLifecycle {
  setup?(): void | Promise<void>
  dispose?(): void | Promise<void>
}

export interface ResourceUnit<Value> {
  readonly value: Value          // 原始资源对象，原样保留
  setup?(): void | Promise<void>
  dispose?(): void | Promise<void>
}

export function defineResource<Value>(value: Value, lifecycle?: ResourceLifecycle): ResourceUnit<Value>
```

**用例间的预置数据不在单元生命周期上**。单元只管「装配好」与「关得掉」（`init` / `dispose` / `clean`），**不管**「把预置数据恢复现场」——那件事横跨 store、client、service、甚至 HTTP 下游，把它硬塞进单元生命周期会让每个单元都被迫认识测试。装载与重置统一收敛到 store 的 `seeds` + `reset()` / `reprovision()`（§4.5）。

**为什么需要外壳**：资源多是**第三方对象**（`PrismaClient`、Redis client、连接池），形状改不了、也不该改。`services` 能在对象上直接挂 `init()`，是因为那是本仓自己写的；资源不行。所以 `setup` / `dispose` 挂在**框架私有外壳**上，`value` 原样保留。

**`ResourcesView` 负责解包**：消费方读 `ctx.resources.database` 拿到的是 `PrismaClient` 本身，不是 `ResourceUnit<PrismaClient>`：

```ts
type UnwrapResource<Value> = Value extends ResourceUnit<infer Inner> ? Inner : Value
export type ResourcesView<Resources> = Live<{
  [K in keyof Awaited<Resources>]: UnwrapResource<Awaited<Resources>[K]>
}>
```

**执行语义**：

| 维度 | `setup` | `dispose` |
|---|---|---|
| 时机 | `resources` 构造完成后、`config` **之前**（`config` 常从库读，库得先好） | 关闭流程第 7 步，`flushResources` **之前** |
| 顺序 | **对象声明序** | **声明序逆序** |
| 失败 | **冒泡**，装配立刻中断（`config` / `services` 都不跑） | 单元内 `log.error` 后吞掉，不阻断其他资源 |
| 谁跑 | 框架（`startServer` / `createTestServer`）；**`generateOpenApi` 不跑** | 框架（两个入口） |
| 环境 | 无限制 | 无限制 |
| 日志 | `[lifecycle] setup "<name>" start / done / failed`，字段 `{ service, unit, stage: 'resources', phase }` | 同上，`phase: 'dispose'` |

**这几条是设计本身，不是风格偏好**：

- **不做一次性记忆**。`setup` 每次装配都跑。准备动作本身应当**状态驱动**（`prisma db push` / `migrate deploy` 自己比对现状、只补差量），记忆反而会让「换了目标库」静默失败。
- **不写 `if (ENV === 'test')`**。需要区分环境的细节从 `ctx.env` 取，而不是让「跑不跑这个函数」变成环境分支。测试装配时 `ctx.env.DATABASE_URL` 已被 `createTestServer` 换成 `*_test`，框架的 schema 闸门也已先行拦过，资源侧再判一次属于重复防御。
- **`dispose()` 与 `ctx.disposer` 分工**：资源自己的连接 / 句柄写 `dispose()`；`ctx.disposer` 留给「本阶段临时产物」的逃生口，以及用户自定义业务的特殊清理。关闭序里 `disposeResources` 排在 `flushResources` 之前，临时产物不会挡住正事。

### 4.5 store `seeds`：预置数据

预置数据**定义在 store 自己的配置上**：它写的就是这个 store 的数据，开发与测试都需要，生产不需要。`defineServer` 不再有 `testdata` 槽位，也没有目录扫描——store 是数据的所有者，种子跟着 store 走。

```ts
// seeds/baseline.ts —— seed 是独立模块，可以放在自己的文件里
export const baselineTodosSeed = defineStoreSeed<MemoryStore>({
  name: 'baseline-todos',
  load(value, { env }) {
    value.todos.set('seed-milk', { … })
    if (env.ENV === 'development') value.todos.set('seed-dev', { … })
  },
  clean(value) {
    // 复位时先于 store.clean 执行：按 seed 自己写下的标记精确回滚
    value.todos.delete('seed-milk')
    value.todos.delete('seed-dev')
  },
})

export const baselineDocsSeed = defineStoreSeed<MemoryStore>({
  name: 'baseline-docs',
  deps: ['baseline-todos'],   // 先跑 baseline-todos，再跑本 seed
  load(value) { … },
})

// units/memory-store.ts —— `seeds` 是模块数组，和 stores / configs / services 同一写法
export const memoryStore = defineStore({
  name: 'memory',
  create: (ctx) => createMemoryStore(ctx.env),
  clean: (store) => store.todos.clear(),
  seeds: [baselineTodosSeed, baselineDocsSeed],
})
```

**为什么是 store 的配置，不是 `defineServer` 的槽位**：

| 理由 | 说明 |
| --- | --- |
| 所有权正确 | 种子写的是某一个 store 的数据；把它放到服务级槽位，等于让「谁的数据」变成一段约定，而不是定义本身 |
| 开发也要 | `pnpm dev` 起来就该有基线数据；只放在测试入口或叫 `testdata`，会让开发环境要么没有数据、要么另写一份 |
| 类型直接 | seed 模块用 `defineStoreSeed<Value>` 声明 store 值类型（或标注 `load` 的第一个参数），`load(value)` 自带类型；不需要 `typeof server`，也不会因为 seed 在数组里而把 store 的 `Value` 推断带偏 |
| 生命周期成对 | store 的 `clean` 清整体数据、seed 的 `clean` 精确回滚自己写下的东西；`load` / `clean` 成对写在 seed 模块里，复位语义读一眼就完整 |

**为什么 `seeds` 是数组，元素是 `defineStoreSeed(...)` 产出的 seed 模块**：与其余槽位同构——先声明单元，再列进数组。数组位置就是默认执行序，读起来最短；seed 模块可以放在单独文件、被多个 store 引用。泛型函数的类型参数不会从数组元素的上下文反推，所以 seed 模块自己写 `defineStoreSeed<StoreValue>({ … })`（或者直接标注 `load` 的参数，由它反推）；`StoreDefinition.seeds` 用 `NoInfer<Value>` / `NoInfer<Env>` 把 seed 单元排除在 `defineStore` 的推断之外，store 的 `Value` 仍然只由 `create` 决定。

**API**

```ts
export function defineStoreSeed<Value = unknown, Env = object>(
  definition: StoreSeedDefinition<Value, Env>,
): StoreSeedUnit<Value, Env>

export interface StoreSeedDefinition<Value, Env = object> {
  readonly name: string
  readonly deps?: readonly string[]   // 其它 seed 的 name，可跨 store
  load(store: Value, ctx: StoreSeedContext<Env>): void | Promise<void>
  /** 复位时逆序调用，早于 store.clean；store.clean 能整体清掉的可以省略 */
  clean?(store: Value, ctx: StoreSeedContext<Env>): void | Promise<void>
}

export interface StoreSeedContext<Env = object> {
  readonly env: AppEnv<Env>
  readonly log: LoggerLike
}

/** 只带 `kind` / `name` 的值对象；定义收在 WeakMap 里 */
export interface StoreSeedUnit<Value = unknown, Env = object> {
  readonly kind: 'store-seed'
  readonly name: string
  readonly value?: Value   // 仅类型载体
  readonly env?: Env       // 仅类型载体
}
```

`defineStoreSeed` 在**定义期**校验：`name` 非空；`load` 是函数；`clean` 若存在必须是函数；`deps` 是字符串数组且不依赖自己。校验后把定义收进 WeakMap，产物冻结；`seeds` 里放了不是它产出的对象，装配期直接报错。编译产物 `CompiledStoreSeedDefinition` 留在框架内部。

**执行顺序**：store 声明序 → 每个 store 的 `seeds` 数组序，`deps` 优先。`deps` 按 seed 的 `name` 引用，可以跨 store：seed 只写自己的 store，依赖只决定执行顺序，不注入数据。装配期校验：`name` 在整份定义里唯一、`deps` 指向的 seed 存在、没有环。

**清理顺序**：`cleanSeeds(registry)` 按执行序的**逆序**逐个调用 `clean`——后装载的先回滚，依赖方先于被依赖方；它在 store 的 `clean()` **之前**运行，此时 store 的数据还在，seed 可以用自己写下的标记做精确清理。没有 `clean` 的 seed 由所属 store 的 `clean()` 整体清理。`reset()` 与 `reprovision()` 都走这一步。

**`load` 的范围**：只拿**自己的 store 值**与 `{ env, log }`，不拿其它 store / config / client / service。要写别的数据就把种子放到那个 store 上；种子之间需要共享的常量走普通模块 import。`env` 的类型由 store 的 `Env` 泛型给出，可以按环境分支（`development` 多几条、`test` 保持确定）。

**执行时机**：装配链路在 `readyTasks` 之后、就绪日志之前调用 `runSeeds(registry)`——基线任务写的是「服务能正常判定的前提」（建索引、建桶），预置数据依赖这些前提；日志一旦打出 ready，数据就必须已经在了。

| 入口 | 是否装载 | 说明 |
| --- | --- | --- |
| `startServer` | 是，仅 `development` / `test`；其它环境跳过 | 生产本来就不该有预置数据，静默跳过不掩盖任何问题 |
| `createTestServer` / `reprovision()` | 是 | 入口闸门已保证可清理；`reprovision()` 重新装配时天然重新装载 |
| `generateOpenApi` | 否 | 不构造任何单元，也不执行插件；store 模块只被 import |
| `buildApp`（T3 提案） | 与 `startServer` 同规则 | 否则同一 ENV 下两个入口装配出的实例不一样，正是 T1 禁止的分叉 |

**失败与幂等**：

- **失败一律冒泡，不做半滚**：任一 `load` 抛错即整个入口失败（启动失败 / `createTestServer` reject），后续 seed 不再执行。半滚需要「已经写了哪些」的记账，而 `load` 是任意代码，记不准。
- **`load` 必须幂等**：development 每次启动都会重跑且**不会先清空数据**；契约按这个最严情况写（upsert / 先删后写）。测试里因为先 `clean()` 所以看起来无所谓，但不能依赖它。
- **`clean` 失败同样冒泡**：`reset()` / `reprovision()` 直接 reject，不会静默跳过后续清理；清理只依赖 seed 自己写下的数据，因此可以重复调用。

**装载后重跑 configs**：`runSeeds` 本身不刷新，返回「是否有 seed 被装载」；装配入口在有 seed 时刷新一次，让写配置源（如 `SystemConfig` 表）的预置数据在同一次装配内生效。手动刷新路径**把错误抛给调用方**，所以刷新失败同样让入口失败；只有定时刷新那条路径才吞掉错误并保留上一份。

**`reset()` 回到基线，不是回到空库**：

```
闸门 → cleanSeeds()（seed 逆序，各自回滚）
     → clean()（stores → clients → services，各按声明序）
     → 重放 readyTasks
     → 重跑 store seeds    ← 预置数据是基线的一部分
     → 重跑 configs（整条 reset 只在这里刷新一次）
```

`clean()` 会把种子一起清掉，不重放就丢基线——「reset 回到初始现场」这句话必须对新 `createTestServer()` 出来的实例同样成立。`reprovision()` 走同样的清理后再重新装配，预置数据自然重放。

**`reset()` / `reprovision()` 都不是 `beforeEach` 的默认动作**：它们的成本是真实的清库、重放 seed、重跑 config（`reprovision()` 还要重建连接与实例）。推荐每个测试文件 `beforeAll` 装配一次，用例靠唯一数据隔离；只有断言基线 / 全局数据的用例才调用 `reset()`，只有确实要清限流桶、缓存这类内存态时才调用 `reprovision()`。

**装载与清理只有一个入口**：`core/boot/seeds.ts` 的 `runSeeds(registry)` / `cleanSeeds(registry)`；前者是生产入口的一步，后者被 `reset()` / `reprovision()` 调用。它们都不从包里导出——公开的声明入口只有 `defineStoreSeed` 与 store 的 `seeds` 数组。

**明确不做**：

| 项 | 理由 |
| --- | --- |
| `defineServer({ testdata })` 服务级槽位 | 数据属于 store；放在服务级会让开发环境与测试环境各自找入口 |
| 目录发现 / glob / cwd 约定 | 显式 `seeds` 已经够短；隐式发现是定义层唯一的全局副作用 |
| 按用例选择 / 跳过某几个 seed、`SKIP_SEEDS` 之类的开关 | 基线是「装配的一部分」，不是 per-test 参数；环境闸门已经表达全部意图，多一个开关就多一种装配结果 |
| seed 的 `init` / `dispose` 生命周期 | 预置数据只有「装载 / 清理」两件事；连接与资源属于 store 单元，不往 seed 上搬 |
| `load(ctx)` 拿全量单元视图 / `ctx.app` | 预置数据只写自己的 store；拿 `app` 等于用 HTTP 造数据，失败语义、顺序、耗时全部失控 |
| `TestServer.seeds` 字段 | 装配期中间产物；挂出去只会让人以为「我该自己编排装载顺序」 |

预置数据的公开面是 `defineStoreSeed` 与 `seeds` 数组；`StoreSeedDefinition` / `StoreSeedContext` / `StoreSeedUnit` 作为配套类型导出（与其它 `define*` 的定义类型同一口径），`CompiledStoreSeedDefinition` 留在框架内部。

---

## 5. 框架内置装配（core）与可插拔标准中间件

**分层规则（为满足「不接触框架内部」而做的取舍）**：

- **必须依赖框架内部能力**的装配归 **core**：`schema` / `response` / `cookie` / `openapi` / `logging`（+ `requestId`）。它们是**框架集成能力**，用户**既不能替换也不能修改**——需要的值由框架自身从 env（如 `LOG_LEVEL`）与已加载配置（如 cookie 的 `server.domain`、系统路由的运行时信息）**现读**，不暴露成用户选项。信封与错误 / 404 映射由 `response` 决定，因错误类型已被强制（§5.1），故 `response` 无需可替换。
- **能用标准接口表达**的能力才作为**标准中间件**暴露：`cors` / `auth` / `rateLimit`——摆进 `middlewares` 数组，顺序自定。`context` 已收回 core（`decorateRequest('ctx')` 是框架集成能力，无工厂），不再是可替换单元。

### 5.1 core（内置装配，锁定）

core = `schema` / `response` / `cookie` / `openapi` / `logging`（+ `requestId` + 5 条系统路由）：**框架集成能力，禁止替换与修改**。原 `ServerConfig.core?: CoreOptions` **已删除**——既然禁止修改，就不应存在用户可覆盖的参数面。

| core 项 | 框架固定行为 |
|---|---|
| `schema` | `fastify-type-provider-zod` 的 validator / serializer compiler；响应 schema 由框架统一生成（修 `release` 错误响应 schema 过期）；**装配期强制每条业务路由声明 `operationId` / `summary` / `description` / `tags` / `x-permissions`**（缺一项即在注册处失败；只按**方法**排除 `HEAD` / `OPTIONS`，§10-26）。配套的 `routerSchema()` 与权限类型住在 `core/modules/schema/`——它们是守卫的对偶（守卫要 `x-permissions`，只有它产出）；分页 / 信封等**可选** zod 约定不在 core，见 §3-8 |
| `response` | 信封 `{ status, message, data }`（错误时 `data: null`，`status` 放错误码字符串）；`setNotFoundHandler` → 404 + `NOT_IMPLEMENTED`（落 `warn`）；`setErrorHandler` 固定分支：`UserError.is()`→400 / `SystemError.is()`→500 / zod→400 / serde→500 / 资源分类器认领（如 Prisma）→500 / 未知→500。**错误类复用 `@taicode/common-base`，状态码由 `response` 固定映射**（判定走 `is()` 品牌守卫，不用 `instanceof`；不按 `error.type` 细分）。资源分类器由**每个资源各自经 `ctx.registerClassifyError` 注册**（无则落 `UNKNOWN_ERROR` 兜底，§3.2）。错误日志分级：`UserError` / zod → `warn`，其余 → `error`（带 stack）。**用户不可替换**；错误只给稳定**码**，文案不归框架（§10-6） |
| `openapi` | `@fastify/swagger`（**不含任何 UI 插件**）；**只出文档、不注册路由**；**操作清单是权限目录的唯一来源**（`auth` 的 `onReady` 直接读 `app.swagger()`，§10-26）；每条操作的角色引用来自路由 `routerSchema({ permissions })` 映射出的 `x-permissions`（§5.3）；文档出口固定为 `GET /system/openapi`（由系统路由提供，`NoLoginRequired`，**原样返回、不套信封**）；`servers: [{ url: '/' }]`（构建期不依赖 env / 数据库）；`info.version` 取 `app.version`（必填，无默认）；`securitySchemes.bearerAuth`；逐级 `$ref` 修复由框架内置 |
| `cookie` | `@fastify/cookie`；cookie 的 domain 从已加载配置的 `server.domain` **请求期现读**（`setAuthCookie` 内，不得缓存）；显式设 `sameSite: 'lax'` 与 `secure`（`ENV === 'production'`）；注册在 `auth` 之前（框架内置序），故 `auth` 读 cookie 无需用户保证 |
| `logging` | `createFastify` **总是**建 pino logger（level 取 `LOG_LEVEL`，默认 `info`）；默认 `redact`：`authorization` / `cookie` / `set-cookie` / `*.token` / `*.password` / `*.secretKey` / `*.secretValue`；请求 / 错误日志分级。**始终开启**（原 `logging: false` 开关随 `CoreOptions` 一并删除） |
| `requestId` | 入站 header（固定 `x-request-id`）存在且非空 → `trim` 后复用，否则用 `randomUUID` 写入 `request.id`；**响应统一回吐 `reply.header('x-request-id', request.id)`**（进日志 + 进响应 header，**不进响应体**，§8） |
| 系统路由 | 5 条固定端点，在业务 `routers` **之前**注册：`GET /`（`NoLoginRequired`，返回 `app.service`）、`GET /health`（k8s probe，遍历 `services` 的可选 `health()`，不健康 → 500）、`GET /system/openapi`（OpenAPI 文档出口，`NoLoginRequired`，原样返回不套信封，**同样出现在自己的文档里**）、`POST /system/health`（API 版同样校验）、`POST /system/info`（版本块取 `app` 身份 + `process` 信息，运行时块取已加载配置的 `server`；**公开接口，不得输出 `admin` 等内部配置**） |

**错误类型强制**：错误类型**复用 `@taicode/common-base` 的 `UserError` / `SystemError`**（单一来源，业务从 base 导入；`Symbol.for` 品牌同名，故 base 抛出的同类错误同样被识别，跨包 / 编译后仍可靠）；框架**不重复实现错误类**，业务**必须**抛出二者；响应映射固定（`UserError`→400、`SystemError`→500）由 `core/response.ts` 承载。`ServerConfig.errors` 与 `mapStatus` **已删除**，错误类型与状态码不可配置。

**框架自身的错误码**（`status` 字段取值，稳定不重命名）：

| 码 | 类型 | 触发 |
|---|---|---|
| `CONFIG_UNAVAILABLE` | `SystemError` | 出 spec 路径下读取 `ctx.config`（§3.2 规则 B 补充 / §6） |

> `zod` 为框架**运行期 `dependencies`**：core 的 `schema`（`fastify-type-provider-zod`）在运行期 `import { z } from 'zod'`，属框架自身运行期能力，不应让每个消费者自行对齐版本。
>
> `@taicode/auth-sdk` 同理是**运行期 `dependencies`**：业务实现 `AuthClient` 时签名要用它的 `signToken`（§5.2.2），框架自身也随包提供。**不把签名实现复刻进框架**——签名是跨仓契约，提供方侧用同一个包验签。

### 5.2 标准中间件（可插拔）

单元清单：`cors` / `auth` / `rateLimit`（均可替换；`rateLimit` 仍不在默认预设内）。`response` / `context` 已收回 core（§5.1），不再作为可替换单元。

| 单元 | 签名（要点） | 默认 / 说明 |
|---|---|---|
| `createCorsMiddleware` | `(ctx)` | **没有 options**：允许的源是输入，只由 config 的 `cors` 键给出（**每次请求现读**，不缓存）；`enabled` 未开或无 `origins` 即**放行任意源 + 首次请求 warn 一次**（对齐现状四家；构造期不读配置，规则 B）；`credentials` 固化为 `true`（行为不开放）；迁移前须核对各环境 `cors` 行 |
| `createAuthMiddleware` | `(ctx, { client, cookieNames? })` | 校验下游 token。**只有两个入参字段，没有行为开关**：`client`（`AuthClient`，**必填**，缺失即构造期抛错）；`cookieNames`（读取 token 的 cookie 名，缺省现读 `server.cookieNames` → `['token']`）。**标准行为一律不可配**：跳过判定、错误归类、权限自注册都是固定语义（§5.2.1）。权限自注册在 `onReady` 无条件执行：操作清单**直接读 `app.swagger()` 生成的 OpenAPI 文档**（唯一来源，不另建注册表），角色元数据从 `defineServer({ permissions })` 槽位读回（§5.3），两者各自去重 + 稳定排序后 `client.registerPermissionOperations({ service, version, operations, roles })`；**失败不致命**（`log.error` 后继续启动） |
| `createRateLimitMiddleware` | `(ctx, { store?: RateLimitStore })` | **规则只有一个来源：路由的 `config.rateLimit`**（与 `auth` 的 `accessControls` 同一取向，故无 `defaultLimit`）；存储后端由调用方注入（缺省进程内 memory，Redis store 需在 `services` 侧构造后传入——中间件 ctx 看不到 `resources`）；键前缀固定 `<service>:`；`TOO_MANY_REQUESTS` 经 `UserError` 仍映射 **400**。**不在默认预设内**，要装就显式摆进数组 |

> `auth` 各字段契约（`AuthVerifyInput` / `AuthVerifyResult` / `AuthClient` / `AuthMiddlewareOptions`）见 §5.2.1。

**没有默认预设**（`defaultMiddlewares` 已删除）：`middlewares` **必填**，框架不提供任何「省略就等于装上某些单元」的隐式分支。每仓自己写完整数组：

```ts
middlewares: (ctx) => [
  createCorsMiddleware(ctx),
  createAuthMiddleware(ctx, { client: createAccountClient(ctx) }),
]
```

- **预设顺序不存在**：数组位置就是注册序，完全由调用方书写顺序决定。
- 要「跳过某一项」= 不摆进数组；要「换实现」= 换成自己的实现。**没有每键 `false` 语义**。
- `rateLimit` 是唯一默认不装的中间件（需要就自己排进数组）。
- **相对顺序**：`response` / `cookie`（均 core）由框架内置序自动早于中间件；**仅剩一条需调用方自行保证**：`auth` 早于 `rateLimit`（限流键依赖 `request.user`）——数组写法让它一眼可见。

#### 5.2.1 `auth` 契约

下列类型均由 `@taicode/common-server` 以 `export type` 直接导出。

```ts
/** 请求元信息（不参与鉴权判定，仅供下游审计 / 日志）——定义在 auth-provider 契约里 */
export interface AuthVerifyMetadata {
  requestId?: string
  method?: string
  url?: string
  ip?: string
  ips?: string[]
  userAgent?: string
  referrer?: string
}

/** 传给提供方的校验入参（= 提供方校验能力的请求体） */
export type AuthVerifyInput = AuthVerifyPayload
// { token?, apiKey?, service: string, operation?, resource?, accessControls?, metadata? }

/** 校验结果：只回填 `request.user` / `request.token` 两个装饰位 */
export type { AuthVerifyMetadata, AuthVerifyResult } from './core/modules/auth-provider/index.js'
// { user?: unknown; token?: unknown }

export interface AuthMiddlewareOptions {
  /** 鉴权提供方客户端（**必填**；业务实现，可任意替换，框架只定契约，见 §5.2.2） */
  client: AuthClient
  /** 读 token 的 cookie 名（缺省：现读 `server.cookieNames` → `['token']`） */
  cookieNames?: readonly string[]
}
```

**两类字段的区别**：两个字段都是**输入参数**（提供方 + 凭证在哪），**没有一个是行为开关**。

**固定行为（不开放覆盖）**：

- **跳过判定**：`OPTIONS` → 未匹配路由（无 `routeOptions.url`）→ 路由声明 `NoLoginRequired`，任一命中即放行。**不按路径前缀特判文档路由**：`GET /system/openapi` 显式声明 `accessControls: ['NoLoginRequired']`，**路由是唯一事实来源**。自定义 `skip` 已删除——放行是安全决策，一旦可按服务改写，「这条路由到底要不要登录」就不再能从路由声明上读出来。
- **错误归类**：提供方抛 `UserError` / `SystemError` → 原样透出；其余（网络 / 超时 / 非 JSON / 自定义错误）→ `SystemError('EXTERNAL_SERVICE_ERROR', { cause })`。自定义 `mapError` 已删除——错误分类是响应契约的一部分（401/403 还是 500），让调用方替换等于允许各仓自造状态码。提供方想表达「凭证无效」就必须自己抛标准错误，**这正是「按标准设计实现」的落点**。
- **权限自注册**：`onReady` 阶段**无条件**执行——读 `app.swagger()` 生成的 OpenAPI 文档提取操作（**文档是权限目录的唯一来源**：core 保证所有路由都声明 schema，所以文档里出现什么权限系统里就有什么，不存在两套来源漂移），按 `operation` 去重（首次声明保留，重复项 `log.warn`）+ 按 `operation` 升序稳定排序，然后 `client.registerPermissionOperations({ service, version, operations })`。自定义 `registerPermissions` 已删除：权限目录是 account 侧判权的前提，关掉它等于让本服务的全部接口变成「未知操作」。**失败不致命**：`log.error` 后继续启动；版本为空 / 操作集为空 / 重复 operationId 均 `log.warn` 提示。
- **缺少 `client`**：构造期直接抛错（**不是**请求期 fail-closed）。装了鉴权却没有校验实现是配置错误，应早在启动前暴露；同时也不存在「静默放行」的窗口。

**请求期语义**：

- **凭证提取顺序**：`Authorization: Bearer <token>` → `Authorization: apikey-<key>` → 依次尝试 `cookieNames` 中的 cookie（取首个非空值）；三者皆无 → `UserError('INVALID_TOKEN', '缺少访问凭证')`。
- **`cookieNames` 解析顺序**：显式参数（非空）→ 配置 `server.cookieNames` → `['token']`。**必须请求期解析**：出 spec 路径不跑 `config` 槽位，`ctx.config` 读到即抛 `CONFIG_UNAVAILABLE`（§3.2 规则 B 补充）；并且 cookie 名会被运维改配置，不应在注册期就定下。
- **`operation` / `accessControls` / `resource` / `metadata`**：由中间件自动填入，调用方无需传。`operation` 优先取匹配路由 `schema.operationId`，未声明时回落 `request.routeOptions.url`；`accessControls` 取 `request.routeOptions.config.accessControls`；`resource` 取 `request.params`；`metadata` 取 `{ requestId, method, url, ip, ips, userAgent, referrer }`。
- **`service`**：中间件自动补为身份块的 `service`，故 `AuthVerifyInput` 里的 `service` 是必填项。
- **回填**：`client.verify(input)` 成功 → `request.user = result.user`、`request.token = result.token ?? 入参 token`。
- **身份块缺失**：注册中间件时读不到身份块 → 抛错（`middlewares` 槽位只在 `startServer` 的 app 上执行；出文档路径不装配中间件）。

#### 5.2.2 鉴权提供方：框架只留契约，实现由业务注入且可任意替换

绝大多数服务需要一个「鉴权提供方」，但**依赖的性质分两层**，混在一起就会把某个具体提供方的业务面拖进框架：

| 层 | 内容 | 归属 | 边界 |
|---|---|---|---|
| **框架层约束** | 「校验凭证」与「上报权限目录」两个能力 | `core/modules/auth-provider`：**只有类型，没有实现、没有地址** | 只有 `auth` 消费；框架只声明入参 / 出参形状 |
| **业务层** | 具体提供方的所有端点（account 的 `/gateway/verify`、`/permission/operation/register`、`/user/*`、`/organization/*` ……） | **各业务仓自己** | 用 `openapi-ts` 从提供方的 `GET /system/openapi` 生成强类型 SDK |

**提供方是可替换的**：account 只是当前的主要实现，不是框架的预设。任何能「校验凭证 + 接收权限目录」的系统都可以填进 `AuthClient`——自建 IAM、OIDC / SSO 网关、云厂商的鉴权服务，甚至进程内的静态校验（配置里写死的白名单）。**所以框架里的命名与类型一律提供方中性**（`Auth*`，而不是 `Account*`）：一旦类型叫 `AccountClient`，换提供方就成了「改框架」，而不是「换个实现」。

**为什么连端点路径都不进框架**：路径是具体提供方（如 account）的业务契约，改路由是它的日常变更。一旦框架里写死 `/gateway/verify`，这条路径就变成了「框架发版才能改」的东西，并且让框架看起来像知道某个提供方的部署拓扑。**框架只认形状，不认地址。**

**为什么业务 API 不进框架**：提供方的业务面会持续演进（组织、邀请、员工、API Key……），每加一个接口就要改 framework 并重新发版，框架会被业务拉着跑。

**为什么连「框架层」的客户端也不进框架**：客户端的**构造**需要只有业务侧才知道的信息——

- `serviceUrl`：来自配置 / 服务发现 / 私有网络地址；
- **端点路径**：`/gateway/verify`、`/permission/operation/register` 是 account 侧路由，随 account 演进；
- 服务凭证：`accessKey` / `secretKey`，来自密钥管理，不是框架能读的；
- `fetch` / 拦截器 / 超时 / 重试策略：各仓已有自己的 HTTP 栈（axios、undici……），框架再建一套等于要求业务换栈。

框架猜不出来，也不该猜。**所以框架只声明形状，实现与地址全归业务**：

```ts
// core/modules/auth-provider（唯一出口：只有类型，零实现、零地址）
export interface AuthClient {
  verify(payload: AuthVerifyPayload): Promise<AuthVerifyResult>
  registerPermissionOperations(payload: RegisterPermissionOperationsPayload): Promise<void>
}
```

**业务侧接入方式**：在 **`clients` 槽位**构造实现（地址 / 凭证来自 `ctx.config`），在 `middlewares` 槽位注入给 `auth`：

```ts
// clients: (ctx) => ({ account: createAccountClient(ctx.config.account) })
// middlewares: (ctx) => [createAuthMiddleware(ctx, { client: ctx.clients.account })]
// createAccountClient 是各仓自己的代码：baseUrl + **端点路径** + 服务凭证签名 + 项目自有 HTTP 栈
// 换提供方时只换这一处实现，框架与 `auth` 中间件一行都不用动
import { signToken } from '@taicode/auth-sdk'

// 路径写在业务侧（它们是 account 的契约，不是框架的）
const VERIFY_PATH = '/gateway/verify'
const PERMISSION_REGISTER_PATH = '/permission/operation/register'

const client: AuthClient = {
  async verify(payload) {
    const res = await fetch(`${baseUrl}${VERIFY_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const envelope = await res.json()
    if (!res.ok || envelope.status !== 'SUCCESS') {
      // 「提供方明确拒绝」必须由实现自己抛标准错误——框架只透出 UserError / SystemError，
      // 其余一律归为 EXTERNAL_SERVICE_ERROR（见 §5.2.1 的错误归类）。
      throw new UserError(envelope.status ?? 'AUTH_FAILED', undefined, envelope.message)
    }
    return envelope.data
  },
  async registerPermissionOperations(payload) {
    await fetch(`${baseUrl}${PERMISSION_REGISTER_PATH}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        // 服务凭证签名：直接使用 @taicode/auth-sdk（签名是跨仓契约，不复刻）
        authorization: `Bearer ${signToken({ secretKey: accessKey, secretValue: secretKey }, { createdTime: new Date().toISOString(), data: {} })}`,
      },
      body: JSON.stringify(payload),
    })
  },
}
```

- **签名不复刻**：框架**不提供**签名函数，直接用 `@taicode/auth-sdk` 的 `signToken`。签名是跨仓契约（account 侧用同一个包验签），框架自己复刻一份 `node:crypto` 实现，等于给自己多留一处会与契约漂移的副本；而收益（省 2 个传递依赖）并不存在：`crypto-js` / `json-stable-stringify` 在 account / expense / release / observai **四个仓里全部已经在用**，它们早已装过这个包。`@taicode/auth-sdk` 因此是 `dependencies`（§5.2 末尾）。
- **`account` 服务自身同样注入 `client`**：它的校验逻辑就在自己的 `services` 里，实现 `AuthClient` 时 `verify` 直接调进程内服务（不绕一圈 HTTP 回自己），`registerPermissionOperations` 直接写本地权限目录。**任何自带校验逻辑的服务都走这条**——`client` 只有一个注入点，没有「绕过 client 的另一条路」，这样框架就只需维护一种注入形状。


---

### 5.3 权限声明面：`permissions` 槽位 + `x-permissions`

> 注册凭证由**业务侧**解决：框架只规定「`AuthClient.registerPermissionOperations` 由谁实现」，
> 不内置远程注册的鉴权方式。account 自己的实现是进程内直调（可信）；其它应用按各自
> `AuthClient` 实现自带凭证（如 account 分配的**服务账号**：标准登录拿 token，调用方
> 服务端再校验「账号 → 服务名」映射与角色 key 命名空间归属）。

权限相关声明有**两个面**，各自只有一处真源：

| 面 | 声明位置 | 真源 | 内容 |
|---|---|---|---|
| **操作清单** | 路由 `routerSchema({ permissions })` | OpenAPI 文档（`app.swagger()`） | 每条 operation 的角色 key 引用（`x-permissions: string[]`） |
| **角色元数据** | `defineServer({ permissions: { roles } })` | `app` 上的服务级声明（`core/modules/permissions`） | `{ key, name, description, global }[]` |

```ts
defineServer({
  app: { service: 'account', version: '1.0.0' },
  permissions: { roles: [{ key: 'account.basic', name: '基础用户权限', description: '…', global: true }] },
  // …
})

routerSchema({ operationId: 'getCurrentUser', /* … */ permissions: ['account.basic', 'account.banned'] })
// → OpenAPI operation['x-permissions'] = ['account.basic', 'account.banned']
```

契约要点：

- `permissions: readonly string[]`（**必填，可为空数组**）：元素是**角色 key**（命名空间字符串，如 `account.basic`），不是角色元数据、也不是 UUID；
- **`permissions: []` 与不写 `permissions` 可区分**：前者写入 `'x-permissions': []`，后者不产生字段；两者在 `extractPermissionOperations` 里都归一为 `permissions: []`（= 不自动授予任何角色）；
- `PermissionOperation.permissions: string[]`；`PermissionCatalog` 只含 `operations`（从文档能提取到的东西），角色不混进去；
- payload：`RegisterPermissionOperationsPayload = { service, version, operations, roles }`；`roles` 的归一口径在提交前做（按 `key` 去重后者整条覆盖、丢弃空 `key` / 空 `name`），框架**不在 attach 时校验**——`generateOpenApi` 路径不构造 auth，不能因为声明内容让出文档失败；
- 兼容：`x-permissions` 非数组（含旧对象形状 `{ roles, grants }`）视为 `[]`，旧符号已在 `4.0.0-beta.14` 删除。

**为什么角色元数据不在路由上**：同一角色会被多条路由引用，写在路由上就是 N 份副本（改名字要改 N 处，且最终谁覆盖谁取决于注册顺序）；UUID 是权限中心分配的身份，不该成为声明方的输入。

**为什么操作清单仍然从文档取**：core 的 schema 守卫保证「所有路由必须声明 operationId / summary / description / tags / x-permissions」，所以文档里出现什么、权限目录就有什么；另建一条 `app.routes` 扫描路径会与文档漂移（§10-26）。

## 6. 分阶段 `ctx`（逐字对齐 `types.ts`）

```ts
/** 框架在配置前固定加载的 env（固定读取约定，§3.1） */
export interface ConfigEnv {
  ENV: string
  API_PORT: string
  LOG_LEVEL: string
  DATABASE_URL: string
  REDIS_URL?: string
}

export interface LoggerLike {
  debug: (obj: unknown, msg?: string) => void
  info: (obj: unknown, msg?: string) => void
  warn: (obj: unknown, msg?: string) => void
  error: (obj: unknown, msg?: string) => void
}

/** 路由级类型安全的载体：带 `ZodTypeProvider` 的 `FastifyInstance` */
export type AppInstance = FastifyInstance<
  RawServerDefault, IncomingMessage, ServerResponse, FastifyBaseLogger, ZodTypeProvider
>

/** 剔掉值为 `false` 的键：编译期静态开关（`false` = 该键在类型上不存在） */
export type Live<T> = { [K in keyof T as T[K] extends false ? never : K]: T[K] }

/** 框架在 ctx 上暴露的资源视图（`Awaited<>` 归一 + `false` 键剔除） */
export type ResourcesView<R> = Live<Awaited<R>>

/** 框架在 ctx 上暴露的客户端视图（同样归一 + 剔 `false` 键） */
export type ClientsView<CL> = Live<Awaited<CL>>

/** `resources(ctx)` 的入参：**只含引导期确实存在的框架设施** */
export interface ResourcesContext {
  readonly env: ConfigEnv
  readonly log: LoggerLike
  readonly disposer: Disposer
  registerClassifyError(classifier: ErrorClassifier): void
}

/** config 阶段视图：**没有** `config` / `services` / `app` */
export interface ConfigContext<R> {
  readonly env: ConfigEnv
  readonly log: LoggerLike
  readonly disposer: Disposer
  readonly resources: ResourcesView<R>
}

/** clients 阶段视图：与 `ServiceContext` 同一依赖集，**没有** `env` / `services` / `app` */
export interface ClientsContext<R, C> {
  readonly log: LoggerLike
  readonly disposer: Disposer
  readonly resources: ResourcesView<R>
  readonly config: Awaited<C>
}

/** services 阶段视图：**没有** `env`、**没有** `services`（禁 service 互依） */
export interface ServiceContext<R, C, CL> {
  readonly log: LoggerLike
  readonly disposer: Disposer
  readonly resources: ResourcesView<R>
  readonly config: Awaited<C>
  readonly clients: ClientsView<CL>
}

/** middlewares 阶段视图：**没有** `resources` / `env` */
export interface MiddlewareContext<C, S, CL = unknown> {
  readonly app: AppInstance
  readonly log: LoggerLike
  readonly disposer: Disposer
  readonly services: Awaited<S>
  readonly config: Awaited<C>
  readonly clients: ClientsView<CL>
}

/** routers 阶段视图：**没有** `resources` / `env` / `config` */
export interface RouterContext<S, CL = unknown> {
  readonly app: AppInstance
  readonly log: LoggerLike
  readonly disposer: Disposer
  readonly services: Awaited<S>
  readonly clients: ClientsView<CL>
}
```

- `ctx.log` 从第 1 步起即可用（`createFastify` 后即 `app.log`），无需捕获实例。
- **`ctx` 是分阶段视图**：每个槽位只拿「该阶段该看的字段」+ 每个阶段都有的 `disposer`；越层访问是**编译错误**（负向用例见 `define-server.negative-cases.ts`，由 `tsc --noEmit` 覆盖）。
- **`disposer` 是出口不是依赖**：在**创建某个东西的地方**当场 `ctx.disposer.add(() => 释放它)`，创建与释放同处一地；它不产出任何依赖，因此不造成循环。
- **`env` 只属引导期**：`services` / `clients` / `middlewares` / `routers` 的 ctx **都没有 `env`** → 运行期读 env 是编译错误。运行期需要的 env 派生值一律经 `resources` / `config`。
- **`resources` 挂在 `ctx.resources`**、**`clients` 挂在 `ctx.clients`**：不再摊平到 ctx，故不存在保留键 / 交叉 `never` 问题。
- **`clients` 是共享出口**：`clients` 阶段产物一次构造，`services` / `middlewares` / `routers` 看到的是**同一实例**（`services` 之间仍禁止互依，共享只能经 `clients`）。
- **`ctx.config` 是可刷新的快照**：`services` / `middlewares` / `clients` 拿到的 `Awaited<C>` 是**同一个可替换槽位上的稳定 Proxy**——每次自动重跑 / 手动刷新都整体换引用，代理的每个陷阱都转发到槽位现读，所以连「把 `config` 交给别的对象持有」也自动跟随（§10-13）。**代理是深层的**：任意深度的读都回槽位解析，连 `const { x } = ctx.config` 解构出的子对象在整体替换后也读到新值——消费点无需为刷新改写代码。出 spec 路径下该代理抛 `SystemError('CONFIG_UNAVAILABLE')`（§3.2 规则 B 补充）。
- **`ctx.services` 的键恒等于 `services` 工厂返回对象的键**：`name` 只影响报错里的展示名与逐单元日志（§7.1），不改键名（避免运行期取值错位）。
- 构造期限制（规则 B）：`resources` / `clients` / `services` / `routers` / `middlewares` 不得在构造期查库 / 连 Redis。

---

## 7. 生命周期步序与关闭序

### 7.1 内部步序（由 `startServer` / `generateOpenApi` **各自**执行，使用者不需要知道）

两段步序是 `core/entries.ts` 里两段独立的顺序代码，**不是「一个函数 + 跳过集」**（§3.2）。

```text
startServer:
  createFastify(logger + requestId + trustProxy)
  → resources(统一引导块；构造资源包但不建连，规则 A)
  → setupResourceUnits(资源单元按声明序 setup；失败即中断)
  → registerCore(schema + 路由契约守卫→requestContext→cookie→response→openapi→requestId)
  → config(await 首份；随后登记自动重跑定时器，内部固定 60s) → clients(构造；需 config) → services(await 构造)
  → initServiceUnits(services 按声明序 init)
  → middlewares(构造 → 按数组位置注册)
  → 5 条系统路由（含 `GET /system/openapi`）→ routers(业务路由)
  → 挂 onClose 关闭流程（固定八步）
  → ready → readyTasks → runSeeds（**仅 ENV ∈ CLEANABLE_ENVS 时**；见 §4.5）→ listen(+ signal)
```

> `runSeeds()` 排在 **listen 之前**：端口一旦对外，第一条请求就必须能看到完整数据。
> 反过来（先 listen 再装载）会留下一段「端口在响应、数据还没就位」的窗口，本地前端 / 集成脚本
> 恰好在这时请求就是偶发的 404 / 空列表。每个 seed 只拿到**它所属 store 的值**与 `{ env, log }`，
> 所以它写数据用的就是被测服务读数据的那份实例。

```text
generateOpenApi:
  createDocumentFastify(logger: false；无 requestId / trustProxy)
  → registerDocumentCore(schema + 路由契约守卫→openapi)
  → 5 条系统路由 → routers（**无 resources / config / clients / services / middlewares**）
  → ready → swagger()
  → finally: close()（无关闭流程、不 flush 任何 disposer）
```

**两条路径的实例都不同**：出文档不装 logger / `requestId` / `trustProxy`，因为构建期一条请求都不会发；`logger: false` 下 `app.log` 是 `abstract-logging` 的空实现，仍满足 `LoggerLike`，下游单元拿到的 `ctx.log` 调用不会炸、也不产生输出。

**出文档不装 `middlewares`、不构造 `resources` / `config` / `clients` / `services`**：

- **中间件**只影响「请求怎么被处理」，**不注册任何业务路由**（已逐个核实四仓的 `auth` / `cors` 插件：零 `app.get/post/...` 调用；`cors` 的 `OPTIONS *` 本属不入文档的钩子路由）。跳过它既不丢文档内容，又让有外部副作用的钩子（`auth` 的 `onReady` 权限目录自注册）**根本不被构造**。
- **`resources` / `config` / `clients` / `services` 构造不出来也注册不了路由**：结构上只有 `middlewares` / `routers` 的 ctx 带 `app`（其余四槽位的 ctx 里没有 `app`），所以文档来源**只可能是** `routers` 与系统路由。给它们传只读空占位 `services` / `clients`（`DOCUMENT_UNITS`）即可；前提是路由**不在注册期读取 `services` / `clients`**（只能捕获进 handler、请求期使用）——与规则 B 同源。

> 这也是一条「不认可就不生成」的口径：**只有 `routers` 与系统路由提供的接口能进文档**；其他槽位结构上就提供不了接口，框架不为其做任何发现或容错。

要点：

- `resources` 是**统一引导块**，排在 **`config` 之前**（连 core 装配之前）：`await server.resources(ResourcesContext)` 只**构造**资源包（**不建连**，规则 A）；返回的资源包（`ResourcesView<R>`）挂到后续每个阶段的 `ctx.resources`。
- **资源单元 `setup` 紧随其后、`config` 之前**：`resources` 返回的每一项若是 `defineResource(...)` 包过的单元，框架会按**声明序**逐个 `await setup()`（失败即中断装配，§4.4）。这一位置是「数据库迁移 / 同步」的正式归宿：`config` 常从库读，库得先就位。**出 spec 路径不跑 `setup`**（它压根不构造 `resources`）。
- `clients` 排在 **`config` 之后、`services` 之前**：`await server.clients(ClientsContext)` 一次构造外部客户端包（`ClientsView<CL>`），交给 `services` / `middlewares` / `routers` 共享同一实例；它在关闭流程里排在 `services` **之后**，因为 service 的 `dispose()` 可能还要发一次外部调用。
- `config` 是 **`await`** 的异步步骤，且**只在 `startServer` / `createTestServer` 路径执行**：`await server.config(ConfigContext)` 得到**首份**配置并写入可替换槽位，作为 `ctx.config` 交给 `clients` / `services` / `middlewares`；随后框架按**内部固定节拍**（默认 60s，应用不可配置）**自动重跑**同一工厂，每次成功都原子替换该槽位，直到关闭流程 flush `config` 阶段。
- **刷新归属 `config` 阶段的 `Disposer`**：定时器与工厂自己 `ctx.disposer.add(...)` 的清理登记在同一个 disposer 上（工厂**会**被重复执行，请勿在每次重跑里重复登记不可累积的清理）。
- **`services` 前置到 `middlewares` 之前**：中间件可经 `ctx.services` 访问业务单元（account 的 auth 需要 service）。
- **系统路由先于业务路由**：`registerSystemRoutes` 在 `server.routers(...)` **之前**调用，保证框架路由先就位。
- **逐单元日志**：框架在**中间件注册**（每个单元注册后一条 `debug`，字段 `{ service, unit, stage: 'middlewares' }`）与**生命周期 `setup` / `init` / `dispose`**（逐单元 `debug` 开始 / 完成，失败 `error`，字段 `{ service, unit, stage, phase }`）**按单元打日志**；`unit` = 有效名字（§4.1 退路），`stage` ∈ `resources` / `services` / `middlewares`，`phase` ∈ `setup` / `init` / `dispose`（全拼，D5）。
- **实现文件划分**（框架内部，不进公共面）：`source/` 顶层只分为 **`core/`（锁定）** 与**与 `core/` 同级的可选模块目录**，一个模块一个目录：
  - `core/` = 核心设计，**既不能替换也不能修改**：`entries.ts`（`defineServer` / `startServer` / `generateOpenApi`，**两个入口的步序各写各的**）、`env.ts`（env 加载）、`types.ts`（设计口径）、`type-augment.ts`（fastify 类型增强）、`assemble.ts`（`createFastify` / `createDocumentFastify` + `registerCore` / `registerDocumentCore`）、`boot/`（编排：`steps.ts` 单步实现与 `BootContext`、`context.ts` 分阶段 ctx、`lifecycle.ts` init/dispose 序、`shutdown.ts` 固定八步、`signal.ts` 信号）、**`test-support/`**（`test-server.ts` 测试入口 + `database.ts` 测试库闸门）、以及 **`modules/`（按核心模块分类，一模块一目录）**：`auth-provider`（**只有契约类型，零实现、零地址；提供方可任意替换**；端点路径与客户端全由业务持有，见 §5.2.2）/ `context` / `cookie` / `identity` / `logging` / `openapi`（只出文档，路由出口在 `system-routes`）/ `permission-operations` / `request-id` / `response` / `schema` / `system-routes`。
  - `core/test-support/` = **核心装配自己的测试工具**：`test-server.ts`（`createTestServer`）、`database.ts`（测试库两道闸门 + 连接串派生 + `assertCleanableEnvironment` 的再导出）。store 预置数据的装载器 `runSeeds()` 住在 `core/boot/seeds.ts`——它是**生产入口的一步**，不是测试专用工具（§4.5）。归属原则是「**谁提供功能，谁提供配套的测试工具**」：服务装配由 `core/` 提供，它们的测试入口与闸门因此也住在 `core/` 下，而不是顶层另开一个平行目录。
  - 与 `core/` **同级**的可选模块（均可替换 / 可不装）：`auth/`（鉴权中间件）、`cors/`、`rate-limit/`（中间件 + 限流实现 `limiter` / `memory-store` / `redis-store`）、`redis/`（`createRedis` / `createCache` + `RedisCache` / `createRedisClient` 实现）、`redis-queue/`（队列 + 它自己的 `test` 辅助，见下）、**`schema/`**（查询 / 列表 / 统计 / 模糊检索与响应信封的 zod 工厂——纯约定、零运行时机制，业务不用也不会让框架失效，因此不属于 `core/`；`query.ts` 放查询系列，`response.ts` 放信封，`index.ts` 是唯一的对外面）。
  - **测试工具与正式工具同一导出面**：`createTestServer` 与两道闸门都从**包根**（`@taicode/common-server`）导出，不再另开 `test-support` subpath——入口的测试同构体就是入口，多一个出口只会让调用方多记一个路径。同理 `redis-queue` 的测试辅助由 `redis-queue/index.ts` 以 `export * as test` 一并导出（谁提供功能，谁提供配套测试工具）。
    - 顶层没有 `app/` 目录：`app` 子路径已在 `4.0.0-beta.14` 删除，包根就是唯一的服务入口面（`source/index.ts` = `core` + `schema` + `redis` + `redis-queue` 四个出口的并集）。
  - 判定归属的唯一依据仍是 §2.1：**必须依赖框架内部能力、且用户既不能替换也不能修改**的才进 `core/`；其余一律与 `core/` 同级。

### 7.2 使用者可见槽位

| 序 | 槽位 | `ctx` 可见字段 | 必填 |
|---|---|---|---|
| 0 | `resources(ctx)`（`ResourcesContext`；在 `config` **之前**） | `env, log, disposer, registerClassifyError` | **是** |
| 1 | `config(ctx)`（`ConfigContext`；仅 start 路径） | `env, log, disposer, resources` | **是** |
| 2 | `clients(ctx)`（`ClientsContext`；在 `services` **之前**） | `log, disposer, resources, config` | **是** |
| 3 | `services(ctx)`（`ServiceContext`） | `log, disposer, resources, config, clients` | **是** |
| 4 | `middlewares(ctx)`（`MiddlewareContext`） | `app, log, disposer, services, config, clients` | **是** |
| 5 | `routers(ctx)`（`RouterContext`） | `app, log, disposer, services, clients` | **是** |

> 七槽位（`app` + 六个工厂）全部必填，没有「可省略」分支（无客户端 / 无业务路由也要写 `clients: () => ({})` / `routers: () => {}`）。
> `init()` / `dispose()` 不是 hook，而是框架统一 await 的单元方法。
> `signal` 不是独立开关：`startServer` **一定 listen**，所以**一定**装信号处理；`createTestServer` 不装（退出由测试框架决定）。

### 7.3 关闭序（固定八步）

顺序写死在 `boot/shutdown.ts` 的 `SHUTDOWN_ORDER` 里，**不可覆盖**（两个入口都没有 `shutdown` 入参）：

| # | 步 | 内容 |
|---|---|---|
| 1 | `flushRouters` | routers 阶段 `Disposer` 逆注册序执行（路由注册期登记的清理函数） |
| 2 | `flushMiddlewares` | middlewares 阶段 `Disposer` 逆注册序执行 |
| 3 | `flushServices` | services 阶段 `Disposer` 逆注册序执行（停常驻生产者：cron / queue consumer / 常驻定时器经 `ctx.disposer` 登记） |
| 4 | `disposeServices` | `services` 返回对象按**声明序逆序**逐单元 `dispose?.()`；逐单元 `debug`（开始 / 完成）+ 失败 `error`（带 `service` + `unit`，§7.1） |
| 5 | `flushClients` | clients 阶段 `Disposer` 逆注册序执行 —— **外部客户端晚于 services 关闭** |
| 6 | `flushConfig` | config 阶段 `Disposer` 逆注册序执行 |
| 7 | `disposeResources` | `resources` 单元按**声明序逆序**逐单元 `dispose?.()`（断连）；逐单元 `debug` / 失败 `error` |
| 8 | `flushResources` | resources 阶段 `Disposer` 逆注册序执行 —— **资源最后断** |

**「Redis / 数据库晚于一切消费者释放」语义的承接**：每个阶段一个 `Disposer`，创建与释放同处一地；关闭时按阶段**逆序 flush**，`resources` 排最后，故 service 关闭时若还要落库不会撞死连接。`flushClients` 排在 `flushServices` / `disposeServices` **之后**，因为 service 的 `dispose()` 可能还要发一次外部调用。

**为什么 `disposeResources` 排在 `flushResources` 之前（与 `services` 相反）**：单元 `dispose()` 是资源自己的正事（断开连接 / 句柄），`ctx.disposer` 进的是本阶段临时产物的逃生口；临时产物可能在 `dispose()` 过程中被用到，不能先拆。

单步抛错记录后继续（`runShutdown` 逐步 `try/catch` + `log.error`），最后聚合上报；单元级 `dispose` 失败也在单元内 `log.error` 后吞掉，不阻断其他资源。

### 7.4 测试入口 `createTestServer`（三入口之一）

`createTestServer(server)` 是 `startServer` 的**测试同构体**：走完全相同的 env 分层、槽位与步序（§7.1 第一条）。与生产的差别**只有三处**，都直接服务于「测试」这一场景：

| # | 差异 | 理由 |
|---|---|---|
| 1 | **装配前的强制检查（防生产运行）** | 会自动建表 / 清数据的行为，必须在校验之后；这层保护不能由各仓决定「要不要」 |
| 2 | **不 listen** | 测试用 `app.inject()`，占端口会让重跑 / 并行互相踩；进程不该被测试接管 |
| 3 | **返回 `reprovision()`** | 测试需要在用例之间重置预置数据与内存态，且重置必须走同一套闸门与装配路径（§4.5） |

**差异 1 的落地步骤**（顺序即语义，全在装配之前，`resources` 一行代码都没跑）：

1. **env 强制叠加测试层**：`loadEnvironment({ mode: 'test' })` = 三层开发分层 + `.env.test` + `.env.test.local`；都没给出 `ENV` 时兜底成 `test`。
   - 不等调用方声明 `ENV=test`：测试入口的存在本身已意味着「这是测试」，再要求声明一次是多余且容易漏的。
   - **外部注入仍然最高优先级**（`loadEnvironment` 末尾恢复 `EXTERNAL_ENV` 快照），所以线上平台注入的 `ENV=production` 不会被仓库里的 `.env.test` 顶掉 —— 它会被下面第 2 步拦下。这是本步的**安全前提**：先保证「测试层不能覆盖外部注入」，兜底才有意义。
2. **两道闸门 + 派生**（`resolveTestDatabase`）：环境闸门先跑，再结算测试目标（`TEST_DATABASE_URL` 显式优先，否则由 `DATABASE_URL` 派生），最后跑 schema 闸门。
3. **回写 `process.env.DATABASE_URL`** 为结算出的测试目标。
4. **进入装配**：`createBootContext` 用改写后的 `DATABASE_URL` 取快照，`resources` 看到的就是测试连接串，不会误连应用库。

以上 1～3 就是 `prepareTestDatabase()`——它是 `createTestServer` 的**内部步骤，不导出**。调用方一旦能自己调这四步，就要负责时机与顺序，而顺序本身就是安全属性（历史上四仓有两处把环境闸门写在 env 加载**之前**，于是拿着空 `ENV` 去判闸门）。

**两道闸门**（判定实现在 `core/env.ts`；组装/派生在 `core/test-support/database.ts`，**只经 `createTestServer` 生效**）：

| 闸门 | 规则 |
|---|---|
| 环境 | `ENV` 必须 ∈ `CLEANABLE_ENVS` = {`development`, `test`}；空值不默认放行（默认放行等于把守卫关掉）。判定只有一份，`runSeeds()` 的入口闸门与 `startServer` 的跳过判断同源（§4.5） |
| schema | 测试目标 schema **必须以 `_test` 结尾** |

- **派生**：`TEST_DATABASE_URL` 显式优先；否则由 `DATABASE_URL` 只改 schema 派生（`account` → `account_test`），host / port / database 保持不变。
- **没有单独的「隔离闸门」**：派生只会往 schema 追加 `_test`，而 schema 闸门只放行 `*_test`，所以测试目标结构上**不可能**等于应用目标——去比较两个同源派生出来的字符串是自比自。
- **保留的那一条守卫**：派生时若发现应用连接串的 schema **本身已以 `_test` 结尾**，直接报错（否则派生结果与应用目标完全相同）。这是旧隔离闸门唯一不可替代的能力，已内聚进 `deriveTestDatabaseUrl`。
- **应用运行时 schema 永不以 `_test` 结尾**；报错信息一律隐藏密码（`maskDatabaseUrl`）。
- **无槽位覆盖选项**。测试要替换某个依赖时**改组合，不改装配**：`createTestServer(defineServer({ ...server, routers: ({ app }) => app.register(createUserRouter(stub)) }))`。之所以不开 `routers` / `services` 覆盖入参：一旦允许覆盖，测试就绕过了生产接线，测出来的绿与本仓实际行为无关。**`createTestApp` 之类不需要存在——组合就是设计。**

> **测试支撑的出口**：`createTestServer`（装配层：接线 / 路由 / 信封 / seeds / 关闭序）、`createTestStore` / `createTestService`（单元层：同一套 `create` / `init`，不过 env / DB 闸门；见 `T5-unit-testing.md`）、`loadRuntimeEnvironment`（`prisma.config.ts` / `scripts/*.ts` 这类**工具进程**的唯一 env 出口，不在 `startServer` 的装配链路里），都在 `core` 出口里；预置数据的出口是 `defineStoreSeed`，产物列进 store 定义的 `seeds` 数组。除此之外**不导出**任何闸门 / 派生函数。这条边界与 §3 的导出原则一致：能被封装成「一个函数做完」的步骤就不要拆开导出。

**装配末尾的预置数据装载**：`createTestServer` 在共享装配的 `readyTasks` 之后调用 `runSeeds(registry)`，按「store 声明序 → seed 数组序，`deps` 优先」执行全部 `load(value, { env, log })`（§4.5；每个 seed 只拿到它所属 store 的值，**不含 `app`**）。失败即整体失败——但此时已装配好一个可关闭的实例，不泄漏句柄。

**用例间的重置**：`reset()` 回到装配后的基线——`clean()` → 重放 `readyTasks` → 重放 `runSeeds` → 重跑 configs；`reprovision()` 则清数据 → 关旧实例 → 重新装配，预置数据随装配自然重放。两者都**不是 `beforeEach` 的默认动作**：文件级 `beforeAll` 装配一次，用例用唯一数据隔离；`reset()` 只给需要基线的用例，`reprovision()` 只给需要干净内存态的用例。seed 名单属于定义（各 store 的 `seeds`），`TestServer` 上不暴露。

> `startServer` **不提供** `reset()` / `reprovision()`：生产进程没有「用例之间」这个概念。它只在 `ENV ∈ CLEANABLE_ENVS` 时装载一次（§4.5）。

---

## 8. 不可动契约（回归红线）

| 契约 | 内容 |
|---|---|
| 响应信封 | `{ status, message, data }`；错误时 `data: null`；`status` 放**错误码字符串** |
| 状态码映射 | `UserError→400`、`SystemError→500`、zod→400、serde→500、资源分类器认领（如 Prisma）→500、未知→500、未匹配路由→404。**禁止按 `error.type` 细分** |
| 文档路径 | `GET /system/openapi`（唯一出口；无 UI） |
| 系统路由 | `/`、`/health`、`/system/openapi`、`/system/health`、`/system/info` 五条固定端点（框架自动注册，先于业务路由） |
| 错误码字面量 | `INVALID_TOKEN` / `SECURITY_CODE_REQUIRED` / `NOT_IMPLEMENTED` 等不得重命名 |
| 服务名 | `account` / `expense` / `notice` / `release` / `observai`（权限注册键） |
| 请求 ID | **进日志 + 进响应 header `x-request-id`**；**不进响应体**；日志字段键名统一为全拼 `requestId` |
| 错误判定 | `UserError.is()` / `SystemError.is()`（base 的 `Symbol.for` 品牌），**不用 `instanceof`** |
| Prisma | 生成的 client 不得从 common 引用；各仓在 `resources` 里**自行构造**（作为资源包的一个值），框架不再提供 Prisma 工厂 |
| 权限点 | permission code 留在各服务，common 只提供机制 |
| 返回值 | `startServer()` 返回**原生 `FastifyInstance`**；不包 `fastify-plugin`、不返回包装对象 |
| 类型增强 | `request.user` / `request.token` / `request.id`、`routeOptions.config.accessControls` 的 `declare module 'fastify'` 由 common 统一提供；各仓删除自建声明 |

---

## 9. 迁移要点

一步到位，**不保留兼容层**（`modules` / `PENDING_MODULES` / `extraPlugins` 不做别名）。

- **通用改造**：每仓在 `source/server.ts` 写 `defineServer`（含 `app` 身份块 + `resources` + `config` + `clients`，目标 ≤ 30–40 行）+ `source/index.ts`（`startServer`）+ `build/openapi-gen.ts`（`generateOpenApi`）。原 `database` 字段的职责收进 `resources` 资源包（`database` / `redis` / `cache`）；**外链客户端（地址 / 凭证来自业务配置）收进新的 `clients` 槽位**（无则写 `clients: () => ({})`）。删除 `plugins/{response,openapi,cors,schema,cookie,auth}.ts` 与 `config/{config,load-env,global-config}.ts`（`response` 收回 core（§5.1）；业务配置全部收敛进 `config()`，只留服务专属值 schema）。错误抛出统一改为 `@taicode/common-base` 的 `UserError` / `SystemError`（框架不重复实现错误类）。
- **权限操作自注册收归框架（§5.2 / §10-11）**：删除各仓自写的权限提取与对 account SDK `registerPermissionOperation` 的调用（`release` / `notice` / `observai` 各有一份；`expense` 同理），改由 `createAuthMiddleware` 在 `onReady` **无条件**内置（不可关闭）。
- **鉴权提供方实现改由业务注入（§5.2.2 / §10-23）**：各业务仓在 `middlewares` 槽位里自己实现 `AuthClient`（**baseUrl + 端点路径** + 凭证签名 + 自有 HTTP 栈），注入 `createAuthMiddleware(ctx, { client })`；框架只给类型。`release` / `expense` / `observai` 原有的 `clients/account` 可以复用其 HTTP 部分，只需补上 `AuthClient` 的两个方法。
- **`account`（服务自身）**：同样实现 `AuthClient`，`verify` / `registerPermissionOperations` 直接调本地 `services`（进程内，不绕 HTTP）。**没有第二条注入路径**——不会为了本仓特殊需求再开一个 `verify` 选项。本仓是提供方，无下游 SDK 删除任务。
- **`release` / `notice` / `expense`**：删除服务端生成的 account SDK（`packages/server/source/clients/account`）；改 `clients/index.ts`（去 account interceptor）与 `test/app.ts`。`console` 侧 SDK 不动；`observai` 手写客户端收敛为注入给 `auth` 的 `AuthClient` 实现。
- **后台资源仓（`expense` / `observai`）**：queue consumer / cron 经单元的 `init()` / `dispose()` 或 `ctx.disposer` 承接。
- **`release` 特例（公开路由也要取 `user`）**：`skip` 已删除，不存在「自定义放行 + 仍然校验」的写法。做法是**把鉴权拆到路由级**——`preHandler` 里显式调 `client.verify`（或包一层仓内 helper 取 `request.user`），而不是给全局 `auth` 加放行开关。标准 `auth` 的跳过集合固定且只用于豁免，不能变成「取用户信息」的手段。
- **数据形状**：`config()` 返回值里的 `account` 归一为 `{ enabled, serviceUrl, accessKey, secretKey }`——注意这是**业务侧**的形状（由各仓自己的 `AuthClient` 构造消费），**框架不再读取**。
- **必须同步改造的调用点**（env 改由框架固定加载、配置改由 `config` 提供后）：`prisma.config.ts`、`test/global-setup.ts`、`test/prisma.ts`、`scripts/seed-*.ts`（工具进程统一改调 `loadRuntimeEnvironment()`）；`vitest.config.ts` **不再做任何 env / 数据库结算**（全交给 `createTestServer`），只保留 `API_PORT=0`。
- **测试数据改走 store `seeds`（§4.5 / §10-29）**：各仓把散落在 `test/prisma.ts` / `helpers/database/reset.ts` / `beforeEach` 里的清库与灌样本逻辑，搬成 `defineStoreSeed<StoreValue>({ name, deps, load(value, { env, log }), clean?(value, { env, log }) })` 的 seed 模块，再把模块列进所属 store 的 `seeds` 数组。测试里不再 `await resetDatabase()`，也**不再在每个用例的 `beforeEach` 里清库**：文件级装配一次，用例用唯一数据隔离；断言基线的用例才 `await server.reset()`（回到基线、连接不断），需要干净内存态时才 `server = await server.reprovision()`。清库本身归各单元 `clean()`（`TRUNCATE … CASCADE` 这类），不再写在 seed 里。
- **测试**：`config.mock.ts` 改为注入 `config`；测试对象一律由 `createTestServer(server)` 产出（不另造 `createTestApp` / `createTestDb`）。每阶段验收统一加一条：**测试用例数不减少、全绿**。
- **迁移注意（行为变更）**：① 日志**始终开启**（此前 `logger: false`），需确认各环境日志采集 / 轮转并就位，并注入 `LOG_LEVEL`；② `cors` 从此**开始读配置**，迁移前人工核对目标环境 `systemConfig.cors` 行；③ 中间件为「**有序数组**」：**数组位置即注册序**（需保证 `auth` 早于 `rateLimit`，数组写法让它一眼可见，见 §4.2）；④ `routers` 必填，无业务路由也要写 `() => {}`；⑤ `config` **不再是启动期快照**——`ctx.config` 是稳定 Proxy 活视图，每次读都回到槽位取当前一份（§6 / §10-13）；且代理是**深层**的，`const { cors } = ctx.config` 这类解构同样跟随更新，消费点无需为刷新改写代码。管理端写完配置要「立刻生效」时调 `refreshConfig(app)`，框架内部节拍（60s，不可配置）只负责让其它实例最终收敛。
- **落点顺序**：`M0`（common 落地，含修现状 bug）→ `M1`（`release` + `notice`）→ `M2`（`expense` + `observai`）→ `M3`（`account`）。每仓独立 PR，不跨仓合批。回退靠既有 `account/app.legacy.ts`（保留到 M3 通过）。

---

## 10. 决策记录

> 本轮原有裁定均已完成，无遗留未决项；实现期新出现的问题另开记录。

1. **`app: AppIdentity` 身份块（已裁定）**：`service` / `title` / `version` 放在 `defineServer` 的 **`app` 字段**（一个身份块），**不进** `config` 返回值。理由：权限注册键 / cache 前缀 / 日志标签均**非 env 派生**，且 `generateOpenApi` **不调 `config`** 也需用到（§3.2 签名已为 `app`）。`defineServer` 不提供第二处声明；`version` 必填、无默认。
2. **加载参数（已裁定）**：`config` 的调用时机 / 次数由**框架固定**（装配期一次 + 自动节拍 + 手动刷新），`defineServer` **不提供**覆盖面（与「core 无参数面」同一口径，§3.1 / §5.1）；**节拍也收在框架内部**（`DEFAULT_CONFIG_REFRESH_INTERVAL_MS = 60_000`，不对外暴露开关），见 §10-13。
3. **`services` 禁止相互依赖（已裁定，改写原「依赖声明化」）**：
   - **事实前提**：我们的 service **不允许相互依赖**。故生命周期单元**删除 `dependsOn`**，只保留 `name` + `init?()` + `dispose?()`（§4.1）。
   - **顺序语义只有一条**：按**对象声明序** `init`、**倒序** `dispose`（`middlewares` 按**数组位置**注册）；不再有拓扑排序、环检测、缺目标 / 自依赖 / 重名校验，`validateLifecycleDependencies` 与 `LifecycleDependencyError`（`LIFECYCLE_DEPENDENCY_INVALID`）一并删除。
   - **名字都来自对象键**：`services` / `middlewares` 一律用对象键（`middlewares` 键为空串时退路 `<service>:middleware`）；键只用于报错定位 / 日志跟踪（§7.1 / §10-12）。
4. **core 与标准中间件的分层（已裁定）**：core 锁 `schema` / `response` / `cookie` / `openapi` / `logging`（+ `requestId` + 系统路由），**禁止替换与修改**；`cors` / `context` / `auth` / `rateLimit` 作为标准中间件，**可替换**；错误类型**强制**（复用 `@taicode/common-base` 的 `UserError` / `SystemError`，不可配置）。—— 本次已按此定稿（§5）。
5. **core 是否完全不留参数（已裁定）**：保持删除 `CoreOptions`，core **完全不留参数面**——`openapi` 的 `docPath` / `specVersion` / `servers` / `transform`、`requestId` 的 `header` / `trustInbound` / `generator`、`logging` 开关等一律**不下位**，全部固化；core **也不提供逃生口**，用户如确需变更，只能在框架层新增能力（§3.1 / §5.1）。
6. **错误只给稳定码，框架不承载文案（已裁定，删除 `messages`）**：**错误只给稳定码**（`status` 放错误码字符串），**文案归前端 / i18n**；框架**不再承载 `messages`**（`ServerConfig.messages` 已删除）。错误信封的 `message` 仅在错误自带 `message` 时透出，否则回落框架兜底文案。
7. **`config` 接收 `ConfigContext<R>`（已裁定）**：`ServerConfig.config` 签名为 `(ctx: ConfigContext<NoInfer<R>>) => C`；`ConfigContext` 是配置尚未就绪时的可见视图（`env` / `log` / `disposer` / `resources`），**不含** `config` / `services` / `app`，使业务配置**可从数据库加载**。资源包里 `database` / `redis` 的连接串由**引导期 helper 在配置前从 env 读**（`DATABASE_URL` / `REDIS_URL`，固定约定），**不**取自 `config` 返回值，避免「配置需 database、database 需配置」的循环依赖（§3.1 / §3.2 / §6 / D9）。
8. **实现裁定（差异定稿）**：实现期发现 5 处「实现 vs 设计」差异，本轮统一定稿——① **空白 `x-request-id` 归一**：入站 header 经 `trim` 后为空视为缺失、重新 `randomUUID`，非空则 `trim` 后复用，且入口 `request.id`、日志字段 `requestId`、响应 header 回吐三者一致（§5.1）；② **内置中间件与自定义中间件统一为注册函数**：二者都走**同一个** `(app) => void | Promise<void>` 契约，工厂直接返回该函数、名字来自 `middlewares` 对象的键；适配逻辑在中间件内部（§4.2）；③ **`ctx.resources` 嵌套**：资源包一律挂在 `ctx.resources`，保留键冲突从根上消失（§6）；④ **`createRedis` 两个入口都构造惰性包装、均不建连**（§3.2 跳过集表 / 规则 A）；⑤ **`generateOpenApi` 不跑 `config`**，该路径 `ctx.config` 抛 `CONFIG_UNAVAILABLE`、任何单元不得在构造期读取（§3.2 / §6）。
9. **`configure` 已删除（已裁定）**：公共契约不再提供 `configure(app)` 逃生口（§3.2 签名、§3.3 L3、§7.2 槽位表均已移除）。替代路径：需要非预置挂载单元（如 `@fastify/websocket`）时，在 `routers(ctx)` 里用 `ctx.app.register(...)` 自行注册。注意 `routers` 在 `middlewares` / `services` 之后执行，故插件的装饰器必须在与路由**同一个 `routers` 函数内**先注册，**不能跨阶段依赖**。
10. **配置直接以 `ctx.config` 暴露（已裁定，替代旧访问器口径）**：`services` / `middlewares` 拿到的是**同一个可替换槽位上的 `Awaited<C>`**（稳定 Proxy 活视图，陷阱转发到槽位现读），不再有 `readConfig(key)` 访问器，也没有 `onConfigChange` / 失效订阅——刷新由框架按节拍重跑工厂完成，没有「变更事件」这一层（§10-13）。框架内部（core：cookie / 系统路由 / auth）仍经内部访问器读同一个槽位，该访问器**不进公共契约**。`ConfigContext`（`config` 入参）**没有** `config`（此时配置尚未就绪）。
11. **权限操作自注册内置且不可关闭（已裁定；原带 `registerPermissions?: boolean` 的版本已删除）**：`createAuthMiddleware` 在 `onReady` **无条件**调用 `client.registerPermissionOperations`，提交本次启动可见的操作目录，体 `{ service, version, operations }`（`service` / `version` 取 `app` 身份块）。权限目录提取内置为 `core/modules/permission-operations` 的 `extractPermissionOperations`，**输入是 `app.swagger()` 生成的 OpenAPI 文档**（机制在 common、权限点在各仓；文档作为唯一来源的理由见决策 26）。**硬化**：按 `operation` 去重（首次声明保留，重复项 `log.warn`）+ 按 `operation` 升序**稳定排序**（目录不随路由注册顺序抖动，方便 account 侧 diff 与缓存）。**失败不致命**（`log.error` 后继续启动）；`version` 为空 / 操作集为空也 `log.warn`。**为什么不开放关闭**：权限目录是 account 侧判权的前提，关掉它只会让本服务的接口在权限系统里变成「未知操作」。**`version` 必填**：身份块的 `version` 为必填字段，删除 `DEFAULT_VERSION`；权限注册与 openapi 均直接取该值。
12. **中间件名字正式化 + 逐单元日志（已裁定）**：① **类型层面**中间件就是一个注册函数 `(app) => void | Promise<void>`；`middlewares` 返回**有序数组**，**数组位置即注册序**；标准工厂返回具名 `MiddlewareUnit`（带默认名），裸函数的日志名退路为 `middleware[i]`；**不暴露 `dependsOn`**（§4.1 / §4.2）。② **逐单元日志**：中间件**注册**每个单元一条 `debug`；生命周期 **setup / init / dispose** 逐单元 `debug`（开始 / 完成），失败 `error`；字段名固定为全拼（D5）`{ service, unit, stage }`（生命周期另加 `phase: 'setup' | 'init' | 'dispose'`），`unit` = 有效名字、`stage` ∈ `resources` / `services` / `middlewares`。
13. **配置自动刷新（已裁定，最终口径）**：`config` **不是**一次加载后就冻结的快照——框架在装配期拿到首份后，按**内部固定节拍**（`DEFAULT_CONFIG_REFRESH_INTERVAL_MS = 60_000`）**自动重跑 `config` 工厂**，并提供 `refreshConfig(app)` 让调用方立刻触发一次。**刷新机制完全由框架持有一—`defineServer` 不提供 `configRefresh` / `intervalMs` 之类的旋钮**：应用只交 `ConfigFactory`，节拍由框架决定。规则如下：
    - **原子替换**：每次成功重跑都整体换掉 `ConfigAccess` 里的引用，任何时刻读到的都是「上一次成功的完整值」，不存在读到半份的窗口。
    - **Proxy 活视图**：`services` / `middlewares` / `clients` 拿到的 `ctx.config` 是**稳定的 Proxy**（同一引用，所有陷阱转发到槽位现读），所以刷新**不需要**消费点做任何事，连「把 `config` 交给别的对象长期持有」也自动跟随。代理是**深层**的：每个子代理只记**路径**、每次读都从槽位重新解析，因此解构（`const { x } = ctx.config`）与长期持有子对象都自动跟随；只有非容器值（原始值 / `Date` / `Map` / 类实例）按值返回。
    - **失败 fail-open**：重跑失败保留上一份配置并 `log.error`；**首份失败仍然让启动失败**（此时没有「上一份」可留）。手动 `refreshConfig` 的失败**抛给调用方**（写库后立刻验证的链路必须看见错误）。
    - **单飞**：同一时刻只允许一次重跑在飞，节拍撞上手动刷新时复用同一次结果，不堆积数据源查询。
    - **归属**：定时器登记进 `config` 阶段的 `Disposer`，关闭流程 flush 时清除，并 `unref()` 以免吊住事件循环。
    - **不含**：无变更通知、无 Redis 失效订阅、无 `onConfigChange` / `unsubscribeConfig`、无公共 `readConfig` 访问器——「推送变更」被「按内部节拍重跑 + Proxy 现读」整体取代。
    - **与数据源管理服务的关系**：`config` 工厂读的库表 / 缓存由谁维护（事务写入、管理端接口、进程内缓存）是**业务自己的事**，框架不参与。account 的 `systemConfigService` / `SystemConfigReader` 就是这一层——它决定「库里的值是什么」，框架决定「进程什么时候看到它」。典型链路：管理端 `setupSystem()` 写库后调 `refreshConfig(app)` 让本实例立刻生效，自动节拍负责让其它实例最终跟上。
14. **删除 `messages`（已裁定）**：见 §10-6。`ServerConfig.messages` 与其下游（core `response` 的码 → 文案映射）一并删除；错误只给稳定**码**，文案归前端 / i18n，框架不再承载 `messages`。
15. **`createProviderAuthMiddleware` 删除（已裁定）**：该函数与 `ProviderAuthMiddlewareOptions` 从设计中**彻底移除**。理由：`AuthClient` 已是唯一的校验注入点（`createAuthMiddleware(ctx, { client })`，§5.2.1 / §5.2.2），无需另立一套骨架。
16. **删除装配期依赖守卫（已裁定）**：删除装配期守卫（连同其专用错误码）。理由：`dependsOn` 已从契约与类型中移除（§10-3），**对要求不存在的东西做运行期检查没有意义**；类型层（含 `ServicesShape<S>` 闸门）已足够。
17. **引入 `resources` 统一引导，取代 `database`（已裁定）**：`ServerConfig.resources: (ctx: ResourcesContext) => R` **必填**，在 `config` **之前**（连 core 装配之前）执行；`ResourcesContext` 只含引导期存在的 `env` / `log` / `disposer` / `registerClassifyError`。资源包经 `ctx.resources`（`Live<Awaited<R>>`，剔 `false` 键）类型安全地交给后续每个阶段（不再写死 `database: Database`）。**三条硬约束**：① `resources` **返回值必须显式标注返回类型**（否则资源实现里的回调参数吃隐式 `any`）；② **缺省资源 = 显式可选 → `T | undefined`**（不是「键不存在」）；③ **`false` = 编译期静态开关**（不能做运行时条件；`Live<T>` 与运行时 `liveResources()` 双向剔除，保证二者一致）。框架只提供引导期 helper `createRedis(env, log?)` / `createCache({ env, prefix, redis?, log? })`（从 env 读 `REDIS_URL`，保持惰性包装规则 A），`createPrismaDatabaseModule` **已删除**（连同其专属 helper / 单测，见 §11-2）。**约定键**：`redis`（`createRedis` 返回值）→ 供 cache 与业务复用同一连接；数据层错误分类器由**每个资源各自**通过 `resources(ctx)` 的 `ctx.registerClassifyError(...)` 注册（一个资源一个，各管各的错误域；缺省落 `UNKNOWN_ERROR`）。
18. **七槽位恒定：`routers` 必填（已裁定）**：`ServerConfig` 的结构固定为「一个身份块 + 六个工厂槽位」，**`routers` 不再可选**。系统路由由框架自动注册（5 条，先于业务路由），故没有业务路由的应用也必须显式传 `routers: () => {}`——不允许「省略 = 无业务路由」的隐式分支（入口里不再有 `typeof server.routers === 'function'` 守卫）。同样没有外部客户端需求的应用也必须显式传 `clients: () => ({})`。代价是一行样板，收益是结构恒定、类型与运行时无分支，且「应用到底有没有业务路由 / 外部客户端」在定义处一目了然。
19. **框架缺口修复：swagger 时序 / operation 取值 / verify 入参（已裁定；其中①已由决策 26 取代）**：① ~~core 装配期另挂 root `onRoute` 采集框架路由注册表~~ —— **该自建注册表已删除**，权限目录改为直接读 `app.swagger()` 生成的文档（理由与形态见决策 26）；`registerOpenApi` 仍需 `await app.after()`，但那只是为了 swagger 自己的 root `onRoute` 钩子在任何路由注册之前就位。② **`operation` 取值**：`routeOptions.schema.operationId ?? routeOptions.url`（与权限目录同源、稳定、与 url 解耦）。③ ~~account `serviceUrl` 门槛~~ **已被决策 23 取代**：框架不再有 `serviceUrl` 概念，缺实现直接 fail-closed。④ **删除重复的 `adapter`**：`PrismaDatabaseModuleParams` 只保留 `createClientArgs`（返回**构造参数数组**，Prisma 7 适配器经构造参数注入）。⑤ **`AuthVerifyInput` 补 `resource` / `metadata`**：`resource` = 路由参数（`request.params`），`AuthVerifyMetadata`（`requestId` / `method` / `url` / `ip` / `ips` / `userAgent` / `referrer`）定义在 auth-provider 契约里，由 `auth` 一并填入。
20. **文档出口收到 `/system/openapi`，并删除 `@scalar/fastify-api-reference`（已裁定）**：① `@fastify/swagger@9` **不提供路由**（没有 `exposeRoute`），只装饰 `app.swagger()`；所以「文档作为服务的一部分元信息」必须由框架自己注册路由——放在系统路由里，而不是顶层单独占一个 `/reference` 前缀。② **移除 Scalar UI**：消费方是各仓 console 的 `api-gen`（`openapi-ts`）与构建期拉取，**没有人在浏览器里看文档**；UI 插件带来的只有依赖面与额外的鉴权特例（各仓用 `routeAccessControlsPatch` / `routerOperationIdPatch` 为 `/reference` 打补丁，多家逐字重复）。删除后这些补丁全部失去存在理由。③ 路由声明 `config.accessControls: ['NoLoginRequired']`，因此 `defaultAuthSkip` 不再需要按路径前缀特判文档路由——**路由是唯一事实来源**。路由**不隐藏自己**：文档就是权限目录，任何「不进文档」的开关都会制造出「路由活着、权限系统里却没有」的隐式状态。④ **原样返回、不套信封**：文档是机器可读契约（`openapi-ts` 直接消费），包一层 `{ status, message, data }` 就不再是合法 OpenAPI 文档；实现上返回已序列化的 JSON 字符串（Fastify 对 `string` payload 不触发 `preSerialization`），`content-type` 显式设为 `application/json`。
21. **鉴权提供方依赖分两层：框架只收两个能力，不收端点、不收地址（已裁定）**：框架层只认**能力**——「校验凭证」与「上报权限目录」，集中到 `core/modules/auth-provider`，**仅类型、仅 `auth` 消费**；提供方的**端点路径、`serviceUrl`、业务面**（`/user/*` / `/organization/*` / `/invitation/*` …）**全部不进框架**。理由：① 业务面会持续演进，收进框架等于「每加一个接口就要改 framework 并重发版」；② 连 `POST /gateway/verify` 这类框架级端点的**路径**也不该进框架——路径是提供方侧路由，改路径是它的日常变更，写进 framework 就把「account 改路由」变成「framework 发版」，还让框架看起来知道某家提供的部署拓扑。各仓业务面用 `openapi-ts` 从 `GET /system/openapi` 生成强类型 SDK。**签名直接依赖 `@taicode/auth-sdk` 的 `signToken`，不复刻**（见 §5.2.2 / 决策 23）。
22. **公开接口不得输出内部配置（已裁定）**：`POST /system/info` 是公开接口（没有 `admin` 保护），**永远不返回管理员用户名 / 内部账号列表**——它是撞库与提权的直接输入，不是「运行时信息」。排查管理员配置走运维通道（日志 / 数据库），不走 HTTP。公开接口的新增字段一律按此审：**任何从这里出去的字段都等于公开**。
23. **鉴权提供方客户端由业务注入，框架只留契约（已裁定，推翻此前「框架内置客户端」的写法）**：客户端**构造**依赖只有业务侧才知道的信息——`serviceUrl`（配置 / 服务发现 / 私有网络）、服务凭证（`accessKey` / `secretKey`，来自密钥管理）、以及项目自己的 `fetch` / 拦截器 / 超时 / 重试策略（各仓 HTTP 栈不同）。框架猜不出来，也不该猜；强行内置等于要求业务换栈，并把错误码 / 信封 / 签名三份契约同时钉进框架。

    - `core/modules/auth-provider` = **只有类型，零实现、零地址**（`client.ts` 已删；`AccountIntegrationConfig` / `readAccountConfig` / `accountClientFromConfig` 全部移除；**两个端点路径常量也已删除**——路径属于提供方侧契约）。
    - **命名提供方中性**：接口是 `AuthClient`，不是 `AccountClient`。account 只是当前的主要实现；自建 IAM / OIDC 网关 / 进程内静态校验都可以实现同一个接口替换掉它。类型名一旦叫 `Account*`，换提供方就等于「改框架」。
    - 注入点：`createAuthMiddleware(ctx, { client, cookieNames? })`，`client` **必填**（`AuthClient`：`verify` / `registerPermissionOperations`）。
    - **缺少 `client` → 构造期抛错**（不是请求期 fail-closed，也没有 `verify` 备用通道）。装了鉴权却无实现是配置错误，应早在启动前暴露；这样也不存在「静默放行」的窗口。
    - **失败语义固定**（`mapError` 已删除）：实现方**自己抛** `UserError` / `SystemError` → 框架原样透出；其余一律 `SystemError('EXTERNAL_SERVICE_ERROR')`。标记对象（`__authFailure`）的做法一并废弃——错误分类是响应契约，不能靠标记约定来传。
24. **`auth` 配置面收敛为两个输入参数（已裁定，推翻决策 23 里的 `verify` / `mapError` 写法）**：`AuthMiddlewareOptions` 只剩 `{ client: AuthClient; cookieNames?: readonly string[] }`。删除的四项与理由：
    - **`verify`**：与 `client` 语义重复（两个都能换校验实现），且 `verify` 让「校验逻辑」可以完全绕开 `AuthClient` 契约。删除后只剩一条注入形状，account 自身也走 `client`（方法里直接调本地 `services`）。
    - **`cookieNames` 保留为参数**（不是身份块字段）：cookie 名属于「凭证从哪读」的运行时输入，请求期解析（显式参数 → `server.cookieNames` → `['token']`），既不进 `AppIdentity`，也不在注册期定型。
    - **`skip`**：放行是安全决策。一旦可按服务改写，「这条路由要不要登录」就不再能从路由声明上读出来。约定只剩一条：**需要公开就声明 `config.accessControls: ['NoLoginRequired']`**。
    - **`mapError`**：错误分类是响应契约（401/403 还是 500），让调用方替换等于允许各仓自造状态码。
    - **`registerPermissions`**：权限目录是判权前提，不可关闭（见决策 11）。

    判断口径：**选项只收「输入」（提供方、凭证在哪），不收「行为」**——所有行为开关最终都会变成「同一个框架，五种语义」。
25. **同一口径推广到其余标准单元（已裁定）**：`cors` / `rateLimit` 按决策 24 的口径清掉最后一层多余的参数面。
    - **`cors` 删掉整个 `CorsMiddlewareOptions`**：`origins` 与 config 的 `cors` 键是**两个来源**（谁优先都要解释，解释完还是同一份数据）；`credentials` 四家一律 `true`，属**行为**。删除后签名回到 `createCorsMiddleware(ctx)`——与决策 1（D1「零参数即完整可用」）也重新对齐。允许的源只从配置读，`credentials` 固化。
    - **`rateLimit` 删掉 `defaultLimit` / `keyPrefix`**：`defaultLimit` 是**第二条规则来源**，且单位与路由级 `RateLimitRule` 不一致（`{ max, windowMs }` vs `{ limit, window /* 秒 */ }`）——同一件事两套量纲，必然出错。规则只认路由的 `config.rateLimit`（与 `auth` 只认 `accessControls` 一致）。`keyPrefix` 无非想改 `<service>:` 这个前缀，而 `service` 来自身份块，改前缀等于绕开身份，属行为。
    - **删掉 `RateLimitConfig.lockout`**：声明后**从未被任何实现读取**（死字段）。留着的代价是让人以为「锁定」已支持。
    - **删掉 `void ctx` 这类空转补丁**：用 `_ctx` 明确表达「按契约保留第一参数、本实现不用」。
    - **`redis-queue` 的三个配置改为 `extends RedisQueueCommonConfig`**：原来 `RedisQueueProviderConfig` / `RedisQueueConsumerConfig` / `BatchConsumerConfig` 各自重复声明 `redisUrl` / `redisClient` / `cleanupDelay`，三份副本迟早不同步。保留真正有默认值的调优项（`maxRetries` / `concurrency` / `consumerInterval` / `processingTimeout` / `batchSize` / `processingDelay`）——它们是**输入**，不是行为开关。

    判断口径同决策 24：**能由配置回答的，就不再给参数；只能是「一种语义」的，就不给开关。**
26. **权限目录只从 OpenAPI 文档提取，并强制所有路由声明 schema（已裁定，推翻决策 19-①的自建注册表）**：
    - **只有一份事实来源**：`auth` 在 `onReady` 里读 `app.swagger()`，`extractPermissionOperations(spec)` 直接遍历 `paths`。此前 core 自己挂 root `onRoute` 维护的「框架路由注册表」**已删除**（`installRegisteredOperations` / `readRegisteredOperations` / `toPermissionOperations` / `REGISTERED_OPERATIONS` 全部移除）。理由：两套来源必然漂移——HEAD 自动派生、插件前缀、第三方插件自己注册的合成路由（如 `@fastify/cors` 的 `OPTIONS *`），只要有一处处理不同，文档与权限目录就会对不上，而**对不上的那部分永远不会报错**。文档既能保证与对外契约一致，也让「文档里有什么、权限系统里就有什么」成为**可验证的事实**。
    - **时点**：`@fastify/swagger` 的 `swagger()` 在 `ready` 之前调用会抛 `'.swagger() must be called after .ready()'`，所以读文档必须放在 `onReady`（core 的 `registerOpenApi` 先注册，它的 `onReady` 先跑，本钩子拿到的一定是完整文档）。
    - **强制 schema 是这条链路的前提**：core 装配期新增 `installRouteSchemaGuard`（`core/modules/schema`），在 root `onRoute` 上校验 **`operationId` / `summary` / `description` / `tags` 四项齐全**，缺一项**直接抛错**（同步冒泡为启动失败）。没有它，「路由存在但权限系统里没有」这种故障会静默到线上才被用户发现。
    - **只按方法排除**：`HEAD`（Fastify 为 GET 自动派生，schema 与 GET 相同）与 `OPTIONS`（CORS 预检，永远不是业务操作）。两类都是**方法级的结构事实**，路由无法参与决定。**没有「声明一个标记就不检查」的入口**：任何按路由声明放宽守卫的布尔值，都等于把「路由活着、权限系统里却没有」这个洞**显式地**重新打开，比遗漏更危险——因为它看起来像设计。缺 `schema` 的普通路由**不给口子**——没有「先跑起来再补」，因为补是不会发生的。
    - **`routerSchema` 不再补默认 `tags`**：默认值正是「先跑起来」的入口。四项元信息在类型上就已必填，运行期守卫只兜住绕过工厂直接写 `schema` 的情况。

    判断口径：**能被机器验证的契约，就交给机器验证；能被推导出来的，就不要维护第二份。**

27. **两个入口各自组装，不再共用带 `phase` 的装配器（已裁定）**：
    - **问题**：曾有一个内部函数 `bootServer({ server, env, phase, listen })` 承载两处共用流程，用 `phase === 'start'` 决定跑不跑 `config` / `init` / `listen`。这是把已删除的 `mode`（§3.2）改个名字搬回框架内部：步序不在入口函数里，而在「表 + 参数 + 若干 `if (isStart)`」里；每加一个入口就多一个分支；「哪一步在哪个入口执行」需要跨文件对照才能回答。
    - **现行**：`bootServer` / `BootInput` / `BootedServer` / `phase` 参数全部删除。`core/boot/steps.ts` 只提供**单步实现**（`createBootContext` / `createDocumentContext` / `buildResources` / `setupResources` / `registerCoreStep` / `registerDocumentCoreStep` / `buildConfig` / `buildClients` / `buildServices` / `registerMiddlewares` / `registerSystemRoutesStep` / `registerRouters` / `installShutdownHook`），零 `phase` / 零 `mode` / 零跳过集；`startServer` 与 `generateOpenApi` 在 `core/entries.ts` 里**各自写完整步序**（§7.1）。共用的是「一步怎么做」，不是「跑哪几步」。
    - **入口标记曾经存在，现已删除**：一度用 `attachServerEntry(app, 'start' | 'openapi')` 让 `auth` 的 `onReady` 知道自己在哪个入口。但正确的做法不是「给钩子一个开关」，而是**不让它在构建期存在**：`generateOpenApi` 不装 `middlewares`（中间件不注册任何路由，对文档零贡献），`auth` 单元因而根本不被构造，权限目录自注册也随之消失。→ 副作用随能力一起消失，不需要额外标记，也不会出现「忘了判断入口」的新洞。
    - **`generateOpenApi` 收紧四处**：① 用 `createDocumentFastify()`（`logger: false`），不装 logger / `requestId` / `trustProxy` —— 构建期一条请求都不会发；② 不装 `middlewares`（不注册路由）；③ **不构造 `resources` / `config` / `clients` / `services`**（传只读空占位 `services` / `clients`，即 `DOCUMENT_UNITS`）——它们存在的意义是「让服务跑起来」，而构建期不跑服务；④ 不注册关闭流程（没 `init`、没建连，无物可 flush），改为 `finally { await ctx.app.close() }` 仅释放 Fastify 自身句柄——构建脚本不再留悬空实例。
    - **文档的来源被收敛为两个槽位**：只有 `routers` 与系统路由能贡献接口。这不是约定而是**结构保证**——`resources` / `config` / `clients` / `services` 的 ctx **没有 `app`**，拿不到实例就无法注册路由。因此框架**不为其他槽位做任何发现或容错**（“其他地方提供的一概不生成”）。

28. **新增 `clients` 槽位（已裁定，修正决策 17 把外链客户端收进 `resources` 的口径）**：`ServerConfig` 从「`app` + 五个工厂」变为「`app` + 六个工厂」，`clients` 排在 **`config` 之后、`services` 之前**。
    - **问题**：决策 17 写的是「`database` / `clients` 字段的职责统一收进 `resources`」。但外链客户端的**地址与凭证来自业务配置**，而 `config` 在 `resources` **之后**执行——把客户端塞进 `resources` 等于让资源层去读一个还不存在的配置。该口径**结构上不可实现**。
    - **为什么不能退化成 `services` 的子步骤**：`ServiceContext` 故意不含 `services`（禁 service 互依，§4.3），所以多个 service / middleware 需要**共享同一个客户端实例**时没有任何通道。客户端要么各 service 私建（重复连接池 / 重复鉴权 / 配置散落），要么必须有一个正式阶段。
    - **语义分界（写死）**：`resources` = **我们拥有的基础设施**（DB / Redis，连接串来自 env）；`clients` = **我们调用的外部服务**（地址 / 凭证来自业务配置）。`ClientsContext` 与 `ServiceContext` **同一依赖集**（`log` / `disposer` / `resources` / `config`），没有 `env`、没有 `services`、没有 `app`。
    - **关闭序插入一步**：`flushServices` / `disposeServices` **之后**才 `flushClients`——service 的 `dispose()` 可能还要发一次外部调用；`flushClients` 之后才 `flushConfig` / `disposeResources` / `flushResources`。关闭序因此从六步变八步（第 7 步 `disposeResources` 是后加的：资源应当自己负责断连，`ctx.disposer` 只留给应急与自定义业务，§4.4 / §7.3）。
    - **代价（明确承认）**：框架一个字节都不读 `clients`，它靠「排序需要」立身而非「框架能力需要」；且每个应用多一行必填（无客户端写 `clients: () => ({})`）。收益是共享实例有了正式归属、构造期副作用有了统一出口（`ctx.disposer`），并让「基础设施 / 外部依赖」在类型上不可混淆。
    - **`AuthClient` 不需要额外通道**：它是 `middlewares` 槽位的输入参数（`createAuthMiddleware(ctx, { client })`），`clients` 槽位只是它**自然的构造位置**（account 这类需要 `config` 才能拿到地址的提供方），不是新机制。
29. **预置数据走 store 的 `seeds` 数组，单元生命周期不再有 `cleanup()`（已裁定；先后推翻目录约定、服务级 `testdata` 槽位与回调形态）**：
    - **问题**：把「用例间重置」做成单元生命周期（`defineResource(value, { cleanup })`），会让每个单元都被迫认识测试；而真实的重置是**跨单元、跨顺序**的（先清子表再清父表、先清库再清缓存、下游 mock 也得复位），塞进逐单元的声明序循环里注定不完整。
    - **现行口径**：预置数据定义在 **store 自己**的配置上——`seeds: [seedModule]`，元素是 `defineStoreSeed<StoreValue>({ name, deps, load(value, { env, log }), clean?(value, { env, log }) })` 产出的 seed 模块。装载器 `runSeeds()` 在 `core/boot/seeds.ts`，装配期在 `readyTasks` 之后跑；清理器 `cleanSeeds()` 同文件，`reset()` / `reprovision()` 在 store 清理之前按逆序调用（§4.5）。执行序是「store 声明序 → seed 数组序」，`deps`（其它 seed 的 `name`，可跨 store）优先；装配期校验重复名、缺失依赖与环。
    - **为什么不是服务级 `defineServer({ testdata })` 槽位（推翻上一版口径）**：数据属于 store，不属于整个服务；服务级槽位把「谁的数据」降成一段约定，还让开发环境（`pnpm dev` 也需要基线）与测试环境各自找入口，最终写成两份。放在 store 上后，`clean` 与 `seeds` 成对出现，复位语义读一眼就完整。
    - **为什么不是目录约定（推翻本决策初版）**：新定义是**纯值**，所有槽位都是显式数组，目录发现是定义层唯一的全局副作用（读 cwd）。
    - **为什么数组元素是 `defineStoreSeed(...)` 模块，而不是内联对象字面量 / 回调函数**：所有槽位都是「声明单元 → 列进数组」，seed 保持同一形状才能放在单独文件、被复用，也让校验落在定义期。泛型参数不会从数组元素上下文反推，所以 seed 模块自己写显式泛型（或标注 `load` 参数）；`StoreDefinition.seeds` 用 `NoInfer<Value>` / `NoInfer<Env>` 把推断源限定为 `create`。回调形态（`seeds: (store) => [...]`）已否决：它没有名字、无法被 `deps` 引用，也无法单独复用。
    - **seed 自带 `clean`，但不是单元生命周期**：真正的重置既需要单元 `clean()` 的整体清空，也需要 seed 按自己写下的标记精确回滚（例如只删本 seed 的固定 id、只清它写过的缓存）。因此 seed 有 `clean(value, { env, log })`，在 store 的 `clean()` **之前**按执行序逆序运行；这仍然不是把测试责任塞进所有单元——只有声明了预置数据的 seed 才需要它。没有 `cleanupSeeds` / 服务级 cleanup 开关。
    - **环境闸门不降为跳过**：`runSeeds()` 由环境闸门守（`CLEANABLE_ENVS`，与测试库闸门同一份实现）；`startServer` / `buildApp` 在非可清理环境下**不调用**（静默跳过，因为生产本就不该有这份数据），`createTestServer` 无条件调用、靠入口闸门报错。
    - **重置**：`reset()` = 闸门 → `cleanSeeds()`（seed 逆序）→ `clean()`（stores → clients → services）→ 重放 `readyTasks` → **重放 store seeds** → 重跑 configs（只此一次），回到的是装配后的基线而不是空库；`reprovision()` = 同样先 `cleanSeeds()` 再清数据 → 关旧实例 → 重新装配，预置数据随装配自然重放。`resetTestData()` / `flushServices()` / `cleanServerData()` 均不公开：前者清不掉内存态、也重放不了 `ready()` 副作用，后者被 `app.close()` 的逐单元 `dispose()` 与 `reprovision()` 内部步骤完全覆盖。
    - **注入装配产物，不自己建客户端（保留本决策的修订口径）**：初版写的是「脚本自己建客户端（只依赖 env）」。实测两个硬伤：① 每个脚本都要复制一遍构造参数；② **够不到进程内状态**（account 曾为此发明 `globalThis` 重置注册表）。现行：框架把**该 seed 所属 store 的值** + `env` 快照 + `log` 作为**唯一入参**递给 `load(value, { env, log })` / `clean(value, { env, log })`——脚本写数据的地方就是被测服务读数据的地方。**唯独不给 `app`**：`inject()` 等于用业务链路造数据，会让基线不再确定。
    - **依赖边界没有放宽**：seed 只写自己的 store，`deps` 只决定执行顺序、不注入实例；要写别的 store 就把 seed 放到那个 store 上，要共享常量走普通模块 import。单元生命周期也不因测试而变形。

    ---


30. **权限声明改为「角色 key 数组 + 服务级角色元数据槽位」（4.0.0-beta.14）**：
    - **问题**：`permission: { roles, grants }` 把角色元数据（含固定 UUID）写在**每条引用它的路由**上——同一角色 N 份副本，改名要改 N 处；UUID 是权限中心分配的身份，不该成为声明方的输入。
    - **现行口径**：`permissions: readonly string[]`（**必填**，角色 key 数组，如 `['account.basic']`）→ OpenAPI `x-permissions: string[]`；角色元数据 `{ key, name, description, global }` 改由 `defineServer({ permissions: { roles } })` 声明一次，随权限目录一起上报（§5.3）。
    - **兼容**：`x-permissions` 非数组（含旧对象形状）归一为 `[]`；旧类型 `PermissionDeclaration` / `PermissionRoleDeclaration` 已删除，不得再作为规格出现。
    - **生产者归属**：`routerSchema()` 与上述权限类型是 `installRouteSchemaGuard` 的对偶，**留在 `core`**；分页 / 信封等可选 zod 约定搬去 `schema` 出口（§3-8）。


## 11. 文档维护约定

> 面向 `design.md` 本身与旁证目录（`proposals/*` / `research/*`）的维护规则，防止「已否决方案」以活规格形式残留、误导落地。

1. **提案被否决 → 正文删规格，不留横幅糊弄**。被否决的 `proposals/*` / `research/*`：正文**不得保留任何可照着实现的规格**（类型定义、字段表、代码块、步骤清单、报错文案）。只保留三类内容：① 否决理由；② 仍然有效的现状事实对比；③ 不依赖被删概念的结论。历史由 git 保存，文档不是历史存档。
2. **已删除概念不得以活规格出现**。凡属已裁定删除者（**旧的 `clients` 配置字段**（外链客户端统一收进 `resources` 的写法，§10-17）—— 注意与现行的 **`clients` 工厂槽位**（§3.2 / §10-28）是两回事：前者指「配置里摆一个 clients 字段」，后者指「一个可注入、可共享、在 `config` 之后构造的工厂槽位」 / `database` / **装配期模块依赖 `dependsOn`**（连同 `validateLifecycleDependencies`；store seed 同样不声明 `dependsOn`——seed 之间的顺序用 `deps: [name]` 表达，§4.5 / §10-29） / `ServerModule` / `ModuleAssembly` / `CoreOptions` / `ResponseUnit` / `DEFAULT_VERSION` / `messages` / `mapStatus` / `configure(app)` / `defaultMiddlewares` / `readConfig` 公共访问器 / **旧的无节拍、不可刷新的「`config` 一次加载」口径与其配套的 Redis 失效订阅**（现行口径是框架内部节拍自动重跑 + `refreshConfig` 手动刷新，§10-13） / **`configRefresh` / `ConfigRefreshOptions` 这个应用侧旋钮（节拍收归框架内部，§10-13）** / `validateLifecycleDependencies` / 装配期依赖守卫及其错误码 / **单元生命周期 `cleanup()` 与 `cleanupResourceUnits`（复位改为单元 `clean()` + store `seeds`，§4.5 / §10-29）** / `createProviderAuthMiddleware` / `AccountClient` / `createPrismaDatabaseModule` / `auth` 的 `verify` / `skip` / `mapError` / `registerPermissions` / `AuthSkip` / `__authFailure` 标记（§10-24） / **自建路由注册表（`installRegisteredOperations` / `readRegisteredOperations` / `toPermissionOperations` / `REGISTERED_OPERATIONS`，§10-26）** / `routerSchema` 的默认 `tags` 兜底 / **`@taicode/common-server/app` 子路径与 `source/app/` 目录（包根是唯一入口面，§3 / §7.1）** / **`core/modules/schema/builders.ts` 这个文件位置（拆分后 `routerSchema` 留在 `core/modules/schema/router-schema.ts`，可选的 zod 约定搬到顶层 `schema/`，§3-8）** / 中间件的「对象键序」形态（改为**有序数组** + 具名 `MiddlewareUnit`，§4.2）/ `app/errors.ts` 里的错误类（改为复用 `@taicode/common-base`，D7） / `schema.hide` 及其豁免（文档即权限目录，无「不进文档」开关） / **`bootServer` / `BootInput` / `BootedServer` 及 `phase` 参数（两个入口各写步序，§10-27）** / `boot/phase.ts`（先入 `boot/entry.ts`，随后随入口标记一並删除）/ **`boot/entry.ts` 与 `attachServerEntry` / `readServerEntry` / `ENTRY_START` / `ENTRY_OPENAPI`（出文档不装中间件，副作用钩子不会被构造，无需入口标记，§10-27）/ `OPTIONS *` 的方法豁免之外的任何守卫口子 等），只能以「已删除 / 已否决 / 不得声明」的**陈述**出现，**不得**出现在代码块、类型签名或表格的规格列中。
3. **结论变更要改口径，不要双份并存**。若某结论被推翻，**直接改结论本身**并注明现行做法（例如 `createProviderAuthMiddleware` → `createAuthMiddleware({ client })`，§10-15 / §10-24 / §5.2.1），不得让同一文件里旧结论与新注记并存、自相矛盾。
4. **`design.md` 的修改在 `main` 上 commit + push**（common 不再维护独立设计分支，见 §10-18）。
