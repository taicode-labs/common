# 服务运行时与 API 层拆分（思考记录）

> 状态：**思考记录，未裁定**（2026-11-16）。本文不是规格，规格仍以 `../design.md` 为准。
> 记录内容：一次关于「是否解构 Fastify、把服务模块流程与 HTTP 标准化流程分成两层」的讨论，以及同类开源框架调研。
> 触发背景：`cors` 零配置与 `rateLimit` 全局默认规则收敛之后，回头审视框架边界。

---

## 0. 结论先行

1. **拆分在概念上成立**，这条缝在工厂层已经存在：`stores → config → clients → services` 的工厂本身不认识 Fastify。但**装配上下文还没有分开**——`BootContext` 同时携带 `app` / `instance`，而所有 `build*` 步骤都收它作参数；这是拆分的主要返工点（§2.4）。
2. **server 的公开面保持不变**：业务仍然只看到 `defineServer` / `startServer` / `generateOpenApi` / `createTestServer`，避免「标准姿势」分裂成两套搭法；共享内核由 `@taicode/common-base/boot` 提供，是内部实现与跨端复用面。
3. **消费方已出现**：web 的 `ServiceRegistry` + `Service` 机制将由同一个内核替换（见 `N4-boot-shared-kernel.md`）。因此第 1 层不再只是「概念分层」，目标形态是 `@taicode/common-base/boot` 的同构内核；server 的公开 API 保持不变。
4. **`services` 之间允许依赖，但不推荐**——已落实到 `design.md`（D8 / §4.1 / §4.3 / §10-3）。

---

## 1. 目标复述（讨论中确认）

设计目标（`design.md` §1）不变：

> 把 5 个服务仓重复的 Fastify 启动骨架、横切能力、配置加载抽进 `@taicode/common-server`，让每个服务**声明一个服务**，而不是**组装一个服务器**。

在此基础上补充两条：

- **标准模式**：同一件事只有一种写法。不提供第二套注册协议、第二种依赖边、第二个逃逸口。
- **依赖干净**：`env → stores → config → clients → services → assemble` 是唯一方向；槽位只能引用排在它前面的产物。

拆分的动机不是「多一种用法」，而是让「核心模块流程」与「HTTP 标准化流程」在**代码结构上**也互相看不见，从而在机制上保证上面两条。

---

## 2. 现状盘点：缝已经存在

### 2.1 已经与 Fastify 无关的部分

以下文件/步骤**运行期**不依赖 Fastify，只处理槽位、生命周期与配置（`build*` 步骤的**入参类型**仍是 `BootContext`，所以类型上仍间接引入 Fastify——这是 §2.4 的返工点之一）：

| 位置 | 职责 |
|---|---|
| `core/env.ts` | dotenv 分层加载、env 归一化 |
| `core/unit.ts` | `defineStore` / `defineClient` / `defineService` |
| `core/runtime/context.ts` | 分阶段 ctx、`ConfigAccess` 深层 Proxy、`readConfigKey`、旁表（P3 从 `boot/context.ts` 拆出） |
| `core/runtime/lifecycle.ts` | 单元 `init` / `clean` / `dispose` 编排（P4 移动） |
| `core/runtime/shutdown.ts` | 四阶段关闭序（P4 移动） |
| `core/runtime/steps.ts` | `buildStores` / `buildConfig` / `buildClients` / `buildServices`、`runReadyTasks`、`buildShutdownFlow`（P3 从 `boot/steps.ts` 拆出） |
| `core/test-support/testdata.ts` | `testdata/` 发现与装载（拿到 `env + stores + log`） |

四个工厂的入参也刻意不含 `app`：

```
stores(ctx)   = env
config(ctx)   = env + stores
clients(ctx)  = stores + config
services(ctx) = stores + config + clients
assemble(ctx) = app + log + config + clients + services
```

也就是说，**「服务模块处理流程」已经是一段完整、可独立执行的装配**；`assemble` 只是它的下游消费者。

### 2.2 与 Fastify 耦合的部分

`core/` 下 import `fastify` 的 15 个文件中，属于 HTTP 语义的有：

| 位置 | 职责 |
|---|---|
| `core/assemble.ts` | `createFastify` / `createDocumentFastify` / `registerCore` |
| `core/entries.ts` | `defineServer`（含 `Assemble` 类型）、`startServer`、`generateOpenApi` |
| `core/api/signal.ts` | `SIGTERM` / `SIGINT` → `app.close()`（P4） |
| `core/api/steps.ts` | `registerCoreStep` / `registerSystemRoutesStep` / `runAssemble` 等 API 装配步骤（P3 从 `boot/steps.ts` 拆出） |
| `core/modules/{context,cookie,logging,openapi,request-id,response,schema,system-routes,permission-operations}` | 信封、错误映射、守卫、文档、请求上下文 |
| `core/types.ts` | `AppInstance`（`FastifyInstance` + zod provider）、`ServerContext`、`Assemble` |
| `core/test-support/test-server.ts` | `app.inject` / `app.ready` / `app.close` |
| `core/server-context.ts` | 根实例侧表（插件读 `ServerContext` 的桥） |
| `plugins/*` | `cors` / `auth` / `rateLimit` |

### 2.3 现有分层里真正的耦合点

