# 服务框架设计：定义 / 启动 / 出文档，三件事分开

> 本文是**当前有效设计**，对应 `packages/server/source/core/` 的**单元模型**（`4.0.0-beta` 系列）。本文是唯一现行规格；已采用的方案直接写成本文，历史方案与未采用的候选由 git 保存，不在此处以活规格形式保留。
>
> **落地标记**（全文有效）：
> **✅ 已实现** —— 代码里就是这个行为，可以用测试验证；
> **🚧 目标** —— 已定案、尚未实现（旧实现见历史提交）；
>
> **语义基准**：`defineServer` 产出一份**纯定义**（`manifest` 承载身份与角色目录，`modules` 承载 `auth / stores / configs / clients / services` 与 `plugins / routes`）；`startServer` / `generateOpenApi` / `createTestServer` 三个入口消费同一份定义。单元的依赖用 `uses` 显式声明，**声明序即依赖序**。组合根逐项 import 各职责文件导出的声明后直接组装，不内联业务、不转交整份 `manifest` / `modules` 聚合对象。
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
| **D1** | 声明一个服务，不组装一个服务器 | 入口只有一份定义；框架没做完的部分由框架补齐，不存在「你写 `false` 跳过某一步」的状态 |
| **D2** | 四层单元 + 一套生命周期 | `store` / `config` / `client` / `service` 单元都是 `define*({ name, uses?, create, init?, dispose? })`；store 额外有 `seeds`（预置数据）与 `clean`（整体清理），`config` / `client` / `service` 没有 `clean`；auth 用 `defineAuth({ uses?, provider })` 登记到 `modules.auth`，由内核内部编译成隐藏 service，不要求业务调用 `defineService`；`create` 只构造，`init` 做「构造之后必须做一次」的事（建连、预热、启动 consumer） |
| **D3** | 依赖用 `uses` 声明，声明序即依赖序 | 不用 `dependsOn`、不做拓扑排序。`uses` 是**单元引用数组**，同层只能引用**前面**声明的单元；可见性在编译期与运行期**双重**约束（§4.2） |
| **D4** | env 管「怎么连」，config 单元管「怎么跑」 | 连接信息（Postgres / Redis / 端口）只走 env，由 store 单元的 `ctx.env` 读取；业务运行配置是独立的 config 单元，从配置源（`SystemConfig` 表等）加载并可刷新 |
| **D5** | 命名不用缩写 | 标识符全拼（`requestId` / `database` / `configuration` / `stores`）；HTTP header 用 kebab-case 全拼（`x-request-id`）。仅第三方既定名（`pino` / `jsonc`）例外 |
| **D6** | 公共契约不接触框架内部 | 公共 ctx 只提供 `AppInstance`、`LoggerLike` 与**单元视图**；插件的注册函数签名是 `(app, ctx) => …`，不暴露框架内部钩子名 |
| **D7** | 错误契约强制，翻译责任在单元 | 错误类型**复用 `@taicode/common-base` 的 `UserError` / `SystemError`**（业务从 base 导入），框架只做状态码映射与信封。**框架不做集中错误分类**：每个单元负责把自己的依赖错误（Prisma、Redis、下游 HTTP）翻译成框架错误 |
| **D8** | core 锁定，其余可替换 | core（schema / response / cookie / cors / openapi / requestId / logging）既不能替换也不能修改；auth 的调用语义锁定、实现由 `modules.auth` 提供；rateLimit 的语义锁定、实现由 `override: rateLimit` 接管（§5.2）；store / config / client / service / plugin / route 全部由服务仓声明 |
| **D9** | 一份定义，三个入口 | `startServer`（跑起来）、`generateOpenApi`（只出 spec）、`createTestServer`（测试装配）消费同一个 `Server`；三者步序各自写在自己的入口里，共享的是**单步实现** |

一句话：**旧设计让每个服务「组装一个服务器」；本设计让每个服务「声明一个服务」。**

### 2.1 core 与「服务仓声明的东西」

`create-server` 里只有一条硬分界，判断依据是**谁拥有、能否替换**：

| | 内容 | 谁拥有 | 能否替换 | 何时构造 |
|---|---|---|---|---|
| **core**（框架机械） | `schema`（+ 路由契约守卫）/ `response` / `cookie` / `cors` / `openapi` / `requestId` / `logging` | **框架** | ❌ 既不能替换也不能修改 | `createFastify` 之后、`buildStores` 之后立即装配 |
| **服务仓声明的单元** | `stores`（数据库 / Redis / 缓存句柄）、`configs`（运行期配置）、`clients`（外部服务客户端）、`services`（业务逻辑） | **服务仓** | ✅ 可整体替换、可增删 | 按 §7.1 的层序 |
| **内置配置与能力** | `modules.auth`（凭证校验 + 权限目录上报）、`rateLimit`（限流计数） | **框架定语义，服务仓给实现** | ✅ auth 写 `defineAuth({ uses?, provider })`；rateLimit 用 `override: rateLimit` 接管 | auth 由内核编译为隐藏 service；rateLimit 是 store 能力（§5.2） |
| **服务仓声明的挂载面** | `plugins`（功能中间件）、`routes`（业务路由） | **服务仓** | ✅ | services 之后、路由注册前后 |

**唯一分界**：core 锁定；auth / rateLimit 的语义由框架锁定，实现分别由 `modules.auth` 提供、由 `override: rateLimit` 接管；除此以外的一切都由服务仓自己声明、自己构造，框架只提供工厂与接线位（`modules` 各槽位）。

**实现必须来自服务仓的只有 auth 与限流**：`auth` 写成 `modules.auth` 普通配置对象，`rateLimit` 仍通过 `override: rateLimit` 接管 store。auth 配置由内核编译成隐藏 service，rateLimit 保留为唯一导出能力单元；二者调用点与语义固定，不写实现就使用 fail-closed / memory 默认实现（§5.2）。`cors` 零输入、只读 config 的 `cors` 键，收在 core。

**`database` / `redis` / `cache` 不在 core 里**：框架不持有它们，也不提供 Prisma 工厂；各仓在 store 单元里自行构造（§4.3）。**外部服务客户端也不在 core 里**：由各仓在 client 单元里构造（它们需要配置单元才能拿到地址 / 凭证，§4.5）。

**「框架提供的工厂」不等于 core**：core 的判据是「框架替你**强制**、你**不能**替换」，不是「框架写了这段代码」。查询 / 列表 / 信封这些 zod 工厂虽然由框架提供（`source/http/schema/`），却**不在 core**——业务完全可以不用它们，不会有任何机制失效。

---

## 3. 对外 API

### 3.1 导出面 ✅

包根 `packages/server/source/index.ts` 导出 **core + schema**：`export * from './core/index.js'` 与 `export * from './http/schema/index.js'`（沿用「只产出新的 `define*` 设计，不兼容旧导出」的约定）。`core/index.ts` **逐项列举**，不写 `export *`。`redis` / `redis-queue` 带 redis 依赖，走子路径 `@taicode/common-server/redis` / `@taicode/common-server/redis-queue`，**不进根出口**：

| 子路径 | 导出 |
|---|---|
| `@taicode/common-server/schema` | `createResponseSchema` + 查询 / 列表 / 分页 zod 工厂（纯函数，无副作用） |
| `@taicode/common-server/redis` | `redisStore` / `RedisCache` / `createRedisClient` 及相关类型 |
| `@taicode/common-server/redis-queue` | `defineRedisQueueProvider` / `defineRedisQueueConsumer` / `defineRedisQueueBatchConsumer`、三个队列类、`RedisQueueRegistry` 等类型 |
| `@taicode/common-server/redis-queue/testing` | `dispatchQueueTask` / `waitQueueCompletion` / `clearQueue` / `getQueueTasks`；仅供测试使用，不进入生产队列入口 |

| 类别 | 导出 |
|---|---|
| 定义 | `defineServer` / `defineAuth` / `defineStore` / `defineConfig` / `defineConfig.from` / `defineClient` / `defineService` / `definePlugin` / `defineRouter` / `defineStoreSeed` |
| 入口 | `startServer` / `generateOpenApi` / `createTestServer` / `refreshConfig` / `loadRuntimeEnvironment` |
| 路由工具 | `withRawResponse` / `createRouterSchema` |
| 响应行为 | 成功信封由框架统一包裹；路由的 `status` 同时决定运行期响应码与 OpenAPI 文档 |
| 定义类型 | `Server` / `ServerDefinition` / `EnvOf` / `StoresOf` / `ConfigsOf` / `ClientsOf` / `ServicesOf` / `PluginUnit` / `PluginDefinition` / `PluginSetup` / `PluginContext` / `StoreUnit` / `ConfigUnit` / `ConfigLoaderDefinition` / `ClientUnit` / `ServiceUnit` / `ModuleUnit` / `ModuleDefinition` / `ModuleKind` / `ModuleUses` / `ModuleContext` / `StoreContext` / `ConfigContextFor` / `ClientContextFor` / `ServiceContextFor` / `RouteUses` / `ViewOf` / `StoreDefinition` / `ConfigDefinition` / `ClientDefinition` / `ServiceDefinition` / `StoreSeedUnit` / `StoreSeedDefinition` / `StoreSeedContext` |
| 路由类型 | `Router` / `RouterDefinition` / `RouterAccess` / `RouteContext` / `RouteRequest` / `RequestSchemas` / `HttpMethod` / `HandlerReturn` / `RawResponse` |
| 测试类型 | `TestServer` |
| 框架类型 | `AppEnv` / `AppIdentity` / `AppInstance` / `LoggerLike` / `OpenApiDocument` / `PermissionRoleDefinition` / `PermissionsConfig` |
| 角色 / schema | `BuiltInRoleKey` / `BUILT_IN_ROLE_KEYS` / `isBuiltInRoleKey` / `RouterRoleKey` / `RouterRoles` / `RouterSchemaTypeRegistry` / `ServiceScopedRoleKey` / `isServiceScopedRoleKey` / `isRoleKeyForService` / `assertRoleKey` |
| 内置能力类型 | `AuthVerifyPayload` / `AuthVerifyResult` / `RegisterOpenApiPayload` / `RateLimitStore` |
| 内置能力与配置 | `AuthConfig` / `AuthProvider`（`modules.auth`，内核编译成隐藏 service）；`rateLimit`（唯一导出的 store 能力单元，可 `override`） |

约定与边界：

- **`RouterSchemaTypeRegistry` 是唯一「没人 import 但必须导出」的名字**：业务仓用 `declare module '@taicode/common-server'` 做接口扩展（`interface RouterSchemaTypeRegistry { roles: 本服务的角色 key 联合 }`），声明合并要求它出现在根 `.d.ts` 里。合并槽位叫 `roles`，与路由 `access.roles`、`defineServer({ manifest: { roles } })`、`createRouterSchema({ roles })` 同一个词。
- **错误类型不在本包导出**：`UserError` / `SystemError` 复用 `@taicode/common-base`（§5.1）。
- **框架内部形状不导出**：`ConfigAccess` / `ConfigRefreshChannel` / `CompiledModuleDefinition` / `CompiledStoreSeedDefinition` / `createModuleContext` / `runSeeds` / `cleanSeeds` 都留在内部。`RouteInfo` 同样不从包根导出，只作为 `TestServer.routes` 的元素类型出现。
- **`LoggerLike` 只是结构类型**：logger 由框架内部创建（§7.5），没有创建函数、没有配置面；业务只用 `ctx.log` / `request.log`，需要标注类型时才用 `LoggerLike`。
- **barrel 只再导出被业务实际用到的符号**：`SERVER_BRAND` / `isServer` / `DEFAULT_LOG_LEVEL` / `REQUEST_ID_HEADER` / `DOC_SPEC_ROUTE` / `signServiceToken` 等**不从包根导出**。
- **`source/` 的模块组织规则**：顶层目录是**能力域**（一个外部系统、一类协议或框架的一层机制），不是「一个导出子路径一个目录」。`core/` 之外，`http/` 是 HTTP 契约域（`http/schema/` 提供查询 / 响应 zod 工厂，随根导出 + `./schema`）；`redis/` 是 Redis 域（域根提供 store / cache / client，`redis/queue/` 提供队列，走 `./redis-queue`）。域根放基础能力，子目录放派生能力；依赖只能 `子能力 → 域根 → core`，域与域之间不得互相依赖，`core/` 不得反向依赖任何域。导出名以能力为准，不要求与目录逐字一致（`./redis-queue` → `redis/queue/`，`./schema` → `http/schema/`）。是否进根出口只由依赖决定——不把新的运行时依赖带进根入口的域可随根导出（`http`），否则只走子路径（`redis`）。顶层按**功能域**归档，不按 `modules/` / `capabilities/` 这类类型分桶。
- **`core/` 先分「核心设计组件」与「内置模块」两层**：`design/` 放机制本身——`unit/`（单元模型与定义：`define.ts` / `store-seed.ts` / `types.ts` / `type-augment.ts`）、`server/`（`defineServer` + 装配 + 启动 + `boot/`）、`router.ts`（路由声明）、`env/` / `config/`（配置层）；`builtin/` 放框架自带、随装配自动挂载的模块与能力——§5.1 的内置装配（`logging/` / `cookie/` / `cors/` / `request-id/` / `response/` / `schema/` / `openapi/` / `system-routes/`）与 §5.2 的内置能力（`auth/` / `rate-limit/`）。`test-support/` 与 `index.ts` 留在 `core/` 根。`design/unit` 是其余一切的地基，`design/server` 需要列举并装配 `builtin/` 里的模块，因此目录层面 `design/server ↔ builtin` 有双向引用，但文件之间不成环。
- **域内文件角色**：`index.ts` 只转出（不写实现）、`define.ts` / `units.ts` 放定义工厂、`types.ts` 放公开类型、`test-helpers.ts` 放测试辅助；其余一概念一文件，文件名不重复模块名（`provider.ts` 而不是 `redis-queue-provider.ts`）。测试与被测文件同目录。
- `cors` 已归 core（零输入，§5.1）；auth 由 `modules.auth` 声明，rateLimit 是可 `override` 的内置能力（§5.2），**不导出 `createXxxPlugin` 工厂**。

