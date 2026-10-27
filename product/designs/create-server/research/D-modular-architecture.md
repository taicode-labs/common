# 调研 D：模块化装配与数据层（`database` 模块）

范围：`@taicode/common-server/app` 的 `defineServer()` **模块化装配**形态；数据层 `database` 模块（**默认 Prisma 实现**）的端口契约；以及「为什么默认实现可以用 Prisma」的四仓同构证据。
目标：为用户拍板原则——「**框架可以模块化，不需要的模块可以不注册，需要覆盖实现的模块可以自己代码覆盖，这样就可以支持非 Prisma 类型的数据库**」——落定 **模块契约 / 默认模块集 / 跳过与覆盖语义 / 数据层端口** 四件事。

> 行号来自 `account` / `expense` / `notice` / `release` 四仓当前工作区实测（`grep -n`）。
> 四个服务仓**全程只读**，本次未改动任何服务仓文件。
> ⚠️ 本文**替代**早前作废的中间稿（`D-database-hook.md`，主张「`mapDatabaseError` 唯一形态 / 否掉传递 Prisma 命名空间」）。**那版结论已被用户否决**，勿再引用；本目录不再保留该文件名。

> 注：本文的「模块化装配」提案（`ServerModule` / `modules` / `dependsOn` 拓扑校验）最终未采纳——现行设计已删除 `ServerModule`，改为 `middlewares` 有序数组 + `services` 对象，装配期只保留 `SERVICE_DEPENDENCY_NOT_ALLOWED` 守卫（`../design.md` §3.3 / §4 / §5.3）；本文 §5 的 `database` 端口与 `createPrismaDatabaseModule` 已被采纳（`../design.md` §3.2）。

---

## 1. 结论（先行）

1. **模块化装配**：`defineServer()` 是模块化装配器，不是写死的骨架。每个模块是具名单元（`name`），可贡献「初始化步骤实现 / Fastify 插件 / hook / 关闭逻辑」；**骨架 15 步顺序不可被模块打乱**，模块只能填进既定槽位。
2. **默认模块集**（common 提供）：`env` / `database` / `redis` / `context` / `response` / `cors` / `schema` / `rate-limit` / `auth` / `openapi`。
3. **跳过 / 覆盖语义**：`modules: { database: false }` → **不注册**、整段跳过；`modules: { database: 自定义模块 }` → **整体覆盖**；未知模块名 / 重复注册 → **装配期报错**。
4. **数据层 `database` 模块**：**Prisma 是默认实现**，common **允许依赖 Prisma 类型**；但**生成的 client（各仓 `@prisma/generated/*`）不可从 common 引用**，必须由各仓经**模块参数**注入；错误分类用**各仓自己那份**命名空间（跨包 `instanceof` 不可靠，见 design 决策 #9）。非 Prisma 栈**不注册默认模块**，注册自己的 `database` 模块（同一 port）——「支持非 Prisma 数据库」靠**模块替换**达成。
5. 早前「`mapDatabaseError` 作为顶层唯一 hook」「否掉 Prisma 命名空间」的结论**作废**：错误分类内化为 `database` 模块的 `classifyError`；Prisma 命名空间由各仓经模块参数注入（**不再禁止**）。

---

## 2. 模块契约

```ts
/** 模块可贡献的四类东西；同名槽位即「装配位」 */
export interface ServerModule<O = unknown> {
  /** 具名单元：装配期校验「键 == name」「不重复」「在默认模块集内」 */
  name: string

  /** ① 初始化步骤实现：key = design §4.1 的 15 步步骤名（只能填既定槽位） */
  steps?: Partial<StepImplementations>

  /** ② Fastify 插件：注册进第 7 步 registerCorePlugins */
  plugins?: FastifyPluginAsync[]

  /** ③ 生命周期 hook：见 design §4.2 */
  hooks?: Partial<ServerHooks>

  /** ④ 关闭逻辑：命中 design §5 的 7 步 */
  shutdown?: Partial<ShutdownImplementations>

  /** 模块级选项（各模块自定，如 database 的 PrismaClient / PrismaNamespace） */
  options?: O

  /** 依赖的其它模块名：装配期做拓扑校验与注册顺序检查 */
  dependsOn?: string[]
}
```