| 耦合 | 现状 | 拆分时要处理的方式 |
|---|---|---|
| `services.auth` | 第 1 层槽位里的键，但 `AuthClient` 是第 2 层契约；`AuthGate` 在 `types.ts` 里直接引用它 | 由 **`defineServer`（组合层）** 施加 `AuthGate`；第 1 层只接收任意 `services` 对象，不认识 auth |
| HTTP 配置键 | `server.cookieNames` / `server.domain` / `rateLimit` 由 HTTP 插件在请求期读取 | 对第 1 层保持不透明（`config` 是 `unknown` 视图），由第 2 层按需读 |
| `ctx.config` 代理 | 位于 `runtime/context.ts`，与 HTTP 无关 | 归第 1 层 |
| `ServerContext` | 同时包含 `app`（HTTP）与 `services`（模块） | 拆成 `RuntimeContext`（层 1）与 `ServerContext extends RuntimeContext + { app }`（层 2） |

### 2.4 文件级归属（2026-11-16 盘点）

**层 1：服务运行时**

| 文件 | 说明 |
|---|---|
| `core/env.ts` | env 加载 / 归一化，零依赖 |
| `core/unit.ts` | `defineStore` / `defineClient` / `defineService` |
| `core/runtime/context.ts` | 分阶段 ctx、`ConfigAccess`、`readConfigKey`；旁表以 runtime 为键（P1）；P3 从 `boot/context.ts` 拆出 |
| `core/runtime/lifecycle.ts` | `initUnits` / `cleanUnits` / `disposeUnits`（P4） |
| `core/runtime/shutdown.ts` | 四阶段关闭顺序（P4） |
| `core/runtime/steps.ts` / `core/runtime/reset.ts` | `resolveAppEnv` / `build*` / `runReadyTasks` / `buildShutdownFlow`；复位顺序（P3） |
| `core/test-support/database.ts` / `environment.ts` / `testdata.ts` | 测试库闸门、env 结算、`testdata/` 装载 |

**层 2：HTTP 标准化**

| 文件 | 说明 |
|---|---|
| `core/assemble.ts` | `createFastify` / `createDocumentFastify` / `registerCore` / `registerDocumentCore` |
| `core/api/signal.ts` | `SIGTERM` / `SIGINT` → `app.close()`（P4） |
| `core/api/steps.ts` / `core/api/context.ts` | `createApiBootContext` / `createDocumentApiBootContext`、`registerCoreStep` / `registerDocumentCoreStep` / `registerSystemRoutesStep` / `registerDocumentSystemRoutesStep` / `runAssemble` / `runDocumentAssemble` / `installShutdownHook`、`createServerContext`（P3） |
| `core/server-context.ts` | 根实例侧表（插件读 `ServerContext`） |
| `core/type-augment.ts` | `request.ctx`、`accessControls`、`rateLimit` 等 Fastify 类型增强 |
| `core/modules/context` / `cookie` / `logging` / `openapi` / `request-id` / `response` / `schema` / `system-routes` | HTTP 信封、守卫、请求上下文、文档、路由 |
| `core/modules/identity` / `permissions` | 把身份块 / 角色声明挂到 `app` 上（Symbol 侧表） |
| `core/modules/permission-operations` | 从 OpenAPI 文档提取权限目录 |
| `core/modules/auth-provider` | `AuthClient` 契约（仅 Layer 2 使用） |
| `plugins/*` | `cors` / `auth` / `rateLimit` |

**共享 / 需要拆分**

| 文件 | 拆法 |
|---|---|
| `core/types.ts` | 已拆（P2）：槽位 / 定义 / 单元 / env / logger / `RuntimeDefinition` → `core/runtime/types.ts`（不 import Fastify）；`AppInstance` / `ServerContext` / `Assemble` / `AuthGate` / `Server` / `OpenApiDocument` 留在 `core/types.ts`，并 re-export 运行时类型保持既有导入路径 |
| `core/test-support/test-server.ts` | 复位四步中的「清单元 → 重放基线 → 重放 testdata → 重跑 config」→ 层 1 的 `Runtime.reset()`；`app.ready` / `inject` / `close` 留在组合层 |
| `core/index.ts` | 公开面由组合层决定，不按层拆出口 |

**组合层**

`core/entries.ts`（`defineServer` / `startServer` / `generateOpenApi`）与 `plugins/preset.ts` 的调用点。组合层可以同时 import 两层，是唯一允许「双向知道」的地方。

**四个真正的返工点**（其余都是移动文件）：

1. **`BootContext` 带着 `app` / `instance`**，而所有 `build*` 步骤都收它作参数——即使这些步骤只用到 `server` / `env` / `log`。已拆成 `RuntimeBootContext`（层 1）与 `ApiBootContext extends RuntimeBootContext`（层 2）。命名为 `ApiBootContext` 而不是 `HttpBootContext`：core 面向的是「服务如何被暴露」，HTTP 只是 API 层当前的第一种实现，非 HTTP 传输（worker / CLI）不需要这个派生上下文。
2. ~~**旁表以 `app` 为键**（`registerConfigRefresh` / `getConfigRefresh` / `registerFrameworkCleanup` / `runFrameworkCleanups`）——层 1 没有 `app`，键要换成 runtime 对象或内部 token。~~ 已完成（P1）：键是 runtime 上下文对象；`app → runtime` 别名只存在于组合层的 `getApiConfigRefresh`。
3. **logger 借自 `app.log`**——层 1 不能创建 Fastify，因此要么由组合层注入 `LoggerLike`，要么层 1 自带 logger 工厂（见 §3.4）。
4. **`types.ts` / `steps.ts` / `test-server.ts` 是混合文件**——不能靠移动目录完成，必须先拆类型与函数。

