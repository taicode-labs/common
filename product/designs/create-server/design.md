# 服务框架设计：定义 / 启动 / 出文档，三件事分开

> ## ⛔ 已废弃（2026-11-17）
>
> 本文描述的 `defineServer(definition, assemble)` + 四槽位 + 单元 + `generateOpenApi` 体系**已从
> `packages/server` 移除**，仅作为历史记录保留，**不要据此写代码**。
>
> 现行设计见：
> - [`../app/design.md`](../app/design.md)：Module 图 + LayerPolicy（`defineApp(layers, roots)`、依赖闭包）。
> - [`../app/usage-server.md`](../app/usage-server.md)：server 的标准写法（模块工厂、`startServer`、测试）。
>
> 与本文的主要差异：没有槽位 / 单元 / `Assemble`；每个资源一个 Module，依赖显式写进 `dependencies`；
> HTTP 是 `fastify` / `fastify:plugin` / `fastify:router` 三层普通模块；测试直接组装模块，
> 不再有 `createTestServer` / `reset()`；出文档入口（`generateOpenApi`）已删除，待以
> `generateLocalOpenApi(modules)` 重新设计。
>
> 以下为原文，**内容不再维护**。证据与调研在旁证目录，本文只引用、不复述：
> `research/{A,B,C,D}.md`（v1 调研）、`research/{E,F,G,H}.md`（后续补充）、`proposals/N2-define-server-interface-types.md`、`proposals/P1-boot-shutdown.md`（已废弃）；`proposals/N1-define-server-slots.md` 已并入本文并标记为被取代（§10-35）。
>
> **语义基准（与 `packages/server/source/core/types.ts` 逐字一致）**：三入口 API（`defineServer` / `startServer` / `generateOpenApi`）、框架**固定加载 env** + 用户提供 `config(ctx)`、`defineServer(definition, assemble)` 的**两个入参**——`definition` = **一个身份块 `app: AppIdentity` + 四个工厂槽位（`stores` / `config` / `clients?` / `services`）**（`permissions` 是可选的静态声明，不是工厂），`assemble` = **一段普通 Fastify 代码**（`addHook` / `register` / 路由 / `onReady`）；**没有 `middlewares` / `routers` 槽位**——插件与路由本身就是 Fastify 的能力，框架不再包一层；core **锁定**（`schema` / `response` / `cookie` / `openapi` / `logging`）、错误契约**强制**（复用 `@taicode/common-base` 的 `UserError` / `SystemError`，框架只做状态码映射，不可配置）、生命周期归**单元**（`init` / `clean` / `dispose` / `classifyError`，没有 `setup`，没有 `disposer`）。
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

> **下一阶段（未纳入本规格）**：服务运行时与 API 层的拆分（`proposals/N3-runtime-http-split.md`），以及共享 `boot` 生命周期内核（目标设计 `../boot/design.md`；server 已迁移，web 暂停并保持原状）。这些设计被接受并实现之前，本文语义不变。

---

## 2. 设计原则

| # | 原则 | 落地 |
|---|---|---|
| **D1** | 默认就在函数里，不在配置里 | 每个横切能力都是**内置插件**，由框架装配时默认安装（`cors` / `auth` / `requestLimit`），业务不需要任何注册代码；不存在「框架没做完，所以你必须写 `false`」这种状态 |
| **D2** | 单一 `ctx`，全 hook 统一签名 | 四个槽位都是 `(ctx) => ...`，`assemble` 是 `(ctx) => ...`，`ctx` 是同一对象的分阶段视图。加依赖不改签名 |
| **D3** | 配置只给一个方法 | `defineServer` 只要求 `config: (ctx: ConfigContext) => Config`；env 由框架按固定约定加载，`config` 的调用与**重跑（自动刷新）**全部由框架管理（**首份在装配期加载，之后由框架按内部固定节拍（60s）自动重跑；测试复位时由 `TestServer.reset()` 再触发一次，业务侧没有手动刷新入口；每次成功都原子替换整份配置，`ctx.config` 是稳定的 Proxy 活视图**，见 §10-13）；`ctx`（`ConfigContext`）是**配置尚未就绪时的可见视图**，= `env + log + stores`（存储包挂在 `ctx.stores` 上）（§3.1 / §3.2 / §6） |
| **D4** | 配置分层：env 管「怎么连」，数据库管「怎么跑」 | 基础设施连接（Postgres / Redis / 端口）只走 env；业务运行配置统一从数据库（`SystemConfig`）加载 |
| **D5** | 命名不用缩写 | 标识符全拼（`requestId` / `database` / `configuration` / `stores`）；HTTP header 用 kebab-case 全拼（`x-request-id`）。仅第三方既定名（`pino` / `jsonc`）例外；类型参数只用于「让一份定义推导出自己的形状」（`defineServer` 的五个泛型，§3.2.1），不用注册表 / 全局声明合并 |
| **D6** | 公共契约不接触框架内部 | 结构上：公共 ctx 只提供 `AppInstance`（带 `ZodTypeProvider` 的 `FastifyInstance` 别名，见 §6）与 `LoggerLike`；插件就是 `fastify` 的 `FastifyPluginAsync`，注册后不再暴露内部钩子名 |
| **D7** | 错误契约强制，不可配置 | 错误类型**复用 `@taicode/common-base` 的 `UserError` / `SystemError`**（单一来源，业务从 base 导入），框架**不重复实现错误类**；框架只负责**状态码映射**（`UserError`→400 / `SystemError`→500）与响应信封，不存在错误类工厂或状态码映射配置 |
| **D8** | services 相互依赖**允许但不推荐**，顺序由声明决定 | 生命周期单元不声明依赖（**无 `dependsOn`**），名字就是**槽位对象的键**；`services` 之间可以相互引用，但**框架不提供排序**：顺序语义只有「按对象声明序 `init`、倒序 `dispose`」（业务插件在 `assemble` 里的注册序由书写顺序决定；内置插件由预设按固定序安装）。依赖因此必须在**调用期解析**（或惰性取用），不得假设对方在 `init` 时已就绪；循环依赖不被禁止，但没有任何顺序保证。键名只用于**错误定位 / 日志跟踪**（§4.1 / §7.1） |
| **D9** | 配置前存储从 env 引导，业务配置可来自数据库 | `DATABASE_URL` / `REDIS_URL` 等连接串由**引导期 helper 在配置前**从 env 读（固定约定；`stores` 里调用），用于构造存储包（如 `database` / `redis`），**不**取自 `config` 返回值；`config` 只产出**业务配置值**（可读 env，亦可经存储包里的 `database` 读库），其入参 `ConfigContext` 已带存储包（`ctx.stores`），避免「配置需 database、database 需配置」的循环依赖（§3.1 / §3.2 / §6） |
| **D10** | **测试友好是第一级支持要求** | 框架自己提供测试对象 `createTestServer(server)`：它跑与生产**逐行相同**的装配，只去掉 listen 与信号处理器；用例间复位由两个原子操作承担——`reset()`（实例不变）与 `reprovision()`（换实例）。测试与生产共用同一份槽位、同一份 core、同一套 `testdata/`；业务不再自建 `test/app.ts` / `createServiceContext` 之类的 harness（§7.5 / §10-32） |

一句话：**旧设计让每个服务「组装一个服务器」；本设计让每个服务「声明一个服务」。**

### 2.1 概念定位：core 与「服务仓声明的东西」

`create-server` 里只有一条硬分界，判断依据是**谁拥有、能否替换**：

| | 内容 | 谁拥有 | 能否替换 | 何时构造 |
|---|---|---|---|---|
| **core**（框架机械） | `schema` / `response` / `cookie` / `openapi` / `logging`（+ `requestId` + 5 条系统路由） | **框架** | ❌ 既不能替换也不能修改 | `createFastify` 之后立即装配 |
| **服务仓声明的东西** | `stores` 产出的存储（`database` / `redis` / `cache`）、`clients` 产出的外部客户端、与 `services` 产出的业务单元 | **服务仓** | ✅ 可整体替换、可增删 | `stores` 在 `config` **之前**；`clients` / `services` 在 `config` **之后** |

**唯一分界**：core 锁定；除此以外的一切都由服务仓自己声明、自己构造，框架只提供工厂与接线位（`stores` / `config` / `clients` / `services` + `assemble` 里的普通 Fastify 代码）。

**`database` / `redis` / `cache` 不在 core 里**：框架不持有它们；`redis` / `cache` / `database` 客户端均由各仓在 `stores` 中自行构造（§3.1 / §3.2）。**外部服务客户端也不在 core 里**：由各仓在 `clients` 中自行构造（它们需要 `config` 才能拿到地址 / 凭证）。

**「框架提供的工厂」不等于 core**：core 的判据是「框架替你**强制**、你**不能**替换」，不是「框架写了这段代码」。所以查询 / 列表 / 统计 / 信封这些 zod 工厂尽管也在本包里，却**不在 core**（`source/schema/`，§3-8）——业务完全可以不用它们、自己写 zod schema，不会有任何机制失效。住进 core 的唯一后果是让人误以为必须照抄。

---

## 3. 对外 API

使用者只接触以下几类导出（包根 `packages/server/source/index.ts` = `core` + `schema` + `redis` + `redis-queue` 四个出口的并集；`core/index.ts` 逐项列举，不写 `export *`。**内置插件不在出口面**——它们由框架装配时默认安装，见 §4.2）：

1. `defineServer(definition, assemble)` / `startServer()` / `generateOpenApi()`（定义 / 启动 / 出文档）。**没有 `refreshConfig`**：`config` 的重跑是框架内部节拍与 `TestServer.reset()` 的事，业务侧不存在「手动刷新配置」的入口（§10-13）
2. **测试支撑（第一级能力）**：
   - `createTestServer()` —— **测试对象的唯一构造器**（集成、单元、单路由 / 插件都用它）。测试连哪个库、跑哪几道闸门、按什么顺序结算、`testdata/` 怎么装载与重放，全部是它内部的步骤；调用方只拿结果（`app` / `env` / `stores` / `config` / `clients` / `services` / `log`）与两个原子操作 `reset()` / `reprovision()`（§7.4 / §7.5）
   - **认证（设计已定、尚未落地，T3）**：`testServer.auth.issueSession(credentials)` / `auth.revoke(session)` 调**预设交给内置 `auth` 插件的那份 auth 提供方**——`AuthClient` 不变，同模块的可选伴生接口 `AuthSessionIssuer` 提供 `issueSession` / `revoke`；不经过路由、不解析 cookie，返回 `TestSession`（`token` / `user` / `userId` / `headers`）。**服务端只有 auth，没有「sign-in」**：`issueSession` 是「用凭据向提供方换一份会话」，与端点名无关。提供方没有签发能力时用 **`testAuth.createStubAuthClient()`**，经 `services` 槽位的 `auth` 键注入（应用把 `AuthClient` 作为 `services.auth` 给出；测试用组合定义换掉这个键，§7.5.6 / T3）
   - **数据**：`defineTestData()`（§4.5）
3. **内置插件由框架默认安装**（`cors` / `auth` / `requestLimit`，实现住 `source/plugins/`，是 `core` 装配流程的内部依赖，**不导出、没有 subpath**）：业务不写 `ctx.app.register(...)`，装配时 `runAssemble` 在业务 `assemble` 之前调用预设；唯一的供给是 `services.auth`（`AuthClient`，形状由 `AuthGate` 在编译期校验，缺席时告警跳过）。框架在装配前把 `ServerContext` 挂到根实例上，插件体从那里读 `config` / `log` / `onReady`。「不封装」（`fastify-plugin`）由框架内部完成，**业务自写的全局插件直接用 `fastify-plugin`**（Fastify 生态的通行写法，不是本包的 API）；内部包装函数 `asGlobalPlugin` **不导出**。槽位单元用**槽位专用构造器** `defineStore(value, lifecycle)` / `defineClient(value, lifecycle)` / `defineService(value, lifecycle)`（给对象挂 `init` / `clean` / `dispose` / `classifyError`，§4.4）；`createRedis()` / `createCache()`（请求期 Redis / 缓存 helper，在 `stores` 里自行构造；它们由**包根**的 `redis` 出口提供，不在 `core` 出口里）
4. **错误类型不在本包导出**：`UserError` / `SystemError` 复用 `@taicode/common-base`，业务直接从 base 导入并抛出二者（框架只负责状态码映射与信封，§5.1）
5. `loadRuntimeEnvironment()`（`startServer` / `createTestServer` 覆盖不到的**工具进程**的唯一 env 出口，如 `prisma.config.ts` / `scripts/*.ts`；层名 / 顺序 / 覆盖规则不导出）
6. `@taicode/auth-sdk`：服务凭证签名用它的 `signToken`（**不转出、不复刻**：签名是跨仓契约，account 验签用同一套实现，框架自己再写一份就是多一处需要同步的副本）。**鉴权提供方的路径与地址同样不在导出里**——它们是业务契约，由各仓自己的 `AuthClient` 实现持有
7. 类型：**只导出业务需要起名字的类型**——四个工厂 ctx（`StoresContext` / `ConfigContext` / `ClientsContext` / `ServiceContext`，独立文件里的工厂标注参数时要用）、装配回调 ctx（`ServerContext`）、请求上下文（`RequestContext`）、鉴权（`AuthClient` / **可选的会话伴生接口 `AuthSessionIssuer`**（`AuthCredentials` / `AuthSession`）与合成类型 `AuthProvider`）、路由 schema 契约（`RouterSchemaTypeRegistry` / `RouterPermission` / `RouterPermissionItem` / `BuiltInPermissionKey`）、测试会话类型（T3 的 `TestSession`）。**测试对象的类型不导出推导助手**：测试文件里 `typeof testServer` 就够
   - `RouterSchemaTypeRegistry` 是**「没人 import 但必须导出」**的名字：业务仓用 `declare module '@taicode/common-server'` 做接口扩展，声明合并要求它出现在根 `.d.ts` 里（它收窄角色 key）。§3.2.1 曾计划再用一个 `ServerTypeRegistry` 声明整个项目的 Server 类型，**该方案已撤销**（§10-35）——形状由 `defineServer` 的泛型推导，不需要模块扩展。
   - 其余形状（`AppInstance` / `LoggerLike` / `PermissionRoleDefinition` / `SlotView` / `Unit` / `UnitLifecycle` / `ServerDefinition` / `Server` / `RateLimitService` / `AuthVerifyMetadata` / `AuthVerifyInput` / `AuthVerifyResult` / `AuthVerifyPayload` / `RegisterPermissionOperationsPayload` / `AuthPluginOptions` / `RateLimitPluginOptions` / `TestServerOf` / `TestData*`）**不再导出**：它们只出现在推导结果里，业务永远只是「把字面量交给框架函数」，从不手写这些类型。测试对象也一样——`const testServer = await createTestServer(server)` 之后直接 `typeof testServer`，比一个公共类型更直白，也少一个需要记住的名字。
   - `ServerDefinition` 一并退出导出面：产物类型 `Server` 有品牌、但业务从不需要命名它（定义是 `defineServer(...)` 的返回值，测试用 `typeof testServer`），能命名它反而诱导「手写一份定义类型」的错误写法。
8. **路由 schema 工厂分两处**，判据见 §2.1：
   - `routerSchema()` 属 **core**（`core/modules/schema/router-schema.ts`）：它是 `installRouteSchemaGuard` 的**对偶**——守卫强制每条路由带 `x-permissions`，而只有它会产出该字段。把生产者挪出 core，守卫就变成「只提要求、不提供手段」。
   - 查询 / 列表 / 统计 / 模糊检索与响应信封（`queryParamsSchema` / `queryResultSchema` / `listParamsSchema` / `listResultSchema` / `rangeQueryParamsSchema` / `rangeQueryResultSchema` / `statisticQueryParamsSchema` / `statisticQueryResultSchema` / `fuzzQueryParamsSchema` / `fuzzQueryResultSchema` / `responseSchema`）属 **`schema` 出口**（`source/schema/`，subpath `@taicode/common-server/schema`）：纯 zod 约定，**零运行时机制**，业务不用它们、自己写 zod schema 不会让任何机制失效。`core` 的语义是「不可替换」，把可选约定塞进去会让人误以为必须照抄。
   - 两者都从**包根**转出，所以下游 `import { queryParamsSchema } from '@taicode/common-server'` 的写法不受影响；`responseDataSchema` 是 `responseSchema` 的内部积木，**两个出口都不导出**。
  - subpath 取名为 `./schema`（与既有的 `./redis` / `./redis-queue` 对齐），**不叫 `defined-schema`**：后者是英语过去分词，读起来像「已被定义的 schema」，描述的是一份产物而不是一类约定。

> **导出原则**：只导出调用方**真的需要握在手里的东西**。能被封装成「一个函数做完」的步骤，就不要拆成若干个函数导出——一旦导出，调用方就要负责调用时机与顺序，而**顺序本身就是安全属性**。测试库的闸门、schema 派生、`DATABASE_URL` 回写都属于这种情况：它们是 `createTestServer()` 的内部步骤。

> 出口**逐项列举**，不写 `export *`：`export *` 会把「顺手多写一个辅助函数」自动升格成公开 API，而且没人会注意到。列举之后新增导出必然是一次显式编辑，写的人得先回答「谁会 import 它」。框架内部互相消费的（`createErrorResponse` / `ResponseEnvelope` / `SuccessResponse`、`extractPermissionCatalog` / `extractPermissionOperations` / `PermissionCatalog` / `PermissionOperation`、`responseDataSchema`、`TestData*`、`types.ts` 里的装配期形状）一律不出现——它们在各自模块里照常可用，只是不再对外承诺。`core/index.ts` 因此**不转出 `schema` 出口的任何一个工厂**：它的导出就是「core 拥有什么」的清单，把别人的东西列进来等于虚报边界。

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

**② config：用户只提供 `config`**。业务运行配置（原 `globalConfig`）统一由 `defineServer` 的 `config: (ctx: ConfigContext) => Config` 提供；框架负责调用（仅运行期入口，`generateOpenApi` 不跑）并把结果**直接作为 `ctx.config`** 交给 `clients` / `services` 与 `assemble`（**`assemble` 也能读配置**——路由 handler 里读 `ctx.config` 是正常写法）。**配置是可刷新的快照**：首份在装配期加载，之后由框架按**内部固定节拍**（60s，应用不可配置）自动重跑 `config` 工厂（唯一的显式重跑在 `TestServer.reset()` 末尾，业务侧没有手动触发入口）；每次成功的重跑**原子替换**整份配置值，因此所有消费点通过 `ctx.config`（**稳定、按路径解析的深层 Proxy 活视图**）读到的永远是最新一份（§10-13）。入参 `ctx` 是**配置尚未就绪时的可见视图**（`ConfigContext` = `env` / `log` / `stores`），**不含** `config` / `services` / `app`；函数内可直接读 `process.env`（env 已由框架加载好），也可经 `ctx.stores.database` 读库。

**连接串在配置前由 `stores` 直接读 env**：`DATABASE_URL` / `REDIS_URL`（及等价连接参数）由 `stores` 在**配置前**直接从 env 读（固定约定；`redis` / `database` 客户端均由各仓在 `stores` 内自行构造），用于构造存储包，**不**取自 `config` 返回值；故 `config` 的 `ctx` 已带上构造好的存储包，既不循环依赖，又能让业务配置从数据库加载（D9）。

**③ 各仓现在手写、本设计不再需要的内容**：

| 现状（各仓手写） | 本设计 |
|---|---|
| `load-env.ts`（三仓 md5 相同、`expense` 缺失） | 框架在 `startServer` 最早阶段固定加载 env |
| `getPortFromEnv()` / `DEFAULT_INTERNAL_PORT` | 固定读取 `API_PORT`（不回退 `PORT`） |
| `resolveDatabaseUrl()` 等约 70 行连接串解析 | 收敛进 `stores` 自身（从 env 读 `DATABASE_URL` / `REDIS_URL`，在**配置前**引导）；`config` 只管业务配置值 |
| `resolveRedisUrl()` / `resolveCachePrefix()` | 连接串同上（各仓在 `stores` 内从 env 读）；`cache` 前缀由调用方给出（惯例 `<service>:`，§3.2） |
| `global-config.ts`（294～415 行/仓） | 由 `config()` 返回值（`Config` 泛型）取代；各服务只留专属值 schema（文件不删） |
| `config/index.ts` 的 `export const config = loadConfig()` | `defineServer({ config })` |

> **红线**：`generateOpenApi` 全程**不得要求配置有效**——不 `await config()`、不要求 `DATABASE_URL` / `REDIS_URL` 有效（与 CI / Docker 无 prod 配置一致；结构性保证见 §3.2 规则 A / B）。

`config` 的调用由框架固定（首份加载 + 自动重跑节拍；无重试参数面、无自定义轮询实现，见 §10-2 / §10-13），`defineServer` **不提供**覆盖面——**连节拍本身也是框架内部的**，应用侧没有任何旋钮（与「core 无参数面」同一口径）。测试复位时 `TestServer.reset()` 会在末尾重跑一次（否则 `testdata/` 写完的数据读不到），这同样不是对外 API。

### 3.2 `defineServer()` / `startServer()` / `generateOpenApi()`

| 函数 | 做什么 | 返回 |
|---|---|---|
| `defineServer(definition, assemble)` | **纯定义**，不建连、不起服务，只把「数据」与「代码」包成 `Server` | `Server`（五个泛型由 `definition` / `assemble` 推导，§3.2.1） |
| `startServer(server)` | 真正跑起来：构造四层依赖、跑单元 `init`、系统路由、**执行 `assemble`**、ready、`onReady` 任务、testdata、**listen**、装信号 | `Promise<FastifyInstance>` |
| `generateOpenApi(server)` | 只出 spec：最小实例 + 文档 core + 系统路由 + `assemble`（`services` / `clients` 为读即抛占位），跑到能拿到文档就停 | `Promise<OpenApiDocument>` |
| `createTestServer(server)` | 与 `startServer` **同一套步序**，只差两处：装配前的防生产运行强制检查（env 强制叠加测试层 + 两道 DB 闸门 + 测试连接串只注入本次装配的 env 快照）、**不 listen / 不装信号处理器**（用 `inject`）；装配末尾装载 `testdata/`，返回对象带 `reset()` / `reprovision()` | `Promise<TestServer>` |

```ts
import { defineClient, defineServer, defineService, defineStore } from '@taicode/common-server'

/** 一份定义 = 「数据」（第一个入参）+「代码」（第二个入参），两个入口共用 */
export const server = defineServer(
  {
    app: {
      service: 'account',                     // 权限注册键 / cache 前缀 / 日志标签（非 env 派生）
      title: 'Taicode Account Service',
      version: pkg.version,                   // 必填；openapi + 权限注册用；建议从 package.json 读入；不得从 env / 数据库推导
    },
    roles: [                                  // 可选：服务级角色声明（静态元数据，不是工厂）
      { key: 'account.basic', name: '基础用户权限', description: '…', global: true },
    ],

    // stores 是**唯一读 env 的地方**；只构造、不建连。第三方对象用 `defineStore` 挂生命周期。
    // ⚠️ 各仓自行构造 Prisma 客户端（框架不提供 Prisma 工厂）：适配器经构造参数注入；
    //    `?schema=` 是 Prisma 约定，pg 不认、会静默丢弃 → 必须转成 `options: '--search_path=…'`
    stores: ({ env }) => ({
      database: defineStore(new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) }), {
        init: () => database.$connect(),
        clean: () => truncateAll(database),                 // 测试复位：恢复到 init 之后的基线
        dispose: () => database.$disconnect(),
        classifyError: (error) => (isPrismaError(error) ? new SystemError('DATABASE_ERROR') : null),
      }),
      cache: env.REDIS_URL ? defineStore(createCache({ env, prefix: 'account:' }), {
        clean: () => cache.clearAll(),
        dispose: () => cache.dispose(),
      }) : false,                                          // false = 静态关闭（类型里该键不存在）
    }),

    // config 是唯一需要提供的配置方法；ctx = env + log + stores（没有 config / services / app）
    config: async ({ stores }) => ({
      server: { domain: process.env.SERVER_DOMAIN },
      // 限流：全局默认规则（形状与路由级 `config.rateLimit` 完全相同），路由可整条覆盖
      rateLimit: { limit: 300, window: 60 },
      // 没有 `cors` 键：cors 零配置，一律放行任意源
      // 本仓是签发方，没有下游 account：不配 `account` 键
    }),

    // clients 可选：外部服务客户端（地址 / 凭证来自 config），在 services 之前构造、可共享
    clients: ({ config, log }) => ({
      upstream: defineClient(createHttpClient({ baseUrl: config.upstream.baseUrl, log }), {
        dispose: () => http.close(),
      }),
    }),

    services: ({ stores, config, clients, log }) => createServices({ stores, config, clients, log }),
  },

  // 第二个入参就是**普通 Fastify 代码**：钩子、路由由业务自己写；
  // 内置插件（cors / auth / requestLimit）已由框架在进入本回调之前装好
  (ctx) => {
    ctx.app.get('/config/domain', () => ({ domain: ctx.config.server.domain }))
    // ... 其余业务路由
  },
)
```

鉴权能力是 `services` 槽位里的一个键（不是插件、不是 `clients`）：

```ts
services: ({ stores, config, clients, log }) => ({
  ...createServices({ stores, config, clients, log }),
  // account 是签发方：实现 `AuthClient` 走进程内调用（不绕 HTTP 回自己）
  auth: createInProcessAuthClient({ stores, config, log }),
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
// source/**/*.ts —— 路由 handler 内抛出错误（错误类复用 base，不在 ServerDefinition 配置）
import { UserError, SystemError } from '@taicode/common-base'
throw new UserError('INVALID_TOKEN', undefined, 'token 无效')          // → 400
throw new SystemError('DATABASE_UNAVAILABLE', undefined, '数据库不可用')  // → 500
```

### 3.2.1 Server 类型：五个泛型由定义本身推导

`defineServer` 的签名是五个泛型 `<Env, Stores, Config, Clients, Services>`，其余入口
（`startServer` / `generateOpenApi` / `createTestServer`）从**传入的 `Server` 产物**反推它们，
调用方不需要手写任何泛型：

```ts
export function defineServer<
  Env = object,
  Stores = object,
  Config = object,
  Clients = object,
  Services = object,
>(
  definition: ServerDefinition<Stores, Config, Clients, Services, Env> & SlotGate<Clients> & SlotGate<Services>,
  assemble: Assemble<NoInfer<Config>, NoInfer<Clients>, NoInfer<Services>>,
): Server<Stores, Config, Clients, Services, Env>

export async function startServer<Stores, Config, Clients, Services, Env>(server: Server<...>): Promise<FastifyInstance>
export async function generateOpenApi<Stores, Config, Clients, Services, Env>(server: Server<...>): Promise<OpenApiDocument>
export async function createTestServer<Stores, Config, Clients, Services, Env>(server: Server<...>): Promise<TestServer<...>>
```

规则（全部是硬约束）：