> **导出原则**：只导出调用方**真的需要握在手里的东西**。能被封装成「一个函数做完」的步骤就不要拆开导出——一旦导出，调用方就要负责调用时机与顺序，而**顺序本身就是安全属性**。测试库的闸门与测试 env 结算属于这种情况：它们不是独立出口，而是 `loadEnvironment({ mode: 'test' })` 的**内置步骤**（加载测试层 → 环境闸门 → schema 闸门）——连包装函数都不需要，因为「以测试模式加载 env」本身就是唯一入口，闸门无法只挑一半执行。单个闸门函数、连接串派生函数、脱敏打印函数都不导出。

### 3.2 配置层：env 与 config 单元

> 旧设计的 `defineConfig()` / `preset.*` / `ConfigModule` / `global-config.ts` 均已删除——配置不再是「一个带 schema 的 env 对象」，而是 **env + 若干具名 config 单元**。

**① env：框架固定加载（✅）**

| 行为 | 固化值 |
|---|---|
| 分层（runtime） | `.env.dev` < `.env` < `.env.local`；**进程 / 容器注入最高**（`loadEnvironment` 收集文件后，末尾恢复外部注入快照） |
| 分层（test） | 在上面三层之上再叠 `.env.test` < `.env.test.local`（`mode: 'test'`，或 runtime 下 `ENV=test`）；仅 `mode: 'test'` 且 `ENV` 全空时兜底 `test`；**外部注入仍最高** |
| 文件位置 | 只在 `process.cwd()` 查找。每个包的 env 留在自己的包内：workspace runner（`turbo` / `pnpm -C packages/xxx`）在包目录执行任务，所以从仓库根发起命令时各包读到的仍是自己的 env，不会互相覆盖 |
| 解析器 | `dotenv`（多行值 / 引号转义 / `export` 前缀语义与现状一致） |
| 固定读取约定 | `ENV` / `API_PORT` / `LOG_LEVEL` / `DATABASE_URL` / `REDIS_URL?`（`ConfigEnv` **无索引签名**，拼错即编译错误） |
| 端口 | 只读 `API_PORT`，**绝不回退 `PORT`**（`PORT` 属 nginx）；`0` 合法（内核分配，测试与多实例调试靠它） |
| 扩展字段 | `AppEnv<Env> = ConfigEnv & Env`，只是**类型**声明；`resolveAppEnv` 把所有字符串型 `process.env` 键直接并入，不映射、不校验、不给默认值 |
| 出 spec | `generateOpenApi` **不加载 .env 文件**，只用 `resolveConfigEnv()` 读进程已注入的值 |
| 工具进程 | `prisma.config.ts` / `scripts/*.ts` 等构建工具进程不受 `startServer` 覆盖，须显式调用 `loadRuntimeEnvironment()` |
| 测试闸门 | 测试入口 / `clean` / `reset()` / `reprovision()` 只在可清理环境执行；`startServer` 不受 `CLEANABLE_ENVS` 限制，按 seed 自己声明的 `environments` 执行初始化（§4.8 / §7.4） |

**② config 是多份具名单元，不是一个大对象（✅）**

```ts
export const settings = defineConfig({
  name: 'settings',                 // 同时是 ctx.configs 的键与日志标签
  uses: [systemStore] as const,     // 需要读配置源时先声明
  create: async (ctx) => {
    const row = await ctx.stores.system.readConfig()
    return { domain: row.domain, cookieNames: ['token'], revision: row.revision }
  },
})
// 消费方：ctx.configs.settings.domain
```

- **`ctx.configs.<name>` 是唯一读法**；没有 `ctx.config`（插件 ctx 有 `config` 别名，只为内置中间件的书写习惯，§6.3）。
- **首份在装配期 `await`**；之后由框架按**内部固定节拍**（`DEFAULT_CONFIG_REFRESH_INTERVAL_MS = 60_000`，应用不可配置）自动重跑，或由 `refreshConfig(app)` 手动触发。**单飞**：撞上正在跑的一次重跑时复用同一次结果。
- **原子替换 + 深层 Proxy 活视图**：每个 config 名对应自己的稳定 Proxy，任意深度的读都回槽位取当前值；`const { x } = ctx.configs.settings` 解构出的子对象在整份替换后也读到新值。只有非容器值（原始值 / `Date` / `Map` / 类实例）按值返回。
- **失败语义**：首份失败 → 启动失败；自动重跑失败 → `log.error` 并保留上一份；手动 `refreshConfig` 失败 → 抛给调用方。
- **刷新不是「变更通知」**：没有 `onConfigChange` / 订阅 / 失效广播；「推送变更」被「按节拍重跑 + Proxy 现读」整体取代（§10.1-6）。
- **`init(value)` 用于「拿到首份配置后必须做一次」的事**（如预热缓存）；`dispose` 用于释放。

> **红线**：`generateOpenApi` 全程**不得要求配置有效**——不构造 config 单元、不要求 `DATABASE_URL` / `REDIS_URL` 有效（CI / Docker 无 prod 配置）。结构性保证见 §3.3 规则 B/D。

### 3.3 三个入口与一份定义

```ts
defineServer<...>(definition: ServerDefinition<...>): Server<...>
startServer(server): Promise<AppInstance>
generateOpenApi(server): Promise<OpenApiDocument>
createTestServer(server): Promise<TestServer<...>>
refreshConfig(app): Promise<void>
```

```ts
export type ModuleSlot<T> = T | readonly T[]

export interface ServerManifest {
  readonly identity: AppIdentity
  readonly roles?: readonly RouterRoleDefinition[] // 服务级角色元数据（随权限目录一起上报，§5.3）
}

export interface ServerModules<Stores, Configs, Clients, Services> {
  readonly auth?: AnyAuthConfig // 固定槽位：内核编译成隐藏 service；默认 fail-closed
  readonly stores?: ModuleSlot<Stores>
  readonly configs?: ModuleSlot<Configs>
  readonly clients?: ModuleSlot<Clients>
  readonly services?: ModuleSlot<Services>
  readonly routes?: ModuleSlot<AnyRouter>
  readonly plugins?: ModuleSlot<AnyPlugin>
}

export interface ServerDefinition<Stores, Configs, Clients, Services> {
  readonly manifest: ServerManifest
  readonly modules: ServerModules<Stores, Configs, Clients, Services>
}
```

- **组合根只接线**：`server.ts` 逐项 import store / config / client / service / plugin / route 单元，以及各自文件导出的 `identity` / `roles` / `auth` 配置项，再填入 `manifest` 与 `modules`。禁止另建 `manifest.ts`、`modules.ts` 或导出整份 `manifest` / `modules` 的聚合模块，否则声明所有权和依赖顺序会被隐藏。
- **推导**：`Env` 由 store / config 单元的 `env` 幻影字段合并（`DefinitionEnv`），单元视图由元组的 `name` 字面量推出（`ViewOf`）。**调用方零手写泛型**。
- **`defineServer` 的校验**（定义期）：`manifest.identity` 必填；`modules` 各槽位既接受单个模块，也接受有序数组，省略按空数组归一。
- **`validateDefinition` 的校验**（装配期，`createUnitRegistry` 内）五条不变量：① 每层 `name` 唯一（`rateLimit` 是 store 能力键，`auth` 是内核隐藏 service 键，普通 service 不得同名；同一能力最多一个覆盖单元），② `uses` 层合法（§4.2），③ 同层只引用**前面**声明的单元，④ 插件 `name` 唯一、不能引用 store、且引用必须在本次定义里，⑤ seed 图（唯一名 / 依赖存在 / 无环）。

**为什么拆成「定义」与「入口」**：`defineServer` 不做任何事，只是把字面量包成带品牌的 `Server`。跳过集（出 spec 不跑什么）由各入口自己固定，调用方无法也不必声明状态——这就是旧的 `mode` 参数消失的原因。

#### 装配步序（完整版见 §7.1）

| 内部步骤 | `startServer` | `generateOpenApi` | `createTestServer` |
|---|:---:|:---:|:---:|
| env 结算 | ✅ `loadEnvironment` | ❌ | ✅ `loadEnvironment({ mode: 'test' })`（含测试层与闸门） |
| 实例 | `createFastify`（logger / trustProxy / requestId） | ❌ 不建 Fastify | 同 `startServer` |
| 单元注册表 + 定义校验 | ✅ | ❌ | ✅ |
| stores（create + init） | ✅ | ❌ | ✅ |
| core 装配 | `registerCore` | ❌ | `registerCore` |
| configs（首份 await） | ✅ | ❌ | ✅ |
| clients → services（create + init） | ✅ | ❌ | ✅ |
| plugins | ✅ | ❌ | ✅ |
| routes | ✅ 注册到 Fastify | ❌ 只读声明 | ✅ |
| 关闭序挂载 | ✅ | ❌ | ✅ |
| `ready()` → readyTasks | ✅ | ❌ | ✅ |
| seeds | ✅ 执行匹配当前环境的 seed（含 production 基础数据） | ❌ | ✅ |
| `listen` + 信号 | ✅ | ❌ | ❌（测试用 `inject`） |

`generateOpenApi` 是**纯投影**：`buildOpenApi({ app, routes })` 只把身份块与路由声明投影成 `zod-openapi` 的
`createDocument` 入参（schemas / parameters / requestBody / responses / 3.0 差异由它产出），
上面这些步骤一步都不跑——不建实例、不读 env / config、不构造任何单元。

**四条硬约束**（不分入口）：

- **规则 A（惰性构造）**：单元 `create` 只**构造**，不建连、不迁移、不预热；「构造之后必须做一次」的动作写 `init()`。需要真实连接的 store 在 `create` 里只保存连接参数。
- **规则 B（构造期无 IO）**：`create` 不得查库 / 连 Redis / 发网络请求。`init()` 可以建连（它就是为这个存在的），但它**只在运行期入口执行**；出 spec 路径一个单元都不构造，因此违反规则 A/B 会在 `generateOpenApi` 立刻暴露。
- **规则 C（注册期不读视图）**：路由 handler 只在**请求期**执行；注册期只允许把 `ctx` 捕获进 handler。出 spec 路径给路由传的是 `Object.freeze({})` 空视图，任何注册期读取都会立刻炸。
- **规则 D（出 spec 不需要配置）**：`generateOpenApi` 不跑 config / clients / services / plugins，也不跑 seeds。

### 3.4 三层 API

| 层 | 内容 | 谁用 |
|---|---|---|
| **L1** | `defineServer({ manifest: { identity, roles? }, modules: { auth?, stores?, configs?, clients?, services?, routes?, plugins? } })` + `startServer(server)`；需要「写完配置立刻生效」时 `refreshConfig(app)` | 所有服务 |
| **L2** | `modules.auth` 用 `defineAuth({ uses?, provider })` 声明 `verify` / `registerOpenApi`；`defineStore({ name: 'redisRateLimit', override: rateLimit, … })` 接管限流存储 | 需要自定义鉴权 / 分布式限流的服务 |
| **L3** | `createTestServer(server)` | 测试入口（不 listen，用 `inject`；`reset()` / `reprovision()`） |