---

## 3. 两层边界草案

### 3.1 第 1 层：服务模块运行时

**输入**：`ServerDefinition`（`app` 身份块 + `stores` / `config` / `clients?` / `services` / `roles`）。
**输出**：一个已初始化的模块图（`env` / `log` / `stores` / `config` / `clients` / `services` / `onReady` 基线）。

包含：

- env 加载与固定约定键；
- 四个槽位工厂、`SlotGate` 形状校验；
- 单元生命周期（声明序 `init`、正序 `clean`、倒序 `dispose`、`classifyError` 收集）；
- 配置自动刷新（60s 节拍、原子替换、深层 Proxy 活视图）；
- 关闭编排（四阶段）；
- `testdata/` 装载（脚本拿到已初始化的运行时）；
- 测试复位中的「清单元 → 重放基线 → 重放 testdata → 重跑 config」四步（不涉及 `app`）。

**约束**：不 import `fastify`，不出现 `app`，不读 HTTP 配置键。

### 3.2 第 2 层：API 标准化（当前实现：Fastify / HTTP）

**输入**：第 1 层的运行时产物 + 业务 `assemble`。
**输出**：一个已 `ready()` / `listen()` 的 Fastify 实例，或一份 OpenAPI 文档。

包含：

- `createFastify`（`ZodTypeProvider`、`trustProxy`、logging、request-id）；
- 响应信封与错误映射（`UserError`→400 / `SystemError`→500 / zod→400 / 存储分类器→500）；
- 路由 schema 守卫（强制 `x-permissions`）；
- 请求上下文 `ctx` 装饰；
- 系统路由（`/` / `/health` / `/system/*`）；
- OpenAPI 生成；
- `cors` / `auth` / `rateLimit` 预设与固定顺序；
- 业务 `assemble` 的调用点；
- `listen` 与信号处理；
- 测试侧 `inject` / `ready` / `close`。

**约束**：不直接读 `stores` 做业务数据访问；只能通过运行时产物里的 `services` 或框架自己的接线（系统路由 / 权限注册）使用运行时。

### 3.3 交接面

```ts
// 第 1 层
interface RuntimeContext<Env, Stores, Config, Clients, Services> {
  env: AppEnv<Env>
  log: LoggerLike
  stores: SlotView<Stores>
  config: Awaited<Config>          // 稳定 Proxy
  clients: SlotView<Clients>
  services: SlotView<Services>
  onReady(task: () => Promise<void>): void
}

async function createRuntime(definition, { log }): Promise<Runtime>

// 第 2 层
async function attachApi(runtime, server): Promise<FastifyInstance>
```

两个入口函数（`startServer` / `createTestServer`）都只是这两步的组合：

```ts
const runtime = await createRuntime(server)       // 层 1：建好世界
const app = await attachApi(runtime, server)      // 层 2：把世界接到 API 上
await app.listen(...) / app.inject(...)
```

约束：

- **层间交接给全量**（包含 `stores`），第 2 层再决定向业务暴露哪一份裁剪视图；
- **业务 `assemble` 的视图保持现状**（`app` / `log` / `config` / `clients` / `services`，不含 `stores` / `env`），除非另有决策；
- 第 2 层对槽位的要求（如 `auth`）由**组合层的 `defineServer`** 施加类型闸门（`AuthGate`），第 1 层只接收任意 `services` 对象；
- 两个入口的步序**仍然各写各的**（`design.md` §10-27 的裁定），拆分不引入「表 + phase 参数」的 `bootServer`。

### 3.4 交接契约（细化）

```ts
// ── 层 1：服务运行时 ─────────────────────────────
interface RuntimeDefinition<Env, Stores, Config, Clients, Services> {
  app: AppIdentity
  roles?: readonly PermissionRoleDefinition[]
  stores: StoresFactory<Stores, Env>
  config: ConfigFactory<Stores, Config, Env>
  clients?: ClientsFactory<Stores, Config, Clients>
  services: ServicesFactory<Stores, Config, Clients, Services>
}

/** 层间交接：全量（含 env / stores）；业务 assemble 拿到的仍是裁剪视图 */
interface RuntimeContext<Env, Stores, Config, Clients, Services> {
  readonly env: AppEnv<Env>
  readonly log: LoggerLike
  readonly stores: SlotView<Stores>
  readonly config: Awaited<Config>      // 稳定 Proxy 活视图
  readonly clients: SlotView<Clients>
  readonly services: SlotView<Services>
  onReady(task: () => Promise<void>): void
}

interface Runtime<Env, Stores, Config, Clients, Services> {
  context: RuntimeContext<Env, Stores, Config, Clients, Services>
  /** 测试复位：单元 clean + 框架自有状态清理 + 基线重放 + testdata 重放 + config 重跑 */
  reset(): Promise<void>
  /** 生产关闭：flushBackground → services → clients → stores（各阶段逆序） */
  dispose(): Promise<void>
}

async function createRuntime(
  definition: RuntimeDefinition<...>,
  options: { log: LoggerLike },          // logger 由组合层注入，见下
): Promise<Runtime<...>>
```