1. **形状从工厂返回值推导**：`stores` 返回什么，`Stores` 就是什么；`config` / `clients` / `services` 同理。`assemble` 的 `ctx.services` / `ctx.clients` / `ctx.config` 因此**从第一笔就是完整类型**，不需要在消费点再写一遍泛型。
2. **`Awaited<>` 归一**：工厂可以返回 `T` 或 `Promise<T>`，下游一律 `Awaited<T>`；`async (ctx) => {...}` 与同步写法类型完全等价。
3. **`NoInfer<>` 只用于「防止反向推导污染」的地方**：`config` / `clients` / `services` 的 `ctx` 入参、以及 `assemble` 的三处产物类型都包了 `NoInfer`，保证 `assemble` 里对 `ctx.services.user` 的访问不会反过来把 `Services` 推歪。`stores` 的返回值**不包**（它是整条推导链的源头）。
4. **`clients` 是可选槽位**：省略时 `Clients` 退化为 `object`，`ctx.clients` 是空视图；`stores` / `config` / `services` 恒定（`assemble` 也恒定，没有业务代码就写 `() => {}`）。
5. **`Env` 是第一个泛型，但通常不写**：扩展 env 的类型可以写在 `stores` / `config` 工厂的 `ctx` 标注上（`StoresContext<{ REDIS_KEY_PREFIX?: string }>`），由推导得到，其余泛型不受影响。**显式手写 `Env` 会让其余四个泛型退化为 `object`**（TS「类型参数全有或全无」规则）——这是唯一需要记住的坑，`defineServer` 的 docblock 里逐字写着。
6. **`SlotGate` 闸门施加在入参上，不在返回类型上**：`services` / `clients` 里返回原始类型值（`string` / `number` / `boolean`）时，错误点在 `defineServer(...)` 调用处，且 `Server` 产物可以原样 spread 回 `defineServer` 做组合定义（§7.5.5）。

**为什么用泛型而不是项目级声明合并**：曾计划用 `ServerTypeRegistry` 空接口 + `declare module` 让「一个项目只有一个 Server 类型」（旧 §10-31）。落地时发现两个代价：① 每个应用要维护一份 `.d.ts`，漏了时槽位退化为 `object`，错误落在使用点而不是定义处；② **无法在同一 TS 程序里构造多种 fixture 形状**——框架自己的测试、以及「用组合定义换一个叶子」的测试写法都需要它，只能再加一份测试专用的 `any` 注册表。泛型让「一份定义 = 一个 Server 类型」成为自然结果：形状从工厂返回值推导，组合定义（`defineServer({ ...server, clients }, assemble)`）也照常推导。该方案已撤销，§10-35 记录。

**完整签名（与 `core/types.ts` / `core/entries.ts` 逐字一致）**：

```ts
export interface AppIdentity {
  /** 权限注册键 / cache 前缀 / 失效通道前缀 / 日志标签 */
  readonly title: string
  readonly service: string
  /** openapi `info.version` + 权限操作自注册；建议从 package.json 读入 */
  readonly version: string
}

/** defineServer() 第一个入参：一个身份块 + 四个工厂槽位（键顺序=分层） */
export interface ServerDefinition<Stores, Config, Clients = object, Services = object, Env = object> {
  app: AppIdentity
  roles?: readonly PermissionRoleDefinition[]                // 静态声明，不是工厂
  stores: StoresFactory<Stores, Env>                         // (ctx: StoresContext<Env>) => Stores
  config: ConfigFactory<NoInfer<Stores>, Config, Env>        // (ctx: ConfigContext<Stores, Env>) => Config
  clients?: ClientsFactory<NoInfer<Stores>, NoInfer<Config>, Clients>
  services: (ctx: ServiceContext<NoInfer<Stores>, NoInfer<Config>, NoInfer<Clients>>) => Services
}

export const SERVER_BRAND = 'taicode.server'
export type Server<Stores, Config, Clients = object, Services = object, Env = object> =
  ServerDefinition<Stores, Config, Clients, Services, Env> & {
    readonly assemble: Assemble<Config, Clients, Services>
    readonly __brand: typeof SERVER_BRAND
  }

export function defineServer<Env = object, Stores = object, Config = object, Clients = object, Services = object>(
  definition: ServerDefinition<Stores, Config, Clients, Services, Env> & SlotGate<Clients> & SlotGate<Services>,
  assemble: Assemble<NoInfer<Config>, NoInfer<Clients>, NoInfer<Services>>,
): Server<Stores, Config, Clients, Services, Env>

export function startServer<Stores, Config, Clients, Services, Env>(server: Server<...>): Promise<FastifyInstance>
export function generateOpenApi<Stores, Config, Clients, Services, Env>(server: Server<...>): Promise<OpenApiDocument>
export function createTestServer<Stores, Config, Clients, Services, Env>(server: Server<...>): Promise<TestServer<...>>

// 测试入口只有**一个**参数：没有 options，也就没有「半个生产」的配置入口
export interface TestServer<Stores, Config, Clients = object, Services = object, Env = object> {
  readonly app: FastifyInstance          // 原生实例（已 ready()，用 inject）
  readonly env: AppEnv<Env>              // 装配后的 env 快照（DATABASE_URL 已是 *_test）
  readonly stores: SlotView<Stores>
  readonly config: Awaited<Config>       // **稳定 Proxy 活视图**：现读槽位，不是快照
  readonly clients: SlotView<Clients>
  readonly services: SlotView<Services>
  readonly log: LoggerLike
  reset(): Promise<void>                 // 状态复位，实例不变（用例间的默认复位入口）
  reprovision(): Promise<TestServer<...>> // 清数据 → 关旧实例 → 重新装配（换环境时才用）
  [Symbol.asyncDispose](): Promise<void> // 等价于 app.close()（四阶段关闭）
}
// 测试文件里给产物起名：`type TestServer = typeof testServer`（不导出 TestServerOf）
```

> **不带 `testData` / `resetTestData` / `flushServices` / `cleanServerData`**：三者的能力全部归 `reset()` / `reprovision()`。`testData`（已发现的脚本名单）是装配期中间产物，挂在返回对象上等于把「我该自己编排装载顺序」这件事变成公开契约。

- **`reset()` 取代 `resetTestData()`，并接管「用例间复位」的默认职责**：闸门 → `cleanServerUnits()`（`stores` → `clients` → `services`，各阶段按声明序 `clean()`）→ 重放 `readyTasks` → `loadTestData()` → 重跑一次 `config`（内部刷新通道）。它**不关闭实例、不重新装配、也不重跑 `init()`**，所以引用稳定、便宜，适合 `beforeEach`。
- **`reprovision()` 取代 `cleanServerData()`**：它先过环境闸门，再 `cleanServerUnits()`，再 `app.close()`（四阶段关闭自带逐单元 `dispose()`），最后用同一份 `env` 快照重新装配。`clean()` 必须在 `close()` **之前**——连接一断就清不了。它只在装配产物身份必须换掉时使用。
- **没有「手动刷新配置」这个 API，生产与测试都没有**：`config` 只由框架重跑（60s 节拍），外加 `reset()` 末尾的一次（否则 `testdata/` 写完的数据读不到）。`reset()` 是整台测试世界的状态复位；`reprovision()` 是关实例重装配。用 `reprovision()` 模拟一次配置更新会连带清库、重建服务，既慢又掩盖真实时序。曾有的 `refreshConfig(app)` 已删除——它把「重跑配置」变成业务可编排的动作，而配置刷新本来就是框架的节拍。

- **签名只有一个必填参数**。不开 `listen` / `appDatabaseUrl` / `env` 之类的入参：一旦允许传入，测试就能绕开生产接线，本入口随即失去证明力。测试库结算全程是内部步骤（§7.4）。

- **`assemble` 必填，四个槽位里只有 `clients` 可省**：`stores` / `config` / `services` 恒定，没有「可省略」分支；没有业务代码就写 `() => {}`。5 条系统路由（`/` / `/health` / `/system/openapi` / `/system/health` / `/system/info`）由框架**自动**注册，且在 `assemble` 之前，应用侧不需要 `createSystemRouter`。
- **`SlotGate` 闸门在入参上**：`services` / `clients` 返回原始类型值（`string` / `number` / `boolean`）→ `defineServer(...)` 调用处编译失败并点名违规键（§4.3）。作用在入参而非返回类型，是为了让 `Server` 产物能原样回喂 `defineServer` 做组合定义。
- **`Awaited<>` 归一**：工厂可以返回 `T` 或 `Promise<T>`，下游一律 `Awaited<T>`；`async (ctx) => {...}` 与同步写法类型完全等价。
- **`startServer` 返回原生 `FastifyInstance`**：框架内部用 `fastify-plugin` 包装内置插件（§4.2），但**产物不被包装**——返回的就是 `app` 本身。
- **`Server` 品牌**：`__brand` 让 `Server` 与裸 `ServerDefinition` 不可互换（防「忘了 `defineServer` 直接传对象」）。

**`stores` 统一引导块**：

- **签名**：`StoresFactory<Stores, Env> = (ctx: StoresContext<Env>) => Stores`，**必填**；在 **`config` 之前**执行（§7.1）。存储包挂在 `ctx.stores`（`SlotView<Stores>`，即 `Live<{[K]: UnwrapUnit<Awaited<Stores>[K]>}>`）。
- **`StoresContext<Env>`** 只含**引导期存在的**两件事：`env`（`AppEnv<Env>`）/ `log`。**没有 `disposer`、没有 `registerClassifyError`**：生命周期与错误分类都挂在单元上（`defineStore(value, { init, clean, dispose, classifyError })`），ctx 只负责「读 env」。
- **无保留键问题**：存储包不再摊平到 ctx，一律挂在 `ctx.stores` 下，键冲突从根上消失。

**三条硬约束**：

1. **返回类型靠推导**：`stores` 返回裸产物（`Stores`），`ctx` 与下游视图都从它推导；工厂的 `ctx` 标注成 `StoresContext<Env>` 时，`Env` 也从这里推导（§3.2.1 规则 5）。
2. **缺省存储 = 显式可选 → `T | undefined`**——「没有该存储」用 `redis: RedisHandle | undefined` 表达（键**存在**，值为 `undefined`），**不是**「键不存在」。
3. **`false` = 编译期静态开关**——存储包里写 `cache: false` 表示**静态关闭**（`Live<Awaited<Stores>>` 里该键不存在，访问直接编译失败，运行期 `SlotView` 同样剔除，保证两者一致），**不能**用它做运行时条件；运行时条件用 `T | undefined`（条件构造写 `cache: Cache | false`，`Live` 用 `Exclude` 抹掉 `false` 分支，键仍保留）。

**存储错误分类（每个存储各自声明）**：框架自己不再持有 `DatabaseModule`；**每个存储在自己的单元上声明 `classifyError`**（如 `prisma` → `DATABASE_ERROR`、`cache`/`redis` → 缓存类错误码），只认领自己错误域内的底层错误，认领不了返回 `null` 交给下一个。`buildStores`（`boot/steps.ts`）按**声明序**收集 `stores` 槽位里各单元的 `classifyError`（零个 → 分类器为 `undefined`；多个 → `combineClassifiers` 串成链短路，取第一个非 `null`），再交给 `registerCore`；全部未命中则错误落 `UNKNOWN_ERROR` 兜底。**不做存储包形状探测**。

**无默认值**：框架不再提供 `DEFAULT_VERSION` 兜底，缺 `version` 直接编译失败（`version` 必填、无默认）。

> **错误契约（不再配置）**：错误类型**复用 `@taicode/common-base` 的 `UserError` / `SystemError`**（业务从 base 导入；框架不重复实现错误类），业务**必须**抛出二者；状态码映射由框架固定（`UserError`→400、`SystemError`→500），无 `errors` 配置项、无 `mapStatus`（§5.1 / §8）。

**`clients` 外部服务块**：

- **签名**：`ClientsFactory<Stores, Config, Clients> = (ctx: ClientsContext<Stores, Config>) => Clients`，**可选**；在 **`config` 之后、`services` 之前**执行。客户端包挂在 `ctx.clients`（`SlotView<Clients>`）。
- **`ClientsContext`** 与 `ServiceContext` **同一依赖集**：`log` / `stores` / `config`。❗没有 `env`（运行期不得读 env）、没有 `services`（此时尚未构造）、没有 `app`（拿不到 app 就不可能注册路由）。
- **它解决什么**：`services` 之间**禁止互依**（`ServiceContext` 故意无 `services`，§10-3），因此多个 service / 插件无共享通道。客户端必须 `config` 之后才能构造（地址 / 凭证来自业务配置），又必须被多个 service 共享 → 只能自成一阶段。
- **语义分界**：`stores` = **我们拥有的基础设施**（DB / Redis，连接串来自 env）；`clients` = **我们调用的外部服务**（地址 / 凭证来自业务配置）。后者必然依赖 `config`，所以**结构上就不可能收进 `stores`**（§9）。
- **框架不消费它**：框架一个字节都不读 `clients`。它靠「排序需要」立身，而不是「框架能力需要」——这是与 `stores` / `config` / `services` 唯一的区别，也是它唯一的减分项。
- **什么时候省略本槽位**：客户端地址完全由 env 决定（→ 放 `stores`）、或每个 service 各用自己的客户端且不需共享（→ 放 service 内部私有构造）、或只有 `auth` 需要（`AuthClient` 本身是 **`services.auth` 的产物**；它依赖的 HTTP 客户端 / 凭证读取可以放在 `clients` 里，`services` 工厂照常拿得到 `clients`）。**不写 `clients: () => ({})`**——省略即空客户端包。

**为什么拆成两个函数（这就是 `mode` 消失的原因）**：`mode` 原本表达「跳过哪些内部步骤」，但「定义」与「启动」若同一函数，跳过集就只能塞进参数。拆开后 `defineServer` 不做任何事，跳过集由 `startServer` / `generateOpenApi` 各自内部固定，调用方无法也不需要声明状态。

**「各自内部固定」必须落到两个入口自己身上，不能落到共享装配器上**：曾有一个内部函数 `bootServer({ server, env, phase, listen })`，由 `phase` 决定跳过哪些步骤。那等于把刚删掉的 `mode` 改个名字塞回框架内部——「跑哪几步」不再能从入口函数上读出来，而要在一张跳过着表 + 一个参数 + 若干 `if (isStart)` 之间来回对照，且每加一个入口就多一个分支。现在：

- `core/boot/steps.ts` 只提供**单步实现**（`createBootContext` / `createDocumentContext` / `buildStores` / `buildConfig` / `buildClients` / `buildServices` / `registerCoreStep` / `registerDocumentCoreStep` / `registerSystemRoutesStep` / `registerDocumentSystemRoutesStep` / `runAssemble` / `runDocumentAssemble` / `runReadyTasks` / `installShutdownHook`），**不含任何 `phase` / `mode` / 跳过集**；
- `startServer` 与 `generateOpenApi` 在 `core/entries.ts` 里**各自写完自己的步序**（两段顺序代码，肉眼可 diff）；
- **没有入口标记**：不需要「我现在在哪个入口」这种判断，因为两个入口装配的**能力集**本身就不同——出文档路径不构造 `stores` / `config` / `clients` / `services`，`assemble` 里那些有外部副作用的登记（`onReady` 权限目录自注册）根本不会跑，副作用随能力一起消失。

**出文档路径只装「能出文档」的最小集合**：文档 = 路由声明 + zod → JSON Schema 变换，因此不启动服务、不装 logger / `requestId` / `trustProxy` / `cookie` / `response` / `requestContext`，**并且不构造 `stores` / `config` / `clients` / `services`**。它跑：`registerDocumentCoreStep`（`schema` + 守卫 → `openapi`）→ `registerDocumentSystemRoutesStep` → `runDocumentAssemble` → `ready()` → `swagger()` → `finally close()`；**从不跑 `runReadyTasks`**。

**文档来源只有两处：系统路由与 `assemble`。** 这是结构事实，不是约定：`stores` / `config` / `clients` / `services` 的 ctx 里**没有 `app`**，所以它们**根本无法注册路由**——执行它们也发现不了任何接口。于是出文档路径只跑这两处，给 `assemble` 传一个「拿不到真实依赖」的 ctx：`services` / `clients` 是 **`unavailableView` 代理**（顶层捕获进 handler 没问题，取任何属性 / 调用都会抛错），`ctx.config` 的任何读取抛 `SystemError('CONFIG_UNAVAILABLE')`。

代价是一条与规则 B 同类的契约：**`assemble` 在注册期不得调用 `services` / `clients` 的方法、也不得读 `config` 的字段**，只能把它们捕获进 handler、在**请求期**使用（构建期一条请求都不会发，代理永远不会被解引用）。这与「构造期不得查库 / 建连 / 发请求」完全同源。

**两个入口的步序差**（两段代码在 `core/entries.ts` 同一个文件里，此表只作索引）：

| 内部步骤 | `startServer` | `generateOpenApi` |
|---|:---:|:---:|
| 实例 | `createBootContext`（logger + `requestId` + `trustProxy`） | `createDocumentContext`（`logger: false`，其余不装） |
| `stores.build`（构造存储包但**不建连**，规则 A） | ✅ | ❌ |
| `stores.init`（按声明序 `init()`） | ✅ | ❌ |
| core 装配 | `registerCoreStep`：`schema` + 守卫 → `requestContext` → `cookie` → `response` → `openapi` → `requestId` | `registerDocumentCoreStep`：`schema` + 守卫 → `openapi` |
| `config`（await） | ✅ | ❌ |
| `clients.build` / `clients.init`（需 `config`；槽位可省） | ✅ | ❌（`unavailableView`） |
| `services.build` / `services.init` | ✅ | ❌（`unavailableView`） |
| 5 条系统路由 | ✅ | ✅ |
| **标准插件预设**（`cors` → `auth` → `requestLimit`，在业务 `assemble` 之前） | ✅ | ❌（请求期行为与文档无关；且此处 `config` / `services` 不可用） |
| `assemble`（业务插件 + 业务路由） | ✅ | ✅ |
| `ready` | ✅ | ✅ |
| `readyTasks`（`onReady` 登记的基线） | ✅ | ❌ |
| testdata（仅可清理环境） | ✅ | ❌ |
| `listen` / 信号 | ✅ | ❌ |
| `close()` | 由调用方/信号触发 | ✅（`finally` 里，仅为释放 Fastify 自身句柄） |

**出 spec 的 cache / redis 语义（写死）**：两条规则让「出 spec 不需要真连 Redis」**结构性成立**——

- **规则 A（惰性包装）**：`stores(ctx)` 只在**运行期入口**执行，且只**构造**存储包、**不建连**；`redis` / `cache` 一律是惰性包装，构造时不建连、不 ping，首次真正使用才建连。（出文档路径**根本不构造 `stores`**，比惰性更强。）需要「构造之后必须做一次」的动作（如建表 / 迁移 / 预热）写进单元的 `init`——`defineStore(value, { init })`，由框架在 `stores.build` 之后、`config` 之前按声明序自动执行（§4.4），仍然不违反「工厂不建连」。
- **规则 B（硬约束）**：`stores` / `config` / `clients` / `services` 的工厂与 `assemble` **不得在构造 / 注册期查库 / 连 Redis / 发网络请求**；一切需要真实连接的初始化放单元的 `init()`。违反会在 `generateOpenApi` **立刻暴露**。**`assemble` 另加一条**：注册期**不得解引用 `services` / `clients` / `config`**（只能捕获进 handler、请求期使用），因为出文档路径传的是抛错代理。
- **规则 B 补充（`ctx.config` 在出 spec 路径抛错）**：`generateOpenApi` 不跑 `config` / `clients` / `services` 槽位，故该路径下 `ctx.config` 的读取**一律抛 `SystemError('CONFIG_UNAVAILABLE')`**；任何单元都**不得在构造期读配置**（与规则 B 一致）。`assemble` 捕获进 handler 的引用在请求期才被读到，结构性不受影响；spec 路径无请求，代理永不被解引用。

### 3.3 三层 API

| 层 | 内容 | 谁用 |
|---|---|---|
| **L1** | `defineServer({ app, stores, config, clients?, services }, assemble)` + `startServer(server)` | 所有服务（5/5） |
| **L2** | **内置插件已默认安装**（`cors` / `auth` / `requestLimit`，固定顺序）；业务只需在 `services` 里给出 `auth: AuthClient`，其余零配置。`assemble` 里注册的是业务自己的插件 / 钩子 / 路由 | 所有服务（换鉴权实现 = 换 `services.auth` 的实现；不提供「从预设里摘掉某一项」的开关） |
| **L3** | 测试对象：`createTestServer(server)` + `reset()` / `reprovision()`（§7.5） | 测试入口（不 listen，用 `inject`；关闭流程固定四阶段，不可覆盖；装配与生产逐行相同，不接受槽位覆盖） |

**模块（`ServerModule`）从公共 API 彻底删除**——`MODULE_NAMES` / `PENDING_MODULES` / `assemble.ts` 拓扑校验（约 250 行）全部移除。顶层 `plugins` 参数不提供：需要额外插件时，仓内直接在 `assemble` 里 `ctx.app.register(...)`——那就是普通 Fastify 代码。

---

## 4. 装配单元：`Unit` 与 Fastify 插件

框架只有两个可扩展概念，且都不需要新槽位：

- **`Unit`**（生命周期单元）——数据槽位（`stores` / `clients` / `services`）里的值可以带 `init` / `clean` / `dispose` / `classifyError`，由框架按阶段驱动。
- **Fastify 插件**——就是 Fastify 自己的 `FastifyPluginAsync`。框架不另立插件类型、不提供 `Plugin` 别名；插件写在哪、什么顺序，由 `assemble` 的书写顺序决定。

### 4.1 生命周期单元（`Unit`）

```ts
export interface UnitLifecycle {
  init?(): void | Promise<void>          // 启动：槽位构造后、下一阶段之前，按声明序
  clean?(): void | Promise<void>         // 复位：仅测试入口，数据清空但句柄保持可用
  dispose?(): void | Promise<void>       // 关闭：按槽位阶段逆序
  classifyError?: ErrorClassifier        // 仅 stores 消费：本存储错误域的分类器
}

/** 单元品牌：三个槽位构造器产物的唯一识别方式（不做鸭子类型探测） */
export const UNIT_BRAND: unique symbol = Symbol('taicode.unit')

export interface Unit<Value> extends UnitLifecycle {
  readonly [UNIT_BRAND]: true
  /** 真正的对象（框架不碰） */
  readonly value: Value
}

// 三个槽位**一对一**的构造器，共用同一个单元外壳
export function defineStore<Value>(value: Value, lifecycle?: UnitLifecycle): Unit<Value>
export function defineClient<Value>(value: Value, lifecycle?: UnitLifecycle): Unit<Value>
export function defineService<Value>(value: Value, lifecycle?: UnitLifecycle): Unit<Value>
```

**为什么是三个名字而不是一个 `defineUnit`**：三个函数产出完全相同的形状，分开命名只为让调用点自己说明「这个生命周期属于哪一层」——读 `defineStore(prisma, …)` 时不必回到槽位声明里确认 `prisma` 到底放在哪里。通用名会把这份信息丢掉，而它恰恰是读代码第一眼要的。

```ts
// 自家对象：直接在对象上实现生命周期即可（不包壳）
const user = createUserService({ database, log })   // user.init / user.dispose 可选

// 第三方对象：形状改不了，用槽位专用的外壳
const database = defineStore(new PrismaClient({ adapter }), {
  init: () => prismaClient.$connect(),
  dispose: () => prismaClient.$disconnect(),
  classifyError: (error) => (isPrismaError(error) ? new SystemError('DATABASE_ERROR') : null),
})
```

**有效名字 = 槽位对象的键**：`stores.database` / `services.user` 的名字就是 `database` / `user`。单元上**没有 `name` 字段**——键在对象内天然唯一，第二份名字只会带来「键叫 a、日志写 b」。日志字段固定为 `{ service, unit, stage, phase }`（§7.1）。

**四件事，各管一段**：

| 方法 | 谁调 | 何时 | 做什么 |
| --- | --- | --- | --- |
| `init()` | 框架（`startServer` / `createTestServer`） | 槽位构造后、下一阶段之前（`stores` → `config` / `clients` → `services`）；**声明序** | 建连 / 跑迁移 / 起 timer / 起 consumer（一次性） |
| `clean()` | 框架（**仅测试入口**） | `reset()` / `reprovision()` 的最前面，连接还活着 | 清**数据行**、缓存、写入缓冲；**不碰结构**，句柄保持可用 |
| `dispose()` | 框架（关闭流程） | 逐阶段逆序（`services` → `clients` → `stores`） | 断连 / 停 timer / 释放句柄（终态，一次性） |
| `classifyError` | 响应层（仅 `stores`） | 请求出错时按声明序短路 | 认领本存储错误域，返回 `SystemError` 或 `null` |

**没有 `setup`，也没有 `ctx.disposer`**：`init` 就是「构造完成之后跑一次」，`setup` 是它旧名的一半，合并后只剩一个入口；清理只有 `dispose` 一条通道，不需要 `ctx` 上再开一个逃生口（临时产物自己写进同一个 `dispose`）。**`reset()` 不重跑 `init()`**：句柄本来就该在复位后继续用；需要在复位后重建的**基线数据**由 `ctx.onReady` 登记的任务重放（§4.5 / §7.5），那些任务因此必须幂等。

**`clean()` 不是「恢复样本数据」**。它只负责「此外的一切不存在」；「必要的那几行存在」由 `testdata/` 的 `load(ctx)` 负责（§4.5）。两者在 `reset()` 里按 `clean → readyTasks → load` 的顺序串起来。把「清表 + 重新插入」塞进单元生命周期会让每个存储都被迫认识测试，且清库顺序跨存储（先子表后父表）无法在逐槽位的声明序循环里表达——所以清行是单元的契约，重放是目录约定的职责。

**`clean()` 必须可复用**：调用后单元要等价于 `init()` 刚结束——数据清空、缓存失效、缓冲丢弃，但**句柄仍可用**。把单元置于终态的清理（如 `BatchingBuffer.destroy()`）只属于生产关闭；测试期复位用 `BatchingBuffer.reset()`。`reset()` 不关闭 app、不重建连接，这条前提是它成立的全部依据。

**顺序规则**（单元与插件都适用）：

- **顺序只由声明决定**：`init()` / `clean()` 按**对象声明序**；`dispose()` 在**同一阶段内逆序**，阶段之间仍按 `services → clients → stores`（§7.3）。插件按 `assemble` 的书写顺序注册。
- **不提供依赖声明**：`dependsOn` 已从契约与类型中移除（D8）；单元之间的引用关系由业务自己保证——**允许但不推荐**，且必须调用期解析（§10-3）。
- **边界**：不递归进嵌套对象、不识别 `Symbol.dispose`、数组元素自带的 `dispose()` 不认——保持单一约定，让「谁被关了」可预测。持有常驻资源（timer / consumer / client）写进单元的 `dispose()`。

### 4.2 内置插件：框架默认安装，业务零注册

```ts
// 业务侧没有这一行——预设由 runAssemble 在业务 assemble 之前安装：
//   cors → auth → requestLimit
// 业务唯一要给的供给是 services.auth：
services: (ctx) => ({ ...createServices(ctx), auth: createInProcessAuthClient(ctx) })
```