**`plugins` 就是旧的 `middlewares` 槽位**：功能中间件不再是一种独立单元，而是「在 services 之后、routes 之前拿到 `app` 做注册」的插件（§4.7）。需要挂未预置的 Fastify 插件时，也在 plugin 的 `setup` 里 `app.register(...)`。

---

## 4. 装配单元

### 4.1 单元形状与生命周期 ✅

```ts
export type ModuleKind = 'store' | 'config' | 'client' | 'service'

type OverrideValue<Unit> = Unit extends ModuleUnit<ModuleKind, string, infer Value> ? Value : never
type EffectiveValue<Value, Override> = Override extends ModuleUnit ? OverrideValue<Override> : Value

export type ModuleDefinition<Kind, Name extends string, Value, Uses = [], Env = object,
  Override extends ModuleUnit | undefined = undefined> = {
  readonly name: Name
  readonly uses?: Uses & readonly ModuleUses[Kind][]
  readonly override?: Override         // 能力单元本身（当前导出 rateLimit）；与自身 name 无关
  create(ctx: ModuleContext<Kind, Uses, Env>):
    EffectiveValue<Value, Override> | Promise<EffectiveValue<Value, Override>>
  init?(value: EffectiveValue<Value, Override>): void | Promise<void>
  dispose?(value: EffectiveValue<Value, Override>): void | Promise<void>
}

export interface ModuleUnit<Kind, Name extends string, Value, Env = object> {
  readonly kind: Kind
  readonly name: Name
  readonly value?: Value   // 仅类型载体，永不赋值
  readonly env?: Env       // 仅类型载体，永不赋值
}
```

- **unit 是纯值**：只带 `kind` / `name`（+ 两个类型幻影），**定义收在模块级 WeakMap 里**（`getModuleDefinition(unit)`）。unit 被 `Object.freeze`。
- **`name` 是字面量类型**：它同时是 `ctx.<层>.<name>` 的键、日志标签与报错定位；每层内唯一（装配期校验）。
- **工厂**：`defineStore` / `defineConfig` / `defineClient` / `defineService`。`defineStore` 额外接受 `seeds`（§4.8）。定义期校验：`name` 非空、`create` 是函数、`seeds` 若是则必须是数组。
- **`rateLimit` 是唯一导出的能力单元**：它是 store 层固定视图键，`ctx.stores.rateLimit` 与 `uses: [rateLimit]` 都按这个名字取值。默认实现装在键上；覆盖后键不变、值换成服务仓的实现，覆盖单元自己的 `name` 不进入视图，只作日志与报错标签。
- **`override` 指向能力单元本身**：`defineStore({ name: 'redisRateLimit', override: rateLimit, … })` 的 `create` 返回类型由 `RateLimitStore` 推出。指向非能力单元或不同层单元都会被编译器拒绝。
- **auth 不走能力单元**：`modules.auth` 是 `defineAuth({ uses?, provider })` 配置对象，provider 只声明 `verify` / 可选 `registerOpenApi`；内核内部编译成固定名为 `auth` 的 service，并负责生命周期。`modules.services` 不得声明名为 `auth` 的业务 service，也不存在面向业务的 `auth` 单元或 `uses: [auth]`。
- **装配期校验**：同一能力最多一个覆盖单元；能力键不能被普通单元占用（同名即重复名错误）；没有覆盖就用能力单元自带的默认实现（§5.2）。覆盖目标必须是带能力标记的单元，并入 `validateDefinition` 的不变量 ①（§3.3）。

**生命周期**：

| 阶段 | 何时 | 顺序 | 失败处理 |
|---|---|---|---|
| `create` | 该层装配时 | 该层**声明序**；**整层 create 跑完才跑 init** | 抛错即装配失败，已构造单元被释放 |
| `init` | `create` 之后（同层全部 create 完成后） | 声明序 | 同上 |
| store `clean` | `reset()` / `reprovision()` | store **声明序**；整体清空它拥有的数据 | 冒泡，让用例看见 |
| seed `clean` | `reset()` / `reprovision()`（所属 store 没声明 `clean` 时） | 按 seed 执行序**逆序**；所属 store 已声明 `clean` 的 seed 被跳过 | 冒泡，让用例看见 |
| `dispose` | `app.close()` / 装配失败回滚 | services → clients → configs → stores，各按**逆序** | 单元内 `log.error` 后吞掉，不阻断其它单元 |

**为什么整层 create 先跑完再 init**：`create` 是纯构造，`init` 是有副作用的启动。先把整层构造完，任何构造失败都发生在**任何初始化副作用之前**（回滚只需要释放已构造的值）；`init` 再按声明序执行，被依赖的单元（声明在前）一定先完成初始化。

**为什么清理分两层**：一个 store 的数据有多个来源（预置数据、服务运行期写入、用例手工写入），两种问题必须分开回答：

- **「这个 store 的数据存在哪、怎么全清？」** 只有 store 知道。`store.clean` 按存储介质整体清空，连运行期与手工写入一起清掉。**有它就用它**——这是复位的第一道。
- **「这份 seed 写了什么？」** 只有 seed 知道。`seed.clean` 按自己写下的标记精确回滚，只能动自己的数据。它只在 store **没有** `clean` 时兜底。

`reset()` 没有开关，它唯一的职责是「回到装配后的基线」，所以先用能整体清空的 store，再让清不了整体的靠 seed 回滚；两层都叫 `clean`，但范围不同。只有 store 承接 `clean` 钩子；`config` 靠重跑、`client` / `service` 的内存态靠 `reprovision()` 重新装配。

代价是：声明了 `store.clean` 的 store 会被整体清空，**同库多文件不能并行**（会互相清空），复位期间也不应有在途请求。

### 4.2 `uses` 与可见性 ✅

`uses` 是**单元引用数组**（`as const`），可见性由层决定：

```ts
export interface ModuleUses {
  store: never
  config: StoreUnit
  client: StoreUnit | ConfigUnit
  service: StoreUnit | ConfigUnit | ClientUnit | ServiceUnit
}
export type RouteUses = readonly (ConfigUnit | ClientUnit | ServiceUnit)[]
```

| 声明方 | 可以 `uses` 什么 | 它拿到的 ctx 键 |
|---|---|---|
| **store** | —— （连 store 之间也不能依赖） | `log` / `env` |
| **config** | store | `log` / `env` / `stores` |
| **client** | store / config | `log` / `stores` / `configs` |
| **service** | store / config / client / **同层前面声明的 service** | `log` / `stores` / `configs` / `clients` / `services` |
| **plugin** | config / client / service（**不能 store**） | `log` / `configs`（+ `config` 别名）/ `clients` / `services` |
| **route** | config / client / service（**不能 store / env**） | `log` / `configs` / `clients` / `services` + 请求期字段 |

三条规则：

1. **同层只能引用前面声明的单元**。service A 要依赖 service B，B 必须在数组里排在 A 前面。原因：`create` 按声明序执行，后面的单元此时还不存在；顺序就是依赖声明，不再需要拓扑排序与环检测。
2. **视图只含声明过的键**。`uses: [settings, todoService]` → `ctx.configs.settings` / `ctx.services.todoService`，**不会有** `ctx.services.other`。类型上（`ViewOf`）与运行期（`createModuleContext` 的 `pickModuleViews`）用同一份规则，两边不会漂移。
3. **`env` 只属 store 与 config**。client / service / plugin / route 的 ctx 里没有 `env`——运行期读 env 是编译错误。需要的 env 派生值经 store 或 config 单元提供。

**能力单元的生效位置**：没有覆盖时，框架把 `rateLimit` 默认实现排在 store 层最前面，后面的单元都能直接 `uses`；有覆盖时，能力在覆盖单元声明的位置就位。内置 rateLimit 插件不能 `uses` store，由框架直接注入值。auth 是 config 配置，不属于业务模块图入口；它在装配期作为隐藏 service 参与依赖与生命周期，业务模块不依赖它。

### 4.3 stores ✅

```ts
const database = defineStore({
  name: 'database',
  create: (ctx) => createPrismaClient(ctx.env.DATABASE_URL),   // 只构造，不建连
  init: async (client) => { await client.$connect() },          // 建连放 init
  dispose: async (client) => { await client.$disconnect() },
  seeds: [baselineTodosSeed],
})
```

- **唯一能读 `env` 的单元**（与 config 一起）。连接串（`DATABASE_URL` / `REDIS_URL`）在这里读取，**不经过 config**——否则「配置需要数据库、数据库需要配置」就成环。
- **框架不持有任何资源**：Prisma / Redis / 缓存客户端都归各仓；框架只负责构造顺序、生命周期与视图传递。
- **`clean` 分两层**：store 的 `clean` 在 `reset()` / `reprovision()` 里**优先**整体清空它拥有的全部数据；没有 `store.clean` 的 store 才退回它的 `seed.clean` 精确回滚。两者都只在可清理环境、由测试入口调用，生产路径不调用（§4.8 / §7.3）。
- **`dispose` 在最后执行**：service 关闭时若还要落库，连接仍然在（§7.2）。
- **store 之间不能依赖**：跨 store 的协调放到 service 层。
- **框架自带的参考 store**：`redisStore`（`@taicode/common-server/redis`）是 Redis 连接的唯一持有者——`env.REDIS_URL` 只在这里读，`init` 里发起建连（不阻塞启动，连不上时自动重连），`createCache()` 复用同一条连接；没有 `REDIS_URL` 时客户端为 `null`，缓存降级为纯进程内 L1。

### 4.4 configs ✅

```ts
const settings = defineConfig({
  name: 'settings',
  uses: [systemStore] as const,
  create: async (ctx) => ({ /* 从 ctx.stores.system 读，或从远程配置中心拉 */ }),
  dispose: () => { /* 关闭自定义订阅 / 连接 */ },
})
```

- **ctx**：`log` / `env` / `stores`。可以读 env（选配置源），可以读 store（从库里读）。
- **值就是业务配置对象**；每份 config 独立刷新，互不影响。
- **首份 await**，自动节拍 60s，`refreshConfig(app)` 手动，全部**原子替换** + **深层 Proxy**（§3.2）。
- **不要在 `create` 里做重活**：这个函数会被周期性重跑；重跑期间旧值仍然可用（原子替换），但耗时直接体现在刷新延迟上。
- **没有 `clean`**：配置不是「用例数据」；复位时 config 会被**整体重跑一次**（`reset()` 的最后一步），这正是「配置写的是库里的数据」这一事实的体现。

#### 高阶声明：`defineConfig.from` ✅

当配置值来自一个可重复读取的数据源（数据库、配置中心、文件）时，用 `from` 只声明「值从哪来」：

```ts
export const accountConfig = defineConfig.from({
  name: 'account',
  uses: [databaseStore] as const,
  loader: async (ctx) => {
    const raw = (await ctx.stores.database.systemConfig.findUnique({ where: { key: 'account' } }))?.value
    if (raw === undefined) return DEFAULT_ACCOUNT_CONFIG
    const parsed = AccountServiceConfigSchema.safeParse(raw)
    if (!parsed.success) {
      ctx.log.warn({ stage: 'config', key: 'account', err: parsed.error }, '[config] account 配置无法解析，回退默认值')
      return DEFAULT_ACCOUNT_CONFIG
    }
    return parsed.data
  },
})
```

- **`loader` 是配置的唯一入口**：读哪个源、返回什么形状、怎么校验、未配置时返回什么，全部由它决定；框架不读、不校验、不兜底。
- 与 `defineConfig({ create })` 的唯一区别是命名：`from` 明确「这个单元的值是从某处读来的」，框架不会因此启用任何额外机制，两者产出同一种 `ConfigUnit`。
- 想让配置始终完整（core 会直接读 `server.cookieNames`、`cors.origins`），就在 `loader` 里把默认值补齐——默认值属于业务语义，放在离数据源最近的 loader 里。
- **坏数据要在 loader 内处理**：`safeParse` 失败 → `warn` + 默认值。loader 抛错会被框架视为「刷新失败」（首份启动失败、后续保留旧值），不能用来表达「库里某条配置写坏了」。

机制只有两条，没有第二套：

1. **`loader` 是配置的更新入口**。装配期执行首份，之后每个刷新周期（60s 自动节拍 / `refreshConfig(app)`）都重跑；结果**原子替换**旧值，失败时保留上一份。
2. **`ctx.configs.<name>` 是按路径解析的深层 Proxy**。业务每次读都回槽位取当前值——解构、深嵌套、把子对象 / 数组存进局部变量都一样；`loader` 更新后，业务**立刻**读到最新数据，不需要订阅、也不需要重新取引用。
   Proxy 只包**容器**（普通对象 / 数组）：叶子值（string / number / boolean / null / Date 等）在读取那一刻就是快照。`const { url } = ctx.configs.example` 之后再刷新，`url` 仍是旧值；要拿最新值就保留容器引用（`const example = ctx.configs.example`，用时读 `example.url`），或每次从 `ctx.configs` 上重新取。

