# 调研 D：模块化装配与数据层（`database` 模块）

范围：`@taicode/common-server/app` 的 `defineServer()` **模块化装配**形态；数据层 `database` 模块（**默认 Prisma 实现**）的端口契约；以及「为什么默认实现可以用 Prisma」的四仓同构证据。
目标：为用户拍板原则——「**框架可以模块化，不需要的模块可以不注册，需要覆盖实现的模块可以自己代码覆盖，这样就可以支持非 Prisma 类型的数据库**」——落定 **模块契约 / 默认模块集 / 跳过与覆盖语义 / 数据层端口** 四件事。

> 行号来自 `account` / `expense` / `notice` / `release` 四仓当前工作区实测（`grep -n`）。
> 四个服务仓**全程只读**，本次未改动任何服务仓文件。
> ⚠️ 本文**替代**早前作废的中间稿（`D-database-hook.md`，主张「`mapDatabaseError` 唯一形态 / 否掉传递 Prisma 命名空间」）。**那版结论已被用户否决**，勿再引用；本目录不再保留该文件名。

> 注：**本提案已被否决，整篇仅作否决理由的调研记录。** 其中的「模块化装配」提议（`ServerModule` / `modules` / 依赖拓扑校验）未被采纳：现行设计已删除 `ServerModule`，改为 `middlewares` 有序数组 + `services` 对象，装配期只保留 `SERVICE_DEPENDENCY_NOT_ALLOWED` 守卫（`../design.md` §3.3 / §4 / §5.3）。下文只保留四仓现状的**事实对比**与支撑「否决」的判断依据，**不再提供任何可直接照着实现的规格**。

---

## 1. 现状事实（四仓同构证据）

### 1.1 `response.ts` 的 Prisma 错误分支逐行同构

四家 `response.ts` 的 Prisma 错误分支**逐行同构**：同一个 `import`、同一串 5 个分支、同一套 500 `SystemError('DATABASE_ERROR', …)` 出口、同一分支顺序（Known → Unknown → Validation → Initialization → RustPanic）：

| 仓 | `import` Prisma | Known | Unknown | Validation | Initialization | RustPanic |
|---|---|---|---|---|---|---|
| account | `response.ts:1` | `:82` | `:105` | `:123` | `:141` | `:158` |
| expense | `response.ts:3` | `:86` | `:107` | `:126` | `:145` | `:163` |
| notice | `response.ts:3` | `:86` | `:107` | `:126` | `:145` | `:163` |
| release | `response.ts:1` | `:72` | `:91` | `:108` | `:125` | `:141` |

（文件均为各仓 `packages/server/source/plugins/response.ts`；每支均 `new SystemError('DATABASE_ERROR', {…}, error.message)` → HTTP 500。）

**唯一漂移**是 `operation` 字面量（下），只影响日志与 `context.operation`，不影响状态码：

| 仓 | Known | Unknown | Validation | Initialization | RustPanic |
|---|---|---|---|---|---|
| account | `ClientKnown`(`:85`) | `ClientUnknown`(`:108`) | `PrismaClientValidation`(`:126`) | `PrismaClientInitialization`(`:144`) | `PrismaClientRustPanic`(`:161`) |
| expense | `ClientKnown`(`:89`) | `ClientUnknown`(`:110`) | `ClientValidation`(`:129`) | `ClientInitialization`(`:148`) | `RustPanic`(`:166`) |
| notice | `ClientKnown`(`:89`) | `ClientUnknown`(`:110`) | `ClientValidation`(`:129`) | `ClientInitialization`(`:148`) | `RustPanic`(`:166`) |
| release | `ClientKnown`(`:75`) | `ClientUnknown`(`:94`) | `ClientValidation`(`:111`) | `ClientInitialization`(`:128`) | `RustPanic`(`:144`) |

**事实结论**：Prisma 错误处理在四仓是**同一机制、零语义分歧**（只有日志标签漂移）——这是「Prisma 错误处理可以上提」的依据。

### 1.2 业务侧「直接判码」是独立需求，天然仓内

除错误处理器外，业务代码直接读 Prisma `code` 的调用点均在各仓、不经 `response.ts`，**任何形态都不会、也不应上提**：

| 仓 | 位置 | 判定 |
|---|---|---|
| notice | `modules/system/setup.service.ts:87` | `instanceof Prisma.PrismaClientKnownRequestError && code === 'P2002'` |
| release | `modules/system/setup/service.ts:101` | `code === 'P2002'` → `UserError('SYSTEM_ALREADY_INITIALIZED')` |
| expense | `modules/wallet/credit/service.ts:55` | `code === 'P2002'` |
| expense | `modules/wallet/credit/service.ts:97` / `:112` | `code === 'P2025'` |
| account | `modules/user/invitation/service.ts:75` | `error?.code !== 'P2002'`（幂等 upsert） |

---

## 2. 被否决的提案（否决理由与替代形态）

### 2.1 原提案要点（已否决）

原提案主张 `defineServer()` 是**模块化装配器**：每个模块是具名单元（`name`），可贡献「初始化步骤实现 / Fastify 插件 / hook / 关闭逻辑」；默认模块集为 `env` / `database` / `redis` / `context` / `response` / `cors` / `schema` / `rate-limit` / `auth` / `openapi`；`modules: { database: false }` 整段跳过、`modules: { database: 自定义 }` 整体覆盖；模块间依赖在装配期做拓扑校验。

### 2.2 否决结论与替代

- **装配入口删除**：模块注册表（封闭模块名集合、装配期未知名 / 重复 / 键名不符校验、「槽位合并」语义）从公共 API 彻底删除；需要非预置挂载单元时改用 `routers(ctx)` + `ctx.app.register(...)`（`../design.md` §3.3）。
- **依赖校验删除**：`services` 之间不得相互依赖，依赖声明已从类型与契约移除；装配期只保留 `assertNoUnitDependencies` 守卫（`SystemError('SERVICE_DEPENDENCY_NOT_ALLOWED')`），顺序只由声明序 / 数组序决定（`../design.md` §4.1 / §5.3 / §10-3）。
- **替代形态**：`middlewares` 有序数组 + `services` 对象（`../design.md` §4 / §5）。
- **不依赖被删概念的结论（仍有效）**：① common 可以依赖 Prisma 类型，但**各仓生成的 client 不得从 common 引用**，须由各仓经**数据层端口**注入；② Prisma 错误分类须用**各仓自己那份命名空间**（跨包 `instanceof` 不可靠，design 决策 #9）；③ 非 Prisma 栈靠**整体替换数据层**达成，而不是把 Prisma 从 common 里剔干净。数据层端口的具体形态以 `../design.md` §3.2 为准。