- **内置三项，各有固定的「谁供给什么」**：
  - `cors`：**零供给、零配置**。一律放行任意源（`origin: true` 逐请求回显来源，`credentials: true`）；**没有配置键、没有 options、没有告警**——CORS 不是访问控制，访问控制是 `auth`。
  - `auth`：**业务供给 `services.auth`**（`AuthClient`）。框架固定跳过判定 / 取凭证 / 错误归类 / 权限目录自注册；`services.auth` 存在的形状由 `AuthGate` 在编译期校验。缺席时**告警并跳过**（纯路由 / 纯文档的装配不必造假客户端），**存在但形状不对则启动失败**（不降级——装了坏掉的鉴权比没装更危险）。
  - `requestLimit`：**零供给**。规则来自两处、**同一种量纲**（`{ limit, window /* 秒 */, keys? }`）：config 的 `rateLimit` 键是**全局默认**（请求期现读），路由的 `config.rateLimit` **整条覆盖**默认。两处都没有即空转；计数状态由框架自持（`createRateLimitService()` 在预设里创建，`reset()` 归零、`close()` 释放定时器，见 §5.2 / §7.5）。
- **顺序固定，且不可由业务改写**：`cors` 先（失败的预检不必再花鉴权 / 计数）→ `auth` → `requestLimit`（限流键 `user` / `username` 读 `request.user`，必须看到已解析的身份）。这条依赖只能有一处事实来源；把它留给调用方书写顺序，就会出现「限流先装」这种静默降级。
- **没有「从预设里摘掉某一项」的开关**：不装 `auth` 的方式是不提供 `services.auth`（框架告警提示），而不是在定义里写 `auth: false`。后者会让「这个服务到底有没有鉴权」从 `services` 上读不出来。业务自己的插件仍然照常 `ctx.app.register(...)`——那是普通 Fastify 代码，预设不影响它。
- **没有 `middlewares` 槽位、没有 `MiddlewareUnit` / `MiddlewareEntry`、没有数组顺序契约**。Fastify 没有中间件，只有插件；「中间件」只是插件里 `addHook` 的一种用法。
- **没有 `createXxxMiddleware(ctx, options)` 工厂**：内部实现就是 `FastifyPluginAsync` + options，不存在框架私有的包装形状。
- **插件怎么拿到 `ctx`**：框架在调用预设之前，把本次装配的 `ServerContext` 挂到**根实例**上（`Symbol.for('taicode.server/context')`，不 decorate、不进 `Object.keys`、不进类型增强）。插件体用内部函数 `readServerContext(app)` 读回 `config` / `log` / `onReady`。`assemble` 回调里的 `ctx` 仍是普通闭包参数。
- **`plugins/` 目录与 `core/` 的分界**：`plugins/` 是「交给 Fastify 的现成值 + 预设」，`core/` 是装配机制；依赖方向 `core → plugins/preset`（`core/boot/steps.ts` 只认识「调用一次预设」这个动作，不认识具体插件）。`plugins/` 不导出、没有 subpath——业务拿到句柄就会手工再注册一遍，顺序与状态归属都失去唯一真源（§7.1 文件划分）。

#### `fastify-plugin`：标准插件必须跳出封装（内部细节）

`ctx.app.register(fn)` 给 `fn` 一个**子上下文**：在 `fn` 里 `addHook` 只覆盖**该子上下文里**注册的路由。内置 auth / cors / requestLimit 的用法是「预设先装插件、业务随后在根上写路由」，若插件被封装，钩子**不会**作用到那些路由上——这是静默失效：服务照常启动、请求照常通过、鉴权不生效。所以这三个插件值在定义时就用 `fastify-plugin`（`skip-override`）包了一层：

```ts
// plugins/global.ts：插件层内部包装，不从包出口导出（core 不认识任何具体插件）
export function asGlobalPlugin<Options extends FastifyPluginOptions>(name: string, plugin: FastifyPluginAsync<Options>): FastifyPluginAsync<Options> {
  return fp(plugin as unknown as FastifyPluginAsync, { name }) as unknown as FastifyPluginAsync<Options>
}
```

- **`name` 必填**：`fastify-plugin` 用它在重复注册时给出可读错误（`ERR_FST_... already registered`）。
- **业务插件不受影响**：业务自己写的插件默认保持封装（那是 Fastify 的正常语义，也是业务分区的手段）。需要「必须覆盖全局」的业务插件（鉴权替身、追踪 / 日志钩子）直接用 `fastify-plugin`——它是 Fastify 生态的通行依赖，不是本包的 API。
- **`asGlobalPlugin` 不导出**：它只是三个标准插件之间共享的实现细节；导出它等于承诺一套「本包特有的插件包装协议」。
- **回归测试**：`entries.test.ts` 的「内置 auth 跳过封装：业务不注册插件，写在根上下文的路由照样被鉴权」与 `plugins/preset.test.ts` 的预设用例——没有它们，`fastify-plugin` 被拿掉时不会有任何测试变红。
- **`startServer` 的返回值不被包装**：`fastify-plugin` 只用于内部插件，产物仍是原生 `FastifyInstance`。

### 4.3 `services`

```ts
services: (ctx: ServiceContext<Stores, Config, Clients>) => Services
```

- 返回一个扁平对象；**每个值可选是单元**（裸对象带 `init` / `clean` / `dispose`，或需要显式外壳时用 `defineService` 包），框架自动收集，不需要应用层手写。**对象键即单元名字**（§4.1）；按**声明序** `init()`、**逆序** `dispose()`。`services` 之间**可以相互引用，但不推荐**：框架不提供依赖排序，依赖必须在调用期解析（或惰性取用），循环依赖没有顺序保证（§10-3）。
- **形状闸门 `SlotGate<Services>`**（施加在 `defineServer` 的**入参**上，不是返回类型）：原始类型值（`string` / `number` / `boolean`，防把配置塞进 services）→ 编译失败，报错文案点名违规键（§3.2.1 规则 6）。
- `services` 的工厂**不包 `NoInfer`**：`assemble` 的 `ctx.services` 依赖它的推断结果（§3.2.1）。
- `services` 是唯一以**对象**承载顺序的槽位：**对象键序即声明序**，需避开「**纯数字键被引擎重排到最前**」（键名用标识符）。

```ts
export function createEmailProcessor(deps): EmailProcessor & { init(): Promise<void>; dispose(): Promise<void> } { /* init() 启、dispose() 停 */ }
```

### 4.4 `SlotView`：槽位视图负责解包

消费方读 `ctx.stores.database` 拿到的是 `PrismaClient` 本身，不是 `Unit<PrismaClient>`；`false` 键在类型与运行时同时消失：

```ts
export type UnwrapUnit<Value> = Value extends Unit<infer Inner> ? Inner : Value

export type Live<Value> = {
  [K in keyof Value as [Exclude<Value[K], false>] extends [never] ? never : K]: Exclude<Value[K], false>
}

export type SlotView<Slots> = Live<{
  [K in keyof Awaited<Slots>]: UnwrapUnit<Awaited<Slots>[K]>
}>
```

- **`SlotView` 是唯一的槽位视图类型**（`StoresView` / `ClientsView` / `ServicesView` 都不存在）：四个槽位、`assemble` 与 `TestServer` 共用同一套解包规则。
- **`splitUnits` 总是构造新视图**：单元被拆成 `UnitEntry[]` 后，视图里放的是解包后的值；裸对象原样保留。**不做形状探测**——`detectBare` 只对 `services` 开启（服务是自家对象，裸写法是常态），`stores` / `clients` 必须显式 `defineStore` / `defineClient`（第三方对象）。

**执行语义**：

| 维度 | `init` | `dispose` |
|---|---|---|
| 时机 | 槽位构造完成后、下一阶段**之前**（`config` 常从库读，库得先好） | 关闭流程对应阶段 |
| 顺序 | **对象声明序** | **声明序逆序** |
| 失败 | **冒泡**，装配立刻中断（后一槽位不跑） | 单元内 `log.error` 后吞掉，不阻断其他单元 |
| 谁跑 | 框架（两个运行期入口）；**`generateOpenApi` 不跑** | 框架（两个入口） |
| 环境 | 无限制 | 无限制 |
| 日志 | `[lifecycle] init "<name>" start / done / failed`，字段 `{ service, unit, stage, phase }` | 同上，`phase: 'dispose'` |

**这几条是设计本身，不是风格偏好**：

- **不做一次性记忆**。`init` 每次装配都跑。准备动作本身应当**状态驱动**（`prisma db push` / `migrate deploy` 自己比对现状、只补差量），记忆反而会让「换了目标库」静默失败。
- **不写 `if (ENV === 'test')`**。需要区分环境的细节从 `ctx.env` 取，而不是让「跑不跑这个函数」变成环境分支。测试装配时 `ctx.env.DATABASE_URL` 已被 `createTestServer` 换成 `*_test`，框架的 schema 闸门也已先行拦过，存储侧再判一次属于重复防御。
- **错误只从单元声明**：`classifyError` 是 `stores` 单元的字段，响应层按声明序组合（§3.2）。没有 `ctx.registerClassifyError`——那会让分类器与它所属的存储脱钩，且无法在组合定义里被替换。

### 4.5 `testdata/`：样本数据的标准落点

测试数据与用例间重置**不挂在存储生命周期上**，而是收敛成一个目录约定：`packages/server/testdata/`。

**目录契约**：

```text
packages/server/testdata/
  01-base.ts            # 基础样本：组织 / 用户 / 权限……
  02-business.ts        # 业务样本（`dependsOn: ['01-base']`）
  _helpers.ts           # `_` 前缀 = 辅助模块，不当脚本执行
```

- **扫描标准**：`testdata/` 下的 `.ts` / `.mts` / `.cts` / `.js` / `.mjs` / `.cjs` 文件；文件名以 `_` 开头、`.d.ts` 一律跳过。目录不存在 = 空集合（合法）。
- **顺序标准**：`dependsOn` 是权威，文件名只做**同层破平**。没有依赖声明时按文件名升序；声明了就在被依赖脚本之后（同层仍按文件名升序）。
- **脚本契约**：每个脚本必须同时导出 `load(ctx)` 与 `cleanup(ctx)`（类/对象均可，框架只认这两个成员），可选导出 `dependsOn`。缺哪个都立刻报错并点明文件名——「只写了一半」的脚本不该被静默放过。

**推荐写法：`defineTestData()`**（唯一正当的声明方式）：

```ts
// packages/server/testdata/03-system-config.ts
import { defineTestData } from '@taicode/common-server'

export default defineTestData({
  dependsOn: ['01-database'],
  async load(ctx) { …插入样本数据… },
  async cleanup(ctx) { …删掉自己插入的数据… },
})
```

它把「两个方法都必需」从装载期提前到**定义期**：缺 `load` / `cleanup` 直接抛错；`dependsOn` 必须是**非空字符串数组**且无重复项；结果 `Object.freeze`（脚本之间不能互相改写 `load` / `cleanup`，`dependsOn` 也是冻结副本）。

`ctx` 的类型用一份**纯类型导入**声明：`defineTestData<typeof server>({ … })`——`ctx.stores` / `ctx.config` / `ctx.clients` / `ctx.services` / `ctx.env` 一进来就是这台服务的完整类型（`TestDataScriptOf<S, Env>` 从 `Server` 反推五个槽位）。不写泛型时 `ctx` 退化为 `object`，脚本仍可运行，只是没有类型——所以推荐写法永远带 `typeof server`。

命名导出 `load` / `cleanup` / `dependsOn` 继续支持（用于「把脚本当对象传」的场景，例如测试里手造 in-memory 脚本）。同一个文件里两者都有时，`discoverTestDataModules()` **默认导出优先**——避免「改了默认导出、命名导出仍在生效」的隐形分裂。

```ts
export interface TestDataContext<Stores = object, Env = object, Config = object, Clients = object, Services = object> {
  readonly env: AppEnv<Env>                       // 装配快照：脚本不碰 process.env
  readonly stores: SlotView<Stores>               // 装配好的存储（单元已解包）
  readonly config: Awaited<Config>                // 当前配置（稳定 Proxy 活视图，自动刷新后即新值）
  readonly clients: SlotView<Clients>             // 外部客户端（只用于预置/清理下游 mock）
  readonly services: SlotView<Services>           // 已 init() 完成的服务实例
  readonly log: LoggerLike
}

export interface TestDataScript<Stores = object, Env = object, Config = object, Clients = object, Services = object> {
  load(ctx: TestDataContext<...>): void | Promise<void>      // 装载样本数据
  cleanup?(ctx: TestDataContext<...>): void | Promise<void>  // 恢复现场
  readonly dependsOn?: readonly string[]                     // 必须在哪些脚本之后（去扩展名的文件名）
}

export type TestDataScriptOf<S, Env = object> =
  S extends Server<infer Stores, infer Config, infer Clients, infer Services, infer AppEnvShape>
    ? TestDataScript<Stores, AppEnvShape, Config, Clients, Services>
    : TestDataScript<S, Env>

export function defineTestData<S = object, Env = object>(definition: TestDataScriptOf<S, Env>): TestDataScriptOf<S, Env>
```

**为什么 `ctx` 能给到 `config` / `clients` / `services`**：`load()` 跑在 `app.ready()` 之后（`startServer` 在 `listen` 之前，`createTestServer` 在返回之前），装配产物全部已经存在，给它们不需要额外代价。

**但「能拿到」不等于「都该用」**。筛选标准是「会不会让基线变得不确定、不可复现、带意外副作用」，而不是「是否已就绪」：

| 字段 | 给 | 定位 |
| --- | --- | --- |
| `env` / `stores` / `log` | ✅ 必须 | 装配快照 + 数据面底线 + 日志同源 |
| `services` | ✅ | 走服务造数据**自动满足业务不变量**（密码哈希、缓存失效、审计）；`stores` 做不到 |
| `config` | ✅ 只读 | 有些基线必须以配置为输入（按 `admin.usernames` 造管理员） |
| `clients` | ✅ | 预置 / 清理下游 mock 的**唯一正当通道** |
| `app` | ❌ | 拿到它就能 `inject()`，等于用业务链路（中间件链 / 响应信封 / 错误映射）造数据，基线的失败语义、顺序、耗时全部失控——正是 `dependsOn` 与「失败冒泡」要守住的东西 |

**三条使用边界（写进脚本注释，不是建议）**：

1. **首选 `stores`，`services` 只在「必须满足业务不变量」时用**。同一个目录一半 raw write、一半走 service，数据形状迟早不一致。
2. **`config` 不会因为脚本写表而自动变**：写库只改数据源，`ctx.config` 要等框架的下一次节拍（默认 60s）才更新，刷新失败则保留上一份。测试里不必等——`TestServer.reset()` 的最后一步就是重跑 `config`；业务侧没有手动刷新入口（`refreshConfig` 已删除）。
3. **`clients` 不得产生真实外部副作用**：`development` 会跑同一批脚本，误发就是真的发出去了。

**`ctx` 与 `stores` 槽位同一个口径**：脚本不读 `process.env`、不另建客户端——它写数据的地方就是被测服务读数据的地方。三件事因此变成结构性的，而不是靠调用方自觉：

| 字段 | 解决什么 |
| --- | --- |
| `env` | 脚本看到的就是应用看到的那份 env（含 `createTestServer` 结算后的 `*_test` 连接串），不需要自己读 `process.env` / 自己选 `TEST_DATABASE_URL` |
| `stores` | 内存缓存 / 连接级状态只有一份：清缓存就是清被测服务正在用的那份，而不是新建一份空的去清 |
| `services` | 绕过服务直接写表会漏掉服务内的失效动作（如写 `SystemConfig` 后清该服务自己的进程内缓存）——这条通路让「做对」成为默认 |
| `log` | 与装配期同一路输出，脚本失败时的上下文不会丢失 |

> 早期设计让脚本自己建连接（只依赖 env）。那套做法要求每个脚本复制一遍存储的构造参数，且**无法触及进程内状态**（account 为此付出过一个 `globalThis` 重置注册表的代价）。注入 `ctx` 之后这两个问题都消失，因此推翻原口径。

**两个执行器（都在 `core/test-support/testdata.ts`）**：

| 执行器 | 跑什么 / 什么顺序 | 谁用 |
| --- | --- | --- |
| `loadTestData` | 只跑所有 `load(ctx)`，按**执行序**（`dependsOn` 拓扑序，同层文件名升序）；失败**冒泡** | `startServer`（dev/test）、`createTestServer` 装配末尾、`TestServer.reset()` 的 `loadTestData` 一步 |
| `cleanupTestData` | 只跑所有 `cleanup(ctx)`，按执行序**逆序**；失败**冒泡** | 内部保留入口（当前无调用方；库里的行由存储单元 `clean()` 负责） |

- **`dependsOn` 只排顺序，不注入任何东西**。声明依赖**不会**把前一个脚本的客户端或数据递给你——需要共享的东西用 `ctx.stores`（框架注入的装配产物），而不是依赖另一个脚本。否则 `testdata/` 就退化成装配内部形状的消费者，且脚本之间的耦合会变得不可见。
- **为什么要有它**：数字前缀是「顺序的替身」。中间插一个脚本就得重命名后面全部文件——纯噪音改动，还会切断 git 历史。依赖声明让「谁必须在谁之后」贴着原因写，新增脚本不再干扰别人。
- **`cleanup` 不需要反向声明**：拆除序就是执行序的逆序，依赖自动反向成立（后建的先拆）。
- **坏图一律报错**（未知依赖 / 自依赖 / 环）：顺序是安全属性，猜错只会变成偶发的外键冲突，比当场失败难查得多。

- **重置不再经过 `cleanup` 再 `load` 两遍**：`reset()` / `reprovision()` 都直接用 `cleanServerUnits()`（三槽位单元的 `clean()` 契约，典型实现 `TRUNCATE ... CASCADE`）清掉**一切**行，再各自重放基线：`reset()` 原地执行 `clean()` → 重放 `readyTasks` → `loadTestData()` → 重跑 `config`（内部通道）；`reprovision()` 关实例重装配（装配末尾重新 `loadTestData()`）。两遍式 `cleanup` + `load` 已撤销——它清不掉测试里手工创建的行，也重放不了 `ready()` 副作用。
- **失败一律冒泡，绝不降级成跳过**。同一份代码在生产与测试里走两条路径，测试结果随之失去意义。
- **`testdata/` 不只是数据库**。脚本经 `ctx.stores` 操作任何存储——Prisma、Redis、对象存储，也可以往下游 mock 服务灌数据；框架只负责「按顺序调这两个方法」，并把装配产物递进去。
- **不做隐式依赖传递**：脚本之间不互相持有实例（`dependsOn` 只排顺序）。要共享的东西属于存储，写在 `stores` 槽位；脚本之间共享的工具写在 `_` 前缀文件里，由脚本自己 import。

**环境闸门（框架强制）**：两个执行器在做任何事之前先判 `ctx.env.ENV`（`assertCleanableEnvironment`，实现在 `core/env.ts`）：不在 `CLEANABLE_ENVS` = {`development`, `test`} 里就抛错、一个脚本都不跑。判据来自**装配期的 `ctx.env` 快照**，事后有人改写 `process.env.ENV` 也改不了结论——闸门守的是「这个实例实际在什么环境里装起来的」。

- **不写成「非测试环境就跳过」**：把破坏性动作降级成静默 no-op，会让同一份代码在生产和测试里走两条不同路径，测试结果随之失去意义。要禁就整体失败。
- **`startServer` 的判断是唯一的例外**：它在 `ENV` 不在 `CLEANABLE_ENVS` 时**不调用** `loadTestData`（而不是抛错）——生产环境本来就不该有 `testdata/`，静默跳过不会掩盖任何问题。`createTestServer` 则相反：它无条件调用 `loadTestData`，由闸门决定是否抛错（测试入口跑到生产环境上必须失败）。

**测试只有一种装配**：单元、单路由 / 中间件、集成都走 `createTestServer`（§7.5），因此都装载同一套 `testdata/`、都经过同一道环境闸门。「测一个 service」不等于「给它一份手拼的最小世界」——那会绕开真实依赖（缓存失效、配置写穿透、`ready` 基线），测出来的绿与本仓实际行为无关。基线数据因此只有一份：整台服务的世界。

---

## 5. 框架内置装配（core）与可插拔标准插件

**分层规则（为满足「不接触框架内部」而做的取舍）**：

- **必须依赖框架内部能力**的装配归 **core**：`schema` / `response` / `cookie` / `openapi` / `logging`（+ `requestId`）。它们是**框架集成能力**，用户**既不能替换也不能修改**——需要的值由框架自身从 env（如 `LOG_LEVEL`）与已加载配置（如 cookie 的 `server.domain`、系统路由的运行时信息）**现读**，不暴露成用户选项。信封与错误 / 404 映射由 `response` 决定，因错误类型已被强制（§5.1），故 `response` 无需可替换。
- **能用标准接口表达**的能力才作为**内置插件**存在：`cors` / `auth` / `requestLimit`——由框架预设默认安装（业务不注册、没有开关，§5.2），实现住 `source/plugins/`，不从包出口转出。`context` 已收回 core（`decorateRequest('ctx')` 是框架集成能力，无工厂），不再是可替换单元。

### 5.1 core（内置装配，锁定）

core = `schema` / `response` / `cookie` / `openapi` / `logging`（+ `requestId` + 5 条系统路由）：**框架集成能力，禁止替换与修改**。原 `ServerConfig.core?: CoreOptions` **已删除**——既然禁止修改，就不应存在用户可覆盖的参数面。

| core 项 | 框架固定行为 |
|---|---|
| `schema` | `fastify-type-provider-zod` 的 validator / serializer compiler；响应 schema 由框架统一生成（修 `release` 错误响应 schema 过期）；**装配期强制每条业务路由声明 `operationId` / `summary` / `description` / `tags` / `x-permissions`**（缺一项即在注册处失败；只按**方法**排除 `HEAD` / `OPTIONS`，§10-26）。配套的 `routerSchema()` 与权限类型住在 `core/modules/schema/`——它们是守卫的对偶（守卫要 `x-permissions`，只有它产出）；分页 / 信封等**可选** zod 约定不在 core，见 §3-8 |
| `response` | 信封 `{ status, message, data }`（错误时 `data: null`，`status` 放错误码字符串）；`setNotFoundHandler` → 404 + `NOT_IMPLEMENTED`（落 `warn`）；`setErrorHandler` 固定分支：`UserError.is()`→400 / `SystemError.is()`→500 / zod→400 / serde→500 / 存储分类器认领（如 Prisma）→500 / 未知→500。**错误类复用 `@taicode/common-base`，状态码由 `response` 固定映射**（判定走 `is()` 品牌守卫，不用 `instanceof`；不按 `error.type` 细分）。存储分类器由**每个存储在自己的单元上声明 `classifyError`**（`defineStore(value, { classifyError })`，按声明序短路；无则落 `UNKNOWN_ERROR` 兜底，§3.2）。错误日志分级：`UserError` / zod → `warn`，其余 → `error`（带 stack）。**用户不可替换**；错误只给稳定**码**，文案不归框架（§10-6） |
| `openapi` | `@fastify/swagger`（**不含任何 UI 插件**）；**只出文档、不注册路由**；**操作清单是权限目录的唯一来源**（`auth` 的 `onReady` 直接读 `app.swagger()`，§10-26）；每条操作的角色引用来自路由 `routerSchema({ permissions })` 映射出的 `x-permissions`（§5.3）；文档出口固定为 `GET /system/openapi`（由系统路由提供，`NoLoginRequired`，**原样返回、不套信封**）；`servers: [{ url: '/' }]`（构建期不依赖 env / 数据库）；`info.version` 取 `app.version`（必填，无默认）；`securitySchemes.bearerAuth`；逐级 `$ref` 修复由框架内置 |
| `cookie` | `@fastify/cookie`；cookie 的 domain 从已加载配置的 `server.domain` **请求期现读**（`setAuthCookie` 内，不得缓存）；显式设 `sameSite: 'lax'` 与 `secure`（`ENV === 'production'`）；注册在 `auth` 之前（框架内置序），故 `auth` 读 cookie 无需用户保证 |
| `logging` | `createFastify` **总是**建 pino logger（level 取 `LOG_LEVEL`，默认 `info`）；默认 `redact`：`authorization` / `cookie` / `set-cookie` / `*.token` / `*.password` / `*.secretKey` / `*.secretValue`；请求 / 错误日志分级。**始终开启**（原 `logging: false` 开关随 `CoreOptions` 一并删除） |
| `requestId` | 入站 header（固定 `x-request-id`）存在且非空 → `trim` 后复用，否则用 `randomUUID` 写入 `request.id`；**响应统一回吐 `reply.header('x-request-id', request.id)`**（进日志 + 进响应 header，**不进响应体**，§8） |
| 系统路由 | 5 条固定端点，在 `assemble` **之前**注册：`GET /`（`NoLoginRequired`，返回 `app.service`）、`GET /health`（k8s probe，遍历 `services` 的可选 `health()`，不健康 → 500）、`GET /system/openapi`（OpenAPI 文档出口，`NoLoginRequired`，原样返回不套信封，**同样出现在自己的文档里**）、`POST /system/health`（API 版同样校验）、`POST /system/info`（版本块取 `app` 身份 + `process` 信息，运行时块取已加载配置的 `server`；**公开接口，不得输出 `admin` 等内部配置**） |

**错误类型强制**：错误类型**复用 `@taicode/common-base` 的 `UserError` / `SystemError`**（单一来源，业务从 base 导入；`Symbol.for` 品牌同名，故 base 抛出的同类错误同样被识别，跨包 / 编译后仍可靠）；框架**不重复实现错误类**，业务**必须**抛出二者；响应映射固定（`UserError`→400、`SystemError`→500）由 `core/response.ts` 承载。`ServerConfig.errors` 与 `mapStatus` **已删除**，错误类型与状态码不可配置。

**框架自身的错误码**（`status` 字段取值，稳定不重命名）：

| 码 | 类型 | 触发 |
|---|---|---|
| `CONFIG_UNAVAILABLE` | `SystemError` | 出 spec 路径下读取 `ctx.config`（§3.2 规则 B 补充 / §6） |

> `zod` 为框架**运行期 `dependencies`**：core 的 `schema`（`fastify-type-provider-zod`）在运行期 `import { z } from 'zod'`，属框架自身运行期能力，不应让每个消费者自行对齐版本。
>
> `@taicode/auth-sdk` 同理是**运行期 `dependencies`**：业务实现 `AuthClient` 时签名要用它的 `signToken`（§5.2.2），框架自身也随包提供。**不把签名实现复刻进框架**——签名是跨仓契约，提供方侧用同一个包验签。

### 5.2 内置插件（框架默认安装）

单元清单：`cors` / `auth` / `requestLimit`——**全部由框架默认安装**（顺序固定 `cors → auth → requestLimit`），业务零注册。`response` / `context` 已收回 core（§5.1），不在本清单。