需要 `init` / `dispose`（关闭自定义订阅、预热）时直接用 `defineConfig` 手写。

### 4.5 clients ✅

```ts
const profileClient = defineClient({
  name: 'profile',
  uses: [settings] as const,
  create: (ctx) => createProfileClient(ctx.configs.settings.profileServiceUrl),
})
```

- **ctx**：`log` / `stores` / `configs`。**没有 `env`**——地址与凭证来自配置，不来自环境变量。
- **存在的理由**：外部客户端需要**配置**才能构造，又需要被多个 service 共享。没有这一层，每个 service 只能私建连接池、重复鉴权。
- **框架一个字节都不读 clients**：它只提供构造位置与共享实例。`clients` 在 `defineServer` 里**可省略**（无外部客户端时不必写 `clients: []`）。
- **语义分界**：store = 我们拥有的基础设施（连接串来自 env）；client = 我们调用的外部服务（地址 / 凭证来自 config）。
- **没有 `clean`**：client 不持有要复位的数据；内部缓存 / 连接池属于装配态，清它们用 `reprovision()`。
- **`dispose` 在 services 之后**：service 的 `dispose` 可能还要发一次外部调用。
- **依赖 store 的 client 是常态**：`@taicode/common-server/redis-queue` 的 producer 工厂是 client，`uses: [redisStore]` 拿共享连接——client 视图里没有 env，装配期拿不到连接就直接报错（队列不提供「降级成进程内」的语义）。consumer 不是 client：它是 service（§4.6），但同样 `uses` `redisStore`。

### 4.6 services ✅

```ts
const todoService = defineService({
  name: 'todo',
  uses: [database, settings, profileClient, otherService] as const,
  create: (ctx) => ({
    async add(title: string) {
      if (!title.trim()) throw new UserError('TODO_TITLE_REQUIRED', undefined, '待办标题不能为空')
      await ctx.stores.database.todo.create({ data: { title } })
    },
  }),
  init: () => { /* 启动 consumer / 定时器 */ },
  dispose: () => { /* 停掉它们 */ },
})
```

- **ctx**：`log` / `stores` / `configs` / `clients` / `services`（只能看到 `uses` 里**前面声明**的 service）。
- **业务逻辑的唯一归属**：路由是薄适配层，只做「取参数 → 调 service → 返回」。
- **同层可以被依赖**（这是与旧设计的关键差异）：编排类 service 直接 `uses` 更细粒度的 service，顺序写在数组里。仍然不允许环（同层只能向前），因此 CQRS / 领域服务分层不需要额外机制。
- **错误翻译归自己**（D7）：service 捕获 Prisma / Redis / 下游错误，翻译成 `UserError` / `SystemError`，框架不做集中分类。
- **`init` 用于有副作用的启动**（consumer、cron、预热），`dispose` 与之成对；两者都只在运行期入口执行。
- **后台循环是 service，不是 client**：queue consumer / cron 这类「一直跑到关闭」的业务过程写在 service 单元里——`init` 启动、`dispose` 停止。它们是 service 而不是 client 的实际理由有两条：① handler 是业务逻辑，需要 `uses` 别的 service，而 client 的 `uses` 只能到 store / config；② service 先于 clients 关闭，后台循环停掉时出站句柄和连接都还在，收尾动作能完整做完。`@taicode/common-server/redis-queue` 的 `defineRedisQueueConsumer` / `defineRedisQueueBatchConsumer` 就是这种 service，handler 的第二个参数直接是本单元的 `ctx`。
- **没有 `clean`**：service 在 store 之后执行，代管不了（也不该代管）store 的数据；`init` 里建立的内存态归 `reprovision()`。

### 4.7 plugins ✅

```ts
export interface PluginContext<Uses extends RouteUses = RouteUses> {
  readonly log: LoggerLike
  readonly configs: ViewOf<Uses, 'config'>
  readonly config: ViewOf<Uses, 'config'>   // 与 configs 同一份视图，别名
  readonly clients: ViewOf<Uses, 'client'>
  readonly services: ViewOf<Uses, 'service'>
  onReady(task: () => void | Promise<void>): void
}

export type PluginSetup<Uses> = (app: AppInstance, ctx: PluginContext<Uses>) => void | Promise<void>
export function definePlugin<Name extends string, Uses extends RouteUses = []>(definition): PluginUnit<Uses>
```

- **时机**：`services` 之后、`routes` 之前，按**数组顺序**逐个 `await setup`（每项一条 `[plugin] setup` 日志）。注册的钩子与装饰器对所有业务路由生效。
- **内置能力也是 plugin**：auth / rateLimit 由框架放在 `plugins` 数组头部，顺序固定为 `auth → rateLimit`，业务插件排在其后；没有独立注册步骤，`generateOpenApi` 也不执行它们（§5.2 / §7）。
- **注册面就是 `app`**：中间件、`addHook`、`decorate`、`app.register(第三方插件)` 都在 `setup` 里做；`onReady(task)` 登记的是 `app.ready()` 之后执行的任务（顺序同登记序）。
- **`async onReady` 是「启动后副作用」的唯一位置**：权限目录自注册、健康检查注册、缓存预热都属于它（内置 auth 的权限目录就在 `ctx.onReady` 里提交）。
- **`uses` 不能包含 store**：插件拿不到数据层，只能穿过 service；这是「中间件不应直接查库」的结构表达。
- **没有 `init` / `dispose`**：插件只在装配期执行一次；它注册的东西随 `app.close()` 消失。需要常驻资源的，放进 service。
- **出 spec 不执行插件**：`generateOpenApi` 不装配 plugins，因此有外部副作用的插件（如权限自注册）**根本不会被构造**——副作用随能力一起消失，不需要「入口标记」。
- **插件里注册的路由同样受 schema 守卫**：不能用 `defineRouter` 时，必须用 `createRouterSchema({...})` 手写完整 schema（`operationId` / `summary` / `description` / `tags` / `x-roles`）。

### 4.8 store `seeds`：预置数据 ✅

预置数据**定义在 store 自己的配置上**：它写的就是这个 store 的数据。生产、开发、测试都可以有初始化数据；每个 seed 必须显式声明自己适用的 `environments`，启动时只执行与当前 `env.ENV` 匹配的模块。

```ts
// 生产基线：所有环境启动时装载
export const baselineTodosSeed = defineStoreSeed<MemoryStore>({
  name: 'baseline-todos',
  environments: ['development', 'production', 'test'],
  load(value) {
    value.todos.set('seed-milk', { … })
  },
  clean(value) {
    // 所属 store 没声明 clean 时的兜底：按自己写下的标记精确回滚，不碰别人的数据
    value.todos.delete('seed-milk')
  },
})

// 开发演示数据必须是独立模块，禁止在生产 seed 里按 env 分支混装
export const developmentTodosSeed = defineStoreSeed<MemoryStore>({
  name: 'development-todos',
  environments: ['development'],
  load(value) {
    value.todos.set('seed-dev', { … })
  },
  clean(value) {
    value.todos.delete('seed-dev')
  },
})

export const memoryStore = defineStore({
  name: 'memory',
  create: () => createMemoryStore(),
  seeds: [baselineTodosSeed, developmentTodosSeed],
  clean: (store) => store.todos.clear(),   // 复位时优先走这里：整体清空（结构与连接保留）
})
```

- **执行序**：store 声明序 → 每个 store 的 `seeds` 数组序；`deps`（其它 seed 的 `name`，可跨 store）优先。`deps` 只排顺序，不注入数据。
- **环境声明**：每个 seed 必须声明非空 `environments`（`development` / `production` / `test`）。基础数据可以声明多个环境；开发演示数据只声明 `development`，测试夹具只声明 `test`。**生产、开发、测试专属数据必须拆成独立模块**，禁止在同一个 seed 里按 env 混装。
- **`load` 的范围**：只拿**自己的 store 值**与 `{ env, log }`；不拿其它单元，也不给 `app`（用 HTTP 造数据会让基线不确定）。
- **装载时机**：`app.ready()` 之后、`onReady` 之前；`startServer` / `createTestServer` 都按当前 `ENV` 过滤 seed，`generateOpenApi` 不装载。
- **失败与幂等**：任一 `load` 抛错即整个入口失败，不做半滚；`load` 必须幂等（每次进程启动与生产发布都会重跑，且不先清空）。
- **禁止混装**：一个 seed 模块只能承载一类数据（生产基线 / 开发演示 / 测试夹具），不能在 `load` 里按 `env.ENV` 分支。
- **两个 `clean` 的分工**：

  | | `seed.clean` | `store.clean` |
  | --- | --- | --- |
  | 依据 | 本 seed 自己写下的标记 | store 的存储介质（表 / collection / key 前缀 / 内存） |
  | 范围 | 只清本 seed 写下的数据 | 本 store 的全部数据（seed + 运行期 + 手工写入 + 内存态） |
  | 调用 | `reset()` / `reprovision()`，且所属 store **没有** `clean` | `reset()` / `reprovision()`，所属 store **声明了** `clean` |
  | 顺序 | seed 执行序**逆序** | store **声明序** |
  | 并行测试 | 安全（只动自己的标记） | **不安全**（同库多文件会互相清空） |
  | 省略时 | 该 seed 的数据在复位后残留 | 该 store 退回它的 seed `clean` 兜底；两边都没有就全残留 |

- **跳过规则**：`cleanStores()` 先按声明序整体清空，返回已清空的 store 集合；`cleanSeeds()` 跳过这些 store 的 seed——数据已经没了，再按标记回滚只会踩空。没声明 `store.clean` 的 store 才走 seed 回滚。
- **写配置源的 seed**：装载后入口会**刷新一次 config**，保证同一次装配内读到新值；`reset()` 无论有没有 seed 都刷新一次（整条路径只刷一次）。

---

## 5. 框架内置装配（core）与内置能力

### 5.1 core（内置装配，锁定）

core 是**框架集成能力，禁止替换与修改**，也没有用户可覆盖的参数面。

| core 项 | 现状行为 | 状态 |
|---|---|---|
| `schema` | `fastify-type-provider-zod` 的 validator / serializer compiler；**装配期强制每条非 HEAD/OPTIONS 路由声明 `operationId` / `summary` / `description` / `tags` / `x-roles`**，缺一项即注册处抛错 `[schema] 路由 … 缺少 schema.…`。`defineRouter` 自动满足（`compileRouter` 生成完整 schema）；绕过工厂直接注册的路由用 `createRouterSchema(...)`（它只把 `roles` 改名成 `x-roles`） | ✅ |
| `response` | 成功信封 `{ status: 'SUCCESS', message: 'ok', data }`；错误 `{ status: <码>, message, data: null }`；404 → `NOT_IMPLEMENTED`（`warn`）；错误分支固定：`UserError.is()`→400 / `SystemError.is()`→500 / zod→400 `INVALID_INPUT` / 序列化→500 `RESPONSE_SERIALIZATION_ERROR` / 未知→500 `UNKNOWN_ERROR`（message `系统错误`）。成功状态码由路由的 `status` 声明统一决定（默认 200，`201` 时运行期与 OpenAPI 同步）；`withRawResponse()` 经 `preSerialization` 标记跳过信封。**信封的 zod schema 也只在本模块构造一次**（`responseEnvelopeSchema`），业务路由（`compileRouterSchema`）与系统路由描述共用 | ✅ |
| `requestId` | 入站 `x-request-id` 存在且非空 → `trim` 后复用，否则 `randomUUID`；**统一回吐响应 header**，进日志，**不进响应体** | ✅ |
| `cookie` | `@fastify/cookie`；domain 从 `server.domain` **请求期现读**（经 `readConfig` 闭包）；`sameSite: 'lax'`，`secure` 由 `ENV === 'production'` 决定 | ✅ |
| `cors` | `@fastify/cors`；**没有 options**：允许来源只由 config 的 `cors` 键给出、**请求期现读**，`credentials` 固定 `true` | ✅ |
| `openapi` | **纯投影**（`buildOpenApi`）：身份块 + 路由声明 → 文档对象，不经 Fastify、**不含任何 UI 插件**、**不注册路由**。文档结构交给 `zod-openapi` 的 `createDocument`（`openapi: '3.0.3'`，`z.null()` 等 3.0 无法表达的类型由 `override` 归一），本仓只做 `Router → 入参` 的小适配。业务路由与系统路由读同一份 schema（`compileRouterSchema()`），系统路由的方法 / 路径 / 访问控制来自 `SYSTEM_ROUTE_DESCRIPTORS`（运行期注册与文档同源）；文档挂在实例的 Symbol 槽上，`/system/openapi` 与 auth 权限目录共用同一份。全局 `security: [{ bearerAuth: [] }]` 只是默认值，`NoLoginRequired` 路由逐条覆盖成 `security: []`。`servers: [{ url: '/' }]`，`info.version` 取 `app.version`（必填） | ✅ |
| `logging` | logger 是**框架内部对象**（与 env 同一性质）：`createFastify(env, service)` 内建 pino，level 取 `LOG_LEVEL`（默认 `info`），固定 `redact` 凭证类字段；`development` / `test` 自动 `pino-pretty`，其余输出原始 NDJSON。没有 logging 单元 / config 键 / 插件 / 开关，业务不创建、不配置、不替换。`ctx.log` / `request.log` 是同一实例的派生，`LoggerLike` 只是结构类型。输出口径见 §7.5 | ✅ |
| 文档出口 | `GET /system/openapi`（`NoLoginRequired`，原样返回、不套信封） | ✅ |
| 系统路由 | 另外 4 条：`GET /`、`GET /health`、`GET /system/health`、`GET /system/info`（公开接口不得输出管理员 / 内部配置） | ✅ |