**硬约束**（写入契约，装配期强制）：

- 骨架 **15 步顺序不可打乱**：模块**只能填既定槽位**，**不得新增步骤、不得重排、不得改变 §4.1 的依赖偏序**（`initGlobalConfig` 先于 `initClients`、`backgroundWorkers` 先于 `registerRouters` 等）。
- 模块间依赖用 `dependsOn` 声明；装配期发现「依赖的模块被 `false` 跳过」则报错，而不是运行时才炸。
- `defineServer()` 返回**原生 Fastify 实例**（design 决策 #2、#3 不变）。

---

## 3. 默认模块集（common 提供）

| 模块名 | 职责 | 落位槽位 |
|---|---|---|
| `env` | `loadEnvFiles()` 分层加载（独立导出，在骨架之前调用） | 骨架之前 |
| `database` | 数据层端口，**默认 Prisma 实现**（§5） | 3、5、6、§5-7 |
| `redis` | Redis 客户端 + `dispose` | 4、§5-6 |
| `context` | 请求级日志（复用 `context/createContext`） | 7 |
| `response` | 成功 + 错误 + 404 信封 | 7 |
| `cors` | CORS 插件 | 7 |
| `schema` | zod compiler（account 形态） | 2 |
| `rate-limit` | 限流插件 | 7 |
| `auth` | 下游鉴权骨架（只封机制，权限点留各服务） | 7、11 |
| `openapi` | openapi 基座 + `/reference` | 7 |

> 模块名是**封闭集合**（上表十项）。不在此列的名字在装配期报错（§4）。

---

## 4. 跳过 / 覆盖语义

| 写法 | 语义 |
|---|---|
| 未在 `modules` 出现 | 注册**默认实现** |
| `modules: { database: false }` | **不注册**该模块；其占用的步骤**整段跳过**（例：`database:false` ⇒ 跳过第 3/5/6 步与 §5-7） |
| `modules: { database: MyDatabaseModule }` | **整体覆盖**：契约相同（同名、同贡献面）即可换实现 |
| 未知模块名（不在十项内） | **装配期报错**：`Unknown module "xxx". Allowed: env, database, redis, context, response, cors, schema, rate-limit, auth, openapi` |
| 重复注册（同键出现两次 / 覆盖体 `name` 与键不符） | **装配期报错**：`Module "xxx" registered twice` / `Module key "xxx" != module.name "yyy"` |
| `dependsOn` 指向被跳过的模块 | **装配期报错**：`Module "xxx" depends on "yyy" which is disabled` |

> 报错发生在 `defineServer()` **装配阶段**（返回 promise resolve 之前），不拖到 `listen` 才炸。

---

## 5. 数据层 `database` 模块

### 5.1 端口（任何实现只要满足它即可整体替换）

```ts
export interface DatabaseModule<Db = unknown> {
  name: 'database'
  /** 步骤 3：建立连接。默认 Prisma 实现 = new PrismaClient(...) */
  createClient(params: {
    config: ConfigModule
    postgresConfig: unknown
  }): Db | Promise<Db>
  /** 错误分类：命中 → SystemError('DATABASE_ERROR', …)；未命中 → null（落回 UNKNOWN_ERROR 兜底） */
  classifyError(error: unknown): SystemError | null
  /** §5-7：释放连接。默认 = db.$disconnect() */
  dispose?(db: Db): Promise<void>
}
```

### 5.2 common 提供的默认实现：Prisma