| 单元 | 业务供给 | 固定行为 |
|---|---|---|
| `cors` | **零供给** | **一律放行任意源**（`origin: true` 回显请求来源，不用字面量 `*`——带凭证的响应不允许 `*`），`credentials` 固化为 `true`。**没有 options、没有配置键、没有告警**：CORS 的用途是让浏览器直连，访问控制归 `auth`；域名白名单只会造出「浏览器被拦、curl 能通」的二等故障。构造期不读配置，出 spec 路径不受影响 |
| `auth` | **`services.auth`**（`AuthClient`） | 校验下游 token。**只有两个入参字段，没有行为开关**：`client`（`AuthClient`，由预设从槽位取出；缺席时告警跳过，形状不对则启动失败）；`cookieNames`（读取 token 的 cookie 名，缺省现读 `server.cookieNames` → `['token']`）。**标准行为一律不可配**：跳过判定、错误归类、权限自注册都是固定语义（§5.2.1）。权限自注册在 `onReady` 无条件执行：操作清单**直接读 `app.swagger()` 生成的 OpenAPI 文档**（唯一来源，不另建注册表），角色元数据从 `defineServer({ roles })` 读回（§5.3），两者各自去重 + 稳定排序后 `client.registerPermissionOperations({ service, version, operations, roles })`；**失败不致命**（`log.error` 后继续启动） |
| `requestLimit` | **零供给** | **两个规则来源、同一量纲**：config 的 `rateLimit` 键 = **全局默认**（`{ limit, window /* 秒 */, keys? }`，**每次请求现读**，配置刷新即生效）；路由的 `config.rateLimit` **整条替换**默认（不合并字段——半合并会让最终规则读不出来）。两处都未声明即空转；默认规则形状不对时**忽略并告警一次**（限流是保护性设施，配错退回「不限制」好过整站 500）。`TOO_MANY_REQUESTS` 经 `UserError` 仍映射 **400** |

**限流的状态归属（框架自持）**：计数不在业务槽位里，由预设创建 `createRateLimitService()` 并交给插件；预设同时登记两件事——`registerFrameworkCleanup(app, () => service.clean())`（`TestServer.reset()` 归零）与 `onClose → service.dispose()`（释放 memory store 的 GC 定时器）。上一版把这两件事推给业务（「把 service 放进 `services` 槽位、再 `register` 插件」），等于为了用一条路由级声明要写三处代码；现在业务一行都不写，`reset()` 仍然回到基线。框架自有状态与测试复位的通道是 `core/boot/context.ts` 的 `frameworkCleanups` 旁表（与配置刷新通道同口径，不 decorate 到 `app` 上）。

**默认预设的唯一事实来源**是 `core/boot/steps.ts` 的 `runAssemble`：

```ts
// core/boot/steps.ts（示意）
const serverContext = createServerContext({ … })
attachServerContext(ctx.instance, serverContext)
await installStandardPlugins(ctx.instance, serverContext)   // cors → auth → requestLimit
await ctx.server.assemble(serverContext)                     // 业务代码
```

- **出文档路径不装预设**（`runDocumentAssemble` 传 `{ standardPlugins: false }`）：那里 `config` / `services` 是读即抛的占位，且插件的请求期行为与文档无关。
- **换鉴权实现 = 换 `services.auth` 的实现**；**不提供「从预设里摘掉某一项」的开关**。不装 `auth` 的唯一方式是不提供 `services.auth`（启动期告警明确写出「带凭证的请求不会被校验」）。
- **顺序固定**：`cors` 先（失败的 CORS 预检不必再花一次鉴权 / 计数）→ `auth` → `requestLimit`（限流键 `user` / `userId` / `username` 读 `request.user`，必须看到已解析的身份）。三者在定义时已用 `fastify-plugin` 跳出封装（§4.2），预设装在根上下文、业务路由也写在根上下文，所以钩子覆盖全部业务路由。
- **`services.auth` 的构造期约束照旧**（规则 B）：`createAccountAuthClient(...)` 只做**构造**，它的 `verify` / `registerPermissionOperations` 在**调用期**才读 `ctx.config` / `ctx.clients`。`services` 工厂本身也不会在出文档路径被执行。

#### 5.2.1 `auth` 契约

业务要起名字的只有 **`AuthClient`**（包出口以 `export type` 导出，各仓在自己的文件里标注实现形状）；下列其余类型是它签名的一部分，出现在推导结果里，不从包出口导出。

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
export type { AuthVerifyMetadata, AuthVerifyResult } from './modules/auth-provider/index.js'
// { user?: unknown; token?: unknown }

// AuthPluginOptions：`authPlugin` 的内部 options（类型别名，不从包出口导出）
export type AuthPluginOptions = {
  /** 鉴权提供方客户端（**必填**；由预设从 `services.auth` 取出，见 §5.2.2） */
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
- **`services.auth` 缺席 / 形状不对**：缺席 = 告警并**不装** `auth`（纯路由 / 纯文档装配不必造客户端）；形状不对 = 预设执行时直接抛错（**不是**请求期 fail-closed）。装了鉴权却没有校验实现是配置错误，应早在启动前暴露；同时也不存在「静默放行」的窗口。编译期另有 `AuthGate` 把关（§3.2.1 规则 5）。

**请求期语义**：

- **凭证提取顺序**：`Authorization: Bearer <token>` → `Authorization: apikey-<key>` → 依次尝试 `cookieNames` 中的 cookie（取首个非空值）；三者皆无 → `UserError('INVALID_TOKEN', '缺少访问凭证')`。
- **`cookieNames` 解析顺序**：显式参数（非空）→ 配置 `server.cookieNames` → `['token']`。**必须请求期解析**：出 spec 路径不跑 `config` 槽位，`ctx.config` 读到即抛 `CONFIG_UNAVAILABLE`（§3.2 规则 B 补充）；并且 cookie 名会被运维改配置，不应在注册期就定下。
- **`operation` / `accessControls` / `resource` / `metadata`**：由插件自动填入，调用方无需传。`operation` 优先取匹配路由 `schema.operationId`，未声明时回落 `request.routeOptions.url`；`accessControls` 取 `request.routeOptions.config.accessControls`；`resource` 取 `request.params`；`metadata` 取 `{ requestId, method, url, ip, ips, userAgent, referrer }`。
- **`service`**：中间件自动补为身份块的 `service`，故 `AuthVerifyInput` 里的 `service` 是必填项。
- **回填**：`client.verify(input)` 成功 → `request.user = result.user`、`request.token = result.token ?? 入参 token`。
- **身份块缺失**：插件体执行时读不到身份块 → 抛错（`assemble` 只在运行期入口执行；出文档路径也执行它，但 `registerDocumentCoreStep` 已先挂好身份块，且插件本身只登记钩子、不发请求）。

#### 5.2.2 鉴权提供方：框架只留契约，实现由业务注入且可任意替换

绝大多数服务需要一个「鉴权提供方」，但**依赖的性质分两层**，混在一起就会把某个具体提供方的业务面拖进框架：

| 层 | 内容 | 归属 | 边界 |
|---|---|---|---|
| **框架层约束** | 「校验凭证」与「上报权限目录」两个能力 | `core/modules/auth-provider`：**只有类型，没有实现、没有地址** | 只有 `auth` 插件与 `AuthGate` 消费；框架只声明入参 / 出参形状 |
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

**业务侧接入方式**：客户端实现由业务仓自己写，作为 `services.auth` 提供给框架（`AuthGate` 校验形状）。两种落点，选哪种取决于是否需要在 `services` 工厂里直接读配置：

- **需要出文档**：`createAccountAuthClient(ctx)` 在**构造期只做构造**，`verify` / `registerPermissionOperations` 在**调用期**读 `ctx.config` / `ctx.clients`（出文档路径不执行 `services` 工厂，但构造期不读仍是同一条规则 B）。
- **不需要出文档**（纯运行期服务）：可以让 `services` 工厂直接读 `config` / `clients` 拼出客户端。

```ts
// services: (ctx) => ({ ...createServices(ctx), auth: createAccountAuthClient(ctx) })
// createAccountAuthClient 是各仓自己的代码：baseUrl + **端点路径** + 服务凭证签名 + 项目自有 HTTP 栈
// 换提供方时只换这一处实现，框架与 `auth` 插件一行都不用动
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

### 5.3 权限声明面：`roles` 槽位 + `x-permissions`

> 注册凭证由**业务侧**解决：框架只规定「`AuthClient.registerPermissionOperations` 由谁实现」，
> 不内置远程注册的鉴权方式。account 自己的实现是进程内直调（可信）；其它应用按各自
> `AuthClient` 实现自带凭证（如 account 分配的**服务账号**：标准登录拿 token，调用方
> 服务端再校验「账号 → 服务名」映射与角色 key 命名空间归属）。

权限相关声明有**两个面**，各自只有一处真源：

| 面 | 声明位置 | 真源 | 内容 |
|---|---|---|---|
| **操作清单** | 路由 `routerSchema({ permissions })` | OpenAPI 文档（`app.swagger()`） | 每条 operation 的角色 key 引用（`x-permissions: string[]`） |
| **角色元数据** | `defineServer({ roles })` | `app` 上的服务级声明（`core/modules/permissions`） | `{ key, name, description, global }[]` |

**命名刻意不对称**：路由上的 `permissions` 是**引用**（这条操作要哪些 role key），定义里的 `roles` 是**定义**（本服务有哪些角色）。两个字段叫同一个名字，会让「定义」与「引用」看起来是同一件事，也会让人以为路由里的 key 必须在同一个文件里声明。

```ts
defineServer({
  app: { service: 'account', version: '1.0.0' },
  roles: [{ key: 'account.basic', name: '基础用户权限', description: '…', global: true }],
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

/** 单元 → 值；非单元原样通过 */
export type UnwrapUnit<Value> = Value extends Unit<infer Inner> ? Inner : Value

/** 剔掉静态关闭的键（纯 `false` 消失；`T | false` 抹掉 `false` 分支） */
export type Live<Value> = {
  [K in keyof Value as [Exclude<Value[K], false>] extends [never] ? never : K]: Exclude<Value[K], false>
}

/** 槽位视图：`Awaited<>` 归一 + 单元解包 + `false` 键剔除 */
export type SlotView<Slots> = Live<{
  [K in keyof Awaited<Slots>]: UnwrapUnit<Awaited<Slots>[K]>
}>

/** `stores(ctx)` 的入参：**只含引导期确实存在的框架设施** */
export interface StoresContext<Env = object> {
  readonly env: AppEnv<Env>
  readonly log: LoggerLike
}

/** config 阶段视图：**没有** `config` / `clients` / `services` / `app` */
export interface ConfigContext<Stores, Env = object> {
  readonly env: AppEnv<Env>
  readonly log: LoggerLike
  readonly stores: SlotView<Stores>
}

/** clients 阶段视图：与 `ServiceContext` 同一依赖集，**没有** `env` / `services` / `app` */
export interface ClientsContext<Stores, Config> {
  readonly log: LoggerLike
  readonly stores: SlotView<Stores>
  readonly config: Awaited<Config>
}

/** services 阶段视图：**没有** `env`、**没有** `services`（禁 service 互依） */
export interface ServiceContext<Stores, Config, Clients = unknown> {
  readonly log: LoggerLike
  readonly stores: SlotView<Stores>
  readonly config: Awaited<Config>
  readonly clients: SlotView<Clients>
}

/** assemble 的视图：装配期能拿到的一切 + `onReady` 登记；**没有** `stores` / `env` */
export interface ServerContext<Config, Clients = unknown, Services = unknown> {
  readonly app: AppInstance
  readonly log: LoggerLike
  readonly config: Awaited<Config>
  readonly clients: SlotView<Clients>
  readonly services: SlotView<Services>
  onReady(task: () => Promise<void>): void
}

export type Assemble<Config, Clients = unknown, Services = unknown> =
  (ctx: ServerContext<Config, Clients, Services>) => void | Promise<void>
```

- `ctx.log` 从第 1 步起即可用（`createBootContext` 后即 `app.log`），无需捕获实例。
- **`ctx` 是分阶段视图**：每个槽位只拿「该阶段该看的字段」；越层访问是**编译错误**（负向用例见 `entries.test.ts` 的类型断言，由 `tsc --noEmit` 覆盖）。**没有 `disposer`、没有 `registerClassifyError`、没有 `name`**：清理写在单元的 `dispose` 上，错误分类写在单元的 `classifyError` 上，名字就是槽位对象的键（§4.1）。
- **`env` 只属引导期**：`clients` / `services` / `assemble` 的 ctx **都没有 `env`** → 运行期读 env 是编译错误。运行期需要的 env 派生值一律经 `stores` / `config`。
- **`stores` 挂在 `ctx.stores`**、**`clients` 挂在 `ctx.clients`**、**`services` 挂在 `ctx.services`**：不再摊平到 ctx，故不存在保留键 / 交叉 `never` 问题；三个视图都是 `SlotView`，读到的就是解包后的对象。
- **`assemble` 看不到 `stores` / `env`**：装配期只能穿过 `services`，绕不过层直连数据层。
- **`clients` 是共享出口**：`clients` 阶段产物一次构造，`services` / `assemble` 看到的是**同一实例**（`services` 之间仍禁止互依，共享只能经 `clients`）。
- **`ctx.config` 是可刷新的快照**：`services` / `clients` / `assemble` 拿到的 `Awaited<Config>` 是**同一个可替换槽位上的稳定 Proxy**——每次自动重跑 / 手动刷新都整体换引用，代理的每个陷阱都转发到槽位现读，所以连「把 `config` 交给别的对象持有」也自动跟随（§10-13）。**代理是深层的**：任意深度的读都回槽位解析，连 `const { x } = ctx.config` 解构出的子对象在整体替换后也读到新值——消费点无需为刷新改写代码。出 spec 路径下该代理抛 `SystemError('CONFIG_UNAVAILABLE')`（§3.2 规则 B 补充）。
- **`ctx.services` / `ctx.clients` 的键恒等于槽位工厂返回对象的键**：没有第二份名字，报错与日志都用它（§7.1）。
- **`onReady` 登记的基线任务必须幂等**：生产在 `ready()` 后跑一次，`TestServer.reset()` 会重放（§4.1 / §7.5）。
- 构造期限制（规则 B）：`stores` / `config` / `clients` / `services` 的工厂与 `assemble` 不得在构造 / 注册期查库 / 连 Redis / 解引用依赖。

---

## 7. 生命周期步序与关闭序

### 7.1 内部步序（由 `startServer` / `generateOpenApi` **各自**执行，使用者不需要知道）

两段步序是 `core/entries.ts` 里两段独立的顺序代码，**不是「一个函数 + 跳过集」**（§3.2）。

```text
startServer:
  resolveAppEnv(loadEnvironment()) + createBootContext(logger + requestId + trustProxy)
  → installShutdownHook（先挂，复用同一个可变 units 记录）
  → stores.build(构造存储包但不建连，规则 A) → stores.init(按声明序 init；失败即中断)
  → registerCoreStep(schema + 路由契约守卫→requestContext→cookie→response→openapi→requestId)
  → config(await 首份；随后登记自动重跑定时器，内部固定 60s)
  → clients.build（可选槽位；需 config）→ clients.init
  → services.build(await 构造) → services.init
  → 5 条系统路由（含 `GET /system/openapi`）
  → installStandardPlugins(cors → auth → requestLimit) → assemble(业务插件 + 业务路由)
  → ready → runReadyTasks(onReady 登记的基线)
  → 装载 testdata/（**仅 ENV ∈ CLEANABLE_ENVS 时**；见 §4.5）→ listen(+ signal)
```

> `testdata/` 的 `load()` 排在 **listen 之前**：端口一旦对外，第一条请求就必须能看到完整数据。
> 反过来（先 listen 再 load）会留下一段「端口在响应、数据还没就位」的窗口，本地前端 / 集成脚本
> 恰好在这时请求就是偶发的 404 / 空列表。脚本拿到注入的 `ctx`（`env` + `stores` + `config` +
> `clients` + `services` + `log`），所以它写数据用的就是被测服务读数据的那份实例。
>
> `runReadyTasks` 排在 `ready()` 之后、testdata 之前：基线任务写的是「服务能正常判定的前提」，不是样本数据。

```text
generateOpenApi:
  resolveConfigEnv() + createDocumentContext(logger: false；无 requestId / trustProxy)
  → registerDocumentCoreStep(schema + 路由契约守卫→openapi)
  → registerDocumentSystemRoutesStep(5 条系统路由)
  → runDocumentAssemble（services/clients = unavailableView；config 读即抛；**不装标准插件预设**）
  → ready → swagger()
  → finally: close()（四阶段关闭；没有构造任何单元，实质只是释放 Fastify 句柄）
```

**两条路径的实例都不同**：出文档不装 logger / `requestId` / `trustProxy`，因为构建期一条请求都不会发；`logger: false` 下 `app.log` 是 `abstract-logging` 的空实现，仍满足 `LoggerLike`，下游单元拿到的 `ctx.log` 调用不会炸、也不产生输出。

**出文档不构造 `stores` / `config` / `clients` / `services`，也不跑 `readyTasks`**：

- **`assemble` 仍然执行**（它是文档内容的唯一业务来源），但依赖是**读即抛的代理**：`services` / `clients` 是 `unavailableView`，`config` 读即抛 `CONFIG_UNAVAILABLE`。所以 `assemble` **在注册期不得调用 `services` / `clients` 的方法、也不得读 `config` 的字段**——只能捕获进 handler、请求期使用（规则 B）。
- **副作用随能力一起消失**：`auth` 的权限目录自注册登记在 `ctx.onReady` 上，而文档路径**从不跑 `runReadyTasks`**，所以它不会写权限系统。**标准插件预设也不装**（`runDocumentAssemble` 显式关掉）：那里没有可用的 `config` / `services`，而插件的请求期行为与文档无关（§5.2）。

> 这也是一条「不认可就不生成」的口径：**只有系统路由与 `assemble` 提供的接口能进文档**；其他槽位结构上就提供不了接口（ctx 里没有 `app`），框架不为其做任何发现或容错。

要点：

- `stores` 是**统一引导块**，排在 **`config` 之前**（连 core 装配之前）：`await server.stores(StoresContext<Env>)` 只**构造**存储包（**不建连**，规则 A）；返回值即槽位产物，`ctx.stores` 是它的 `SlotView`。
- **`stores.init` 紧随其后、`config` 之前**：`stores` 槽位里的单元按**声明序**逐个 `await init()`（失败即中断装配，§4.4）。这一位置是「数据库迁移 / 同步」的正式归宿：`config` 常从库读，库得先就位。**出 spec 路径不跑 `init`**（它压根不构造 `stores`）。
- `clients` 排在 **`config` 之后、`services` 之前**：`await server.clients(ClientsContext)` 一次构造外部客户端包，交给 `services` / `assemble` 共享同一实例；它在关闭流程里排在 `services` **之后**，因为 service 的 `dispose()` 可能还要发一次外部调用。**槽位省略 = 空客户端包**（`{}`）。
- `config` 是 **`await`** 的异步步骤，且**只在 `startServer` / `createTestServer` 路径执行**：`await server.config(ConfigContext)` 得到**首份**配置并写入可替换槽位，作为 `ctx.config` 交给 `clients` / `services` / `assemble`；随后框架按**内部固定节拍**（`DEFAULT_CONFIG_REFRESH_INTERVAL_MS`，60s，应用不可配置）**自动重跑**同一工厂，每次成功都原子替换该槽位，直到关闭流程停止定时器。
- **刷新是单飞通道**：定时器节拍与 `TestServer.reset()` 末尾的那次显式重跑共用同一份单飞状态（`ConfigRefreshChannel`，WeakMap 侧表，`getConfigRefresh(app)` 取用），并发触发只会跑一次工厂。**没有「手动刷新」这个公开 API**——重跑入口只存在于框架内部（含测试复位），业务拿不到开关；工厂**会**被重复执行，因此不要在每次重跑里登记不可累积的清理（定时器归框架自己管，不再有 `ctx.disposer`）。
- **系统路由先于业务路由**：`registerSystemRoutesStep` 在 `runAssemble` **之前**调用，保证框架路由先就位。
- **逐单元日志**：框架在**生命周期 `init` / `clean` / `dispose`** 上逐单元 `debug`（开始 / 完成），失败 `error`，字段 `{ service, unit, stage, phase }`；`unit` = 槽位对象的键（§4.1），`stage` ∈ `stores` / `clients` / `services`，`phase` ∈ `init` / `clean` / `dispose`（全拼，D5）。
- **实现文件划分**（框架内部，不进公共面）：`source/` 顶层分为 **`core/`（装配机制，锁定）**、**`plugins/`（交给 Fastify 的现成值 + 默认预设）** 与三个可选模块目录（`redis/` / `redis-queue/` / `schema/`），一个模块一个目录：
  - `core/` = 核心设计，**既不能替换也不能修改**：`entries.ts`（`defineServer` / `startServer` / `generateOpenApi`，**两个入口的步序各写各的**）、`env.ts`（env 加载）、`types.ts`（设计口径）、`type-augment.ts`（fastify 类型增强）、`assemble.ts`（`createFastify` / `createDocumentFastify` + `registerCore` / `registerDocumentCore`）、`boot/`（编排：`steps.ts` 单步实现与 `BootContext`、`context.ts` 分阶段 ctx + `ConfigAccess`、`lifecycle.ts` init/clean/dispose 序、`shutdown.ts` 固定四阶段、`signal.ts` 信号）+ `unit.ts`（`defineStore` / `defineClient` / `defineService`，同一个品牌外壳）+ `server-context.ts`（`attachServerContext` / `readServerContext`，均不导出——`ServerContext` 的根实例侧表，core 与插件层之间唯一的桥）、**`test-support/`**（`test-server.ts` 测试入口 + `database.ts` 测试库闸门）、以及 **`modules/`（按核心模块分类，一模块一目录）**：`auth-provider`（**只有契约类型，零实现、零地址**；被 `types.ts` 的 `AuthGate` 与 `plugins/auth` 共同引用，因此住在 core）/ `context` / `cookie` / `identity` / `logging` / `openapi`（只出文档，路由出口在 `system-routes`）/ `permission-operations` / `permissions` / `request-id` / `response` / `schema` / `system-routes`。
  - `core/test-support/` = **核心装配自己的测试工具**：`test-server.ts`（`createTestServer`）、`database.ts`（测试库两道闸门 + 连接串派生 + `assertCleanableEnvironment` 的再导出）、`testdata.ts`（`testdata/` 脚本的发现与两个执行器，§4.5）。归属原则是「**谁提供功能，谁提供配套的测试工具**」：服务装配由 `core/` 提供，它们的测试入口与闸门因此也住在 `core/` 下，而不是顶层另开一个平行目录。
  - `plugins/` = **交给 Fastify 的现成值**（普通 `FastifyPluginAsync` + options）：`auth/`（鉴权插件）、`cors/`、`request-limit/`（限流插件 + 限流实现 `limiter` / `memory-store`），内部包装 `global.ts`（`asGlobalPlugin`，不导出），以及**唯一的对外入口 `preset.ts`**（`installStandardPlugins`，见 §4.2 / §5.2）。**没有 `index.ts`、没有 subpath、不从包根转出**——业务拿到插件句柄就会手工再注册，预设的唯一性随之失效。依赖方向是 `core/boot/steps.ts → plugins/preset.ts`（core 只认识「调用一次预设」这个动作）；插件侧从根实例读 `ServerContext`（`core/server-context.ts`）。`auth-provider` 契约住在 `core/modules/auth-provider`（类型被 `AuthGate` 引用），不在这里。
  - 与 `core/` 同级的其余可选模块（均可替换 / 可不装）：`redis/`（`createRedis` / `createCache` + `RedisCache` / `createRedisClient` 实现）、`redis-queue/`（队列 + 它自己的 `test` 辅助）、**`schema/`**（查询 / 列表 / 统计 / 模糊检索与响应信封的 zod 工厂——纯约定、零运行时机制，业务不用也不会让框架失效，因此不属于 `core/`；`query.ts` 放查询系列，`response.ts` 放信封，`index.ts` 是唯一的对外面）。
  - **测试工具与正式工具同一导出面**：`createTestServer` 与两道闸门都从**包根**（`@taicode/common-server`）导出，不再另开 `test-support` subpath——入口的测试同构体就是入口，多一个出口只会让调用方多记一个路径。同理 `redis-queue` 的测试辅助由 `redis-queue/index.ts` 以 `export * as test` 一并导出（谁提供功能，谁提供配套测试工具）。
    - 顶层没有 `app/` 目录：`app` 子路径已在 `4.0.0-beta.14` 删除，包根就是唯一的服务入口面（`source/index.ts` = `core` + `schema` + `redis` + `redis-queue` 四个出口的并集；`package.json` 的 subpath 同步为 `./core` / `./schema` / `./redis` / `./redis-queue`，**没有 `./plugins`**）。
  - 判定归属的唯一依据仍是 §2.1：**必须依赖框架内部能力、且用户既不能替换也不能修改**的才进 `core/`；其余一律与 `core/` 同级。

### 7.2 使用者可见槽位

| 序 | 槽位 | `ctx` 可见字段 | 构造后立即跑 | 必填 |
|---|---|---|---|---|
| 0 | `stores(ctx)`（`StoresContext<Env>`；在 `config` **之前**） | `env, log` | `init()`（声明序） | **是** |
| 1 | `config(ctx)`（`ConfigContext<Stores, Env>`；仅运行期入口） | `env, log, stores` | —（工厂本身可重复执行） | **是** |
| 2 | `clients(ctx)`（`ClientsContext<Stores, Config>`；在 `services` **之前**） | `log, stores, config` | `init()`（声明序） | 否（省略 = `{}`） |
| 3 | `services(ctx)`（`ServiceContext<Stores, Config, Clients>`） | `log, stores, config, clients` | `init()`（声明序） | **是** |
| 4 | `assemble(ctx)`（`ServerContext<Config, Clients, Services>`） | `app, log, config, clients, services` + `onReady` | —（就是普通 Fastify 代码） | **是** |

> `app`（身份块）+ `roles`（角色声明，可选）与四个工厂：**只有 `clients` / `roles` 可省略**，`assemble` 恒定（没有业务代码就写 `() => {}`）。
> `init()` / `clean()` / `dispose()` 不是 hook，而是框架统一 await 的单元方法（§4.1）。
> `signal` 不是独立开关：`startServer` **一定 listen**，所以**一定**装信号处理；`createTestServer` 不装（退出由测试框架决定）。

### 7.3 关闭序（固定四阶段）

顺序写死在 `boot/shutdown.ts` 的 `SHUTDOWN_ORDER` 里，**不可覆盖**（两个入口都没有 `shutdown` 入参）：

| # | 阶段 | 内容 |
|---|---|---|
| 1 | `flushBackground` | 装配期后台设施（`BootContext.background`）：停掉配置自动刷新定时器、丢弃待写缓冲 |
| 2 | `disposeServices` | `services` 槽位的单元按**声明序逆序**逐个 `dispose()`（停 consumer / timer / 释放服务句柄）；逐单元 `debug`（开始 / 完成）+ 失败 `error`（带 `service` + `unit`，§7.1） |
| 3 | `disposeClients` | `clients` 槽位的单元按**声明序逆序**逐个 `dispose()` —— **外部客户端晚于 services 关闭** |
| 4 | `disposeStores` | `stores` 槽位的单元按**声明序逆序**逐个 `dispose()`（断连）—— **存储最后断** |

**「Redis / 数据库晚于一切消费者释放」语义的承接**：关闭按阶段逆序，`stores` 排最后，故 service 的 `dispose()` 里若还要落库不会撞死连接；`clients` 夹在中间，因为 service 关闭时可能还要发一次外部调用。

**为什么没有「阶段内 flush disposer」这一步**：`ctx.disposer` 已撤销（§4.1）。每个单元自己的连接 / 句柄写 `dispose()`，常驻生产者（cron / queue consumer / 定时器）也写在同一个 `dispose()` 里——创建与释放仍然同处一地，但只有一条清理通道，关闭序因此只有四段。

单阶段抛错记录后继续（`runShutdown` 逐阶段 `try/catch` + `log.error`），最后聚合上报；单元级 `dispose` 失败也在单元内 `log.error` 后吞掉，不阻断其他单元。

### 7.4 测试入口 `createTestServer`（三入口之一）

`createTestServer(server)` 是 `startServer` 的**测试同构体**：走完全相同的 env 分层、槽位与步序（§7.1 第一条）。与生产的差别**只有两处**，都直接服务于「测试」这一场景：

| # | 差异 | 理由 |
| --- | --- | --- |
| 1 | **装配前的强制检查（防生产运行）** | 会自动建表 / 清数据的行为，必须在校验之后；这层保护不能由各仓决定「要不要」 |
| 2 | **不 listen、不装信号处理器** | 测试用 `app.inject()`，占端口会让重跑 / 并行互相踩；进程不该被测试接管 |

另外，返回对象上多两个**测试期专有的原子操作**（生产入口没有对应物，因为「用例之间」只有测试知道）：`reset()`（状态复位，实例不变）与 `reprovision()`（换实例）。它们不是第三处装配差异——装配本身逐行相同。

**差异 1 的落地步骤**（顺序即语义，全在装配之前，`stores` 一行代码都没跑）：

1. **env 强制叠加测试层**：`loadEnvironment({ mode: 'test' })` = 三层开发分层 + `.env.test` + `.env.test.local`；都没给出 `ENV` 时兜底成 `test`。
   - 不等调用方声明 `ENV=test`：测试入口的存在本身已意味着「这是测试」，再要求声明一次是多余且容易漏的。
   - **外部注入仍然最高优先级**（`loadEnvironment` 末尾恢复 `EXTERNAL_ENV` 快照），所以线上平台注入的 `ENV=production` 不会被仓库里的 `.env.test` 顶掉 —— 它会被下面第 2 步拦下。这是本步的**安全前提**：先保证「测试层不能覆盖外部注入」，兜底才有意义。
2. **两道闸门 + 派生**（`resolveTestDatabase`）：环境闸门先跑，再结算测试目标（`TEST_DATABASE_URL` 显式优先，否则由 `DATABASE_URL` 派生），最后跑 schema 闸门。
3. **只注入本次装配的 env 快照**：结算出的连接串写进 `prepareTestDatabase()` 的返回值，**不改写 `process.env.DATABASE_URL`**——进程级改写会让同进程并行多个实例互相串扰；框架契约本来就要求存储只读 `ctx.env`，每个实例因此各连各的。
4. **进入装配**：`createBootContext` 用这份快照，`stores` 看到的就是测试连接串，不会误连应用库。

以上 1～3 就是 `prepareTestDatabase()`——它是 `createTestServer` 的**内部步骤，不导出**。调用方一旦能自己调这几步，就要负责时机与顺序，而顺序本身就是安全属性（历史上四仓有两处把环境闸门写在 env 加载**之前**，于是拿着空 `ENV` 去判闸门）。

**两道闸门**（判定实现在 `core/env.ts`；组装/派生在 `core/test-support/database.ts`，**只经 `createTestServer` 生效**）：

| 闸门 | 规则 |
| --- | --- |
| 环境 | `ENV` 必须 ∈ `CLEANABLE_ENVS` = {`development`, `test`}；空值不默认放行（默认放行等于把守卫关掉）。判定只有一份，同时被 `testdata/` 两个执行器复用（§4.5） |
| schema | 测试目标 schema **必须以 `_test` 结尾** |

- **派生**：`TEST_DATABASE_URL` 显式优先；否则由 `DATABASE_URL` 只改 schema 派生（`account` → `account_test`），host / port / database 保持不变。
- **没有单独的「隔离闸门」**：派生只会往 schema 追加 `_test`，而 schema 闸门只放行 `*_test`，所以测试目标结构上**不可能**等于应用目标——去比较两个同源派生出来的字符串是自比自。
- **保留的那一条守卫**：派生时若发现应用连接串的 schema **本身已以 `_test` 结尾**，直接报错（否则派生结果与应用目标完全相同）。这是旧隔离闸门唯一不可替代的能力，已内聚进 `deriveTestDatabaseUrl`。
- **应用运行时 schema 永不以 `_test` 结尾**；报错信息一律隐藏密码（`maskDatabaseUrl`）。
- **无覆盖入参**。测试要换掉某个项时**改组合，不改装配**：`createTestServer(defineServer({ ...server, services: (ctx) => ({ ...createServices(ctx), auth: createStubAuthClient() }) }, server.assemble))`。之所以不开 `routers` / `services` / `clients` 覆盖参数：一旦允许覆盖，测试就绕过了生产接线，测出来的绿与本仓实际行为无关。**全量装配式的 `createTestApp` / `createTestDb` 不存在**；只测一个单元时也是跑同一台装配再取其中一个（§7.5），而不是把 `createTestServer` 拆成可覆盖的装配。

> **测试支撑的出口**：`createTestServer`（测试对象的唯一构造器）与 `defineTestData`（数据脚本）、`loadRuntimeEnvironment`（`prisma.config.ts` / `scripts/*.ts` 这类**工具进程**的唯一 env 出口，不在 `startServer` 的装配链路里）。**不导出 `TestServerOf`**：测试对象类型一律用 `typeof testServer` 反推（§7.5），少一个要记的泛型别名。除此之外**不导出**任何闸门 / 派生函数。这条边界与 §3 的导出原则一致：能被封装成「一个函数做完」的步骤就不要拆开导出。

**装配末尾的 `testdata/` 装载**：`createTestServer` 在装配完成后（`app.ready()`、`runReadyTasks()` 与配置可用性检查之后）扫描 `packages/server/testdata/` 并执行全部 `load(ctx)`（§4.5；`ctx` = `{ env, stores, config, clients, services, log }`，**不含 `app`**）。失败即整体失败——但此时已装配好一个可关闭的实例，不泄漏句柄。

**用例间的两个原子操作**（详见 §7.5）：

- **`reset()`：状态复位，实例不变**——闸门 → `cleanServerUnits()`（`stores` → `clients` → `services`）→ 重放 `readyTasks` → `loadTestData()` → 重跑 `config` 工厂（走内部单飞通道）。它**不重跑 `init()`**：句柄跨用例继续用，只有状态被复位。用例间的**默认**复位方式，`app` / `stores` / `services` 引用跨用例保持同一份。
- **`reprovision()`：换环境，返回新实例**——闸门 → `cleanServerUnits()` → `app.close()` → 用同一份 `env` 快照重新装配（装配末尾照常 `loadTestData()`）。只在变化会换掉**装配产物身份**（env、连接、路由表、插件链）时使用。

`testData`（脚本名单）留在装配函数的闭包里，不对外暴露——`reset()` / `reprovision()` 各自在正确的时机复用它。

> `startServer` **不提供** `reset()` / `reprovision()`：生产进程没有「用例之间」这个概念。它只在 `ENV ∈ CLEANABLE_ENVS` 时装载一次 `testdata/`（§4.5）。

### 7.5 测试对象：同一套生产装配 + 两个原子操作（第一级支持）

**测试友好不是「文档里给个 recipe」，而是框架自己的公共出口。** 四个业务仓曾各自维护 `source/test/app.ts`（`expense` / `notice` / `release` / `observai`），account 各模块手写 `createServiceContext(...)` 并带 `as unknown as`——同一类绕过动作被抄了多份，说明缺的是框架能力。

但补法不是「按层再开几套装配」。**测试只有一个构造入口：`createTestServer(server)`**。它跑与 `startServer` 逐行相同的装配（`stores.build/init → core → config → clients.build/init → services.build/init → 系统路由 → assemble → ready → readyTasks → testdata/`），只去掉 listen 与信号处理器。单测、路由测试、集成测试都用它；差别只在**取装配产物的哪一部分、发不发 HTTP 请求**，不在「装配多少」。

```ts
import { createTestServer } from '@taicode/common-server'

import { server } from '../../../server'

// 类型不用另记别名：从唯一的构造器返回值反推即可
type TestServer = Awaited<ReturnType<typeof createTestServer<typeof server>>>
```

> 本仓测试统一写 `typeof testServer`（`let testServer!: Awaited<ReturnType<typeof createTestServer<typeof server>>>`）：`TestServer<S, C, Cl, Sv, E>` 的五个泛型逐个手写没人愿意看，从产物反推是一行；为此**不**再导出一个 `TestServerOf<S>` 别名（§7.5.2 的写法）。项目级 `ServerTypeRegistry` 方案已撤销（§3.2.1 / §10-35）。

#### 7.5.1 三类用例，同一个对象

| 用例 | 怎么测 | 拿到什么 |
| --- | --- | --- |
| **service / store 单元** | `createTestServer(server)`，从 `testServer.services.*` / `testServer.stores.*` 取被测单元 | 真实装配产物：真实 DB、真实缓存、真实配置读取、已 `init()` 的服务 |
| **单路由 / 中间件** | 同一个 `testServer`，用 `testServer.app.inject()` 发请求 | 真实中间件链（cors / auth / rate-limit）、真实信封与错误映射、真实鉴权 |
| **集成** | 同上，按多条路由串起来 | 整台服务的接线、生命周期、`testdata/` |

**为什么不为「测一个 service / 一个 router」另开一套轻量装配**：

1. **测试要证明的是接线，不是被测函数本身。** 手拼 `ctx` 只能证明「这个函数在假依赖下能跑」；缓存失效、配置写穿透、`ready` 基线、中间件顺序这些真正容易出错的地方全被绕开了。
2. **单元测试几乎总会碰到真实依赖。** 配置从 DB 派生、权限目录在 ready 时注册、写入缓冲在 `clean()` 里丢弃——「只测一个 service、不连库」在多数真实服务里是一种虚构。要么它不碰这些（那么整套装配只在 suite 级付一次成本），要么它碰（那就必须连真库）。
3. **两套装配必然漂移。** 只要测试能看到一份「简化版」，它就会慢慢长成第二套实现；core 每改一次契约，副本不会同时跟上。
4. **成本可控。** 装配在每个 suite 只跑一次（`beforeAll`），逐用例跑的是 `reset()`（清库 + 重放基线），不是重新装配（§7.5.3）。

**测试不能看到生产看不到的字段**：`testServer.services.*` 的类型就是 `services` 槽位的产物类型，没有额外能力；`testServer.stores.*` 是 `SlotView<Stores>`（单元已解包、`false` 键已剔除）。测试拿到的就是生产拿到的。

#### 7.5.2 标准写法：suite 建一次，用例间 `reset()`

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestServer } from '@taicode/common-server'

import { server } from '../../../server'

// 类型从构造器返回值反推（不导出 `TestServerOf`）
let testServer!: Awaited<ReturnType<typeof createTestServer<typeof server>>>

beforeAll(async () => {
  testServer = await createTestServer(server)
})

beforeEach(async () => {
  await testServer.reset()
})

afterAll(async () => {
  await testServer.app.close()
})
```

- **一个 suite 一个实例**。不要在 `beforeEach` 里 `createTestServer()`：那是整套装配（含各阶段 `init()` / `testdata/`），不是用例间复位。
- **关闭用 `app.close()`**，走完整四阶段关闭（§7.3）；`TestServer` 不包同义 `close()`。需要自动释放时可以直接 `await using testServer = await createTestServer(server)`（`AsyncDisposable`）。
- **`reset()` 是默认**。只有环境 / 连接 / 路由表这类**装配产物身份**变化才用 `reprovision()`（§7.5.4）。

#### 7.5.3 `reset()`：状态复位，实例不变（四步，顺序不可换）

| # | 步 | 做什么 | 为什么必须在这个位置 |
| --- | --- | --- | --- |
| 0 | 闸门 | `ENV` ∈ {`development`, `test`}，否则直接抛错 | 非可清理环境下连 `clean()` 都不该跑 |
| 1 | `cleanServerUnits()` | `stores` → `clients` → `services`，各阶段按声明序 `clean()`：清库行 / 缓存 / 写入缓冲 | 清库必须最先（后面所有重建都依赖「从空开始」） |
| 1b | `runFrameworkCleanups()` | 执行预设登记的框架自有状态清理（限流计数归零） | 它不在任何槽位里，`cleanServerUnits()` 扫不到；放在单元清理之后、基线重放之前，两边都归零才算回基线 |
| 2 | 重放 `readyTasks` | 重跑 `assemble` 里 `ctx.onReady(...)` 登记的任务 | 权限操作目录这类数据写在会被清掉的表里，不重放等于复位后全部 Deny |
| 3 | `loadTestData()` | 重放 `testdata/` | 基线数据必须在 `clean()` 与基线任务之后 |
| 4 | 重跑 `config` 工厂（内部单飞通道） | 从数据重新派生配置 | `config` 读 DB；数据复位后不刷新，下一条用例会读到旧配置。**这是框架内部节拍的一次显式触发，不是对业务开放的「手动刷新」API** |

**`reset()` 不做什么**（与 `reprovision()` 的分界）：

- 不关闭 app、不重新装配、不重跑 `init()`、不重注册路由、不重建连接。
- 因此 `app` / `stores` / `services` 的**引用保持不变**：suite 级 spy、局部引用、stub 都能跨用例存活。

**两条契约**：

- **`clean()` 必须可复用**：调用后单元要等价于 `init()` 刚结束——数据清空、缓存失效、缓冲丢弃，但句柄仍可用。把单元置于终态的清理（如 `BatchingBuffer.destroy()`）只属于生产关闭；测试期用 `BatchingBuffer.reset()`。
- **`onReady` 登记的任务必须幂等 / 可重复**：`ctx.onReady(task)` 在启动期跑一次、`reset()` 第 2 步重放（写可重建的基线，不是监听器 / 定时器）。**没有 `ctx.onReset`**：业务单元的进程内状态放进产生它的那个单元的 `clean()`；**框架自有状态**（如限流计数）由预设登记到 `registerFrameworkCleanup()`，`reset()` 在第 1b 步执行。测试因此不需要伪造 `remoteAddress` 或手工重注册。

#### 7.5.4 `reprovision()`：换环境，返回新实例（四步）

| # | 步 | 做什么 |
| --- | --- | --- |
| 1 | 闸门 | 同 `reset()` |
| 2 | `cleanServerUnits()` | **必须在 `app.close()` 之前**——连接一断就清不了 |
| 3 | `app.close()` | 四阶段关闭，逐单元 `dispose()` |
| 4 | 重新装配 | 复用同一份 `env` 快照（**不重跑** `prepareTestDatabase()`），跑完整装配并 `loadTestData()` |

- **返回新对象**：`testServer = await testServer.reprovision()`。旧对象上的 `app` / `stores` / `services` 已经失效（连接已断、app 已关）。
- **什么情况下才用**：变化会换掉装配产物身份——env、存储实例、客户端、服务实例、路由表、插件链。数据库行 / 缓存 / 写入缓冲都是**状态**，由 `reset()` 复位，不需要重建世界。
- **为什么复用 `env` 快照**：连接串 / `ENV` 在一次测试生命周期里不该变；重跑结算只会引入「第二次结算结果不同」的怪异失败。
- **失败语义**：`clean()` 失败冒泡（没清干净就重装，后面全是伪绿）；`app.close()` 失败只 `log.error`、不阻断（旧实例释放不完美不该拦住下一条用例）。
- **成本**：一次完整装配 = 一遍 `init()`（三槽位）。这是故意的约束——`init()` 必须保持在几十毫秒量级（`prisma migrate` 这类归 npm script）；逐用例跑的是 `reset()`，不包含重新装配。

#### 7.5.5 单 service / 单 store：跑完整槽位，再取一个

**不要为某个 service 手拼 `ctx`**；让 `services` 槽位照常构造全部服务，然后取被测的那个：

```ts
const service = () => testServer.services.runtimeConfigService

it('getCookieNames 读 server 配置', async () => {
  await expect(service().getCookieNames()).resolves.toEqual(['token'])
})
```

- **依赖都是真实装配产物**：数据库、缓存、配置读取都是被测服务在生产里真正拿到的那一份。
- **改数据走生产写入口**，不替换存储。例：配置测试用 `testServer.services.systemConfigService.setConfig(...)` / `deleteConfig(...)`——它们会写穿透 / 失效缓存，断言的就是「写完之后本进程下一次读到什么」。直接改库会绕开这条链路。
- **用例间的数据复位由 `reset()` 完成**（重放 `testdata/` 基线），不需要在用例里手工清表。

**外部叶子从生产工厂的参数缝注入**（fetch / 时钟 / 第三方 SDK）：

```ts
const moduleServer = defineServer({
  ...server,
  services: (ctx) => ({
    ...createServices(ctx),                                  // 其余服务仍是生产接线
    noticeService: createNoticeService(ctx, { fetchImpl, now }),
  }),
})

beforeAll(async () => { testServer = await createTestServer(moduleServer) })
```

这是**换接线，不是换槽位产物**：`services` 槽位的工厂仍是生产工厂的组合，只是把某个叶子替换掉。它要求业务把外部 I/O 暴露成工厂参数——这正是「测试友好」对业务代码的唯一要求。

- **不替换整个阶段产物**：不要传一份假的 `stores` / `config` / `clients`。那会让测试绕开真实依赖，也失去对接线的验证。
- **不用 `vi.mock`**：模块级替换会绕过真实装配链路（缓存、失效、初始化顺序），测出来的绿与生产无关。可替换的接缝通过生产工厂的参数注入。
- **服务签名保持生产的 `AccountServiceContext` 一类**，不要为测试收窄成 `XxxDeps`。

#### 7.5.6 路由 / 中间件：真实装配的 app，不是 core-only 假 app

```ts
// 应用在 auth 提供方上实现可选的会话能力（AuthSessionIssuer）；中间件与测试共用同一个 client
export function createAccountAuthClient(ctx): AuthProvider {
  return {
    verify: ...,                                      // 框架中间件只用这个
    registerPermissionOperations: ...,
    issueSession: async ({ username, password }) => ({ token, user }),  // 与 POST /sign-in 共用签发逻辑
    revoke: async token => { /* 删除 SignIn Secret */ },
  }
}