```ts
// ── 层 2：HTTP ──────────────────────────────────
/** 业务 assemble 的视图：保持现状，不含 env / stores */
interface ServerContext<Config, Clients, Services> {
  readonly app: AppInstance
  readonly log: LoggerLike
  readonly config: Awaited<Config>
  readonly clients: SlotView<Clients>
  readonly services: SlotView<Services>
  onReady(task: () => Promise<void>): void
}

type Server = RuntimeDefinition<...> & {
  assemble(ctx: ServerContext<...>): void | Promise<void>
}

async function attachApi(
  runtime: Runtime<...>,
  server: Server,
): Promise<FastifyInstance>
```

四个需要明确的点（P1 已落地前两项）：

1. **logger 归属**：采用**组合层注入**。`createRuntimeBootContext(definition, env, log)` 接收 `LoggerLike`；`createApiBootContext` 先建 Fastify（不 listen），把 `app.log` 传进去；worker / CLI 传自己的 logger。层 1 因此不引入 `pino` 依赖，顺序上也不需要「先有 HTTP 才有日志」。
2. **旁表键**：`registerConfigRefresh` / `registerFrameworkCleanup` 已改为以 **runtime 上下文对象**为键；插件由 `runAssemble` 同时拿到 `app` 与 `runtime`，登记时用 `runtime`。测试若只有 `app`，用组合层的 `getApiConfigRefresh(app)`（内部有 `app → runtime` 别名表，不参与层 1 逻辑）。
3. **`generateOpenApi` 不经过 `createRuntime`**：出文档路径本来就没有 config / services，它只需要层 2 的最小 Fastify + `registerDocumentCore` + 文档 `assemble`。拆分不得把「文档路径必须有运行时」变成新前提。
4. **共享内核的命名**：一旦提取到 `base/boot` 并与 web 共用，API 里不再用 `stores`（web 的 store 是状态容器）。共享层用 `module` / `service`；server 的 `stores` 只作为槽位别名保留（N4 §2.3）。

### 3.5 `AuthGate` 归组合层，而不是「适配器声明要求」

上一版草案提出「API 层声明自己对槽位的要求」，实现上会引入一套 requirement DSL 或泛型交叉。更简单的做法：

- `createRuntime` 的类型只要求四槽位的基本形状（`SlotGate`），不认识 `auth`；
- `defineServer`（组合层）在 `RuntimeDefinition` 之上施加 `AuthGate<Services>` 与 `assemble` 签名；
- `AuthClient` / `auth-provider` 只被层 2 与组合层 import。

代价是 `defineServer` 不能算层 1 的 API；但业务本来就只接触 `defineServer`，这与「公开面唯一」一致。

---

## 4. 讨论中确认/修正的口径

### 4.1 `services` 之间允许依赖，但不推荐

修订前 `design.md` 把它写成了硬禁止：

- D8：「`services` **不得相互依赖**」；
- §10-3：「事实前提：我们的 service **不允许相互依赖**」，删除 `dependsOn` 的理由也建立在这条前提上。

讨论结论：**允许，但不推荐**。理由：

- creator 的设计本来就是「依赖在构造时显式传入」，框架看到一个扁平对象，**没有办法**限制 service 之间的关系；
- 框架不提供 `dependsOn` / 拓扑排序，所以依赖必须在**调用期解析**（或惰性取用），不能在 `init` 里假设对方已就绪；
- 循环依赖不被禁止，但**没有任何顺序保证**：`init` 按声明序、`dispose` 按倒序，互相依赖时很容易「先销毁被依赖者」。

对文档的影响（**已落实**，2026-11-16）：

- D8、§4.1、§4.3 与 §10-3 已改为「允许但不推荐」，并写明「依赖必须调用期解析、循环依赖无顺序保证」；
- 删除 `dependsOn` 的裁定**不变**，理由改为「不提供排序机制，因此依赖不能建立在初始化顺序上」。

### 4.2 业务 `assemble` 能否拿到 `stores`

现状是**不能**（`ServerContext` 只有 `app` / `log` / `config` / `clients` / `services` / `onReady`），设计理由写在 §4.2：「装配期只能穿过 service，绕不过层直连数据层」。

讨论中没有裁定是否放开，只确认了三种解释的归属：

| 「app 里能拿到 store」的主语 | 含义 | 结论 |
|---|---|---|
| 业务 `assemble` | 放开 `ctx.stores` | 改不变量，需要显式决策 |
| API 层内部（插件 / 系统路由 / OpenAPI） | 通过侧表或交接对象拿到全量上下文 | 可以，不影响业务视图 |
| 层间交接对象 | 携带 `stores` 交给第 2 层 | 应该如此，第 2 层再裁剪 |

倾向：**层间给全量，业务视图保持裁剪**。

### 4.3 不采用「把 Fastify 插件完全交给用户手动组合」