**错误类型强制**（D7）：业务**必须**抛 `@taicode/common-base` 的 `UserError` / `SystemError`（`Symbol.for` 品牌，判定走 `.is()` 不用 `instanceof`）。框架**不做集中错误分类**：没有 `registerClassifyError`、没有资源分类器链、没有 `mapStatus`，`ServerDefinition` 也没有 `errors` 字段。依赖错误（Prisma 的 `P2002`、Redis 断连、下游 5xx）由**每个单元自己**翻译——这比集中分类更准确，因为只有单元知道自己的依赖语义。

**框架自身的错误码**（`status` 字段取值，稳定不重命名）：`CONFIG_UNAVAILABLE`（在未装配 config 的实例上调用 `refreshConfig`，或内部访问了尚不可用的配置视图）。

### 5.2 内置配置与能力：`modules.auth` / `rateLimit` ✅

`cors` 归 core（§5.1）：它零输入、只读 config 的 `cors` 键。auth 与 rateLimit 的实现来自服务仓，但调用点与语义固定：auth 直接写成 `modules.auth` 普通配置对象，不再导出 `auth` 能力单元；rateLimit 仍是可由 `override: rateLimit` 接管的 store 能力。

| 能力 | 实现类型 | 服务仓声明 | 默认实现 | 框架固定语义 |
|---|---|---|---|---|
| `modules.auth` | `AuthService` | `defineAuth({ uses?, provider })` 的 `verify` / `registerOpenApi` | 内部 fail-closed service：`verify` 抛 `SystemError('AUTH_NOT_CONFIGURED')`，权限注册只 `warn` | 跳过判定、凭证提取顺序、错误归类、权限目录自注册 |
| `rateLimit` | `RateLimitStore` | `defineStore({ override: rateLimit, … })` | 进程内 memory（只对单副本有效） | 规则只来自路由的 `config.rateLimit`；键前缀 `<service>:`；无规则 = no-op；超限 → `UserError('TOO_MANY_REQUESTS')`（400） |

```ts
// services/account-auth.ts —— defineAuth 配置，不是 defineService 产物
export const accountAuth = defineAuth({
  uses: [account, permissionService] as const,
  provider: {
    verify: (ctx, payload) => ctx.clients.account.verify(payload),
    registerOpenApi: (ctx, payload) => ctx.services.permissionService.register(payload),
  },
})

const redisRateLimit = defineStore({
  name: 'redisRateLimit',
  override: rateLimit,
  create: (ctx) => createRedisRateLimitStore(ctx.env.REDIS_URL),
})

export const server = defineServer({
  manifest: {
    identity,
  },
  modules: {
    auth: accountAuth,
    stores: [redis],
    configs: [],
    clients: [account],
    services: [permissionService],
    routes: [],
  },
})
```

- **auth 是固定模块槽位，不是模块工厂**：`modules.auth` 用 `defineAuth({ uses?, provider })` 声明最小协议；内核内部编译成固定名为 `auth` 的隐藏 service，负责初始化、依赖排序和生命周期，并交给内置 auth 插件消费。业务 service 不得占用 `auth` 名称，也不能把旧 `defineService` 产物塞进 `modules.auth`。
- **rateLimit 仍用能力单元**：`override` 只能指向框架导出的能力单元（当前为 `rateLimit`），覆盖单元自己的 `name` 只影响日志、不进视图；同一能力两个覆盖单元是装配期错误，普通 store 占用 `rateLimit` 也是错误。
- **内置插件由框架前置**：auth 与 rateLimit 都按普通 plugin 实现，顺序固定为 auth → rateLimit → 业务插件；auth 消费内部隐藏 service，rateLimit 的 store 由框架直接注入。
- **默认必须可见**：启动结构行把 auth 标为 `default` 或 `modules.auth`，把 rateLimit 标为 `default/memory` 或覆盖单元名。auth 默认实现明确返回 `AUTH_NOT_CONFIGURED`，不能静默放行。
- **没有开关**：auth / rateLimit 总是装配；限流只在路由声明 `config.rateLimit` 时生效，auth 只校验非 `public` 路由。需要不同行为时提供配置或接管实现，不通过开关关闭框架语义。
- **auth 可以依赖四层**：`modules.auth.uses` 允许 store / config / client / service，类型与运行期都只暴露声明过的视图；因此 account 客户端、权限 service 等依赖能正常装配，同时实现留在独立文件。

**`AuthProvider` 契约**——应用只声明这两个能力，框架内部编译成隐藏 `AuthService`；
**没有地址、没有端点路径**：

```ts
export interface AuthProvider<Uses extends readonly unknown[] = []> {
  verify(ctx: ServiceContextFor<Uses>, payload: AuthVerifyPayload): Promise<AuthVerifyResult>
  registerOpenApi?(
    ctx: ServiceContextFor<Uses>,
    payload: RegisterOpenApiPayload,
  ): Promise<void>
}
```

- 提供方**可替换**：account 只是当前主要实现；自建 IAM / OIDC 网关 / 进程内校验都可以实现同一接口。类型命名因此提供方中性（`Auth*`，不是 `Account*`）。
- 凭证提取顺序：`Authorization: Bearer` → `Authorization: apikey-` → cookie 名列表中的第一个非空值；cookie 名请求期解析（config `server.cookieNames` → `['token']`）。
- 权限契约：`onReady` **无条件**读 `readOpenApiDocument(app)`（与 `/system/openapi` 同一份纯投影）提取接口目录，先校验 `operationId` 命名规则与全局唯一性，再升序排序后调 `registerOpenApi` 提交完整 OpenAPI 与角色声明。本地规则或重复 ID 不合规直接阻断启动；外部权限中心注册失败只 `log.error`，不阻断启动。出 spec 不装配内置能力，这段根本不会执行。

**`RateLimitStore` 契约**：

```ts
export interface RateLimitStore {
  hit(key: string, windowMs: number): Promise<{ count: number; resetAt: number }>
}
```

- 只做计数：不读路由、不认识规则；拿 `(key, windowMs)` 返回窗口内计数与重置时刻，是否超限由框架判定。

### 5.3 权限声明面 ✅

权限相关声明有**两个面**，各自只有一处真源：

| 面 | 声明位置 | 真源 | 内容 |
|---|---|---|---|
| **操作清单** | 路由 `access` → `compileRouterSchema` → `x-roles` | OpenAPI 文档 | 每条 operation 的角色 key 引用 |
| **角色元数据** | `defineServer({ manifest: { roles } })`（**服务稳定声明**，不是模块槽位） | `AppIdentity` 所在的服务级声明 | `PermissionRoleDefinition[]`：`{ key, name, description, global }` |

```ts
// config/auth.ts / config/roles.ts / config/identity.ts 各自导出单个配置项
import { auth } from './config/auth.js'
import { appIdentity } from './config/identity.js'
import { roles } from './config/roles.js'

defineServer({
  manifest: {
    identity: appIdentity,
    roles,
  },
  modules: {
    auth,
    // stores / configs / clients / services / routes …
  },
})

defineRouter({ /* … */ access: { roles: ['account/basic', 'banned'] } })
// → OpenAPI operation['x-roles'] = ['account/basic', 'banned']
```

- 元素是**角色 key**（命名空间字符串，如 `account/basic`），不是元数据、也不是 UUID。
- **命名规则**：平台内置 key（`super-admin` / `public` / `service` / `banned` / `frozen`）跨服务通用；
  其余角色必须写成 `<service>/<role>`，且 `<service>` 与 `defineServer({ manifest: { identity: { service } } })` 一致。
  `defineServer` 会同时校验 `roles` 与每条路由的 `access.roles`，写错在导入模块时就抛错。
  这样 notice 的 `admin` 必须是 `notice/admin`，不会和 release 的 `release/admin` 落到同一个角色。
- `access: 'public'` / `'authenticated'` / `{ ignorePermission: true }` → `x-roles: []`；`{ roles }` → 数组；`{ securityCode: true, roles? }` 同时表达「额外安全码 + 角色」。
- **为什么角色元数据不在路由上**：同一角色会被多条路由引用，写在路由上就是 N 份副本；UUID 是权限中心分配的身份，不该成为声明方的输入。
- **为什么操作清单从文档取**：schema 守卫保证「路由存在 ⇒ 文档里有 ⇒ 权限目录里有」，另建注册表必然漂移。

---

## 6. `ctx` 视图

### 6.1 可见性矩阵（编译期与运行期一致，`entries.test.ts` 逐层断言）

| | `log` | `env` | `stores` | `configs` | `clients` | `services` |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| **store** | ✅ | ✅ | — | — | — | — |
| **config** | ✅ | ✅ | ✅ | — | — | — |
| **client** | ✅ | — | ✅ | ✅ | — | — |
| **service** | ✅ | — | ✅ | ✅ | ✅ | ✅（仅 `uses`，同层向前） |
| **plugin** | ✅ | — | — | ✅（仅 `uses`） | ✅（仅 `uses`） | ✅（仅 `uses`） |
| **route** | ✅ | — | — | ✅（仅 `uses`） | ✅（仅 `uses`） | ✅（仅 `uses`） |

- 键的裁剪是同一份语义：单元 / 插件用 `pickModuleViews(uses, kind)` 按层过滤已构造的视图，路由用 `pickRouteViews(uses, views)` 从同一份视图里挑键；两者都只保留 `uses` 声明过的键。
- **视图 = 声明过的键**：没写进 `uses` 的单元在类型上不存在，运行期也不会出现在 `ctx` 里。
- **`env` 只属 store / config**：其余层读 env 是编译错误。
- **出 spec 路径**给路由传 `Object.freeze({})` 作为 `configs` / `clients` / `services`，`routes: []`。任何注册期读取都会立刻失败（规则 C）。

### 6.2 单元 ctx（逐字对齐 `design/unit/define.ts`）

```ts
export type ModuleContext<Kind, Uses = [], Env = object> = { readonly log: LoggerLike } &
  (Kind extends 'store' | 'config' ? { readonly env: AppEnv<Env> } : unknown) &
  (Kind extends 'config' | 'client' | 'service' ? { readonly stores: ViewOf<Uses, 'store'> } : unknown) &
  (Kind extends 'client' | 'service' ? { readonly configs: ViewOf<Uses, 'config'> } : unknown) &
  (Kind extends 'service'
    ? { readonly clients: ViewOf<Uses, 'client'>; readonly services: ViewOf<Uses, 'service'> }
    : unknown)

export type StoreContext<Env> = ModuleContext<'store', [], Env>
export type ConfigContextFor<Uses, Env> = ModuleContext<'config', Uses, Env>
export type ClientContextFor<Uses> = ModuleContext<'client', Uses>
export type ServiceContextFor<Uses> = ModuleContext<'service', Uses>
```

`ViewOf<Uses, Kind>` 的键是 `uses` 里该层单元的 `name`，值是它的 `Value`。同名单元在不同层各占自己的视图（`stores.foo` 与 `services.foo` 互不覆盖；同层重名在装配期报错）。唯一例外是 `rateLimit` 能力单元：视图键固定为能力名，覆盖单元自己的 `name` 不进视图（§5.2）。auth 是 `modules.auth`，内核内部将其编译成隐藏 service，不进入业务模块的 `uses` 类型面。

### 6.3 插件 ctx 与路由 ctx