// 测试：一条语句拿到可直接展开进请求的会话
const session = await testServer.auth.issueSession(TEST_USER)   // TEST_USER 来自 testdata/（含明文密码）
const response = await testServer.app.inject({
  method: 'POST',
  url: '/user/list',
  headers: session.headers,      // { authorization: 'Bearer <token>' }
  payload: {},
})
expect(response.statusCode, response.body).toBe(200)

await testServer.auth.revoke(session)
```

- **服务端只有 auth，没有「sign-in」**：`issueSession(credentials)` 是「用凭据向提供方换一份会话」的能力，不是某个端点的名字；`POST /sign-in` 是 account 对这一能力的 HTTP 包装，两者共用同一段签发代码。方法挂在 `testServer.auth` 下，框架不引入业务流程词汇（T3 §0.1）。
- **鉴权走真实链路**：`auth.issueSession()` 调的是中间件实际使用的 auth 提供方，返回的 token 每次请求仍要过真实 `verify`、真实中间件链。不存在「直接往 `request.user` 上塞一个对象」的假 app 后门——那种写法证明不了鉴权是否接线正确，而鉴权恰恰是最容易配错的部分。
- **签发逻辑不复制**：account 的提供方实现与 `POST /sign-in` 共用同一段 `Secret` + `signToken`；框架只定义会话形状（`token` / `user` / `headers`），不认登录路径、不解析 cookie。
- **没有签发能力的仓（鉴权委托给外部提供方的消费方）**：**在 `services` 槽位换掉 `auth` 这个键**（内置 `auth` 插件只认 `services.auth`），再喂回 `defineServer` 做组合定义——

  ```ts
  const serverWithStub = defineServer(
    { ...server, services: (ctx) => ({ ...server.services(ctx), auth: testAuth.createStubAuthClient() }) },
    server.assemble,
  )
  ```

  `AuthGate` 在定义处校验这个键确实是 `AuthClient`；`assemble` 与其余槽位原样复用，预设照旧在业务 `assemble` 之前安装插件。

  替身同样实现 `issueSession`，所以 `testServer.auth` 在五个仓同形；框架的 `auth` 插件、跳过判定、错误归类、`request.user` 赋值照常运行（T3）。能换的只有生产定义 `services` 里的 `auth` 项——插件不在数组里，没有「按名字替换某一项」的东西，而组合定义本来就是公开写法（§3.2.1 规则 6）。
- **cookie 不经过 `auth.issueSession()`**：需要 cookie 的用例直接 `inject` 登录端点、自己读 `Set-Cookie`。`auth.issueSession()` 只承诺「一个能过 verify 的 token」，cookie 名与 domain 变体由写它的那一方决定，框架不复制 `resolveCookieNames`。
- **限流计数由 `reset()` 清**（框架预设登记的 `registerFrameworkCleanup` → `clean()`），不需要伪造 `remoteAddress` 或换 IP。
- **权限目录由 `reset()` 重放**（`ctx.onReady`），授权后立即生效的路径与生产一致。
- **路由缺 schema、抛 `UserError` / `SystemError`**：在真实 core 下得到与生产相同的注册期失败 / 400 / 500 映射。

#### 7.5.7 与 `testdata/` 的关系

所有用例都跑同一套 `packages/server/testdata/`（§4.5）：装配末尾装载一次，`reset()` 每次都重放。需要基线常量时直接从脚本 import：

```ts
import { TEST_USER } from '../../../../testdata/01-database'