讨论中评估过这个方向，结论是不采用：

- 它会把「标准模式」降级为「约定」：每仓的注册样板、顺序、限流状态归属、reset 时漏清的计数会重新长回来；
- 这正是 `design.md` §10-38 花一整条决策删掉的东西（三行样板 × 五个仓 = 一条永远不同步的约定）；
- 若未来真的需要「可替换的 API 层」，正确做法是拆出第 2 层适配器，而不是把插件装配交给业务。

---

## 5. 开源调研：有没有类似的分层

调研对象分两类：**DI 容器 + 生命周期的服务运行时**，以及**broker + transport 的服务框架**。

| 框架 | 核心抽象 | 生命周期 | HTTP 的位置 | 与本设计的对照 |
|---|---|---|---|---|
| **NestJS** | module / provider + IoC 容器 | `onModuleInit` → `onApplicationBootstrap` → `onModuleDestroy` → `beforeApplicationShutdown` → `onApplicationShutdown`，关闭逆序 | HTTP 是「适配器」之一；`NestFactory.createApplicationContext` 可在**不监听端口**的情况下跑完整容器（CLI / worker） | 最接近「第 1 层可独立运行」的证明：同一份 DI 与生命周期既服务 HTTP，也服务 worker；代价是装饰器 + 反射 + 较重的容器 |
| **AdonisJS** | IoC 容器 + service providers | `register → boot → start → ready → shutdown`，每个阶段对**所有 provider** 跑完再进下一阶段 | `start` 阶段注册路由；`ready` 在 HTTP 开始接受连接后（或 Ace 命令 `run` 前）执行；provider 可按环境（`web` / `console` / `repl`）过滤 | 分阶段 provider 与「HTTP 与 CLI 共用容器」的思路可直接借鉴；我们的四槽位相当于把 provider 阶段固定成数据流 |
| **Effect（TS）** | `Layer` / `Context` / `ManagedRuntime` | `Layer` 构造期声明依赖；`acquireRelease` / `addFinalizer` 管资源释放；`Layer.launch` 让整层存活到中断 | 完全不关心传输；示例里 `HTTPServer` 只是一个普通服务 | 与「运行时 = 依赖图 + 作用域」最纯粹的表达；但它引入 effect 系统与新的编程范式，不适合作为本框架的实现基础，只借鉴「构造期接线 + 作用域释放」 |
| **LoopBack 4** | Application Context + Booter | `configure → discover → load` 三阶段，之后 `app.boot()` → `app.start()` | Controller booter 负责 HTTP；其他 booter 负责 model / repository / datasource / service | 「发现」作为独立阶段值得参考；本设计明确**不做目录约定扫描**（显式槽位），只借鉴「boot 与 start 分离」 |
| **Moleculer** | Service Broker + Transporter + Service | `created` / `started` / `stopped`；mixin 组合 | HTTP 是一个独立服务（`moleculer-web` API Gateway），挂在 broker 之上 | **最接近本提案的两层结构**：核心是服务网格，HTTP 只是网关；但它以远程调用/服务发现为中心，本设计是单进程库，不需要 registry / transporter |
| **Kratos（Go）** | `kratos.New` Application 持有多个 `Server`（transport） | 应用统一 `Run()`，集中优雅关闭 | `http.Server` / `grpc.Server` 可同时挂载，业务代码在 `internal/service`，middleware 独立 | 直接证明「应用宿主 transport」的模型；可借鉴「一个应用挂多个传输、关闭集中」；不借鉴 protobuf 代码生成 |
| **Encore.ts** | 服务 + 代码内声明基础设施 | 由平台/运行时管理 | API 是服务导出的类型化函数，框架负责路由与校验 | 声明式程度更高（连数据库/队列都声明），与「服务仓自己构造 stores」不同；借鉴「一份模型同时驱动本地与生产」 |
| **fastify-autoload** | 目录扫描 + 插件封装 | 无自有生命周期 | 就是 Fastify 插件加载器 | 说明「约定式加载」不等于「服务运行时」；本设计保持显式槽位与固定步序 |

### 5.1 归纳出的两种主流形态

1. **DI 容器形态**（NestJS / AdonisJS / Effect / LoopBack）：容器负责构造、注入、生命周期；HTTP 只是适配器。
2. **Broker + Transport 形态**（Moleculer / Kratos）：核心是服务/应用，HTTP 与 gRPC 是并列的传输实现，关闭由应用统一编排。

本设计更接近第 2 种，但用**显式槽位 + 固定步序**替代了服务注册表与运行时 DI。拆分提案本质上就是把第 2 种形态显式化：

```
Service Runtime (layer 1)  ←→  HTTP Transport (layer 2)
```

### 5.2 值得借鉴 / 明确不借鉴

值得借鉴：

- **运行时可以脱离 HTTP 独立运行**（NestJS standalone、Adonis Ace、Kratos 多传输）；
- **生命周期与传输解耦**，关闭集中编排（Adonis shutdown、Kratos `Run()`）；
- **boot 与 start 分离**（LoopBack、Adonis 的 `start` / `ready`）：我们对应「槽位构建 + `onReady` 基线」与「listen」。

明确不借鉴：