```ts
/**
 * ⚠️ 生成的 client（各仓 @prisma/generated/*）不可从 common 引用，
 *    必须由各仓经参数注入；classifyError 也只认各仓自己那份命名空间。
 */
export function createPrismaDatabaseModule(params: {
  /** 各仓生成的 client 构造函数 */
  PrismaClient: new (...args: any[]) => unknown
  /** 各仓生成的命名空间（instanceof 判定用；跨包 instanceof 不可靠，决策 #9） */
  PrismaNamespace: {
    PrismaClientKnownRequestError: new (...a: any[]) => unknown
    PrismaClientUnknownRequestError: new (...a: any[]) => unknown
    PrismaClientValidationError: new (...a: any[]) => unknown
    PrismaClientInitializationError: new (...a: any[]) => unknown
    PrismaClientRustPanicError: new (...a: any[]) => unknown
  }
  /** 可选：operation 标签（默认对齐 design §2.3 的统一口径；不传则用 common 默认集） */
  operationLabels?: Partial<Record<
    'known' | 'unknown' | 'validation' | 'initialization' | 'rustPanic', string
  >>
}): DatabaseModule
```

### 5.3 三条边界（逐条落实）

| # | 边界 | 落法 |
|---|---|---|
| 1 | **common 允许依赖 Prisma 类型** | Prisma 是标准技术选型，不必为避嫌把它从 common 里剔干净；默认 `database` 模块即 Prisma 实现 |
| 2 | **生成的 client 不可从 common 引用** | `@prisma/generated/*` 是各仓产物（各自 tsconfig alias），只能由各仓经**模块参数**注入（`createPrismaDatabaseModule({ PrismaClient, PrismaNamespace })`）；错误分类（`instanceof` / 判码）**必须用各仓自己那份命名空间**——跨包 `instanceof` 不可靠（决策 #9） |
| 3 | **非 Prisma 栈 = 整块替换** | 不注册默认模块，注册自己的 `database` 模块（同 port）：`defineServer({ …, modules: { database: createDrizzleDatabaseModule({ db }) } })`。「支持非 Prisma 数据库」靠**模块替换**达成，而不是把 Prisma 从 common 里剔干净 |

### 5.4 为什么默认实现可以用 Prisma（四仓同构证据）

四家 `response.ts` 的 Prisma 错误分支**逐行同构**：同一个 `import`、同一串 5 个分支、同一套 500 `SystemError('DATABASE_ERROR', …)` 出口、同一分支顺序（Known → Unknown → Validation → Initialization → RustPanic）：

| 仓 | `import` Prisma | Known | Unknown | Validation | Initialization | RustPanic |
|---|---|---|---|---|---|---|
| account | `response.ts:1` | `:82` | `:105` | `:123` | `:141` | `:158` |
| expense | `response.ts:3` | `:86` | `:107` | `:126` | `:145` | `:163` |
| notice | `response.ts:3` | `:86` | `:107` | `:126` | `:145` | `:163` |
| release | `response.ts:1` | `:72` | `:91` | `:108` | `:125` | `:141` |

（文件均为各仓 `packages/server/source/plugins/response.ts`；每支均 `new SystemError('DATABASE_ERROR', {…}, error.message)` → HTTP 500。）

**唯一漂移**是 `operation` 字面量（下），只影响日志与 `context.operation`，不影响状态码——故默认实现可**统一口径**，也可由各仓经 `operationLabels` 保留原字面量：

| 仓 | Known | Unknown | Validation | Initialization | RustPanic |
|---|---|---|---|---|---|
| account | `ClientKnown`(`:85`) | `ClientUnknown`(`:108`) | `PrismaClientValidation`(`:126`) | `PrismaClientInitialization`(`:144`) | `PrismaClientRustPanic`(`:161`) |
| expense | `ClientKnown`(`:89`) | `ClientUnknown`(`:110`) | `ClientValidation`(`:129`) | `ClientInitialization`(`:148`) | `RustPanic`(`:166`) |
| notice | `ClientKnown`(`:89`) | `ClientUnknown`(`:110`) | `ClientValidation`(`:129`) | `ClientInitialization`(`:148`) | `RustPanic`(`:166`) |
| release | `ClientKnown`(`:75`) | `ClientUnknown`(`:94`) | `ClientValidation`(`:111`) | `ClientInitialization`(`:128`) | `RustPanic`(`:144`) |