```ts
// 插件：见 §4.7；多一个 onReady(task)，且 config 是 configs 的别名
// 路由：
export interface RouteContext<Uses extends RouteUses = []> {
  readonly log: LoggerLike
  readonly configs: ViewOf<Uses, 'config'>
  readonly clients: ViewOf<Uses, 'client'>
  readonly services: ViewOf<Uses, 'service'>
  readonly requestId: string
  readonly user: unknown
  readonly token: string | undefined
  setCookie(name: string, value: string, options?: AuthCookieOptions): void
  header(name: string, value: string): void
}
```

- **路由没有 `stores` / `env`**：数据只能穿过 service。这是「路由是薄适配层」的结构表达。
- **`requestId` / `user` / `token` / `setCookie` / `header` 是请求期字段**，不是单元视图；它们由 core 与 auth 填充。
- **`RouteRequest`** 带 `params` / `query` / `body`（由 `request` schema 推出）+ `headers` / `method` / `url` / `ip` / `raw`。

### 6.4 装配期视图（`TestServer`）

```ts
export interface TestServer<Env, Stores, Configs, Clients, Services> {
  readonly app: AppInstance            // 已 ready()，用 inject
  readonly env: AppEnv<Env>            // 本次装配的 env 快照（DATABASE_URL 由 .env.test 提供，schema 已过 *_test 闸门）
  readonly stores: ViewOf<Stores, 'store'>
  readonly configs: ViewOf<Configs, 'config'>   // 活视图，不是快照
  readonly clients: ViewOf<Clients, 'client'>
  readonly services: ViewOf<Services, 'service'>
  readonly log: LoggerLike
  readonly routes: readonly RouteInfo[]         // { method, path, operationId, access }
  reset(): Promise<void>
  reprovision(): Promise<TestServer<Env, Stores, Configs, Clients, Services>>
}
```

- 这里的 `stores` / `configs` / `clients` / `services` 是装配产物视图（不是 `uses` 裁剪后的 ctx）。`stores.rateLimit` 恒在且保留能力键；覆盖单元的 `name` 不出现在这里。auth 由 `modules.auth` 内部编译，只供 auth 插件消费，不加入业务 `Services` 类型。
- `registry` 闭在 `createTestServer` 内部，不暴露；`routes` 是唯一的装配元信息来源，未来可基于它派生类型化测试客户端（见 §7 的未来目标，当前不提供）。

---

## 7. 生命周期

### 7.1 装配序 ✅

`startServer`（`core/design/server/entries.ts`，步序**写在本函数里**）：

```text
resolveAppEnv(loadEnvironment())
→ createFastify(env, service)             // pino（base: service / env；dev/test 自动 pretty）/ trustProxy / requestId 选项
→ createUnitRegistry(server, env, log)    // validateDefinition；未被覆盖的能力注入默认实现到各层头部；打 [boot] structure；启动自动重跑定时器（unref）
→ attachRegistry(app, registry)           // refreshConfig(app) 的通道
→ buildStores          // create 全部 → init 全部
→ registerCore         // schema + 路由守卫 / cookie / cors / response / openapi / requestId
→ buildConfigs         // 首份 await（失败即启动失败）；之后由定时器重跑
→ buildClients → buildServices
→ registerSurfacesOn   // plugins：内置 plugin（auth → rateLimit）排在数组头部，业务 plugin 按声明序 await setup，收集 onReady
→ registerRoutersOn    // 编译 + 注册每条路由，记录 RouteInfo
→ onClose(registry.close) + onClose(信号 detach)
→ app.ready()
→ runSeeds（只执行声明了当前 ENV 的 seed）→ 有 seed 则 configRefresh.refresh() 一次
→ runReadyTasks(registry)  // onReady 依赖 seed 写入的基础数据
→ listen(API_PORT, '0.0.0.0') → attachSignalHandlers
```

- **内置能力没有单独的注册步**：单元在 `createUnitRegistry` 里就位（未覆盖时注入默认实现，覆盖时就是那个单元本身），插件在 `registerSurfacesOn` 里前置；所以能力走的是与业务单元 / 插件完全相同的构造、`uses` 与执行路径，`generateOpenApi` 也因为不跑这两步而自然跳过它们。
- **日志两个面（§7.5）**：`createUnitRegistry` 之后、任何单元 `create` 之前打一条 `[boot] structure`（只读声明）；此后每个装配步打一条 `[boot] <stage>`（`info`），单元级明细保持 `debug`。
- **失败即回滚**：装配阶段任一步抛错 → `registry.close()`（逐单元 dispose）→ `app.close()` → 原样抛出；`listen` 失败 → `app.close()` → 抛出。不会漏掉连接池。
- **`runSeeds` 排在 `listen` 之前**：端口一旦对外，第一条请求就必须看到完整数据。
- `createTestServer` 复用**同一条步序**（`assemble()`），只去掉 `listen` 与信号，换成测试 env 结算 + `reset()` / `reprovision()`。

`generateOpenApi`（同文件，独立一段）：

```text
→ buildOpenApi({ app: definition.app, routes: definition.routes })   // 纯投影，到此结束
```

**两个入口各写各的步序**：共用的是「一步怎么做」（`buildStores` / `registerCore` / `registerRoutersOn` 等单步函数），不是「跑哪几步」。没有 `phase` / `mode` / 跳过集参数。

### 7.2 关闭序 ✅

`app.close()`（或装配失败回滚）触发 `registry.close()`：

```text
stopRefresh()            // 清掉 config 自动重跑定时器
→ disposeUnits:
    services   逆声明序
    clients    逆声明序
    configs    逆声明序
    stores     逆声明序
```

- **为什么是「层逆序 + 层内逆声明序」**：后声明的东西可能依赖前面的；service 的 `dispose` 可能还要发一次外部调用（clients 仍在），也可能还要落库（stores 仍在）。
- **单元级错误吞掉**：每个单元的 `dispose` 失败 `log.error` 后继续，一个坏单元不会挡住其它清理。
- **`close()` 幂等**：`closed` 标记保证重复调用只执行一次。

### 7.3 复位（测试）✅

`reset()` **没有选项**，唯一职责是「回到装配后的基线」：

```text
assertCleanableEnvironment(env.ENV)
→ cleanStores()               // store 声明序，整体清空声明了 clean 的 store
→ cleanSeeds({ skipStores })  // 跳过已整体清空的 store 下的 seed，其余按标记回滚
→ runReadyTasks()             // 基线任务必须幂等
→ runSeeds()                  // 预置数据是基线的一部分
→ configRefresh.refresh()     // 无论有没有 seed 都刷一次；整条路径只刷新一次
```

清理依据由 store 自己的能力决定，调用方不需要、也不应该选：

| store | 怎么清 | 运行期 / 手工写入 |
| --- | --- | --- |
| 声明了 `clean` | 整体清空它拥有的全部数据 | **清空** |
| 没有 `clean` | 它的 seed 按标记精确回滚（没写 `clean` 的 seed 残留） | **保留** |

- **同库多文件必须串行**（`fileParallelism: false`）：整体清空会删掉别的文件正在用的数据；复位期间也不应有在途请求。
- **每步都是真实 IO**，所以**不是 `beforeEach` 的默认动作**：推荐文件级装配一次（`beforeAll`），用例靠唯一数据隔离；只有断言基线 / 全局数据的用例才 `reset()`。
- **没写 `clean` 就不会被清**：store 漏写 `clean` → 它走 seed 兜底，手工数据残留；seed 也没写 `clean` → 这份数据完全残留。这是该单元自己缺 `clean`，不是 `reset()` 的行为问题。
- **不重跑 `init()`**：限流桶、进程内缓存这类内存态拨不回去——要清它们用 `reprovision()`。
- `reprovision()`：`cleanStores()` → `cleanSeeds({ skipStores })` → `app.close()` → 用**同一份 env 快照**重新装配，返回**新对象**（旧 `app` / 视图全部失效）。
- 清理必须**在 close 之前**：连接一断就清不了——这条顺序决定了它只能是「一个入口里的一个步骤」。

### 7.4 测试入口 `createTestServer` ✅

`createTestServer(server)` 是 `startServer` 的**测试同构体**，差别只有三处：

| 差异 | 理由 |
|---|---|
| **装配前的 env 结算 + 闸门** | 会清数据的行为必须在校验之后；这层保护不能由各仓决定「要不要」 |
| **不 listen** | 用 `app.inject()`；占端口让重跑 / 并行互相踩 |
| **返回 `reset()` / `reprovision()`** | 用例间复位必须走同一套闸门与装配路径 |

**测试 env 结算与闸门（全部内置在 `loadEnvironment({ mode: 'test' })` 里）**：

```text
loadEnvironment({ mode: 'test' })        // .env.dev < .env < .env.local < .env.test < .env.test.local
→ assertCleanableEnvironment(ENV)        // ENV ∈ { development, test }，空值不放行
→ assertTestDatabaseSchema(DATABASE_URL) // 连接串必须存在，schema 必须以 _test 结尾
→ 返回本次装配的 env 快照
```

这三步是**同一个函数**，不是「先调 A 再调 B」的约定：测试入口拿到的任何 env 都已经过闸门，不存在「只加载、不校验」的调用方式。闸门函数本身不导出，也不回显连接串（含密码，且错误文本常被原样贴进 issue / CI 日志）。

- **测试连接串只来自 env 文件**：`.env.test`（可提交）声明测试库的 `DATABASE_URL`，`.env.test.local` 做本机覆盖。没有第二个变量（如 `TEST_DATABASE_URL`），也不从应用连接串派生——加载路径只有 `loadEnvironment()` 一条。
- **两道闸门**：测试入口环境闸门（只允许可清理环境）+ schema 闸门（`DATABASE_URL` 的 schema 必须以 `_test` 结尾；连接串为空同样拒绝）。这两道闸门约束测试与清理，不约束生产 seed。
- **不改写 `process.env`**：env 快照只属于本次装配；`entries.test.ts` 有回归用例。
- **无 override 参数**：测试要替换依赖时**改组合，不改装配**（换一份 `defineServer` 传入 stub 单元）。一旦允许覆盖，测试就绕过了生产接线，绿得没有证明力。
- **测试支撑的出口**：装配层 `createTestServer`；工具进程与直连工厂的测试直接调 `loadEnvironment({ mode: 'test' })`（**单独的闸门 / 派生函数不导出**，也没有包装函数）。运行期工具进程仍用 `loadRuntimeEnvironment()`。

**未来目标（未定案，不得当作规格）**：单元层测试入口 `createTestStore` / `createTestService`，以及基于 `routes` 元信息的类型化测试客户端 `TestServer.api`。两者当前都不存在，实现前以本节现有行为为准。

### 7.5 启动日志：结构与过程 ✅

**logger 归框架内部，与 env 同一性质**：`createFastify(env, service)` 里建 pino；`LOG_LEVEL` 是唯一能影响它的 env；`redact` 固定。没有 logging 单元、没有 config 键、没有插件、没有开关——业务代码不创建 logger、不注入 logger、不换 transport。单元 / 插件拿到的是同一实例派生的 `ctx.log`，路由拿 `request.log`；`LoggerLike` 只是方法形状的类型，公共契约里没有「怎么建」。

**输出格式：按 `ENV` 自动二选一，业务无开关**。字段永远是同一套，只有渲染不同：

| `ENV` | 格式 | 用途 |
|---|---|---|
| `development` / `test` | `pino-pretty`（自动启用；`colorize` 只在 TTY 下开） | 本地开发与 vitest：可读、按字段对齐，不需要任何配置 |
| 其他（`production` / 未设置 / 其他值） | pino 默认 NDJSON：一行一条完整 JSON | Loki + Grafana 采集；**不 pretty、不加颜色、不换行** |

- **判定只看 `ENV`**：`development` / `test` → pretty，其余（含未设置）→ NDJSON；不看 `NODE_ENV`、CI 标志或 TTY（TTY 只决定 pretty 是否上色）。
- **生产采集格式锁定 JSON Lines**：一行一条完整 JSON 写 stdout，`msg` 不写多行文本；开发用的可读格式不进入采集链路。
- **`pino-pretty` 是框架自带依赖**（`dependencies`，不是 devDependencies）——业务仓和 CI 在 test 模式下也要解析得到它，业务不用安装、不用配置。实现用**同进程的 pretty 流**，不起 worker（测试退出时不会挂住事件循环）；要闭嘴只调 `LOG_LEVEL`。
- **保留 pino 默认顶层字段**：`level`（数字）、`time`（epoch ms）、`pid`、`hostname`；不改 `messageKey`、不改 level 形状、不删 base 字段。`service` / `env` 作为**每条日志的 base 字段**由框架写入（`app.service` / `ENV`），调用点不再重复传。
- **信息进字段，不进 `msg`**：`msg` 只放固定的短标签（`[boot] structure` / `[boot] services` / `[module] created`），动态值（`stage` / `unit` / `elapsedMs` / 计数 / `requestId`）一律顶层字段；不把名字、路径、错误信息拼进 `msg`。
- **错误只走 `err`**：`log.error({ err, ... })`，用 pino 标准错误序列化（`type` / `message` / `stack`）；不用 `error` 键，不把堆栈字符串塞进 `msg`。
- **唯一输出通道**：框架与业务统一用 `ctx.log` / `app.log` / `request.log`，不另起 `console.*` 或第三方 logger，采集端只解析一种格式。
- **采集端约定**：Loki 标签只用低基数字段（`service` / `env` / `level`）；`stage` / `unit` / `requestId` 留在日志行里做过滤，**不做 label**。字段名与大小写固定，改名等于让面板失效。