- 装饰器 / 反射 / 元数据驱动的 DI（NestJS、LoopBack）：与本仓「显式、可读、零魔法」的取向冲突；
- 目录约定扫描（fastify-autoload、LoopBack booters）：会让「服务有什么」取决于文件位置；
- 服务注册中心 / transporter / 远程调用抽象（Moleculer）：本设计是单进程库，不做分布式；
- 平台化资源声明（Encore）：本仓由服务仓自己在 `stores` 里构造。

### 5.3 OpenAPI 作为硬约束：候选方案对比

判定标准：OpenAPI 是否**一等公民**（同一份 schema 同时承担运行时校验与文档生成）、支持的规范版本、UI、运行时能力（DI / 生命周期）、与现有 Fastify + zod 栈的契合度、维护状态。

| 方案 | OpenAPI 生成 | schema 来源 | 运行时能力 | 维护状态 | 结论 |
|---|---|---|---|---|---|
| **Fastify 5 + `@fastify/swagger` 9 + `fastify-type-provider-zod` 6** | 动态模式从 route schema 生成；OpenAPI 3.0 / 3.1 / 3.2；自动解析 `$ref`；UI 由 `@fastify/swagger-ui` 或 Scalar 另接 | zod（v6 provider 对应 zod 4） | **无** DI / 生命周期（由本框架 core 提供） | 活跃；swagger 插件与 Fastify 5 对齐，nearForm 维护 | **当前采用，保留**：OpenAPI 需求零迁移成本 |
| **Hono + `@hono/zod-openapi`** | 基于 `zod-to-openapi`；3.0 / 3.1；`app.doc()` 出文档；UI 需另配（如 `@hono/swagger-ui`） | zod | 只有中间件，**无 DI / 生命周期** | 活跃维护 | **最合适的第二适配器候选**（若要换 API 层） |
| **NestJS + `@nestjs/swagger`** | 装饰器 + Standard Schema（Zod 4.2+ 原生 JSON Schema）生成；完整 UI | 装饰器 / zod | 完整 DI、生命周期、可脱离 HTTP（standalone application） | 非常成熟 | **唯一可整体替换的候选**，但装饰器 / 反射与「显式标准模式」冲突 |
| **Elysia + `@elysia/openapi`** | 从 route validation schema 生成；Scalar / Swagger UI；旧 `swagger` 插件已弃用 | TypeBox（可用 `mapJsonSchema` 接 Valibot） | 插件 / 生命周期 | 活跃，但 Bun 优先 | **不契合**当前 Node + Fastify + zod 栈 |
| **LoopBack 4** | OpenAPI-first：controller / model 装饰器生成 | 装饰器 + JSON Schema | DI + booters | GA，官方支持至 2028 | 成熟但装饰器 / 目录约定重，**不推荐** |
| **Ts.ED + `@tsed/swagger`** | 装饰器生成 OAS2 / OAS3.0；Swagger UI | 装饰器 | DI / 生命周期 | 维护中，生态小于 Nest | 同类替代，**不优先** |
| **oRPC** | 从 router + routing metadata 生成 3.0 / 3.1 / 3.2 | zod 等 Standard Schema | 无 DI / 生命周期 | 较新（文档未标注稳定级别） | **观察**；不作为直接依赖 |
| **ts-rest** | 契约 + OpenAPI 集成 | zod | 无 DI | **已归档，不再维护（2026-10）** | **排除** |
| **`@asteasolutions/zod-to-openapi`（库）** | 从 zod 生成完整文档；可脱离任何 Web 框架 | zod 4 | 无 | 成熟、活跃 | 只适合做**独立文档层**；会引入第二份路由契约 |
| **Zod 4 `z.toJSONSchema()`** | 只产 JSON Schema（支持 `openapi-3.0` target），**不产完整 OpenAPI 文档** | zod 4 | 无 | 内置稳定 API | 可作为底座，**不能替代文档生成器** |

### 5.4 OpenAPI 约束下的结论

1. **不需要为了 OpenAPI 换框架**：当前 Fastify 方案已经覆盖 3.0 / 3.1 / 3.2、动态生成、`$ref`、UI 可选，且 schema 与运行时校验同源。换成 Hono / Elysia 只会得到「同样能力 + 迁移成本」。
2. **若必须整体替换**：只有 NestJS（以及相近的 LoopBack / Ts.ED）成熟到可以直接用；代价是装饰器 / 反射 / 约定扫描，与本设计「显式、零魔法、标准模式」直接冲突，且 core 的守卫、信封、权限目录都要重写。
3. **若目标是 API 层可替换**：Hono + `@hono/zod-openapi` 是最佳第二适配器；oRPC 可观察但不宜现在依赖；ts-rest 已归档，排除。
4. **不要解耦「OpenAPI 生成」与「路由声明」**：用 `zod-to-openapi` 单独维护文档，会造出第二份路由契约，直接破坏「文档即权限目录」的单一来源原则（§10-26）。
5. **OpenAPI 的短板不在引擎，在 spec 质量**：见 §5.5。

### 5.5 当前实现的 OpenAPI 差距（与选型无关，可直接补）