const session = await testServer.auth.issueSession(TEST_USER)
```

- **不维护第二份「单元测试专用」基线**。同一份数据、同一套 `clean()` + `load()` 是「单测流程与正式运行一致」的直接体现。
- **`testdata/` 只负责「必要的那几行存在」**；`clean()` 负责「此外的一切不存在」。两者在 `reset()` 里按固定顺序串起来（§7.5.3）。
- **脚本拿到的是装配好的 `ctx`**（`env` / `stores` / `config` / `clients` / `services` / `log`，不含 `app`）：写数据的地方就是被测服务读数据的地方。

#### 7.5.8 明确不做

| 不做 | 原因 |
| --- | --- |
| `createTestResources` / `createTestConfig` / `createTestClients` / `createTestService(factory, options)` 这类阶段句柄 | 它们只跑一个阶段、不跑装配，测的是工厂逻辑而不是接线；需要单测某个单元时跑完整装配再取一个 |
| `createTestServiceContext` / `createTestResourcesContext` 等 ctx-only 构造器，以及手写 `createServiceContext(...)` + `as unknown as` | 手拼 ctx 是「特殊的、虚假的 mock」：字段集合看似一致，真实依赖与失效语义全不在链路上 |
| partial `stores` / `config` / `clients` + 缺键 Proxy 读即抛 | 缺依赖应当在装配期就失败（工厂抛错冒泡），而不是推迟到某次读取；Proxy 把「忘了给依赖」变成运行期惊喜 |
| `createTestMiddlewareContext` / `createTestRouterContext` / core-only 假 app | 单路由 / 中间件测试需要真实中间件链、真实鉴权、真实服务；core-only app 恰好把它们全去掉 |
| `requestUser` / `requestToken` 之类的请求注入 | 绕过鉴权链路，证明不了「这个路由在生产里真的受保护」；需要身份就 `testServer.auth.issueSession()`（提供方实现 `AuthSessionIssuer`），消费方仓用 `services` 槽位的 `auth` 键组合注入 `testAuth.createStubAuthClient()`（替身同样实现 `issueSession`，T3） |
| 框架代注册登录路由 / 声明登录路径 | 登录端点是应用的能力；`auth.issueSession()` 不需要路径，路径与 `Set-Cookie` 的测试归端点自己（T3 §0.2） |
| `signIn()` / `signOut()` 作为框架 API | `sign-in` 是端点 / 业务流程的名字，服务端只有 auth；不同提供方的登录形态（密码、授权码、直接签发）也不一样。能力叫 `auth.issueSession` / `auth.revoke`（T3 §0.1） |
| 会话缓存 / 跨用例共享 session | `reset()` 会清掉 Secret 行，缓存只会制造「看着绿、其实已失效」；每次 `auth.issueSession()` 真签发 |
| `autoInit` / 自动跑 `init()` 的选项 | 装配期本来就该跑它（生产也跑）；测试需要的「只测构造期」不是真实场景 |
| `createTestApp` / `createTestDb` 及任何全量装配的第二入口 | 与 `createTestServer` 争定义；集成只有它 |
| 给 `createTestServer` 加槽位覆盖（`stores` / `config` / `services` 入参） | 覆盖即绕开生产接线，入口失去全部证明力；要替换叶子就改组合（§7.5.5） |
| 在 `TestServer` 上提供 `setup()` / `init()` / `start()` 阶段驱动 | 在已装配实例上重复执行会破坏状态；测试自己编排阶段又会把装配顺序变成测试契约 |
| `vi.mock` 整个模块 | 同上：绕开真实装配链路 |
| 各仓自建 `source/test/app.ts` / `test/db.ts` | 框架已提供唯一装配；仓内副本必然漂移 |

**代价（明确承认）**：每个 suite 至少一次完整装配（`init()` + `testdata/`）。这是「同流程」的价格，不是缺陷；`init()` 必须保持在几十毫秒量级，跑 `prisma migrate` 这类事归 npm script，不归 `init()`。

#### 7.5.9 验收

| 用例 | 期望 |
| --- | --- |
| `beforeEach` 里 `await testServer.reset()` | 下一条用例看不到上一条写入的行 / 缓存 / 限流计数 |
| `reset()` 后继续用旧的 `testServer.services.xxx` 引用 | 仍是同一个实例（未重新装配） |
| `reset()` 后直接调 suite 级 spy | 仍然生效（引用未变） |
| 上一条用例打满限流配额，`reset()` 后再打 | 不返回 `TOO_MANY_REQUESTS` |
| `reset()` 后功能权限路由仍可访问 | 权限操作目录被 `ctx.onReady` 重放 |
| 用例里 `systemConfigService.setConfig(...)` | 下一次 `getCookieNames()` / `/system/info` 读到新值（写穿透 + 第 4 步刷新） |
| `auth.issueSession()` 后带 `session.headers` 请求受保护路由 | 200，且 `request.user` 是提供方 `issueSession` 返回的用户 |
| 错误密码调 `auth.issueSession()` | 提供方自己的错误**原样透出**（account 是 `INCORRECT_PASSWORD`），与 `verify` 的失败语义一致 |
| 未注册提供方 / 提供方没有 `issueSession` | 抛 `TEST_AUTH_UNAVAILABLE` |
| 提供方返回空 / 非字符串 token | 抛 `TEST_AUTH_SESSION_FAILED`（提供方违反契约） |
| `defineServer({ ...server, services }, server.assemble)` 组合定义 | 只换掉 `services` 的 `auth` 项（或其它生产键）；`assemble` 原样复用，预设与路由完全不变 |
| 组合定义后的 `Server` 喂回 `defineServer` | 编译通过（`SlotGate` 在入参上，产物可 spread，§3.2.1 规则 6） |
| `reset()` 后复用上一条用例的 `session` | `INVALID_TOKEN`（Secret 行已被清空） |
| `testServer.reprovision()` | 返回新对象；旧 `app` 已关闭、旧 `stores` 已断连 |
| 单测写 `testServer.services.<不存在>` | 编译错误（类型来自唯一的 `services` 槽位） |
| 路由缺 `schema` / 抛 `UserError` | 注册期失败 / HTTP 400，与生产同一套 core |
| 用例里 `vi.mock` | 代码评审拒绝；替换走工厂参数缝 |

**为什么这是第一级要求而不是「测试建议」**：如果框架不提供，各仓就会继续各写一份 `test/app.ts`——每份都自带响应处理、schema compiler、假 auth，且与 core 的演进脱节（`expense` 的 `test/app.ts` 自己注册 `createResponseHandler()`，正是漂移的最小样本）。唯一装配把这个承诺延伸到测试里：**测试跑的就是生产那一份**。

## 8. 不可动契约（回归红线）

| 契约 | 内容 |
|---|---|
| 响应信封 | `{ status, message, data }`；错误时 `data: null`；`status` 放**错误码字符串** |
| 状态码映射 | `UserError→400`、`SystemError→500`、zod→400、serde→500、存储分类器认领（如 Prisma）→500、未知→500、未匹配路由→404。**禁止按 `error.type` 细分** |
| 文档路径 | `GET /system/openapi`（唯一出口；无 UI） |
| 系统路由 | `/`、`/health`、`/system/openapi`、`/system/health`、`/system/info` 五条固定端点（框架自动注册，先于 `assemble`） |
| 错误码字面量 | `INVALID_TOKEN` / `SECURITY_CODE_REQUIRED` / `NOT_IMPLEMENTED` 等不得重命名 |
| 服务名 | `account` / `expense` / `notice` / `release` / `observai`（权限注册键） |
| 请求 ID | **进日志 + 进响应 header `x-request-id`**；**不进响应体**；日志字段键名统一为全拼 `requestId` |
| 错误判定 | `UserError.is()` / `SystemError.is()`（base 的 `Symbol.for` 品牌），**不用 `instanceof`** |
| Prisma | 生成的 client 不得从 common 引用；各仓在 `stores` 里**自行构造**（作为存储包的一个值），框架不再提供 Prisma 工厂 |
| 权限点 | permission code 留在各服务，common 只提供机制 |
| 装配入口 | `defineServer(definition, assemble)` 两个入参：**数据**（`app` 身份块 + `stores` / `config` / `clients?` / `services`）与**代码**（`ctx` 上的普通 Fastify）。没有 `middlewares` / `routers` 槽位，也没有第二套注册 API（§3.2 / §3.3） |
| 槽位恒定 | `stores` / `config` / `services` 必填，`clients` 可省略（省略即空客户端包，不写 `() => ({})`）；`assemble` 必填，没有业务代码就写 `() => {}` |
| 插件封装 | 框架内置 `auth` / `cors` / `rateLimit` **跳过封装**（内部 `asGlobalPlugin`）；业务插件保持 Fastify 默认封装，确需「覆盖全局」时自己用 `fastify-plugin` 包一层（`fastify-plugin` 是 Fastify 生态的标准依赖，不是本包特有的 API）。少写这个包装 = 钩子只作用于子上下文，是静默失效（§4.2） |
| 关闭序 | **四阶段**：`flushBackground` → `disposeServices` → `disposeClients` → `disposeStores`；阶段内逆序，失败 `log.error` 后继续并汇总（§7.3） |
| 文档路径不构造槽位 | `generateOpenApi` 不跑 `stores` / `config` / `clients` / `services`；`assemble` 照常执行，但 `ctx.config` / `ctx.services` / `ctx.clients` **读即抛** `CONFIG_UNAVAILABLE`——注册期不得解引用运行期产物（§7.1） |
| 返回值 | `startServer()` 返回**原生 `FastifyInstance`**（不返回包装对象）；`fastify-plugin` 只用于框架内部的标准插件（`asGlobalPlugin`，不导出），不改变返回值 |
| 类型增强 | `request.user` / `request.token` / `request.id`、`routeOptions.config.accessControls` 的 `declare module 'fastify'` 由 common 统一提供；各仓删除自建声明 |

---

## 9. 迁移要点

一步到位，**不保留兼容层**（`modules` / `PENDING_MODULES` / `extraPlugins` 不做别名）。

- **通用改造**：每仓在 `source/server.ts` 写 `defineServer`（`app` 身份块 + `stores` + `config` + `services`，有外链客户端时再加 `clients`；目标 ≤ 30–40 行）+ **第二个入参 `assemble`**（目标 `middlewares` / `routers` 槽位的内容整体搬进来，按原顺序写 `ctx.app.register(...)` / `ctx.app.get(...)`）+ `source/index.ts`（`startServer`）+ `build/openapi-gen.ts`（`generateOpenApi`）。原 `database` 字段的职责收进 `stores` 存储包（`database` / `redis` / `cache`）；**外链客户端（地址 / 凭证来自业务配置）收进 `clients` 槽位**，**没有就不写**（省略即空客户端包，不要写 `clients: () => ({})`）。删除 `plugins/{response,openapi,cors,schema,cookie,auth}.ts` 与 `config/{config,load-env,global-config}.ts`（`response` 收回 core（§5.1）；业务配置全部收敛进 `config()`，只留服务专属值 schema）。错误抛出统一改为 `@taicode/common-base` 的 `UserError` / `SystemError`（框架不重复实现错误类）。
- **权限操作自注册收归框架（§5.2 / §10-11）**：删除各仓自写的权限提取与对 account SDK `registerPermissionOperation` 的调用（`release` / `notice` / `observai` 各有一份；`expense` 同理），改由内置 `auth` 插件（预设默认安装）在 `ctx.onReady` **无条件**内置（不可关闭）。
- **鉴权提供方实现改由业务注入（§5.2.2 / §10-23）**：各业务仓自己实现 `AuthClient`（**baseUrl + 端点路径** + 凭证签名 + 自有 HTTP 栈），作为 **`services` 槽位的 `auth` 键**产出（地址来自业务配置，所以工厂排在 `config` 之后）；框架预设把它交给内置 `auth` 插件，**业务不写 `ctx.app.register(authPlugin, ...)`**，也不发生注册期解引用。`AuthGate` 在定义处校验形状，缺席时框架告警跳过（公开接口不受影响）。`release` / `expense` / `observai` 原有的 `clients/account` 可以复用其 HTTP 部分，只需补上 `AuthClient` 的两个方法，再把实例从 `clients` 键挪到 `services.auth`。
- **`account`（服务自身）**：同样实现 `AuthClient`，`verify` / `registerPermissionOperations` 直接调本地 `services`（进程内，不绕 HTTP）。**没有第二条注入路径**——不会为了本仓特殊需求再开一个 `verify` 选项。本仓是提供方，无下游 SDK 删除任务。
- **`release` / `notice` / `expense`**：删除服务端生成的 account SDK（`packages/server/source/clients/account`）；改 `clients/index.ts`（去 account interceptor）与 `test/app.ts`。`console` 侧 SDK 不动；`observai` 手写客户端收敛为注入给 `auth` 的 `AuthClient` 实现。
- **后台资源仓（`expense` / `observai`）**：queue consumer / cron 经单元的 `init()` / `dispose()` 承接（`ctx.disposer` 已删除，§11-2）。
- **`release` 特例（公开路由也要取 `user`）**：`skip` 已删除，不存在「自定义放行 + 仍然校验」的写法。做法是**把鉴权拆到路由级**——`preHandler` 里显式调 `client.verify`（或包一层仓内 helper 取 `request.user`），而不是给全局 `auth` 加放行开关。标准 `auth` 的跳过集合固定且只用于豁免，不能变成「取用户信息」的手段。
- **数据形状**：`config()` 返回值里的 `account` 归一为 `{ enabled, serviceUrl, accessKey, secretKey }`——注意这是**业务侧**的形状（由各仓自己的 `AuthClient` 构造消费），**框架不再读取**。
- **必须同步改造的调用点**（env 改由框架固定加载、配置改由 `config` 提供后）：`prisma.config.ts`、`test/global-setup.ts`、`test/prisma.ts`、`scripts/seed-*.ts`（工具进程统一改调 `loadRuntimeEnvironment()`）；`vitest.config.ts` **不再做任何 env / 数据库结算**（全交给 `createTestServer`），只保留 `API_PORT=0`。
- **测试数据改走 `testdata/`（§4.5 / §10-29）**：各仓把散落在 `test/prisma.ts` / `helpers/database/reset.ts` / `beforeEach` 里的清库与灌样本逻辑，搬成 `packages/server/testdata/*.ts` 的一组脚本（`load(ctx)` / `cleanup(ctx)`，`ctx` = `{ env, stores, config, clients, services, log }`）。测试里不再 `await resetDatabase()`，改为 `beforeEach(async () => { await testServer.reset() })`；只有装配产物身份要换时才 `testServer = await testServer.reprovision()`。`testdata/` 的位置固定在**服务包根目录**（`packages/server/testdata`，与 `package.json` 同级），因为 vitest 的 `cwd` 就是服务包根。
- **测试**：`config.mock.ts` 改为注入 `config`。统一收口（§7.5）：**所有用例**（service / store 单元、单路由 / 中间件、集成）都由 `createTestServer(server)` 产出同一台真实装配，`beforeEach` 跑 `reset()`；删除各仓自建的 `source/test/app.ts`（`expense` / `notice` / `release` / `observai`）与手写的 `createServiceContext` / `as unknown as` 拼装（account 各模块）；`createTestApp` / `createTestDb` 与分层句柄 **不新增**。外部叶子从生产工厂的参数缝注入（§7.5.5）。每阶段验收统一加一条：**测试用例数不减少、全绿**。
- **迁移注意（行为变更）**：① 日志**始终开启**（此前 `logger: false`），需确认各环境日志采集 / 轮转并就位，并注入 `LOG_LEVEL`；② `cors` **不再读配置**：迁移时删除各仓的 `cors` 配置键（如有），行为固定为放行任意源；需要全局限流下限时配置 `rateLimit` 键；③ 内置插件（`cors` / `auth` / `requestLimit`）在业务 `assemble` 之前由预设安装，因此写在根上的业务路由天然受其钩子覆盖；业务自写的全局插件仍自行用 `fastify-plugin` 包一层，否则钩子只覆盖子上下文、根上写的路由静默不受保护（§4.2）；④ `assemble` 必填，没有业务代码也要写 `() => {}`；`clients` 可省略（不是 `() => ({})`）；⑤ `config` **不再是启动期快照**——`ctx.config` 是稳定 Proxy 活视图，每次读都回到槽位取当前一份（§6 / §10-13）；且代理是**深层**的，`const { cors } = ctx.config` 这类解构同样跟随更新，消费点无需为刷新改写代码。**业务侧没有「立刻刷新」入口**：管理端写完配置后由框架的内部节拍（60s，不可配置）让本实例与其它实例一起收敛；测试里由 `reset()` 末尾重跑一次保证读到新值；⑥ 测试里的鉴权替身走 **`services` 槽位的 `auth` 键组合定义**（`defineServer({ ...server, services }, server.assemble)`），§7.5.6。
- **落点顺序**：`M0`（common 落地，含修现状 bug）→ `M1`（`release` + `notice`）→ `M2`（`expense` + `observai`）→ `M3`（`account`）。每仓独立 PR，不跨仓合批。回退靠既有 `account/app.legacy.ts`（保留到 M3 通过）。

---

## 10. 决策记录

> 本轮原有裁定均已完成，无遗留未决项；实现期新出现的问题另开记录。

1. **`app: AppIdentity` 身份块（已裁定）**：`service` / `title` / `version` 放在 `defineServer` 的 **`app` 字段**（一个身份块），**不进** `config` 返回值。理由：权限注册键 / cache 前缀 / 日志标签均**非 env 派生**，且 `generateOpenApi` **不调 `config`** 也需用到（§3.2 签名已为 `app`）。`defineServer` 不提供第二处声明；`version` 必填、无默认。
2. **加载参数（已裁定）**：`config` 的调用时机 / 次数由**框架固定**（装配期一次 + 内部自动节拍，测试复位末尾再重跑一次），`defineServer` **不提供**覆盖面（与「core 无参数面」同一口径，§3.1 / §5.1）；**节拍也收在框架内部**（`DEFAULT_CONFIG_REFRESH_INTERVAL_MS = 60_000`，不对外暴露开关），见 §10-13。
3. **`services` 相互依赖允许但不推荐（已裁定，二次修订）**：
   - **现状**：creator 的设计让依赖在构造时显式传入，框架看到的是一个扁平对象，**无法也不应**限制 service 之间的关系。因此依赖本身**不禁止**；代价是框架不提供任何顺序保证。
   - **不恢复 `dependsOn`**：生命周期单元仍只保留 `init?()` / `clean?()` / `dispose?()` / `classifyError?()`（§4.1）。理由不是「禁止依赖」，而是「排序机制会让依赖图成为装配契约」——一旦允许声明依赖，就要引入拓扑排序、环检测、缺目标 / 自依赖校验，`init` 顺序也会变成一条隐式约定。
   - **使用约束**：依赖必须在**调用期解析**（或惰性取用），不得在 `init` 里假设对方已经就绪；循环依赖不被禁止，但没有任何顺序保证——`init` 按声明序、`dispose` 按倒序，很容易先销毁被依赖者。
   - **顺序语义只有一条**：按**对象声明序** `init` / `clean`、**倒序** `dispose`；不再有拓扑排序、环检测、缺目标 / 自依赖 / 重名校验，`validateLifecycleDependencies` 与 `LifecycleDependencyError`（`LIFECYCLE_DEPENDENCY_INVALID`）一并删除。
   - **名字都来自对象键**：`stores` / `clients` / `services` 一律用对象键，不另设 `name` 字段；键只用于报错定位 / 日志跟踪（§7.1 / §10-12）。插件没有单元名——它在 `assemble` 里按书写顺序注册（§4.2）。
4. **core 与标准插件的分层（已裁定，二次收敛）**：core 锁 `schema` / `response` / `cookie` / `openapi` / `logging`（+ `requestId` + 系统路由），**禁止替换与修改**；内置插件 `cors` / `auth` / `requestLimit` **一律由预设安装、不从包出口暴露**——`cors` / `requestLimit` 的行为与规则口径固定（限流只留 config 的 `rateLimit` 全局默认 + 路由级 `config.rateLimit`），**没有替换点**；`auth` 的「替换」是换 `services.auth` 的实现，而不是从预设里摘掉插件。错误类型**强制**（复用 `@taicode/common-base` 的 `UserError` / `SystemError`，不可配置）。—— 本次已按此定稿（§5）。
5. **core 是否完全不留参数（已裁定）**：保持删除 `CoreOptions`，core **完全不留参数面**——`openapi` 的 `docPath` / `specVersion` / `servers` / `transform`、`requestId` 的 `header` / `trustInbound` / `generator`、`logging` 开关等一律**不下位**，全部固化；core **也不提供逃生口**，用户如确需变更，只能在框架层新增能力（§3.1 / §5.1）。
6. **错误只给稳定码，框架不承载文案（已裁定，删除 `messages`）**：**错误只给稳定码**（`status` 放错误码字符串），**文案归前端 / i18n**；框架**不再承载 `messages`**（`ServerConfig.messages` 已删除）。错误信封的 `message` 仅在错误自带 `message` 时透出，否则回落框架兜底文案。
7. **`config` 接收 `ConfigContext`（已裁定；泛型见 §10-35，§10-31 已撤销）**：`ServerDefinition.config` 签名为 `(ctx: ConfigContext<Stores, Env>) => Config`；`ConfigContext` 是配置尚未就绪时的可见视图（`env` / `log` / `stores`），**不含** `config` / `services` / `app`，使业务配置**可从数据库加载**。存储包里 `database` / `redis` 的连接串由**引导期 helper 在配置前从 env 读**（`DATABASE_URL` / `REDIS_URL`，固定约定），**不**取自 `config` 返回值，避免「配置需 database、database 需配置」的循环依赖（§3.1 / §3.2 / §6 / D9）。
8. **实现裁定（差异定稿）**：实现期发现 5 处「实现 vs 设计」差异，本轮统一定稿——① **空白 `x-request-id` 归一**：入站 header 经 `trim` 后为空视为缺失、重新 `randomUUID`，非空则 `trim` 后复用，且入口 `request.id`、日志字段 `requestId`、响应 header 回吐三者一致（§5.1）；② **插件就是 Fastify 插件**：框架不另立 `Plugin` 类型别名，标准插件是 `FastifyPluginAsync`（带 options），在内部经 `asGlobalPlugin` 跳封装；业务插件照常写 Fastify 插件（§4.2）；③ **`ctx.stores` 嵌套**：存储包一律挂在 `ctx.stores`，保留键冲突从根上消失（§6）；④ **`createRedis` 两个入口都构造惰性包装、均不建连**（§3.2 跳过集表 / 规则 A）；⑤ **`generateOpenApi` 不跑 `config`**，该路径 `ctx.config` 抛 `CONFIG_UNAVAILABLE`、任何单元不得在构造期读取（§3.2 / §6）。
9. **`configure` 已删除（已裁定）**：公共契约不再提供 `configure(app)` 逃生口（§3.2 签名、§3.3 L3、§7.2 槽位表均已移除）。替代路径：需要非预置挂载单元（如 `@fastify/websocket`）时，在 `assemble(ctx)` 里用 `ctx.app.register(...)` 自行注册。`assemble` 在 `services` 之后执行；插件的装饰器必须在**同一段 `assemble` 代码里**先 `register` 再使用它，没有跨阶段的第二处挂载点。
10. **配置直接以 `ctx.config` 暴露（已裁定，替代旧访问器口径）**：`clients` / `services` 与 `assemble` 的 `ctx` 拿到的是**同一个可替换槽位上的 `Awaited<Config>`**（稳定 Proxy 活视图，陷阱转发到槽位现读），不再有 `readConfig(key)` 访问器，也没有 `onConfigChange` / 失效订阅——刷新由框架按节拍重跑工厂完成，没有「变更事件」这一层（§10-13）。框架内部（core：cookie / 系统路由；plugins：auth）仍经内部访问器读同一个槽位，该访问器**不进公共契约**。`ConfigContext`（`config` 入参）**没有** `config`（此时配置尚未就绪）。
11. **权限操作自注册内置且不可关闭（已裁定；原带 `registerPermissions?: boolean` 的版本已删除）**：`authPlugin` 在 `ctx.onReady` **无条件**调用 `client.registerPermissionOperations`，提交本次启动可见的操作目录，体 `{ service, version, operations, roles }`（`service` / `version` 取 `app` 身份块）。权限目录提取内置为 `core/modules/permission-operations` 的 `extractPermissionOperations`，**输入是 `app.swagger()` 生成的 OpenAPI 文档**（机制在 common、权限点在各仓；文档作为唯一来源的理由见决策 26）。**硬化**：按 `operation` 去重（首次声明保留，重复项 `log.warn`）+ 按 `operation` 升序**稳定排序**（目录不随路由注册顺序抖动，方便 account 侧 diff 与缓存）。**失败不致命**（`log.error` 后继续启动）；`version` 为空 / 操作集为空也 `log.warn`。**为什么不开放关闭**：权限目录是 account 侧判权的前提，关掉它只会让本服务的接口在权限系统里变成「未知操作」。**`version` 必填**：身份块的 `version` 为必填字段，删除 `DEFAULT_VERSION`；权限注册与 openapi 均直接取该值。
12. **插件名字正式化 + 逐单元日志（已裁定；原「中间件有序数组」口径已撤销）**：① **类型层面没有专用名**——插件就是 Fastify 的 `FastifyPluginAsync`，框架不导出 `Plugin` 别名；注册位置是 `assemble`，**书写顺序即注册序**（Fastify 原生顺序）——没有 `middlewares` 槽位，也没有数组。标准插件在内部用 `asGlobalPlugin(name, plugin)` 包装（`fastify-plugin` 的 `name` 只用于错误定位与日志），这个包装函数**不导出**。**不暴露 `dependsOn`**（§4.1 / §4.2）。② **逐单元日志**：生命周期 **init / clean / dispose** 逐单元 `debug`（开始 / 完成），失败 `error`；字段名固定为全拼（D5）`{ service, unit, stage, phase }`，`unit` = 槽位对象的键，`stage` ∈ `stores` / `clients` / `services`，`phase` ∈ `init` / `clean` / `dispose`。插件自身不打生命周期日志——它们的注册由 `assemble` 决定，不在单元生命周期里。
13. **配置自动刷新（已裁定，最终口径）**：`config` **不是**一次加载后就冻结的快照——框架在装配期拿到首份后，按**内部固定节拍**（`DEFAULT_CONFIG_REFRESH_INTERVAL_MS = 60_000`）**自动重跑 `config` 工厂**。**刷新机制完全由框架持有**：`defineServer` 不提供 `configRefresh` / `intervalMs` 之类的旋钮，**也不提供 `refreshConfig(app)` 这样的手动触发 API**——应用只交 `ConfigFactory`，节拍由框架决定；唯一的显式重跑发生在 `TestServer.reset()` 末尾（测试世界里数据刚被复位，不重跑就读到旧配置）。规则如下：
    - **原子替换**：每次成功重跑都整体换掉 `ConfigAccess` 里的引用，任何时刻读到的都是「上一次成功的完整值」，不存在读到半份的窗口。
    - **Proxy 活视图**：`clients` / `services` 与 `assemble` 拿到的 `ctx.config` 是**稳定的 Proxy**（同一引用，所有陷阱转发到槽位现读），所以刷新**不需要**消费点做任何事，连「把 `config` 交给别的对象长期持有」也自动跟随。代理是**深层**的：每个子代理只记**路径**、每次读都从槽位重新解析，因此解构（`const { x } = ctx.config`）与长期持有子对象都自动跟随；只有非容器值（原始值 / `Date` / `Map` / 类实例）按值返回。
    - **失败 fail-open**：重跑失败保留上一份配置并 `log.error`；**首份失败仍然让启动失败**（此时没有「上一份」可留）。`reset()` 末尾的那次重跑失败**抛给调用方**（用例必须知道复位没成功）。
    - **单飞**：同一时刻只允许一次重跑在飞，节拍撞上 `reset()` 的显式重跑时复用同一次结果，不堆积数据源查询。
    - **归属**：定时器登记进框架内部的 `ctx.background`，关闭流程**第一步 `flushBackground`** 清除，并 `unref()` 以免吊住事件循环。
    - **不含**：无变更通知、无 Redis 失效订阅、无 `onConfigChange` / `unsubscribeConfig`、无公共 `readConfig` 访问器——「推送变更」被「按内部节拍重跑 + Proxy 现读」整体取代。
    - **与数据源管理服务的关系**：`config` 工厂读的库表 / 缓存由谁维护（事务写入、管理端接口、进程内缓存）是**业务自己的事**，框架不参与。account 的 `systemConfigService` / `SystemConfigReader` 就是这一层——它决定「库里的值是什么」，框架决定「进程什么时候看到它」。典型链路：管理端 `setupSystem()` 写库后，本实例（与所有其它实例）在下一拍看到新值；业务侧**没有**让它「立刻生效」的调用——需要立即生效的场景只有测试，而那是 `reset()` 的职责。
14. **删除 `messages`（已裁定）**：见 §10-6。`ServerConfig.messages` 与其下游（core `response` 的码 → 文案映射）一并删除；错误只给稳定**码**，文案归前端 / i18n，框架不再承载 `messages`。
15. **`createProviderAuthMiddleware` 删除（已裁定）**：该函数与 `ProviderAuthMiddlewareOptions` 从设计中**彻底移除**。理由：`AuthClient` 已是唯一的校验注入点（`services` 槽位的 `auth` 键，由预设交给内置插件，§5.2.1 / §5.2.2 / §10-38），无需另立一套骨架。
16. **删除装配期依赖守卫（已裁定）**：删除装配期守卫（连同其专用错误码）。理由：`dependsOn` 已从契约与类型中移除（§10-3），**对要求不存在的东西做运行期检查没有意义**；类型层（含 `ServicesShape<AppServices>` 闸门）已足够。
17. **引入 `stores` 统一引导，取代 `database`（已裁定）**：`ServerDefinition.stores: (ctx: StoresContext<Env>) => Stores` **必填**，在 `config` **之前**（连 core 装配之前）执行；`StoresContext` 只含引导期存在的 `env` / `log`（**没有 `disposer`** / `registerClassifyError`，§11-2）。存储包经 `ctx.stores` 交给后续每个阶段（不再写死 `database: Database`）。**三条硬约束**：① **返回类型由工厂推导**（`StoresFactory<Stores, Env>`，§3.2.1；要标注扩展 env 就标在工厂参数上，不要手写返回类型）；② **缺省存储 = 显式可选 → `T | undefined`**（不是「键不存在」）；③ **`false` = 编译期静态开关**（不能做运行时条件；`SlotView` 的 `Live` 与运行时 `splitUnits` 双向剔除，保证二者一致）。框架只提供引导期 helper `createRedis(env, log?)` / `createCache({ env, prefix, redis?, log? })`（从 env 读 `REDIS_URL`，保持惰性包装规则 A）；`createPrismaDatabaseModule` **已删除**（连同其专属 helper / 单测，见 §11-2）。**约定键**：`redis`（`createRedis` 返回值）→ 供 cache 与业务复用同一连接；数据层错误分类器由**每个存储各自**用 `defineStore(value, { classifyError })` 声明（一个存储一个，各管各的错误域；缺省落 `UNKNOWN_ERROR`），`buildStores` 按声明序合成（§4.4）。
18. **槽位恒定（已裁定；原「七槽位 + `routers` 必填」口径已撤销）**：`ServerDefinition` 的结构固定为「`app` 身份块 + `stores` / `config` / `services` 三个必填工厂 + 可选 `clients`」，`assemble` 是第二个必填入参。系统路由由框架自动注册（5 条，先于 `assemble`），业务代码全部写在 `assemble` 里——没有 `middlewares` / `routers` 槽位，也没有「省略 = 无业务路由」的隐式分支。`clients` 省略即空客户端包（不是 `() => ({})`）；`assemble` 没有业务代码就写 `() => {}`。代价是一行样板，收益是结构恒定、类型与运行时无分支。
19. **框架缺口修复：swagger 时序 / operation 取值 / verify 入参（已裁定；其中①已由决策 26 取代）**：① ~~core 装配期另挂 root `onRoute` 采集框架路由注册表~~ —— **该自建注册表已删除**，权限目录改为直接读 `app.swagger()` 生成的文档（理由与形态见决策 26）；`registerOpenApi` 仍需 `await app.after()`，但那只是为了 swagger 自己的 root `onRoute` 钩子在任何路由注册之前就位。② **`operation` 取值**：`routeOptions.schema.operationId ?? routeOptions.url`（与权限目录同源、稳定、与 url 解耦）。③ ~~account `serviceUrl` 门槛~~ **已被决策 23 取代**：框架不再有 `serviceUrl` 概念，缺实现直接 fail-closed。④ **删除重复的 `adapter`**：`PrismaDatabaseModuleParams` 只保留 `createClientArgs`（返回**构造参数数组**，Prisma 7 适配器经构造参数注入）。⑤ **`AuthVerifyInput` 补 `store` / `metadata`**：`store` = 路由参数（`request.params`），`AuthVerifyMetadata`（`requestId` / `method` / `url` / `ip` / `ips` / `userAgent` / `referrer`）定义在 auth-provider 契约里，由 `auth` 一并填入。
20. **文档出口收到 `/system/openapi`，并删除 `@scalar/fastify-api-reference`（已裁定）**：① `@fastify/swagger@9` **不提供路由**（没有 `exposeRoute`），只装饰 `app.swagger()`；所以「文档作为服务的一部分元信息」必须由框架自己注册路由——放在系统路由里，而不是顶层单独占一个 `/reference` 前缀。② **移除 Scalar UI**：消费方是各仓 console 的 `api-gen`（`openapi-ts`）与构建期拉取，**没有人在浏览器里看文档**；UI 插件带来的只有依赖面与额外的鉴权特例（各仓用 `routeAccessControlsPatch` / `routerOperationIdPatch` 为 `/reference` 打补丁，多家逐字重复）。删除后这些补丁全部失去存在理由。③ 路由声明 `config.accessControls: ['NoLoginRequired']`，因此 `defaultAuthSkip` 不再需要按路径前缀特判文档路由——**路由是唯一事实来源**。路由**不隐藏自己**：文档就是权限目录，任何「不进文档」的开关都会制造出「路由活着、权限系统里却没有」的隐式状态。④ **原样返回、不套信封**：文档是机器可读契约（`openapi-ts` 直接消费），包一层 `{ status, message, data }` 就不再是合法 OpenAPI 文档；实现上返回已序列化的 JSON 字符串（Fastify 对 `string` payload 不触发 `preSerialization`），`content-type` 显式设为 `application/json`。
21. **鉴权提供方依赖分两层：框架只收两个能力，不收端点、不收地址（已裁定）**：框架层只认**能力**——「校验凭证」与「上报权限目录」，集中到 `core/modules/auth-provider`（`AuthClient` 类型），**仅类型、仅 `auth` 插件消费**（`AuthGate` 在定义处引用同一份类型）；提供方的**端点路径、`serviceUrl`、业务面**（`/user/*` / `/organization/*` / `/invitation/*` …）**全部不进框架**。理由：① 业务面会持续演进，收进框架等于「每加一个接口就要改 framework 并重发版」；② 连 `POST /gateway/verify` 这类框架级端点的**路径**也不该进框架——路径是提供方侧路由，改路径是它的日常变更，写进 framework 就把「account 改路由」变成「framework 发版」，还让框架看起来知道某家提供的部署拓扑。各仓业务面用 `openapi-ts` 从 `GET /system/openapi` 生成强类型 SDK。**签名直接依赖 `@taicode/auth-sdk` 的 `signToken`，不复刻**（见 §5.2.2 / 决策 23）。
22. **公开接口不得输出内部配置（已裁定）**：`POST /system/info` 是公开接口（没有 `admin` 保护），**永远不返回管理员用户名 / 内部账号列表**——它是撞库与提权的直接输入，不是「运行时信息」。排查管理员配置走运维通道（日志 / 数据库），不走 HTTP。公开接口的新增字段一律按此审：**任何从这里出去的字段都等于公开**。
23. **鉴权提供方客户端由业务注入，框架只留契约（已裁定，推翻此前「框架内置客户端」的写法）**：客户端**构造**依赖只有业务侧才知道的信息——`serviceUrl`（配置 / 服务发现 / 私有网络）、服务凭证（`accessKey` / `secretKey`，来自密钥管理）、以及项目自己的 `fetch` / 拦截器 / 超时 / 重试策略（各仓 HTTP 栈不同）。框架猜不出来，也不该猜；强行内置等于要求业务换栈，并把错误码 / 信封 / 签名三份契约同时钉进框架。

    - `core/modules/auth-provider` = **只有类型，零实现、零地址**（`client.ts` 已删；`AccountIntegrationConfig` / `readAccountConfig` / `accountClientFromConfig` 全部移除；**两个端点路径常量也已删除**——路径属于提供方侧契约）。住在 `core` 是因为 `types.ts` 的 `AuthGate` 与 `plugins/auth` 都要引用它，而 `core` 不能反过来依赖 `plugins`。
    - **命名提供方中性**：接口是 `AuthClient`，不是 `AccountClient`。account 只是当前的主要实现；自建 IAM / OIDC 网关 / 进程内静态校验都可以实现同一个接口替换掉它。类型名一旦叫 `Account*`，换提供方就等于「改框架」。
    - 注入点：**`services` 槽位的 `auth` 键**（`AuthClient`：`verify` / `registerPermissionOperations`），由预设交给内置 `auth` 插件。业务**没有** `ctx.app.register(authPlugin, ...)` 这个动作；`AuthGate` 在 `defineServer` 的定义处校验该键的形状（可缺席，缺席即告警跳过）。
    - **缺少 `services.auth` → 告警并跳过 `auth` 插件**（公开接口不受影响，带凭证的请求不会被校验）；**提供了但不合形状 → 启动期抛错**（装了鉴权却无实现是配置错误，应早在启动前暴露，也不存在「静默放行」的窗口）。
    - **失败语义固定**（`mapError` 已删除）：实现方**自己抛** `UserError` / `SystemError` → 框架原样透出；其余一律 `SystemError('EXTERNAL_SERVICE_ERROR')`。标记对象（`__authFailure`）的做法一并废弃——错误分类是响应契约，不能靠标记约定来传。
24. **`auth` 配置面收敛为两个输入参数（已裁定，推翻决策 23 里的 `verify` / `mapError` 写法）**：`AuthPluginOptions` 只剩 `{ client: AuthClient; cookieNames?: readonly string[] }`，且是**插件内部选项**——业务不传任何一项，预设从 `services.auth` 取 `client`（§10-38）。删除的四项与理由：
    - **`verify`**：与 `client` 语义重复（两个都能换校验实现），且 `verify` 让「校验逻辑」可以完全绕开 `AuthClient` 契约。删除后只剩一条注入形状，account 自身也走 `client`（方法里直接调本地 `services`）。
    - **`cookieNames` 保留为参数**（不是身份块字段）：cookie 名属于「凭证从哪读」的运行时输入，请求期解析（显式参数 → `server.cookieNames` → `['token']`），既不进 `AppIdentity`，也不在注册期定型；预设不传它，所以日常走的是身份块 / 默认值。
    - **`skip`**：放行是安全决策。一旦可按服务改写，「这条路由要不要登录」就不再能从路由声明上读出来。约定只剩一条：**需要公开就声明 `config.accessControls: ['NoLoginRequired']`**。
    - **`mapError`**：错误分类是响应契约（401/403 还是 500），让调用方替换等于允许各仓自造状态码。
    - **`registerPermissions`**：权限目录是判权前提，不可关闭（见决策 11）。

    判断口径：**选项只收「输入」（提供方、凭证在哪），不收「行为」**——所有行为开关最终都会变成「同一个框架，五种语义」。
25. **同一口径推广到其余标准单元（已裁定）**：`cors` / `rateLimit` 按决策 24 的口径清掉最后一层多余的参数面。
    - **`cors` 删掉整个 `CorsMiddlewareOptions`，也删掉 config 的 `cors` 键**（二次收敛）：只要还留一个域名清单，就永远要解释「白名单之外的请求为什么浏览器不通、curl 通」；而真正的访问控制是 `auth`（token + 权限）。现在**一律放行任意源**（`origin: true` 逐请求回显来源，不用字面量 `*`——带凭证的响应不允许 `*`），`credentials` 固化为 `true`。插件零选项、零配置键、零告警，**由预设默认安装、业务不注册**，与决策 1（D1「零参数即完整可用」）重新对齐。
    - **`rateLimit` 恢复「全局默认」但只承认一种量纲**（二次收敛）：`defaultLimit` 当初被删是因为它是**第二条规则来源**且单位与路由级 `RateLimitRule` 不一致（`{ max, windowMs }` vs `{ limit, window /* 秒 */ }`）——**两套量纲**才是错误根源，而不是「有默认值」本身。现在默认规则就是 config 的 `rateLimit` 键，形状与路由级**完全相同**（`{ limit, window /* 秒 */, keys? }`），路由声明**整条替换**它（不合并字段：半合并会让最终规则读不出来）。`keyPrefix` 维持删除：`service` 来自身份块，改前缀等于绕开身份，属行为。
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
    - **现行**：`bootServer` / `BootInput` / `BootedServer` / `phase` 参数全部删除。`core/boot/steps.ts` 只提供**单步实现**（`createBootContext` / `createDocumentContext` / `buildStores` / `buildConfig` / `buildClients` / `buildServices` / `registerCoreStep` / `registerDocumentCoreStep` / `registerSystemRoutesStep` / `registerDocumentSystemRoutesStep` / `runAssemble` / `runDocumentAssemble` / `runReadyTasks` / `installShutdownHook`），零 `phase` / 零 `mode` / 零跳过集；`startServer` 与 `generateOpenApi` 在 `core/entries.ts` 里**各自写完整步序**（§7.1）。共用的是「一步怎么做」，不是「跑哪几步」。
    - **入口标记曾经存在，现已删除**：一度用 `attachServerEntry(app, 'start' | 'openapi')` 让 `auth` 的 `onReady` 知道自己在哪个入口。现行没有这个标记，也不需要：文档路径**照常跑 `assemble`**（路由声明就在里面），护栏改为**运行期**——`ctx.config` / `ctx.services` / `ctx.clients` 在文档路径上是「读即抛」的占位（`unavailableView`），注册期解引用直接 `CONFIG_UNAVAILABLE`，而把值捕获进 handler 的写法照常工作。副作用（如权限目录自注册）只在 `runReadyTasks` 里发生，文档路径不跑那一步。
    - **`generateOpenApi` 收紧四处**：① 用 `createDocumentFastify()`（`logger: false`），不装 logger / `requestId` / `trustProxy` —— 构建期一条请求都不会发；② **不构造四个槽位**——`assemble` 拿到的是 `unavailableView` 占位（读即抛），它们存在的意义是「让服务跑起来」，而构建期不跑服务；③ 不跑 `runReadyTasks`（启动期基线不需要、也不能在这里发生，`swagger()` 只要求 `ready()`）；④ 不注册关闭流程（没 `init`、没建连，无物可 flush），改为 `finally { await ctx.app.close() }` 仅释放 Fastify 自身句柄——构建脚本不再留悬空实例。
    - **文档的来源被收敛为两处**：只有 `assemble` 与系统路由能贡献接口。这不是约定而是**结构保证**——`stores` / `config` / `clients` / `services` 的 ctx **没有 `app`**，拿不到实例就无法注册路由。因此框架**不为其他槽位做任何发现或容错**（“其他地方提供的一概不生成”）。

28. **新增 `clients` 槽位（已裁定，修正决策 17 把外链客户端收进 `stores` 的口径）**：`ServerDefinition` 恒为「`app` 身份块 + `stores` / `config` / `clients?` / `services`」，`clients` 排在 **`config` 之后、`services` 之前**，可省略。
    - **问题**：决策 17 写的是「`database` / `clients` 字段的职责统一收进 `stores`」。但外链客户端的**地址与凭证来自业务配置**，而 `config` 在 `stores` **之后**执行——把客户端塞进 `stores` 等于让存储层去读一个还不存在的配置。该口径**结构上不可实现**。
    - **为什么不能退化成 `services` 的子步骤**：`ServiceContext` 故意不含 `services`（禁 service 互依，§4.3），所以多个 service / 插件需要**共享同一个客户端实例**时没有任何通道。客户端要么各 service 私建（重复连接池 / 重复鉴权 / 配置散落），要么必须有一个正式阶段。
    - **语义分界（写死）**：`stores` = **我们拥有的基础设施**（DB / Redis，连接串来自 env）；`clients` = **我们调用的外部服务**（地址 / 凭证来自业务配置）。`ClientsContext` 与 `ServiceContext` **同一依赖集**（`log` / `stores` / `config`），没有 `env`、没有 `services`、没有 `app`。
    - **关闭序插入一层**：`disposeServices` **之后**才 `disposeClients`——service 的 `dispose()` 可能还要发一次外部调用；`disposeClients` 之后才 `disposeStores`。关闭序因此收敛为**四阶段** `flushBackground → disposeServices → disposeClients → disposeStores`（§7.3）。
    - **代价（明确承认）**：框架一个字节都不读 `clients`，它靠「排序需要」立身而非「框架能力需要」；收益是共享实例有了正式归属、构造期副作用有了统一出口（单元的 `init()` / `dispose()`），并让「基础设施 / 外部依赖」在类型上不可混淆。
    - **`AuthClient` 不需要额外通道**：它是 **`services` 槽位的 `auth` 键**，不是新机制——`services` 排在 `config` 之后，正好满足「地址来自业务配置」；预设把它取出来交给内置 `auth` 插件。业务不写 `ctx.app.register(...)`，因此也不存在「注册期解引用 `ctx.clients.*` 导致 `generateOpenApi` 抛 `CONFIG_UNAVAILABLE`」这类坑（§5.2 约束块）。
29. **样本数据走 `testdata/` 目录约定，存储不再有 `cleanup()`（已裁定，推翻存储三生命周期）**：
    - **问题**：把「用例间重置」做成存储生命周期（`defineStore(value, { cleanup })`），会让每个存储都被迫认识测试；而真实的重置是**跨存储、跨顺序**的（先清子表再清父表、先清库再清缓存、下游 mock 也得复位），塞进逐存储的声明序循环里注定不完整。
    - **现行口径**：`UnitLifecycle` 是 `init()` / `clean()` / `dispose()`（§4.1）——`init()` 建连 / 预执 / 检查结构，`clean()` 清数据行 / 缓存 / 计数，`dispose()` 断连，三者互不替代（铺结构 / 迁移归 npm script，§7.5.4）。重置收敛成 `packages/server/testdata/*.ts`，每个脚本导出 `load(ctx)` / `cleanup(ctx)`，由 `core/test-support/testdata.ts` 的两个执行器按**执行序**（`dependsOn` 拓扑序 + 同层文件名升序）调度（§4.5）。
    - **为什么是目录约定而不是配置项**：`testdata/` 是**零配置**的——新增一份数据只需新建一个文件，不需要在任何地方注册；需要定序时在脚本里写 `dependsOn`；`_` 前缀就是「这不是脚本，是共享模块」。改成 `defineServer({ testData: [...] })` 会把「顺序」这件事交回给人写数组，而顺序本身就是安全属性。
    - **可选 `dependsOn`（同一决策内的补丁）**：脚本可以导出 `dependsOn: ['01-base']` 声明「我必须排在某脚本之后」。它**只替代数字前缀的排序职责**，不注入任何依赖实例（要共享东西用 `ctx.stores`）；`cleanup` 仍取逆序，不必反向声明；未知依赖 / 自依赖 / 环在装载期报错。不写 `dependsOn` 时行为与纯文件名序完全一致。
    - **环境闸门不降为跳过**：两个执行器都过 `assertCleanableEnvironment`（与测试库闸门同一份实现）；`startServer` 唯一例外是在非可清理环境下**不调用** `loadTestData`（不抛错），因为生产本就不该有这份数据。`createTestServer` 无条件调用，靠闸门报错。
    - **重置有两个原子操作，分工固定**：`reset()` = 环境闸门 → `cleanServerUnits()`（`stores` → `clients` → `services` 的 `clean()`）→ `runReadyTasks()` → `loadTestData()` → 重跑 `config` 工厂（内部单飞通道），**实例不变**；`reprovision()` = 环境闸门 → `cleanServerUnits()` → `app.close()` → 重新装配（重新 `loadTestData()`），**返回新实例**。两遍式 `resetTestData()` 与按阶段 `flushServices()` 均**撤销**：前者清不掉手工写入的行、也重放不了 `ready()` 副作用；后者被四阶段关闭里的逐单元 `dispose()` 完全替代。
    - **注入装配产物，不自己建客户端（已修订，推翻本决策初版口径）**：初版写的是「不注入存储，脚本自己建客户端（只依赖 env）」。实测两个硬伤：① 每个脚本都要复制一遍存储的构造参数，连接串 / 选项一改就全体走样；② **够不到进程内状态**——account 为了重置内存缓存，只能发明一个 `globalThis` 重置注册表，由存储在装配时往里塞回调，纯属自造的耦合。现行：框架把装配好的 `ctx`（`env` 快照 + `stores` 解包视图 + `config` 快照 + `clients` + `services` + `log`）作为**唯一入参**递给 `load(ctx)` / `cleanup(ctx)`（§4.5）——脚本写数据的地方就是被测服务读数据的地方，清缓存清的就是正在用的那份。**唯独不给 `app`**：`inject()` 等于用业务链路造数据，会让基线不再确定。
    - **依赖边界没有放宽**：脚本之间仍不互相注入实例（`dependsOn` 只排顺序），`ctx` 只有框架给的那一份；存储也不因测试而变形——单元生命周期固定为 `init()` / `clean()` / `dispose()`（§4.1），没有 `cleanup()` 这种只为测试而生的第二套。

    ---


30. **权限声明改为「角色 key 数组 + 服务级角色元数据槽位」（4.0.0-beta.14）**：
    - **问题**：`permission: { roles, grants }` 把角色元数据（含固定 UUID）写在**每条引用它的路由**上——同一角色 N 份副本，改名要改 N 处；UUID 是权限中心分配的身份，不该成为声明方的输入。
    - **现行口径**：`permissions: readonly string[]`（**必填**，角色 key 数组，如 `['account.basic']`）→ OpenAPI `x-permissions: string[]`；角色元数据 `{ key, name, description, global }` 改由 `defineServer({ permissions: { roles } })` 声明一次，随权限目录一起上报（§5.3）。
    - **兼容**：`x-permissions` 非数组（含旧对象形状）归一为 `[]`；旧类型 `PermissionDeclaration` / `PermissionRoleDeclaration` 已删除，不得再作为规格出现。
    - **生产者归属**：`routerSchema()` 与上述权限类型是 `installRouteSchemaGuard` 的对偶，**留在 `core`**；分页 / 信封等可选 zod 约定搬去 `schema` 出口（§3-8）。

31. **~~Server 类型改用项目级声明合并~~（已撤销，§10-35 恢复泛型）**：
    - **曾裁定的口径**：`ServerTypeRegistry` 空接口 + 模块扩展，应用在 `source/server-type.d.ts` 补全五个槽位，core 导出 `AppStores` / `AppConfig` / `AppClients` / `AppServices` / `AppEnvExtension` / `AppEnv` 作为唯一类型来源，所有入口无泛型。
    - **撤销理由**：① 声明合并只能补全、不能并列第二套——但**一份定义组合出多个 Server**（测试里换掉某个叶子）与框架自身的多 fixture 测试都需要多形状，注册表会把这两类正确用法判成错误；② 类型权威从「工厂返回值」挪到一份**看不见的全局声明**：读 `server.ts` 看不到槽位实际类型，改错地方只会在别处报错；③ `SlotGate` / `Awaited<>` / `typeof testServer` 这些从产物反推的类型无法从注册表得到泛型级联。
    - **现行**：`defineServer<Env, Stores, Config, Clients, Services>` 从工厂推导（§3.2.1），`Awaited<>` 归一槽位值，`SlotGate` 放在**入参**上保证产物可 spread 回 `defineServer`。`ServerTypeRegistry` 与五个 `App*` 别名的类型、`server-type.test.d.ts` 全部删除（§11-2）。

32. **测试友好是第一级支持要求：一个测试对象 + 两个原子操作（已裁定，推翻了「分层测试工具」方案）**：
    - **问题**：框架此前的测试出口只有 `createTestServer`（集成装配），而业务真正写的是大量单元 / 单路由用例。缺工具的结果不是「测试不写」，而是**每个仓自己补一套**：`expense` / `notice` / `release` / `observai` 各有一份 `source/test/app.ts`，各自注册 schema compiler、响应处理、假 auth——`expense` 那份甚至自己 `createResponseHandler()`，与 core 的信封是两份实现；account 各模块手写 `createServiceContext(...)` 并靠 `as unknown as` 补类型。这些 harness 抄的是同一批动作，却各自漂移；core 每改一次契约，四份副本不会同时跟上。
    - **曾裁定的错误补法**：按层提供 `createTestResources` / `createTestConfig` / `createTestClients` / `createTestService` 句柄与 `createTestMiddlewareContext` / `createTestRouterContext` 的 core-only app。它把「依赖」做成了可 partial 输入（缺键 Proxy 读即抛），等于承认「测试可以用半套存储和假服务」——那正是要消灭的虚假 mock；单路由层还恰好把真实中间件链、真实鉴权、真实服务全部拿掉，测出来的绿证明不了接线。**该方案已撤销**（§11-2 登记）。
    - **现行口径**（规格见 §7.5）：
      - **唯一构造器**：`createTestServer(server)`。service / store 单元、单路由 / 中间件、集成全都用它；跑与 `startServer` 逐行相同的装配，只去掉 listen 与信号处理器，不接受任何槽位覆盖（§7.4）。
      - **单测 = 跑完整槽位再取一个**：`testServer.services.xxx` / `testServer.stores.xxx` 就是生产装配产物；依赖真实 DB / 缓存 / 配置，改数据走生产写入口。
      - **单路由 / 插件 = 真实 app**：`testServer.app.inject()`，插件链、鉴权、信封、错误映射全部是生产的；身份走真实 `testServer.auth.issueSession()`（§10-33）。
      - **用例间复位**：`reset()`（闸门 + 四步，实例不变）是默认；`reprovision()`（四步，返回新实例）只用于换环境。
      - **外部叶子**：从生产工厂的参数缝注入（`defineServer` 组合定义），不新增 override 机制。
    - **四条不可退让的约束**：① **同流程**——测试与生产跑同一份装配，不存在「简化版」；② **同数据**——所有用例共用同一套 `testdata/` 与同一套 `clean()` / `load()`；③ **真实依赖**——不 partial、不缺键 Proxy、不 `vi.mock`、不伪造信封 / schema 守卫 / 错误映射；④ **同关闭序**——`app.close()` 走四阶段关闭，`reset()` 不重建连接（`clean()` 必须可复用）。
    - **明确不做**：不给 `createTestServer` 加槽位覆盖；不新增 `createTestApp` / `createTestDb` 或任何分层句柄；不在 `TestServer` 上提供 `setup()` / `init()` / `start()` 阶段驱动；不提供 `requestUser` / `requestToken` / `autoInit`；各仓不再自建 `source/test/app.ts`。
    - **收益**：业务仓删掉自建 `test/app.ts` 与 `as unknown as`；core 行为只有一份，测试与生产同源；「测试友好」落在唯一装配 + 两个复位原语上，而不是文档 recipe 或一组需要被同步维护的句柄上。

33. **测试认证上收到框架，会话签发走 auth-provider 契约（已裁定，T3-shared-test-auth）**：
    - **问题**：认证是每个接鉴权的服务的测试前置，而框架此前没有任何 auth 辅助。结果分两半：account 抄了 2 份本地 `signIn` 助手、5 份内联登录、10 文件 15 处手工 `signToken`、7 份「改基线用户名 + 绑超管 + 手工签 token」的 `beforeEach`（手抄签发实现，签发逻辑一变全部过期）；expense / release / observai 的测试 app 直接 `request.user = user` 伪造身份（30 处），生产却走 account 网关——测试与生产在「身份从哪来」上零交集。
    - **命名裁定**：框架 API 叫 **auth**，不叫 **sign-in**。`sign-in` 是端点 / 业务流程的名字，服务端只认识 auth 中间件与 auth 提供方；不同提供方的登录形态（用户名密码、授权码、直接签发）也各不相同。因此提供方能力是 `issueSession` / `revoke`，测试面是 `testServer.auth`。
    - **现行口径**：
      - `AuthClient` 契约**不变**（`verify` + `registerPermissionOperations`）；会话是同一模块的**可选伴生接口** `AuthSessionIssuer`：`issueSession(credentials) → { token, user? }`、可选 `revoke(token)`。三者合成 `AuthProvider = AuthClient & Partial<AuthSessionIssuer>`。入参 `AuthCredentials = { username; password; extra? }`，出参 `AuthSession = { token; user? }`。
      - **不声明登录路径、不注入路由**：`authPlugin` 把 client 记入按 `app` 索引的注册表；`testServer.auth.issueSession(credentials)` **进程内调用它**，`auth.revoke(session)` 调可选的 `revoke(token)`。二者不写 cookie、不解析 `Set-Cookie`、不认端点路径。
      - **换 auth 提供方 = 换 `services` 槽位里的 `auth` 键**：插件不在数组里，没有「按名字替换某一项」的东西。组合定义就是公开写法——`defineServer({ ...server, services: (ctx) => ({ ...server.services(ctx), auth: stub }) }, server.assemble)` 只换掉生产定义里的那个键；`assemble` 原样复用，预设的安装位置、顺序与其余槽位完全不变（§3.2.1 规则 6 / §7.5.6）。
      - `TestSession` 是纯值：`token` / `user` / `userId`（`user.id` 投影）/ `headers`（`{ authorization: 'Bearer <token>' }`）。
      - 错误语义与 `verify` 一致：提供方抛的错误**原样透出**（`INCORRECT_PASSWORD` / `USER_SUSPENDED` / 网关失败）；未注册提供方或未实现 `issueSession` → `TEST_AUTH_UNAVAILABLE`；返回空 / 非字符串 token → `TEST_AUTH_SESSION_FAILED`。
      - **不缓存会话**：`reset()` 会清掉 Secret 行，旧会话必然失效，所以每次 `auth.issueSession()` 都真签发。
    - **消费方仓（没有签发能力的远程提供方）**：`testAuth.createStubAuthClient()` 替换的是 **auth 提供方这个外部叶子**，经 `services` 槽位的 `auth` 键组合定义注入（业务不注册插件）；替身**同样实现 `issueSession` / `revoke`**，所以 `testServer.auth` 在五仓同形，不需要另一套会话构造。框架的 `auth` 插件、跳过判定、错误归类、`request.user` 赋值全部照常运行。这与 T1 §11 曾禁止的「在有真实登录链路的仓里替换整个 `AuthClient`」不是同一件事——那条禁止项现由 T3 取代并限定适用范围。
    - **明确不做**：框架实现签发逻辑（`Secret` / `signToken` / 密码校验）、给 `AuthClient` 加强制的会话方法、提供 `signIn()` / `signOut()` 这样的业务名词 API、声明登录路径或在 `auth.issueSession()` 里写 cookie、`issueSessionAs(user)`、按名字替换插件数组某一项（没有数组；换实现走 `services.auth` 组合定义）、会话缓存、领域用户夹具（`given.*` 归各仓 `testing/`）。见 §7.5.8 与 T3 §7。

34. **`resources` 概念改名为 `stores`（存储），槽位 / 类型 / 日志 / 文件名一并收口（已裁定）**：
    - **问题**：`resources` 一词在代码与文档里同时指三样东西——① 槽位与类型里的「我们拥有的有状态设施」；② 「外部提供方 / 进程级资源」这类泛称；③ 「LDAP 资源泄漏」这类通用的资源泄漏。同一个英文词还出现在 auth 载荷的 `resource`（受保护资源的路径参数，`AuthVerifyPayload.resource`）里，与槽位毫无关系。把它和 `clients`（我们**调用**的外部服务）并列时，读者必须先猜「resource 到底是不是有状态基础设施」。
    - **命名裁定**：槽位与全部对外名称统一为 **`stores` / 存储（包 / 单元）**——`stores: (ctx) => ({ database: defineStore(...) })`、`Unit` / `UnitLifecycle`、`StoresContext` / `StoresFactory`、`SlotView`、`ctx.stores` / `testServer.stores`、testdata 的 `ctx.stores`、日志 `stage: 'stores'`、文件 `core/unit.ts`。生命周期钩子**不是**概念名，按动作命名：`init` / `clean` / `dispose`（§4.1）。
    - **语义边界**：`stores` = 我们**拥有**的有状态设施（DB / Redis / cache / systemConfig reader 等），在 `config` 之前构造、只读 `ctx.env`；`clients` = 我们**调用**的外部服务（地址与凭证来自业务配置），在 `config` 之后构造。这一对是「我有的」与「我用别人的」，`stores` / `clients` 的英文对仗也与之一致。
    - **与限流模块的 `store` 不冲突**：`RateLimitStore` / `MemoryRateLimitStore` 是**限流器自己的计数持久化抽象**（一个键值桶），与 `stores` 槽位是不同层次的概念，键名保持原样；文档里两者靠上下文区分（「限流的 store」 vs 「`stores` 槽位」）。
    - **不保留兼容别名**：不导出 `defineResource` / `ResourceUnit` / `ResourcesView` / `ResourcesContext` / `AppResources` 之类的旧名，也不会「先留着过渡」。框架与消费方仓（account 是唯一真正的使用方）**同批改名**，旧名在 §11-2 登记为已删除概念。
    - **语义不变**：槽位次序（`stores` 在 `config` 之前）、单元解包、`false` 编译期静态开关、`T | undefined` 运行时缺省、错误分类器契约（单元的 `classifyError`，由 `buildStores` 合成）全部沿用既有裁定；关闭序按 §10-35 的**四阶段**（`disposeStores` 是最后一层）。本条只是命名收口。

35. **`defineServer` 收口为「四槽位 + `assemble`」：声明式槽位到此为止（已裁定，实现完成）**：
    - **问题**：此前的 `defineServer` 用六／七个工厂槽位（`app` / `permissions` / `stores` / `config` / `clients` / `middlewares` / `routers`）分别承载「数据」与「代码」。`middlewares` / `routers` 越往后越像在重新发明 Fastify：注册顺序要编码进数组位置、插件封装要额外约定、每个新挂载形态都要在框架里加一个槽位。而它们需要的 `ctx` 与框架需要交给业务的东西其实是同一批（`app` / `log` / `config` / `clients` / `services`）。
    - **裁定**：`defineServer(definition, assemble)` 两个入参——**数据**是 `app` 身份块 + `stores` / `config` / `clients?` / `services`，**代码**是 `(ctx: ServerContext) => void | Promise<void>`，里面写的就是**普通 Fastify**（`ctx.app.addHook` / `register` / `get` / `post`，顺序由业务自己写）。`middlewares` / `routers` 槽位**删除**；`middleware` 只是「插件」的一种用法，框架不再对它有额外认知（§3.2 / §3.3 / §4.2）。
    - **装配单元：一个品牌外壳 + 三个按槽位命名的构造器**：`defineStore` / `defineClient` / `defineService` 产出**完全相同的** `Unit` 形状（`UNIT_BRAND` 品牌 + `UnitLifecycle`：`init?` / `clean?` / `dispose?` / `classifyError?`），分开命名只为让调用点自己说明「这个生命周期属于哪一层」（`defineStore(prisma, …)` 一眼看出它属于 `stores`，通用名 `defineUnit` 会丢掉这份信息）。单元名 = 槽位对象的键（不设 `name` 字段）；裸对象生命周期只对 `services` 识别（`detectBare`），`stores` / `clients` 只认品牌外壳。`setup()` 删除——铺结构 / 迁移不属于 `init()`（§4.1 / §10-37）。
    - **`fastify-plugin` 进入框架内部**：Fastify 的封装边界让「先 `register` 一个插件、之后在根上写路由」的钩子静默失效。标准插件（`auth` / `cors` / `requestLimit`）统一用 `asGlobalPlugin(name, plugin)`（= `fp(plugin, { name })`）包装，**该函数不导出**——业务确需「覆盖全局」时用 `fastify-plugin`（Fastify 生态的通行写法：`fp(plugin, { name })`）即可，框架不另立一套包装协议。业务插件默认保持封装（§4.2）。
    - **限流状态归框架自持**：`createRateLimitService(options?)` 由**预设**创建（业务不建、不放进槽位），预设登记两件事——`registerFrameworkCleanup(app, () => service.clean())`（`TestServer.reset()` 归零计数）与 `onClose → service.dispose()`（释放 memory store 的 GC 定时器）；插件只做转发。计数因此不跨用例泄漏，也不需要伪造 `remoteAddress`（§5.2 / §7.5.6）。上一版「service 进 `services` 槽位、业务再 `register` 插件」的三行样板已删除——为一条路由级声明要求业务写三处代码，且 `reset()` 的清理还取决于业务是否记得挂上去。
    - **关闭序收敛为四阶段**：`flushBackground → disposeServices → disposeClients → disposeStores`（阶段内逆序、失败 `log.error` 后继续并汇总）。取消按槽位拆的 flush / dispose 步名（`flushServices` / `flushConfig` / `flushStores` …）——`dispose()` 是单元唯一的终态动作（§7.3）。
    - **`reset()` 收敛为闸门 + 四步**：`cleanServerUnits()`（`stores` → `clients` → `services`）→ 重放 `readyTasks` → `loadTestData()` → 重跑 `config` 工厂（内部单飞通道）。`runResetTasks()` / `setup()` 两步删除；`init()` **不重跑**（§7.5.3）。
    - **撤销 §10-31（声明合并类型）**：泛型回到 `defineServer<Env, Stores, Config, Clients, Services>`，`Awaited<>` 归一槽位值，`SlotGate` 在**入参**上保证产物可 spread 回 `defineServer`（「一份定义组合出多个 Server」是正确用法，注册表会把它判成错误）。`ServerTypeRegistry` / `App*` 类型别名删除。
    - **测试换 auth 提供方 = 组合定义**：插件不在数组里，没有「按名字替换某一项」的东西；把 `services` 槽位的 `auth` 键换掉，插件位置、顺序与其余槽位原样保留。`testServer.auth.issueSession` 的设计不变。
    - **文档路径的护栏从「不装插件」改为「读即抛」**：`assemble` 在 `generateOpenApi` 上照常执行（路由声明就在里面），`ctx.config` / `ctx.services` / `ctx.clients` 是 `unavailableView` 占位；任何在**注册期**解引用它们的代码都会 `CONFIG_UNAVAILABLE`，把值捕获进 handler 的写法不受影响（§7.1 / §7.2 约束块）。

36. **角色声明改名为顶层 `roles`；`core` 导出面按「业务会不会 import」再收一遍（已裁定，实现完成）**：
    - **`permissions` 字段消失**：`defineServer({ permissions: { roles } })` 的单键包装（`PermissionsConfig`）删除，改为顶层 `roles: readonly PermissionRoleDefinition[]`。理由：① 只有一个键的包装层不承载任何抽象；② `permissions` 这个名字已被路由上的 `routerSchema({ permissions })` 占用，而两者语义相反——路由是**引用**（这条操作要哪些 role key），定义是**声明**（本服务有哪些角色）。同名让人以为定义与引用是同一件事，也诱导「路由里的 key 必须在定义文件里声明」的写法。`PermissionRoleDefinition` 类型名不变（它描述的是角色元数据）；`CoreRegistrationOptions.roles` / `attachServerPermissions(app, roles)` 同步改参数名（§5.3）。
    - **导出面收口**：`core/index.ts` 退出导出的类型为 `SlotView` / `Unit` / `UnitLifecycle` / `ServerDefinition` / `RateLimitService` / `AuthVerifyMetadata`——它们只出现在推导结果与工厂签名里，业务从不需要给它们起名字（要标注 Fastify 插件就写 `fastify` 的 `FastifyPluginAsync`）。保留 `StoresContext` / `ConfigContext` / `ClientsContext` / `ServiceContext` / `ServerContext`（独立文件里的工厂与 `assemble` 标注参数时的唯一名字）与 `AuthClient`（提供方实现者要 `implements` 它）。`Server` 本来就不导出——业务只需要 `typeof server`，测试对象用 `typeof testServer`（§3-7 / §3.2.1 / §7.5）。

37. **插件回到 Fastify 原生形态；单元构造器按槽位一对一；`refreshConfig` 删除（已裁定，实现完成）**：
    - **插件就是标准 Fastify 插件 + options**：`createAuthMiddleware(ctx, opts)` / `createCorsMiddleware(ctx)` / `createRateLimitMiddleware(service)` 这组工厂**删除**。现行是三个普通插件值（内部选项类型 `AuthPluginOptions`、`RateLimitPluginOptions`），统一由 `plugins/preset.ts` 的 `installStandardPlugins` 安装——**业务侧没有任何注册行**（§10-38）：

      ```ts
      // 框架内部：core/boot/steps.ts → runAssemble
      await installStandardPlugins(ctx.instance, serverContext) // cors → auth → requestLimit
      await ctx.server.assemble(serverContext)                  // 业务代码从这里开始
      ```

      理由：① 工厂形式让「插件」变成框架特有的第二种注册协议——业务要么记住两套写法，要么在每个仓里包一层；标准 Fastify 插件则与生态里任何插件同构，顺序、封装、options 都由 Fastify 自己解释。② 工厂的第一个参数 `ctx` 是**闭包里的东西被搬进签名**：`assemble` 已经持有 `ctx`，再传一遍只是复制调用点。插件从根实例上读回 `ServerContext`（`readServerContext`，内部 Symbol 挂载，`attachServerContext` 在 `runAssemble` 调业务 `assemble` 之前完成），因此调用点只写 options。③ options 只收**输入**（client / service / cookieNames），与决策 24 / 25 同一口径；这些输入现在由预设填，业务不接触。
    - **`asGlobalPlugin` 不导出**：它只是三个标准插件共享的内部包装（`fp(plugin, { name })`）。导出它等于承诺一套「本包特有的插件包装协议」；业务真需要「覆盖全局」时用 `fastify-plugin` 本身——那是 Fastify 生态的通行写法，不需要本包再包一层。
    - **`defineUnit` → `defineStore` / `defineClient` / `defineService`**：三个函数产出**同一个**品牌外壳（`UNIT_BRAND` + `UnitLifecycle`），只是命名与槽位一对一。理由与 §4.1 相同：通用名 `defineUnit` 丢掉「这个生命周期属于哪一层」的信息，而那是读代码第一眼要的；三个名字还让「每个槽位的单元定义方式」在 import 列表上就自解释。
    - **`refreshConfig(app)` 删除**：配置重跑只有两个触发点——框架内部节拍，以及 `TestServer.reset()` 末尾（数据刚被复位，必须重跑）。框架内部通过 `getConfigRefresh(app)` 取单飞通道（`ConfigRefreshChannel`，WeakMap 侧表，不进公共契约）。**业务侧没有任何手动刷新入口**：管理端写完配置后由节拍收敛；测试里 `reset()` 已经做了。保留 `refreshConfig` 等于把「重跑配置」变成业务可编排的动作，而它本来就是框架的节拍。
    - **`TestServerOf` 不导出**：类型别名保留为内部实现（`createTestServer` 的返回签名），测试里一律写 `typeof testServer` / `Awaited<ReturnType<typeof createTestServer<typeof server>>>`（§7.5）。
    - **导出面的净变化**（§3 逐项核对）：`+ defineClient / defineService / defineStore`、`− refreshConfig`、`− asGlobalPlugin`、`− TestServerOf`、`− Plugin`（类型别名删除，用 `fastify` 的 `FastifyPluginAsync`）。**三个标准插件（`authPlugin` / `corsPlugin` / `rateLimitPlugin`）不进导出面**（§10-38）——它们由预设安装，业务拿到句柄只会手工再注册一遍。

38. **内置插件改为框架默认安装；唯一供给是 `services.auth`（已裁定，实现完成，收敛决策 15 / 24 / 25 / 33 / 35 / 37 的注册口径）**：
    - **问题**：此前把三个插件做成「标准插件值」，意味着每个业务仓都要写注册行（`cors` 一行、`auth` 带 client、限流还要先造 service 再注册），且顺序正确与否只能靠人记；这与决策 1（D1「零参数即完整可用」）直接冲突——`cors` 零选项不等于零装配。更麻烦的是限流：计数状态放在业务的 `services` 槽位里，`reset()` 能否归零取决于业务是否记得挂 `clean()`；漏挂时测试串扰，且报错点在另一个用例里。三行样板 × 五个仓 = 一条永远不同步的约定。
    - **裁定**：`cors` / `auth` / `requestLimit` **由框架预设默认安装**，业务代码里不存在 `ctx.app.register(...)`（插件句柄也不从包出口给出，见下）。预设是 `source/plugins/preset.ts` 的 `installStandardPlugins(app, preset)`，`runAssemble` 在调业务 `assemble` **之前**执行它，顺序固定 `cors → auth → requestLimit`。装插件发生在 Fastify `ready` 之前、业务路由注册之前，因此根上下文上的钩子天然覆盖业务路由（§4.2 的封装问题由插件内部的 `fp(plugin, { name })` 解决，该包装不导出）。
    - **三种能力的供给方式不同，因为它们的输入不同**：
      - `cors`：零输入、零配置，一律放行任意源——预设直接装。
      - `requestLimit`：规则来自 config 的 `rateLimit` 键（全局默认，请求期现读）与路由的 `config.rateLimit`（整条覆盖），状态是**框架自有**——预设 `createRateLimitService()` 建服务、交给插件，并登记两件事：`registerFrameworkCleanup(app, () => service.clean())`（`reset()` 归零计数）与 `onClose → service.dispose()`（释放 memory store 的 GC 定时器）。`RateLimitService` 因此收口为 `{ check; clean; dispose }`，`RateLimitStore` 增加可选 `destroy?()`（`clear()` 只清数据、保留定时器）。业务既不建服务、也不进槽位、也不写注册行。
      - `auth`：插件内置，但「怎么验」只有业务知道（提供方地址、凭证、HTTP 栈）——所以业务在 **`services` 槽位的 `auth` 键**产出一个 `AuthClient`，预设取出来作为插件 options 的 `client`。`services` 排在 `config` 之后，地址来自业务配置这一前提仍成立，且**没有注册期解引用**（预设拿到的是已初始化的单元值）。这与决策 28 的「`clients` 是自然构造位置」不同：`services.auth` 是契约位置，业务不需要再选槽位。
    - **类型与失败语义**：
      - `AuthGate<Services>` 在 `defineServer` 的定义处校验 `services.auth`：缺席 / `undefined` 放行（可选鉴权），是 `AuthClient` 放行，其余形状给出编译期错误（`services.auth` 必须实现 `verify` + `registerPermissionOperations`）。
      - 运行期：`services.auth` 缺席 → `log.warn` 并**跳过 `auth` 插件**（公开接口照常工作，带凭证的请求不被校验）；提供了但形状不对（`verify` 不是函数等）→ **启动期抛 `SystemError('INTERNAL_SERVER_ERROR')`**，不静默降级。
      - **没有 `auth: false` 这类按项开关**：不装鉴权的唯一表达是「不提供 `services.auth`」，它在槽位类型上可见、在日志里可见；布尔开关会让「这个服务到底有没有鉴权」从 `services` 上读不出来（沿用 §5.2 口径）。
    - **导出面与目录**：插件实现住 `source/plugins/`（`auth/` / `cors/` / `request-limit/` + 内部 `global.ts` + 对外唯一入口 `preset.ts`），**不从包根转出、没有 `./plugins` subpath、没有 `plugins/index.ts`**（§3 / §7.1）。依赖方向单向：`core/boot/steps.ts → plugins/preset.ts`，`core` 只认识「调用一次预设」这个动作；`auth-provider` 的契约类型住 `core/modules/auth-provider`（被 `AuthGate` 与 `plugins/auth` 共同引用）。
    - **文档路径不装预设**：`runDocumentAssemble` 以 `{ standardPlugins: false }` 调用 `runAssemble`——构建期没有真实 `config` / `services`（`unavailableView` 读即抛），装上的插件只会把「读即抛」提前成启动失败，而文档生成不需要任何请求期行为。`assemble` 本身照常执行，路由声明照常进文档（§7.1 / 决策 27）。
    - **测试后果**：`TestServer.reset()` 在 `cleanServerUnits()` 之后执行 `runFrameworkCleanups(ctx.app)`（第 1b 步，§7.5.3）——限流计数不在任何槽位里，单元清理扫不到它；这条通道与配置刷新同形（WeakMap 侧表，不 decorate 到 `app` 上）。`auth` 缺席的告警在生产与测试里同样成立，因此测试不提供 `services.auth` 就等价于「这个服务没接鉴权」，不需要模拟。
    - **明确不做**：业务侧注册内置插件（含「只注册一次」的幂等封装）、插件句柄 / 插件 subpath、`auth: false` 之类的逐项开关、把限流服务放进业务槽位、让插件自己建状态（`reset()` 就再也清不干净）、在文档路径安装请求期插件。


## 11. 文档维护约定

> 面向 `design.md` 本身与旁证目录（`proposals/*` / `research/*`）的维护规则，防止「已否决方案」以活规格形式残留、误导落地。

1. **提案被否决 → 正文删规格，不留横幅糊弄**。被否决的 `proposals/*` / `research/*`：正文**不得保留任何可照着实现的规格**（类型定义、字段表、代码块、步骤清单、报错文案）。只保留三类内容：① 否决理由；② 仍然有效的现状事实对比；③ 不依赖被删概念的结论。历史由 git 保存，文档不是历史存档。
2. **已删除概念不得以活规格出现**。凡属已裁定删除者（**旧的 `clients` 配置字段**（外链客户端统一收进 `stores` 的写法，§10-17）—— 注意与现行的 **`clients` 工厂槽位**（§3.2 / §10-28）是两回事：前者指「配置里摆一个 clients 字段」，后者指「一个可注入、可共享、在 `config` 之后构造的工厂槽位」 / `database` / **装配期模块依赖 `dependsOn`**（连同 `validateLifecycleDependencies`，与 `testdata/` 脚本的 `dependsOn` 同名但无关，后者是现行概念，§4.5 / §10-29） / `ServerModule` / `ModuleAssembly` / `CoreOptions` / `ResponseUnit` / `DEFAULT_VERSION` / `messages` / `mapStatus` / `configure(app)` / `defaultMiddlewares` / `readConfig` 公共访问器 / **config 的 `cors` 键（CORS 零配置，一律放行任意源，§10-25）与限流的 Redis store（`RedisRateLimitStore` / `redis-store.ts`；存储固定进程内 memory）** / **旧的无节拍、不可刷新的「`config` 一次加载」口径与其配套的 Redis 失效订阅**（现行口径是框架内部节拍自动重跑，没有任何手动刷新 API，§10-13 / §10-37） / **`configRefresh` / `ConfigRefreshOptions` 这个应用侧旋钮（节拍收归框架内部，§10-13）** / `validateLifecycleDependencies` / 装配期依赖守卫及其错误码 / **存储生命周期 `cleanup()` 与 `cleanupResourceUnits`（改为 `testdata/` 目录约定，§4.5 / §10-29）** / `createProviderAuthMiddleware` / `createAuthMiddleware` / `AuthMiddlewareOptions` / `createCorsMiddleware` / `createRateLimitMiddleware` / `AccountClient` / `createPrismaDatabaseModule` / `auth` 的 `verify` / `skip` / `mapError` / `registerPermissions` / `AuthSkip` / `__authFailure` 标记（§10-24） / **自建路由注册表（`installRegisteredOperations` / `readRegisteredOperations` / `toPermissionOperations` / `REGISTERED_OPERATIONS`，§10-26）** / `routerSchema` 的默认 `tags` 兜底 / **`@taicode/common-server/app` 子路径与 `source/app/` 目录（包根是唯一入口面，§3 / §7.1）** / **`core/modules/schema/builders.ts` 这个文件位置（拆分后 `routerSchema` 留在 `core/modules/schema/router-schema.ts`，可选的 zod 约定搬到顶层 `schema/`，§3-8）** / 中间件的两种旧形态（「对象键序」与有序数组 `MiddlewareUnit` / `MiddlewareEntry` / `MiddlewaresFactory` / `MiddlewareContext` / `RouterContext`）——插件统一为 Fastify 的 `FastifyPluginAsync`，在 `assemble` 里按书写顺序注册（§4.2 / §10-35 / §10-37）/ `app/errors.ts` 里的错误类（改为复用 `@taicode/common-base`，D7） / `schema.hide` 及其豁免（文档即权限目录，无「不进文档」开关） / **`bootServer` / `BootInput` / `BootedServer` 及 `phase` 参数（两个入口各写步序，§10-27）** / `boot/phase.ts`（先入 `boot/entry.ts`，随后随入口标记一並删除）/ **`boot/entry.ts` 与 `attachServerEntry` / `readServerEntry` / `ENTRY_START` / `ENTRY_OPENAPI`（文档路径照常跑 `assemble`，护栏是「读即抛」占位，不需要入口标记，§10-27）/ `OPTIONS *` 的方法豁免之外的任何守卫口子 / **`ServerTypeRegistry` 声明合并与 `AppStores` / `AppConfig` / `AppClients` / `AppServices` / `AppEnvExtension` / `AppEnv` 类型别名（曾取代泛型，现已撤销：泛型从工厂推导，§3.2.1 / §10-31 / §10-35）** / **无泛型的测试构造器口径（`createTestServer` / `TestServer` 走注册表）——现行 `createTestServer<Stores, Config, Clients, Services, Env>` 与 `typeof testServer`，§7.5 / §10-35** / **ctx-only 的单元构造器（`createTestResourcesContext` / `createTestConfigContext` / `createTestClientsContext` / `createTestServiceContext` 及 `Test*ContextOptions`）** / **分层测试工具（`createTestResources` / `createTestConfig` / `createTestClients` / `createTestService(factory, options)` 句柄、`createTestMiddlewareContext` / `createTestRouterContext` core-only app、`TestResourcesContext` / `Test*Options` / `TestDependencyError` / `autoInit` / `requestUser` / `requestToken`）——曾裁定、现已撤销；所有用例统一由 `createTestServer` + `reset()` / `reprovision()` 承担，§7.5 / §10-32** / **仓内自建 lite harness（`source/test/app.ts` 手拼 Fastify + core 替身）与手写 `createServiceContext(...)` + `as unknown as`——能力收编为 `createTestServer`，§7.5 / §10-32** / **全量装配式的 `createTestApp` / `createTestDb`（从未存在，也不得新增；集成只有 `createTestServer`，§7.4 / §10-32）** / **`defineTestAuth` / `testdata/auth.ts` 登录适配层，以及 `defineServer({ testAuth })` / `defineServer({ authRoutes })`（连同 `AuthRoutesConfig`）这两个已作废的字段名——现行是提供方的可选 `AuthSessionIssuer.issueSession`，测试认证不经过路由，§10-33 / T3）** / **`TestServer.signIn` / `signOut`、`AuthSignInPayload` / `AuthSignInResult`、`TEST_SIGN_IN_FAILED` 这批以业务流程命名的一日稿（服务端只有 auth；现行是 `testServer.auth.issueSession` / `auth.revoke`、`AuthCredentials` / `AuthSession`、`TEST_AUTH_SESSION_FAILED`，§10-33 / T3 §0.1）** / **测试代码里用 `resolveCookieNames` 重算会话 cookie（`auth.issueSession()` 不产出 cookie；需要 cookie 的用例直接注入登录端点读 `Set-Cookie`，§10-33）** / **`resources` 这套旧命名（`resources` 槽位与 `ServerConfig.resources`、`defineResource` / `DefineResource`、`ResourceUnit` / `ResourceLifecycle`、`ResourcesContext` / `ResourcesFactory` / `ResourcesView` / `ResourcesContextParams`、`UnwrapResource`、`buildResources` / `setupResources` / `disposeResources` / `flushResources` / `liveResources`、`resourceUnits` / `ResourceSetupUnit` / `cleanResourceUnits` / `disposeResourceUnits` / `splitResourceUnits`、`classifyResourceError`、`AppResources` / `AccountResources`、`TestServer.resources` / `TestDataContext.resources`、日志 `stage: 'resources'` 与关闭步名 `disposeResources` / `flushResources`、文件 `core/resource.ts`）——统一改为 `stores` / 存储，§10-34；注意 `stores` 与限流模块的 `RateLimitStore` 不是同一概念** / **`ServerConfig`（定义类型统一为 `ServerDefinition`）/ `DefineStore` / `StoreUnit` / `StoreLifecycle` / 单元生命周期的 `setup()`（改为 `defineStore` / `defineClient` / `defineService` + `Unit` / `UnitLifecycle` / `init()`，§4.1 / §10-35 / §10-37）** / **槽位无关的通用构造器 `defineUnit` / `DefineUnit`（改为按槽位命名的一对一构造器，§4.1 / §10-37）** / **`Plugin` 类型别名、导出的 `asGlobalPlugin`、导出的 `TestServerOf`（插件就是 `FastifyPluginAsync`，全局化包装与测试对象类型都留在框架内部，§4.2 / §7.5 / §10-37）** / **业务侧注册内置插件（`ctx.app.register(authPlugin / corsPlugin / rateLimitPlugin)`）、插件的包根导出与 `./plugins` subpath、`plugins/index.ts`（内置插件由框架预设默认安装，`auth` 的能力来自 `services.auth`，§5.2 / §10-38）** / **`refreshConfig(app)` 这个手动刷新入口（重跑只发生在框架节拍与 `reset()` 末尾，§10-13 / §10-37）** / **`permissions` 槽位与 `PermissionsConfig`（角色声明改为顶层 `roles: readonly PermissionRoleDefinition[]`；`permissions` 此后只作为路由侧的 role key 引用，§5.3 / §10-36）** / **`core` 出口的 `SlotView` / `Unit` / `UnitLifecycle` / `ServerDefinition` / `RateLimitService` / `AuthVerifyMetadata`（只作推导形状，业务不再能 import，§3-7 / §10-36）** / **`StoresView` / `ClientsView` / `liveStores()`（统一为 `SlotView` 的 `Live`，§4.4）** / **`ctx.disposer` / `disposer` / `registerClassifyError`（常驻资源必须作为单元返回，分类器写在单元的 `classifyError`，§4.1）** / **`ctx.onReset` / `runResetTasks` / `setupStores` / `registerMiddlewares` / `registerRouters`（现行 `runAssemble` + `runReadyTasks`，§7.1 / §7.5.3 / §10-35）** / **按阶段拆的关闭步名 `flushServices` / `flushClients` / `flushConfig` / `flushStores`（四阶段关闭，§7.3）** / **`DOCUMENT_UNITS`（文档路径的占位改为 `unavailableView`，§7.1）** 等），只能以「已删除 / 已否决 / 不得声明」的**陈述**出现，**不得**出现在代码块、类型签名或表格的规格列中。
3. **结论变更要改口径，不要双份并存**。若某结论被推翻，**直接改结论本身**并注明现行做法（例如 `createProviderAuthMiddleware` → `authPlugin` + `{ client }`，§10-15 / §10-24 / §5.2.1），不得让同一文件里旧结论与新注记并存、自相矛盾。
4. **`design.md` 的修改在 `main` 上 commit + push**（common 不再维护独立设计分支，见 §10-18）。