固定字段：

| 字段 | 取值 | 写入方 |
|---|---|---|
| `service` | `app.service` | 框架（logger base） |
| `env` | `ENV` | 框架（logger base） |
| `stage` | `env` / `stores` / `core` / `configs` / `clients` / `services` / `plugins` / `routes` / `ready` / `seeds` / `tasks` / `listen`（另加 `config` / `shutdown`） | 各步 |
| `unit` | `store:database` / `service:todo` / `plugin:auth` | 单元 / 插件明细 |
| `elapsedMs` | 毫秒数（`number`） | 各步 |
| `requestId` | 入站 header 或 `randomUUID` | `LogController` + `request.log` |
| `err` | 错误对象（标准序列化） | 失败路径 |

**两个输出面，先结构、后过程**：装配开始先给「这个服务由什么组成、彼此怎么依赖」，装配与初始化各步再给「现在走到哪、花了多久」。两面都是 `info`，同一次启动里连续输出。

| 面 | 时机 | 一条记录 | 约束 |
|---|---|---|---|
| 结构 | `createUnitRegistry` 之后、任何单元 `create` 之前 | `msg='[boot] structure'`：`service` / `version` / `stores` / `configs` / `clients` / `services` / `plugins` / `routes` | **只读声明**（不读 env / config / 单元值）；层序 + 声明序；**一次一条**，不逐单元刷屏；只有名字 / `uses` / 标记，没有配置值与凭证 |
| 过程 | 每个装配步 | `msg='[boot] <stage>'`：`stage` / `elapsedMs` / 该步计数（`units=3`、`routes=12`…）；`listen` 行带地址；`plugins` 行带各能力的实现来源 | 步名固定：`env` / `stores` / `core` / `configs` / `clients` / `services` / `plugins` / `routes` / `ready` / `seeds` / `tasks` / `listen`；单元明细 `[module] created` / `[module] initialized` 保持 `debug` |

结构行的字段形状（生产下是**单行** JSON，开发 / 测试下同一记录由 pino-pretty 展开；`level` / `time` / `pid` / `hostname` / `env` 这些 base 字段同时存在；关系由每个单元的 `uses` 表达，不画 ASCII 树——一条记录既干净又能按字段查）：

```jsonc
{
  "msg": "[boot] structure",
  "service": "account", "version": "1.0.0",
  "stores":   [{ "name": "database" }, { "name": "rateLimit", "implementedBy": "default" }],
  "configs":  [{ "name": "settings", "uses": ["system"] }],
  "clients":  [{ "name": "gateway", "uses": ["settings"] }],
  "services": [{ "name": "auth", "uses": ["gateway", "permissionService"] }],
  "plugins":  [{ "name": "auth", "source": "builtin" }, { "name": "requestTiming", "source": "user" }],
  "routes":   [{ "method": "POST", "path": "/todo/list", "operationId": "listTodo", "access": "public" }]
}
```

- `rateLimit` 能力键永远写固定名，`implementedBy` 写当前生效实现：`default` 或覆盖单元名；auth 隐藏 service 的来源在插件阶段记为 `default` 或 `modules.auth`。
- `plugins` 的 `source` 区分框架前置（`builtin`）与业务声明（`user`），**顺序就是执行序**；能力行还写明实现来源与后端（`auth=default`、`rateLimit=default/memory`），对应 §8 的启动可见性要求。
- `access` 原样来自路由声明（`public` / 角色 key 数组）。
- 字段名全拼且固定：`service` / `stage` / `unit` / `elapsedMs` / `requestId`。

过程行样例（下面按字段对齐便于阅读，部署时读这一段就知道卡在哪；生产下每条都是一行 JSON，开发 / 测试下由 pino-pretty 渲染）：

```text
[boot] env       ENV=development  API_PORT=8080
[boot] stores    2 units   38ms
[boot] core      5 steps   12ms
[boot] configs   3 units   41ms
[boot] clients   1 unit     6ms
[boot] services  4 units   25ms
[boot] plugins   3 plugins  auth=default  rateLimit=default/memory  3ms
[boot] routes    12 routes  9ms
[boot] ready     31ms
[boot] seeds     2 seeds   17ms
[boot] listen    0.0.0.0:8080  1.4s
```

一条真实记录的形态（采集端收到的就是这一行）：

```json
{"level":30,"time":1763630000000,"pid":1,"hostname":"account-7d9f8b6c5-x2m4p","service":"account","env":"production","stage":"services","units":4,"elapsedMs":25,"msg":"[boot] services"}
```

- **失败只报一次**：入口在每个装配步外面兜住错误，先打一条 `[boot] failed`（`stage` + 出错单元 `unit`，如果有），再回滚并原样抛出；单元内部不重复刷 `error`。
- **`createTestServer` 同两套输出**：结构行 + 阶段行照打（要安静就设 `LOG_LEVEL`），「测试看到的结构」必须与生产同源。
- **`generateOpenApi` 不打这两套**：它连 Fastify 实例都不建，出 spec 路径一条请求都不发；它的结构产物就是文档本身。

---

## 8. 不可动契约（回归红线）

| 契约 | 内容 |
|---|---|
| 响应信封 | 成功 `{ status: 'SUCCESS', message: 'ok', data }`；错误 `{ status: <码>, message, data: null }` |
| 状态码映射 | `UserError`→400、`SystemError`→500、zod→400、序列化→500、未知→500、未匹配路由→404 `NOT_IMPLEMENTED`；**禁止按 `error.type` 细分** |
| 接口契约 | 业务接口默认 `POST`；action 必须是 path 最后一个静态段；集合结果不得夹带额外聚合块。完整规则见 [`api-contract.md`](./api-contract.md) |
| 文档出口 | `GET /system/openapi`（唯一出口；无 UI；原样返回不套信封） |
| 系统路由 | `/`、`/health`、`/system/openapi`、`/system/health`、`/system/info`（框架自动注册，先于业务路由） |
| 错误码字面量 | `NOT_IMPLEMENTED` / `INVALID_INPUT` / `UNKNOWN_ERROR` / `CONFIG_UNAVAILABLE` 等不得重命名 |
| 服务名 | `account` / `expense` / `notice` / `release` / `observai`（权限注册键） |
| 请求 ID | 进日志 + 进响应 header `x-request-id`；不进响应体；日志字段键名全拼 `requestId` |
| 日志 | 由框架内部创建（`LOG_LEVEL` 是唯一入口），业务不创建 / 不配置 / 不替换；输出按 `ENV` 自动选择——`development` / `test` 为 pino-pretty，其余为 pino 默认 JSON Lines（单行、无 pretty / transport）；`service` / `env` 为 base 字段；启动固定输出一条结构行 + 每阶段一条过程行；字段 `stage` / `unit` / `elapsedMs` 固定；错误只走 `err`；凭证打码；失败必须带 `stage`（§7.5） |
| 错误判定 | `UserError.is()` / `SystemError.is()`（品牌守卫），**不用 `instanceof`** |
| 单元可见性 | `ctx` 只含 `uses` 声明过的键；`env` 只属 store / config；路由拿不到 `stores` |
| 声明序 | 同层只能引用前面声明的单元；关闭按层逆序 + 层内逆序 |
| 出 spec | 不构造任何单元、不执行插件、不加载 `.env`、不需要数据库 |
| Prisma | 生成的 client 不得从 common 引用；各仓在 store 单元里自行构造 |
| 权限点 | permission code 留在各服务，common 只提供机制 |
| 内置配置与能力 | `modules.auth` 省略时用默认实现 → 请求期 `AUTH_NOT_CONFIGURED`（500），**没有「缺省放行」分支**；`rateLimit` 用默认实现 → 进程内 memory、只对单副本有效，启动日志必须写明后端与是否被覆盖 |
| 返回值 | `startServer()` 返回**原生 `FastifyInstance`**；不包 `fastify-plugin`、不返回包装对象 |
| 类型增强 | `request.user` / `request.token` / `request.id`、`routeOptions.config.accessControls` 的 `declare module 'fastify'` 由 common 统一提供 |

---

## 9. 迁移要点

一步到位，**不保留兼容层**（旧的 `modules` / `PENDING_MODULES` / `extraPlugins` 不做别名）。

- **通用改造**：每仓写 `server.ts`（`defineServer`：`manifest` + `modules`）+ `index.ts`（`startServer`）+ `build/openapi-gen.ts`（`generateOpenApi`）。删除 `plugins/{response,openapi,cors,schema,cookie,auth}.ts` 与 `config/{config,load-env,global-config}.ts`。
- **数据库 / Redis 句柄 → store 单元**：原来 `resources` 里构造的 Prisma / Redis / cache 客户端搬进 store 单元（`ctx.env` 读连接串，`init` 建连，`dispose` 断开）；数据初始化与清理搬进 seeds。
- **`globalConfig` → config 单元**：每份配置一个 `defineConfig({ name, create })`；消费方从 `ctx.config` 改成 `ctx.configs.<name>`。
- **外链客户端 → client 单元**：地址 / 凭证来自配置的客户端收进 client 单元（无则省略 `clients`）。
- **`services` 对象 → service 单元**：每个 service 一个 `defineService`；原来的 `init()` / `dispose()` 方法保留为单元的同名钩子。
- **功能中间件 → plugin / 配置 / 内置能力**：`cors` 收进 core；auth 写成独立模块导出的 `defineAuth({ uses?, provider })` 并登记到 `modules.auth`；rateLimit 用 `override: rateLimit` 接管 store（§5.2），**不再有 `createAuthPlugin` / `createRateLimitPlugin`**。其余 `app.use(...)` / `addHook(...)` 的注册逻辑搬进 `definePlugin({ name, setup })`，顺序由 `plugins` 数组决定。
- **路由 → `defineRouter`**：每条路由一个 `defineRouter({ method, path, operationId, summary, access, uses?, request?, response, handler })`；`access` 取代旧的 `accessControls` 字符串数组，角色写 `roles` key。
- **权限契约自注册收归框架（§5.2）**：删除各仓自写的权限提取与对 account SDK 的注册调用，改由框架在 `onReady` 无条件调用 `AuthService.registerOpenApi`。
- **鉴权提供方实现改由业务注入**：各仓在独立文件导出 `defineAuth({ uses?, provider })`，用 `uses` 声明 account client / 权限 service 等依赖，provider 提供 `verify` / 可选 `registerOpenApi`，再由组合根登记到 `modules.auth`；`account` 自身走进程内实现。
- **后台资源仓**：queue consumer / cron 经 service 的 `init()` / `dispose()` 承接。
- **测试数据改走 store `seeds`**（§4.8）：把散落在 `test/prisma.ts` / `helpers/database/reset.ts` / `beforeEach` 里的清库与灌样本逻辑搬成 seed 模块，列进所属 store 的 `seeds`。文件级装配一次，用例靠唯一数据隔离。
- **必须同步改造的调用点**：`prisma.config.ts`、`test/global-setup.ts`、`test/prisma.ts`、`scripts/seed-*.ts` 改调 `loadRuntimeEnvironment()`；`vitest.config.ts` 不再做 env / 数据库结算，只保留 `API_PORT=0`。
- **迁移注意（行为变更）**：① 日志**始终开启且输出口径固定**（结构行 + 阶段行，§7.5）：`development` / `test` 自动 pino-pretty，其余输出 JSON Lines；需注入 `LOG_LEVEL`，业务仓不接 logger；② `cors` 开始读配置，迁移前核对各环境 `cors` 行；③ 配置**不再是启动期快照**（Proxy 活视图 + 节拍刷新），管理端写完配置要立刻生效时调 `refreshConfig(app)`；④ 同层 service 可以互相依赖，但**只能向前**。
- **落点顺序**：`M0`（common 落地）→ `M1`（`release` + `notice`）→ `M2`（`expense` + `observai`）→ `M3`（`account`）。每仓独立 PR，不跨仓合批。