**结论**：Prisma 错误处理在四仓是**同一机制、零语义分歧**（只有日志标签漂移）。这正是「把 Prisma 作为 `database` 模块**默认实现**」的依据——机制上提进 common、由默认模块承担，业务与生成 client 仍留各仓。

### 5.5 业务侧「直接判码」是独立需求，天然仓内（与模块无关）

除错误处理器外，业务代码直接读 Prisma `code` 的调用点均在各仓、不经 `response.ts`，**任何模块形态都不会、也不应上提**：

| 仓 | 位置 | 判定 |
|---|---|---|
| notice | `modules/system/setup.service.ts:87` | `instanceof Prisma.PrismaClientKnownRequestError && code === 'P2002'` |
| release | `modules/system/setup/service.ts:101` | `code === 'P2002'` → `UserError('SYSTEM_ALREADY_INITIALIZED')` |
| expense | `modules/wallet/credit/service.ts:55` | `code === 'P2002'` |
| expense | `modules/wallet/credit/service.ts:97` / `:112` | `code === 'P2025'` |
| account | `modules/user/invitation/service.ts:75` | `error?.code !== 'P2002'`（幂等 upsert） |

---

## 6. 落地清单

### 6.1 common 侧（`packages/server/source/app/`）

- 新增 `ServerModule` 契约、默认模块集、`modules` 装配入口；装配期校验（未知名 / 重复 / `name` 不符 / 依赖被跳过）。
- 新增 `createPrismaDatabaseModule({ PrismaClient, PrismaNamespace, operationLabels? })`，实现 `DatabaseModule` port。
- `response` 模块的错误处理主流程保留**位置不变**：`UserError.is()` / `SystemError.is()` / zod 校验 / 序列化错误之后、`UNKNOWN_ERROR` 兜底之前，改调 `database.classifyError(error)`：

  ```ts
  const dbError = modules.database?.classifyError?.(error)
  if (dbError) return reply.code(500).send(createErrorResponse(dbError))   // 仍 500，不变
  ```

- **不新增对 `@prisma/generated/*` 的 import**；生成的 client 一律经模块参数注入。

### 6.2 各服务侧（P3 落地时）

对四家逐仓：

1. `defineServer({ …, modules: { database: createPrismaDatabaseModule({ PrismaClient, PrismaNamespace: Prisma }) } })`，`PrismaClient` / `Prisma` 来自本仓 `@prisma/generated/client`。
2. 从 `response.ts` 删掉 5 段 Prisma 分支（连 `import { Prisma }`，若因此变为未使用），错误处理器改由 common 骨架接管。
3. 若要保留本仓 `operation` 字面量，传 `operationLabels`；不传则统一到 common 默认集（对齐 design §2.3「抽进 common 时统一」）。
4. 业务侧判码调用点（§5.5 五处）**不动**。

### 6.3 非 Prisma 栈

```ts
defineServer({ …, modules: { database: createDrizzleDatabaseModule({ db: drizzleClient }) } })
```

只需满足 `DatabaseModule` port；`redis` / `response` / 等其余模块不受影响。

---

## 7. 开放项

- `operationLabels` 默认值待定：统一到 common 口径（推荐，修 design §2.3 的 R5 漂移）还是逐仓保留——**不影响契约**，可由各仓按需覆盖。
- `classifyError` 是否需要 `async`：暂无仓需要，**定为同步**；未来若出现异步判定再以独立变更扩展（不预留 `Promise` 以免误用）。
- 端口是否需要 `healthCheck()`（`$queryRaw SELECT 1`）：当前 15 步骨架未用，**暂不加入**；若 P1 后确需可加为非必填。