- **securitySchemes 只声明了 `bearerAuth`**，但内置 auth 实际接受 `Authorization: Bearer`、`Authorization: apikey-*` 与 cookie；spec 缺 apikey / cookie 两种来源。
- **全局 `security: [{ bearerAuth: [] }]` 没有按路由覆盖**：声明 `NoLoginRequired` 的公开路由在文档里仍显示需要登录，调用方会按错误的方式集成。
- **固定 OpenAPI 3.0.3**：`@fastify/swagger` 已支持 3.1 / 3.2，可按需升级（注意 zod 的 `target` 与 3.0 的 nullable 差异）。
- **缺少标准错误响应声明**：400 / 500 信封、限流拒绝（当前映射 400、`status: TOO_MANY_REQUESTS`）都没有落到 `responses` 里。
- **没有文档 UI**（有意为之：console 消费 spec）；若需要，可直接接 `@fastify/swagger-ui` 或 `@scalar/fastify-api-reference`，不需要改框架结构。

---

## 6. 收益与成本

### 6.1 收益

- **非 HTTP 进程可复用同一套运行时**：队列 worker、定时任务、CLI 工具可以通过 `createRuntime(definition)` 拿到已初始化的 `stores` / `config` / `services`，不必复制装配代码；
- **边界可被机制检查**：层 1 禁止 import `fastify`、禁止出现 `app`，可以用 lint / 依赖图测试锁住；
- **测试可以分层**：层 1 的生命周期 / 配置刷新可以脱离 Fastify 测；层 2 的 HTTP 契约可以在一个假运行时上测；
- **概念清晰**：`env → stores → config → clients → services` 的说明不再需要同时解释 Fastify。

### 6.2 成本

- **两处步序需要保持同步**：`startServer` 与 `createTestServer` 各自组合两层，拆分后组合点变多；
- **交接类型增多**：`RuntimeContext` / `ServerContext` / 适配器契约；
- **`auth` 的层级归属**由组合层 `defineServer` 施加 `AuthGate` 解决（§3.5），但代价是 `defineServer` 不属于层 1；
- **抽象只有一个实现**：没有 worker 消费方时，第 1 层的公共 API 是纯成本；
- **公开面风险**：如果第 1 层被导出，就会诱导业务写「非 HTTP 的第二种搭法」，与标准模式目标冲突。

---

## 7. 建议与决策门

### 7.1 决策门（已关闭）

消费方已明确：**web 的 `ServiceRegistry` / `Service` 将由同一内核替换**（N4）。因此按「有消费方」的路径推进——先完成 server 内部拆分，再提取 `base/boot` 并迁移 web。队列 worker / CLI 仍是潜在消费方，但不再是前置条件。

### 7.2 两种落法

**A. 内部分层（P0–P4 的过渡阶段）**

- `source/core/runtime/`（层 1）与 `source/core/api/`（层 2）目录边界；
- 新增依赖图测试：
  - `runtime/**` 不得 import `fastify`；
  - `runtime/**` 不得 import `http/**`；
  - `http/**` 只能通过 `RuntimeContext` 使用层 1；
- 公开面不变；`design.md` 增加一节「运行时 / 传输」说明与依赖图。

**B. 共享内核（P5–P6 的目标形态）**

- 内核住 `@taicode/common-base/boot`（`base` 的 `exports` 已支持 `./*` 子路径）；
- 公共形状：`defineModule` / `BootDefinition` / `BootScope` / `boot()`；server 的 `defineStore` / `defineClient` / `defineService` 作为槽位别名保留；
- server 包保留 `defineServer` / `startServer` / `generateOpenApi` / `createTestServer`，内部调用 `base/boot`；`RuntimeBootContext` 持有 `BootScope`（四个槽位 = 四个 stage）；
- web 适配器用同一内核提供 `BootProvider` / `useModule` / `useScopedModule`，旧 `ServiceRegistry` 已删除；
- 仍需保证业务写服务时只看到 `defineServer`（server）或 `BootProvider`（web）一套姿势。详见 N4。

### 7.3 下一步

1. ~~修正 `design.md` 的「services 禁止依赖」口径（§4.1）~~ —— 已完成（2026-11-16）；
2. ~~盘点并标注层 1 / 层 2 文件归属~~ —— 已完成（§2.4）；
3. ~~定义 `RuntimeContext` 与适配器契约~~ —— 草案见 §3.4 / §3.5；logger 已定为组合层注入；
4. ~~拆 `BootContext`：引入 `RuntimeBootContext` / `ApiBootContext`，把 `build*` 与生命周期步骤的类型收窄~~ —— 已完成（P0，2026-11-16，运行期行为零变化）；
5. ~~把框架旁表（config 刷新 / framework cleanup）的键从 `app` 改为 runtime~~ —— 已完成（P1，2026-11-16）；logger 改为注入；
6. ~~拆 `types.ts`、`steps.ts`、`test-server.ts`~~ —— 已完成（P2 / P3，2026-11-16）；复位逻辑收进 `runtime/reset.ts`；
7. ~~把 `boot/lifecycle.ts` / `boot/shutdown.ts` / `boot/signal.ts` 归入 `core/runtime/` 与 `core/api/`，加依赖图测试~~ —— 已完成（P4，2026-11-16）；`boot/` 目录已删除；
8. ~~提取 `@taicode/common-base/boot` 内核，server adapter 接入~~ —— 已完成（P5a + P5b，2026-11-16）：`RuntimeBootContext` 持有 `BootScope`，四个槽位映射为 stages；
9. ~~web adapter 重建 Provider / hooks，迁移服务后删除 `ServiceRegistry`（N4 的 B0–B5）~~ —— 已完成（P6，2026-11-16）。