---

## 10. 决策记录

### 10.1 现行裁定

1. **`identity` 身份块**：`service` / `title` / `version` 放在 `defineServer({ manifest: { identity } })`，不进入任何 config 单元；权限注册键 / 缓存前缀 / 日志标签均非 env 派生，且 `generateOpenApi` 不构造 config 也需要它。`version` 必填、无默认。
2. **config 的调用由框架固定**：首份装配期一次 + 内部节拍（`DEFAULT_CONFIG_REFRESH_INTERVAL_MS = 60_000`）+ 手动 `refreshConfig`；`defineServer` 不提供任何旋钮。
3. **core 锁定，其余可替换**：core = `schema` / `response` / `cookie` / `cors` / `openapi` / `requestId` / `logging`；auth 通过 `defineAuth({ uses?, provider })` 登记到 `modules.auth`，并由内核编译为隐藏 `AuthService`；rateLimit 通过 `override: rateLimit` 接管 store。二者调用点与语义固定。
4. **core 无参数面**：`CoreOptions` 已删除，`docPath` / `specVersion` / `requestId` 配置 / `logging` 开关一律不下位。
5. **错误只给稳定码，框架不承载文案**：`message` 仅在错误自带时透出，否则回落兜底文案；文案归前端 / i18n。
6. **配置自动刷新的最终口径**：原子替换 + 稳定深层 Proxy + 单飞 + 首份失败致命 / 自动重跑 fail-open / 手动刷新 rethrow；定时器 `unref()`。不含变更通知、订阅、`onConfigChange`、公共 `readConfig` 访问器。config 工厂读的库表由业务维护（框架决定「进程什么时候看到它」，业务决定「库里的值是什么」）。
7. **文档出口收到 `/system/openapi`，删除 UI**：文档是机器可读契约，包信封就不是合法 OpenAPI；消费方是 `api-gen`，没有人在浏览器里看。路由**不隐藏自己**（文档即权限目录）。
8. **公开接口不得输出内部配置**：`GET /system/info` 永远不返回管理员账号 / 内部列表。
9. **`auth` 只有实现配置**：`modules.auth` 用 `defineAuth({ uses?, provider })` 只声明 `verify` / 可选 `registerOpenApi`；凭证 cookie 名由 config `server.cookieNames` 决定。`client` / `cookieNames` / `skip` / `mapError` / `registerPermissions` / `defaultLimit` / `CorsMiddlewareOptions` 等行为开关一律不给，框架固定提取、跳过、错误归类与权限目录语义。
10. **权限目录只从 OpenAPI 文档提取 + 强制所有路由声明 schema**：`installRouteSchemaGuard` 在 `onRoute` 校验 `operationId` / `summary` / `description` / `tags` / `x-roles`，只按**方法**排除 HEAD / OPTIONS；`defineRouter` 自动满足，手写路由用 `createRouterSchema`；`createRouterSchema` 不补默认 `tags`。
11. **两个入口各写各的步序**：单步函数可以共用，「跑哪几步」必须写在入口里；没有 `phase` / `mode` / 跳过集，也没有入口标记（出 spec 不装插件，副作用随能力消失）。
12. **预置数据走 store 的 `seeds`**：`defineStoreSeed` 模块列进 store 定义；`deps` 只排顺序；`runSeeds` / `cleanSeeds` 是内部步骤；`reset()` 回到基线（不是空库）；`reprovision()` 才重置内存态。
13. **权限声明改为「角色 key 数组 + `manifest.roles`」**：路由只写 key，元数据服务级声明一次；`x-roles` 非数组（含旧对象形状）归一为 `[]`。
14. **单元模型取代槽位模型**（2026-11-20）：四层单元 `stores → configs → clients → services` + `plugins` + `routes`；单元是「声明 + 数组」，不是工厂返回对象。环境连接归 store，运行期配置归 config 单元，功能中间件归 plugin。旧的 `resources` / `middlewares` / `routers` 槽位、`defineResource`、`ResourceUnit`、`ServicesShape`、`MiddlewareUnit`、`Live<T>` / `ResourcesView` / `ClientsView` 全部删除。
15. **声明序即依赖序**：`uses` 是单元引用数组；同层只能引用前面声明的单元；可见性在类型与运行期双重约束。因此同层 service **可以**互相依赖（取代旧决策「services 禁止互依」），但依赖方向必须与数组顺序一致。
16. **装配期五条不变量**（`validateDefinition`）：每层名唯一（`rateLimit` 与内部 `auth` 均不能被普通单元占用）/ `uses` 层合法 / 同层向前 / 插件名唯一且不能引用 store 且引用必须在本次定义内 / seed 图（唯一、存在、无环）。
17. **插件是功能中间件的唯一归属**：`setup(app, ctx)` 拿到 `app` 做注册；`onReady` 是启动后副作用的唯一位置；`uses` 不能含 store；出 spec 不执行插件。
18. **`generateOpenApi` 不构造任何单元**：不跑 stores / configs / clients / services / plugins / seeds，不加载 `.env`；路由注册期不得读取视图（规则 C）。
19. **数据清理分两层，都叫 `clean`**：`store.clean` 整体清空它拥有的全部数据（优先，`reset()` / `reprovision()` 调用，不可与同库并行）；所属 store 没有 `clean` 时才退回 `seed.clean` 按标记精确回滚。`reset()` 没有选项，唯一职责是「回到装配后的基线」。没写 `clean` 的部分不会被清。`config` / `client` / `service` 没有 `clean`：配置靠重跑，内存态靠 `reprovision()` 重新装配。
20. **auth 归 `modules.auth`，rateLimit 保留能力单元 + 自动前置 plugin**：`defineAuth({ uses?, provider })` 是普通配置对象，provider 只声明 `verify` / 可选 `registerOpenApi`，内核内部编译成固定键 `auth` 的隐藏 service；不接受 `defineService` 产物，`modules.services` 也不能占用 `auth` 名。`rateLimit` 继续导出为 store 能力单元，通过 `override: rateLimit` 接管，覆盖单元名只影响日志。auth / rateLimit 两个内置 plugin 仍由框架前置为 auth → rateLimit → 业务插件，`generateOpenApi` 不执行它们。
21. **logger 是框架内部对象，日志分「结构 / 过程」两个面，格式按 `ENV` 自动选择**（2026-11-20）：与 env 同级，由 `createFastify(env, service)` 建好（`LOG_LEVEL` 是唯一旋钮），没有 logging 单元 / 配置键 / 插件 / 开关；业务只用 `ctx.log` / `request.log`。`development` / `test` 自动用 `pino-pretty`（同进程流，不额外配置）；其余环境输出 pino 默认 NDJSON（单行、无 pretty / transport），保留 `level` / `time` / `pid` / `hostname`，`service` / `env` 作为每条日志的 base 字段，错误只走 `err`——这套格式直接供 Loki + Grafana 面板采集，因此字段名与形状不得按环境或按仓变化，**只有渲染方式随 `ENV` 变**。装配开始打一条 `[boot] structure`（层序、`uses`、能力实现来源、插件执行序、路由与 `access`，只读声明），此后每步一条 `[boot] <stage>`（`info`，带 `elapsedMs` 与计数），单元明细留 `debug`；失败由入口记一次 `[boot] failed`（带 `stage` / `unit`）后回滚并原样抛出。
22. **`operationId` 使用固定顺序并阻断不合规目录**：格式为 `<ActionFamily><SelectScope?><OwnerType?><ResourceSingular><Qualifier?>`；`SelectScope` 只能是 `Self` / `Any` / `Shared` / `Inherited`，`OwnerType` 只能是 `User` / `Organization` / `System`，资源名必须单数。标准动作优先；语义更准确的领域动作允许使用，但 action 必须与 path 最后一个静态段一致，不能为了标准化改成含义更宽的动作。`User` / `Organization` 归属必须显式带 `SelectScope`；指定某一个主体使用 `Any`，具体目标由 pathParams 表达。`All` 容易被理解为一次操作全部资源，统一使用 `Any` 表示授权边界内任意匹配的资源。`Target` / `All` / `Delegated` / `SharedOut` 以及旧 `CurrentUser` / `SpecifyUser` / `SpecifiedUser` / `ForUser` / `Me` 不再使用。权限目录注册前执行 common 校验，命名不合规或重复直接阻断启动；完整规范见 `product/specs/operation-id.md` 与 `product/specs/api-contract.md`。

### 10.2 已被取代的裁定（只作历史，不得照着实现）

| 原决策 | 原口径 | 为何不再成立 |
|---|---|---|
| 旧 3 | `services` 禁止相互依赖 | 现行允许同层向前依赖（§4.2 / 10.1-15） |
| 旧 7 / 17 / 18 / 28 | `resources` 统一引导 + `ConfigContext<R>` + 七槽位恒定 + `clients` 槽位 | 被四层单元取代（§4 / 10.1-14） |
| 旧 7 / 8 / 19 / 23 / 28 的附带项 | `ctx.disposer` / `registerClassifyError` / `Awaited<R>` 归一 / 关闭八步 | ctx 视图由 `uses` 生成，错误翻译归单元，关闭改为逐层逆序 dispose |
| 旧 9 | `configure(app)` 逃生口 | 需要挂第三方插件时写进 plugin 的 `setup` |
| 旧 10 / 12 | 中间件对象 / 数组、`MiddlewareUnit`、`middleware[i]` 日志名 | 改成 `plugins` 数组 + `[plugin] setup` 日志 |
| 旧 11 / 24 / 25 | `createAuthMiddleware` / `createCorsMiddleware` / `createRateLimitMiddleware` | `cors` 归 core；auth 归 `modules.auth`；rateLimit 保留可覆盖 store 能力（§5.2），中间件形态不再保留 |
| 旧 16 | 装配期依赖守卫 + 专用错误码 | 由 `validateDefinition` 的五条不变量取代 |
| 旧口径的「单元生命周期 `cleanup()`」 | 把用例复位挂到单元上 | 复位 = `seed.clean()`（软）/ `store.clean()`（硬）+ 重放 seed（§7.3） |
| 旧 `permissions` 形状 | `permissions: { roles, grants }` 对象 | `manifest.roles` + 角色 key 数组（§5.3） |

---

## 11. 文档维护约定

> 面向本文本身的维护规则，防止「已否决方案」以活规格形式残留、误导落地。

1. **本文是唯一活规格**。方案一旦被否决或取代，直接删除对应内容（类型定义、字段表、代码块、步骤清单、报错文案都不留）；仍然有效的结论改写成现行口径，历史由 git 保存，不在仓库里保留历史提案目录或存根。
2. **已删除概念不得以活规格出现**。凡属已裁定删除者（槽位模型 `resources` / `middlewares` / `routers`、`defineResource` / `ResourceUnit` / `ResourcesView` / `ClientsView` / `Live<T>` / `ServicesShape` / `MiddlewareUnit` / `MiddlewareEntry` / `ServerConfig<R, C, CL, S, E>` / 分阶段 `ResourcesContext` / `MiddlewareContext` / `RouterContext` / `ServiceContext<R, C, CL>` / `TestServer.config` / `TestServer.resources` / `ctx.disposer` / `registerClassifyError` / 关闭八步 / `createTestServiceContext` / `ServerModule` / `ModuleAssembly` / `CoreOptions` / `DEFAULT_VERSION` / `messages` / `mapStatus` / `configure(app)` / `defaultMiddlewares` / 公共 `readConfig` / `configRefresh` 旋钮 / `dependsOn` / `cleanup()` / `createProviderAuthMiddleware` / `AccountClient` / `createPrismaDatabaseModule` / `auth` 的 `verify` / `skip` / `mapError` / `registerPermissions` / 自建路由注册表 / `createRouterSchema` 默认 `tags` / `@taicode/common-server/app` 子路径 / `bootServer` / `phase` / `attachServerEntry` / 旧 `permissions: { roles, grants }` 形状，等），只能以「已删除 / 已否决 / 不得声明」的**陈述**出现，**不得**出现在代码块、类型签名或表格的规格列中。
3. **结论变更要改口径，不要双份并存**。若某结论被推翻，**直接改结论本身**并注明现行做法，不得让同一文件里旧结论与新注记并存、自相矛盾。§10.2 是唯一的「被取代」清单，只写一句话结论与指向。
4. **落地状态必须标**。新增或改写章节时按 ✅ / 🚧 标注；🚧 的能力不得写成现在时。未定案的方向只在对应章节用一句话「未来目标」带过，不得写成规格或验收依据。
5. **本文的修改单独提交并推送**（不区分分支；改完即 push，其它机器要能读到）。