### 7.4 迁移阶段与验收

| 阶段 | 动作 | 验收 |
|---|---|---|
| **P0** | 只改类型：`RuntimeBootContext` / `ApiBootContext`，`build*` 步骤收窄入参 | ✅ 已完成（2026-11-16）：`tsc` 通过；运行期行为零变化 |
| **P1** | 旁表改键；logger 由组合层注入 | ✅ 已完成（2026-11-16）：`test-server` 25 条（含 `reset()` / 配置刷新）全绿 |
| **P2** | 拆 `types.ts`（层 1 类型 / 层 2 类型） | ✅ 已完成（2026-11-16）：`core/runtime/types.ts` 不 import `fastify` / `fastify-type-provider-zod`；109 条测试通过 |
| **P3** | 拆 `steps.ts`（运行时步骤 / API 步骤）、`test-server.ts`（`resetRuntime` / API 测试对象） | ✅ 已完成（2026-11-16）：`core/runtime/steps.ts` / `reset.ts`、`core/api/steps.ts` / `context.ts` 独立；109 条测试通过 |
| **P4** | 目录移动 + 依赖图测试 | ✅ 已完成（2026-11-16）：`boot/` 删除；`runtime/boundary.test.ts` 断言 import 图不含 `fastify`、`fastify-type-provider-zod`、`api/**`；110 条测试通过 |
| **P5** | 提取 `@taicode/common-base/boot` 内核；server adapter 接入 | ✅ 已完成（2026-11-16）：内核 10 条测试；四个槽位映射为 stages、`RuntimeBootContext` 持有 `BootScope`；server 110 条测试全绿 |
| **P6** | web adapter 重建 Provider/hooks，迁移服务，删除 `ServiceRegistry` | ✅ 已完成（2026-11-16）：`services/service` 删除；signin 迁移；web 135 条测试通过 |

**最低验收线**：`createRuntime(definition, { log })` 能在不创建 Fastify 的情况下跑完 `stores → config → clients → services` 的 `init`，并支持 `reset()` / `dispose()`；`RuntimeContext` 类型上没有 `app`。

---

## 8. 待决问题

1. ~~是否存在真实非 HTTP 消费方？~~ —— 已定：web 的 `ServiceRegistry` 迁移是首个消费方（N4）；
2. 业务 `assemble` 是否放开 `ctx.stores`？（§4.2）
3. ~~`RuntimeContext` 是否包含 `env`？~~ —— 已定：层间交接包含 `env`，业务视图不包含（§3.4）；
4. ~~`AuthGate` 的归属~~ —— 已定：由组合层 `defineServer` 施加，层 1 不认识 auth（§3.5）；
5. ~~logger 归属~~ —— 已定：组合层注入 `LoggerLike`（API 层传 `app.log`），层 1 不依赖 pino（§3.4）；
6. `createTestServer` 归「组合层」还是层 2？层 1 是否需要自己的测试入口？
7. ~~包边界~~ —— 已定：内核进 `@taicode/common-base/boot` 子路径；server 包保持唯一公开入口（N4）。

---

## 附：参考链接

- NestJS Lifecycle events: <https://docs.nestjs.com/fundamentals/lifecycle-events>
- NestJS Standalone applications: <https://docs.nestjs.com/standalone-applications>
- AdonisJS Service providers: <https://docs.adonisjs.com/guides/concepts/service-providers>
- Effect Layers / ManagedRuntime: <https://effect.website/docs/requirements-management/layers/>
- LoopBack 4 Booting an application: <https://loopback.io/doc/en/lb4/Booting-an-Application.html>
- Moleculer architecture: <https://moleculer.services/docs/0.14/architecture>
- Moleculer API Gateway: <https://moleculer.services/docs/0.14/moleculer-web.html>
- Kratos: <https://github.com/go-kratos/kratos>
- Encore.ts docs: <https://encore.dev/docs/ts>
- fastify-autoload: <https://github.com/fastify/fastify-autoload>
- @fastify/swagger: <https://github.com/fastify/fastify-swagger>
- fastify-type-provider-zod: <https://github.com/turkerdev/fastify-type-provider-zod>
- Hono + zod-openapi: <https://hono.dev/examples/zod-openapi>
- @hono/zod-openapi: <https://github.com/honojs/middleware/tree/main/packages/zod-openapi>
- Elysia OpenAPI plugin: <https://elysiajs.com/plugins/openapi.html>
- NestJS OpenAPI: <https://docs.nestjs.com/openapi/introduction>
- Ts.ED Swagger: <https://tsed.dev/tutorials/swagger.html>
- LoopBack 4: <https://github.com/loopbackio/loopback-next>
- oRPC OpenAPI: <https://orpc.dev/docs/openapi>
- ts-rest: <https://github.com/ts-rest/ts-rest>
- zod-to-openapi: <https://github.com/asteasolutions/zod-to-openapi>
- Zod JSON Schema: <https://zod.dev/json-schema>
