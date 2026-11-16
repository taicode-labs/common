# 测试支撑能力缺口（beta.10 候选）

> 前置：`design.md` / `N1-define-server-slots.md` / `H-release-migration.md`。
> 来源：2026-11-04 四仓测试脚手架审计（`account/product/server-test-hygiene-audit.md`）。
> 状态：**已在 2026-11-04 评审中逐条裁定（§0.2），待设计签字后进 beta.10**。本文只设计 API 与行为，不改代码。
> **2026-11-04 复核后修订（三处方向性修正）**：① 撤销 `syncTestSchemaStructure`（结构归 npm script + 存储 `setup()`，§2.3）；② 撤销 `resetTestData()`（重置由 `reset()` / `reprovision()` 两个原子操作承担，§4）；③ `testServer.auth` 提供真实会话、凭据用真实账号密码，不设 `defineTestAuth` 适配层（形态已由 2026-11-15 修订改为提供方契约，并定名为 auth 而非 sign-in，见下条与 §6）。
>
> **落地后二次修订（beta.10 实现真相）**：用例间复位最终定名 **`reset()`（实例不变，默认）** 与 **`reprovision()`（换实例，例外）**；`flushServices()` 与 `cleanServerData()` **都不作为公开 API 存在**：前者被 `app.close()` 里的逐单元 `dispose()` 完全替代，后者的职责下沉为 boot 层的 `cleanServerUnits()`（§3.3）；`reset` 相位**整体删除**（§3.2）；`createTestServer()` 的返回值**不得外漏装配期产物**（如 `StoreSetupUnit[]`，§5.2）。
> **2026-11-14 修订（测试支持收口）**：测试出口最终收口为**一个构造器 + 两个原子操作**（`design.md` §7.5 / §10-32）：所有用例都跑 `createTestServer(server)` 的真实装配，逐用例 `reset()`，换环境才 `reprovision()`。曾裁定的分层工具（`createTestResources` / `createTestConfig` / `createTestClients` / `createTestService` 句柄、`createTestRouterContext` / `createTestMiddlewareContext` core-only app、`requestUser` / `requestToken`）**已撤销**（T2 登记）；仓内 `source/test/app.ts` 与手写 `createServiceContext` 迁移时删除，不再有新工具承接。旧 `createTestServiceContext<Stores, Config, Clients>` 及其 ctx-only 形态一并不再保留。
> **2026-11-15 修订（认证定稿）**：§6 已由 **`T3-shared-test-auth.md` 定稿并取代**：**不再声明登录路由**（同日早稿的 `authRoutes` 已作废），会话能力改为 auth-provider 契约上的可选伴生接口 **`AuthSessionIssuer`**（`issueSession` / `revoke`），`testServer.auth.issueSession()` 进程内调用 auth 插件注册的 client；测试面的命名是 **auth** 而不是 sign-in（服务端只有 auth 概念），替身经 **`services` 槽位的 `auth` 键组合定义**注入（内置 `auth` 插件由预设安装，业务不注册）。`TestSession` 形状与错误语义以 T3 为准。§11 里「不提供 `createTestAuthClient`」的**无条件禁止已撤销**——替身只允许用于「鉴权委托外部提供方、本仓没有登录路由」的消费方（T3 §0 D2）。
> **2026-11-15 修订（`defineServer` 落定后）**：`design.md` §10-35 把 `defineServer` 收口为「四个工厂槽位 + `assemble`」。本文里凡是提到 `middlewares` / `routers` 槽位、`ctx.onReset`、存储 `setup()`、七步复位、八步关闭的说法，**一律以 `design.md` 为准**：插件与路由写在 `assemble`；复位是「闸门 + 四步」；关闭是四阶段；替身注入是 `services` 槽位 `auth` 键组合定义。
> 命名：`T*` = test-support 系列提案（与 `N*` 接口细化、`M*` 落地、`P*` 引导关闭并列）。

---

## 0. 判据：什么该进框架，什么不该

四条判据（缺一不可，防止「提前造能力」）：

| # | 判据 | 反例（不该进框架） |
|---|---|---|
| **C1** | **重复次数**：同一份实现或同一个绕过动作在 **≥2 个仓**（或同仓 ≥5 个文件）出现 | account 的 `inject` 包装 15 份——只在本仓，进仓内 kit |
| **C2** | **领域无关**：能力不含任何仓的业务概念 | `issueSessionAs(user)` / `given.user()`（按领域用户造会话，依赖 Secret 表与 cookie 名）。对照：`auth.issueSession(credentials)` 只把凭据交给 auth 提供方，属框架能力（T3） |
| **C3** | **边界可注入**：它是「外部提供方」或「进程级存储」，天生应该可替换 | 领域夹具（BillingItemGroup、权限基线） |
| **C4** | **框架自己也需要**：框架测试、或框架引导链路要用同一份 | `waitFor` 轮询（四仓 0 处；队列已有 `waitQueueCompletion`） |

**参考实现**：`packages/server/source/redis-queue/index.ts:16` 的 `export * as test from './test-helpers.js'`。
它同时满足 C1–C4，并且示范了正确形态——**谁提供功能，谁提供配套测试工具**，测试工具与功能同出口、同版本、同文档。

### 0.1 已满足、只差「采用」的（不属于本文）

`createTestServer` / `defineTestData` / `RateLimitStore.clear` 已在 beta.8→beta.9 落地。**测试出口只有 `createTestServer` 一个构造器**（返回 `TestServer`；类型用 `typeof testServer` 反推，不导出 `TestServerOf`），逐用例复位用 `reset()`、换环境才用 `reprovision()`；单元 / 单路由 / 集成都用它，口径见 `design.md` §7.5 / §10-32（2026-11-14 定稿）。曾裁定的单元句柄（`createTestResources` / `createTestConfig` / `createTestClients` / `createTestService`）与 `createTest*Context` 已撤销，登记在 `T2-layered-test-toolkit.md`。
（`syncTestSchemaStructure` 也在 beta.9 落地，但本轮裁定要**撤销**它，见 §2.3；`resetTestData()` / `flushServices()` 同理，见 §4。）
三仓（`expense` 3.7.11、`observai` 3.7.11、`release` 3.7.13）**尚未升级**，故仍各自持有 `source/test/*`（764 行）+ 配置 mock（127 行）+ 三份字节相同的 135 行自检（405 行）+ vitest DB 闸门（≈120 行）≈ **1,450 行重复**。
本文只处理「升级之后仍然缺」的部分。

### 0.2 本轮评审裁定（原清单逐条结论）

| # | 原主张 | 裁定 | 落点 |
|---|---|---|---|
| **T1** | 导出 `loadTestEnvironment` / `resolveTestDatabase` / `assertTestDatabaseSchema` / `deriveTestDatabaseUrl` 给工具进程 | **否**。业务只提供基础 ENV，其余 `.env` 分层由 common 按场景自动加载；不导出这一堆、也不定义「common 会自动加载哪些环境变量」的清单 | §2 |
| **T1b** | `syncTestSchemaStructure` 作为框架 API 存在 | **删除该 API**。数据库结构初始化本来就是 npm script 里跑 prisma 的事；存储单元的 `init()` 会在服务启动时执行一次，同样能做这件事。框架不需要第三条路径 | §2.3 |
| **T2** | 新增通用 `truncateTestSchema` | **改为契约**：清数据本来就是实例重置的一部分；**不单独暴露公开方法**，能力下沉为 boot 层的 `cleanServerUnits()`，语义是「清掉**所有服务数据**、保留结构」 | §3 |
| **T3** | `truncateTestSchema` 作为独立场景 / 独立代码存在 | **删除**。不存在这个场景，也不存在这个 API | §3.4 |
| **T3b** | `resetTestData()` 吸收清理与 `onReady` 副作用重放 | **删除该方法**。清理、ready 重放与内存态重置都归 `reset()` 的闸门 + 四步——只清数据必然漏掉 ready 副作用与内存态，那正是原 bug 的根因 | §4 |
| **T4** | `resetServer()`：清数据 **+** 重跑 server 完整生命周期，把实例恢复到「刚装配完」 | **采纳并拆成两个原子操作**：`reset()`（闸门 + 四步，实例不变，逐用例默认）与 `reprovision()`（四步，换实例，仅换环境时用）——**两者合起来取代 `resetTestData()` 与 `cleanServerData()`** | §5 |
| **T5** | —（新增） | `TestServer.auth` 提供 `issueSession()` / `revoke()`：按 **auth-provider 契约**上的可选会话接口 `AuthSessionIssuer` 进程内签发，不声明路由、不注入路由、不产出 cookie；配套组合定义（`services` 槽位换 `auth` 键） | §6（定稿见 T3） |
| **T6** | `clearQueueNamespace` 上提框架 | **降级**：队列 key 属于「服务数据」，归各仓存储单元的 `clean()`；框架只留 `redis-queue` 的 `test` 出口 | §7 |
| **T7** | `verify()` 的 `accessControls` 放宽 | **并入 T4**：它是「构造非法值验证降级」的连带需求，跟 `reset()` / `reprovision()` 的验收一起做 | §5.5 |
| **T8** | 可注入 `Clock` | **符合预期**，维持设计卡，不进 beta.10 | §9 |
| **T9** | 框架接管 `Date` 的可替换性 | **不做**。不是 common 该考虑的；vitest 对 `Date` 的 mock 支持已经够用 | §11 |

---

## 1. 缺口总表

| ID | 缺口 | 判据 | 优先级 | 风险 | 预估 |
|---|---|---|---|---|---|
| **T1** | 环境加载收口（**不新增导出**）+ **删除 `syncTestSchemaStructure`**（结构归 npm script / 存储 `init()`） | C4 | **P0** | 低 | 净减 ~120 行 |
| **T2** | 数据清理契约 `clean()` + boot 层 `cleanServerUnits()`（**无公开方法**） | C1+C4 | **P0** | 中 | ~120 行 + 测试 |
| **T3** | `ready` 副作用重放（`reset()` 第 5 步 / `reprovision()` 的重新装配，**不再有 `resetTestData()`**） | C1+C4 | **P1** | 中 | 并入 T4 |
| **T4** | `TestServer.reset()` + `reprovision()`（**取代 `resetTestData()` / `cleanServerData()`**：清理 + 中间件状态 + ready 重放 + testdata + config 刷新；换环境才重建） | C1+C4 | **P1（已实现）** | 高 | ~170 行 + 测试 |
| **T5** | `TestServer.auth`（`issueSession()` / `revoke()`）+ `services` 槽位 `auth` 键组合定义（**已采用**，定稿见 T3） | C1+C4 | **P1** | 中 | ~120 行 + 测试 |
| **T6** | `redis-queue` 的命名空间清理（降级为模块级 test helper） | C1+C2 | **P2** | 低 | ~30 行 |
| **T7** | `verify()` 的 `accessControls` 入参放宽 | C1+C4 | **P2** | 低 | 类型放宽 |
| **T8** | 可注入时钟（`Clock` 接缝） | C1+C2+C3 | **设计卡（不进 beta.10）** | 高 | 待设计 |

---

## 2. T1：环境只由 common 加载，且不再提供结构同步 API

### 2.1 现状

四仓的 `vitest.config.ts` / `global-setup.ts` 都在自己回答「这次测试连哪个库、这个库是否允许被清」：
三仓各写 ~40 行 env 加载 + 三道闸（`expense/packages/server/vitest.config.ts:8-35`、`observai:12-42`、`release:7-39`），再用一份 **135 行、三仓字节相同**的 `scripts/check-test-database-isolation.ts` 去**字符串断言配置文本里必须出现 `'hostname'` / `'port'` / `'process.env.ENV'`**。

上一版提案想把这些函数导出给工具进程。**方向错了**：一旦导出，等于把「什么时候加载、按什么顺序过闸门」重新交回调用方，而顺序本身就是安全前提（见 `environment.ts` 的 docblock）。

### 2.2 结论：不新增环境 API

`.env` 分层的全部语义都在 `loadEnvironment()` 内部，调用方只表达**要哪种场景**：

| 调用方 | 现状 | 之后 |
|---|---|---|
| `startServer` | 固定调 `loadEnvironment()` | 不变 |
| `createTestServer` | `prepareTestDatabase()` 内部完成「叠测试层 → 环境闸门 → 结算连接串 → schema 闸门 → 注入 env 快照」 | 不变，**业务零感知** |
| 工具进程（`vitest.config.ts` / `prisma.config.ts` / `scripts/*.ts`） | 调 `loadRuntimeEnvironment()` | 不变 |

- **不导出**：`loadTestEnvironment` / `resolveTestDatabase` / `assertTestDatabaseSchema` / `deriveTestDatabaseUrl`。
- **不定义**：任何「common 会自动加载哪些环境变量」的契约。

业务侧只有两件事：

1. 需要库的仓补一份**可提交**的 `.env.test`（`ENV=test`，必要时 `TEST_DATABASE_URL`）——这是仓库的 env 文件，不是框架 API；
2. 其它什么都不用给：CI / 容器注入的基础 ENV 优先于仓库里的 `.env.test`（`loadLayers` 末尾恢复外部注入），闸门照旧拒绕。

### 2.3 顺带撤销：`syncTestSchemaStructure()` 不该是一个 API

上一版想给它补一个「零参形态」让 `global-setup` 一行调用。**这是多余的**，撤销。

数据库结构的初始化本来就有两条现成通道，不需要框架再造第三条：

1. **npm script**：`prisma migrate deploy` / `prisma db push`——这是仓库自己的构建/开发流程，结构什么时候建、按什么 migration 建，是仓库的事；
2. **存储单元的 `init()`**：`buildStores` 之后 `init()` 在装配期必跑一次（`core/boot/` 的装配序），写在里面的逻辑天然「服务启动时执行一次」。

两条通道都成立。**测试场景优先第一条**：`reset()` 与 `reprovision()` 都不重跑 `init()`，所以 `init()` 里的东西每个实例只跑一次；`clean()` 负责把它的运行期状态清回基线（开连接、写角色基线这类毫秒级动作可以放 `init()`）。

所以：

- **删除 `syncTestSchemaStructure`**（现导出在 `source/app/index.ts:244`，实现 `core/test-support/schema-sync.ts`）——它是「框架判断该不该同步结构」的越界：同步策略（跑什么命令、要不要 `db push`）永远是仓库的决定，框架只该提供「启动时有个地方能跑一次」。
- 各仓现有的 `setup: () => syncTestSchemaStructure(connectionString)` 改成**直接跑自己的同步脚本**（或干脆什么都不写，交给 npm script）：
  - `account/packages/server/source/stores.ts:139`
  - `account/packages/server/source/helpers/database/index.ts:37`（本地包装层一并删除）
- `_test` 后缀闸门不该由框架的代用函数承担：它是**连接串结算**的一部分，已经在 `resolveTestDatabase` / `assertTestDatabaseSchema` 里，`prepareTestDatabase()` 每次装配都会过。

> 净效果是**减 API 而不是加 API**：beta.9 已有的 `syncTestSchemaStructure`（120 行 + 一个测试文件 + 各仓包装层）整片消失，四个仓的结构初始化回到「自己的 npm script 自己跑」。

### 2.4 边界与验收

- `vitest.config.ts` **不再需要** `DATABASE_URL`：测试目标由 `createTestServer()` 内部结算，配置里再写一份就是第二份事实来源。`pool` / `hookTimeout` 这类与本提案无关的配置照旧。
- `check-test-database-isolation.ts` **删除**，不要缩成字符串匹配——行为断言已由 `database.test.ts` 覆盖。
- 验收：`database.test.ts` 现有用例全复用；`schema-sync.test.ts` **随实现一起删除**；各仓装配后「表已存在」（由存储 `init()` 或 npm script 保证，不再是框架断言）。

---

## 3. T2：数据清理契约 —— `clean()`

### 3.1 现状

- account 的 `testdata/01-database.ts` 用 138 行做「`current_schema()` 闸门 → `information_schema` 读表 → `TRUNCATE ... CASCADE`」，刻意**不维护表清单**；
- 三仓各自维护**手写 `deleteMany` 清单**（expense 26 张、observai 14 张、release 5 张），已经出现「新增表忘了改」的漂移；
- `defineTestData` 要求每个脚本自带 `cleanup()`，但 `cleanup` **只能删掉脚本自己插进去的东西**——测试里手工 `create` 的行、上一次失败留下的半套数据，它一概看不见。

所以真正的缺口不是「缺一个 truncate 函数」，而是**框架没有「清数据」这个契约**：谁拥有数据，谁才知道怎么清；框架负责在正确的时机、按正确的顺序把所有人叫一遍。

### 3.2 契约：单元声明 `clean()`，框架负责编排

```ts
// stores 单元（与 init / dispose 并列）
defineStore(prisma, {
  /** 仅测试期调用：清掉本单元持有的**全部**数据，保留结构 */
  clean: (client) => truncateAllTables(client),
  dispose: (client) => client.$disconnect(),
})
```

结构（表 / 索引 / 序列）不归 `clean()` 管：它在存储 `init()` 或 npm script 里就已经被建好了（§2.3）。

`LifecyclePhase` = `init | clean | dispose`——同一族生命周期方法，不是新概念。
（旧的 `reset` 相位**整体删除**：不复位实例却想复位世界，必然漏掉装配期只跑一次的东西；内存态一律交给重新装配。）

### 3.3 编排在 boot 层：`cleanServerUnits()`，没有公开方法

清理需要两件事：知道有哪些单元、知道先清谁。**这两件事都是装配层的事实**，所以编排就落在 `core/boot/lifecycle.ts`：

```ts
// 框架内部（core/boot/lifecycle.ts），不从包对外导出
export interface CleanServerUnitsParams extends LifecycleLogContext {
  stores?: readonly UnitEntry[]
  clients?: readonly UnitEntry[]
  services?: readonly UnitEntry[]
}

/** 顺序固定：stores → clients → services，各按对象声明序。失败冒泡。 */
export async function cleanServerUnits(params: CleanServerUnitsParams): Promise<void> {
  await cleanUnits({ …base, stage: STORES_STAGE, units: params.stores })
  await cleanUnits({ …base, stage: CLIENTS_STAGE, units: params.clients })
  await cleanUnits({ …base, stage: SERVICES_STAGE, units: params.services })
}
```

`TestServer` 上**没有** `cleanServerData()`：`clean()` 必须在 `app.close()` **之前**跑（连接一断就清不了），所以它天生是 `reset()` / `reprovision()` 内部的**一个步骤**，不是一个能单独调用的入口。多开一个公开方法只会重新造出「我该调哪个」那道题——那正是撤销 `resetTestData()` 的同一个理由。

清完后**紧接着就重放基线**（`reset()` 的第 2–4 步）或重新装配（`reprovision()`），所以不存在「清了但没重建」的中间态：那个状态本来就是最难用的（数据空了，但内存态还是旧的）。

### 3.4 边界

- **不提供 `truncateTestSchema`**：不存在「只清某张表 / 某个 schema」的合法场景。清理对象永远是「这个实例持有的**全部**服务数据」，粒度由单元自己界定。SQL 属于各仓自己的 `database` 存储单元（它才认识自己的连接对象与方言），框架只认 `clean()` 这个契约——这正是 C2 的界。
- **不提供 `cleanServerData()`**：见 §3.3，它的职责就是 `reset()` / `reprovision()` 的第 1 步。
- **不保留 `flushServices()`**：它原本的唯一用途是「在 truncate 之前把缓冲区写入落库」，而这件事在 `app.close()` 里已经白送了——关闭流程的 `disposeServices()` 逐单元调 `dispose()`，缓冲落盘本来就归 `dispose()`。保留 `flushServices()` 会造出「`dispose()` 兼任 flush」这条靠人自觉的隐含契约，删掉它反而把语义理清了。
- **闸门不变**：`reprovision()` 先过 `assertCleanableEnvironment(env.ENV)`，且看的是**装配快照**（事后改 `process.env.ENV` 不改变结论）。
- **失败即抛出**：清理没做干净还继续跑，后面全是伪绿。
- **不碰结构**：任何 `DROP` / `ALTER` / `prisma db push` 都不属于这里。表结构在存储 `init()` / npm script 里建，`clean()` 只清行（详见 §2.3 的撤销裁定）。
- **`defineTestData` 的 `cleanup` 降级为可选**：`clean()` 覆盖数据库之后，脚本级 `cleanup` 只在「清不掉的外部数据」上还需要。默认由框架的清理负责，脚本不必再写一遍 `deleteMany`。

### 3.5 验收

| 用例 | 期望 |
|---|---|
| 测试里手工 `create` 一行（不经 testdata）后 `reset()` / `reprovision()` | 该行消失（脚本 `cleanup` 做不到这件事） |
| 有自引用外键的表 | 清空成功（`CASCADE`），不报 FK 错 |
| 序列 | `RESTART IDENTITY` 后新插入 id 从 1 开始 |
| 声明了 `clean()` 的单元抛错 | 冒泡，不静默继续 |
| `ENV=production` | 抛错，一个 `clean()` 都不跑 |
| 存储 `clean()` 与服务 `clean()` | 存储在前（持 `TRUNCATE` 的那个排最前），服务在后 |
| `TestServer` 的键集 | **只有** `app / env / stores / config / clients / services / log / reset / reprovision`，没有 `storeUnits` / `testData` / `cleanServerData` / `flushServices` |
| `defineStore(…, { clean })` 声明的 `clean()` | 会被 `reset()` / `reprovision()` 真的调到（依赖 `splitUnits` 收集 `clean`） |

---

## 4. T3：`resetTestData()` 撤销 —— 重置只保留一条路

### 4.1 现状（真实 bug，不只是脏）

框架 auth 中间件在 `onReady` 里把 swagger 收集到的权限目录**注册一次**（`source/auth/index.ts:299-300`，`submitPermissionOperations`）。
`resetTestData()` 清空 `PermissionOperation` 表之后 **`onReady` 不会重跑** → 第一次 reset 之后权限目录永久为空。

后果：account `permission/router.test.ts:461-467` 手工 `permissionOperation.createMany` 补数据；四个接 auth 的仓都会踩。这是「框架能力缺口转嫁给测试」的典型。

**根因不是「忘了重放」，而是这个方法的边界画错了**：它试图在**不复位实例**的前提下复位世界。而装配期只跑一次的东西至少有三类——`onReady` 副作用、`config` 快照、`clients`/`services` 的内存态（限流桶、连接池、缓存）——这三类永远不可能靠「清表 + 装数据」拨回去。

### 4.2 裁定：删掉 `resetTestData()`，复位收口为一个完整对象（`reset()` / `reprovision()`）

给出两个名字、两条路径，唯一的后果就是每次写测试都要先想「我该调哪个」，而选错的那个方向（轻的那个）永远会漏掉 ready 副作用与内存态——**这正是 4.1 那个 bug 的成因**。解法不是「只留一条**轻**路径」，而是**唯一对象上的两个原子操作**（`design.md` §7.5.3 / §7.5.4）：`reset()`（闸门 + 四步）覆盖清理、单元内存态、ready 重放、testdata、config 刷新；`reprovision()` 只在换环境时重建实例。所以：

- `TestServer.resetTestData()` **从接口删除**；`core/test-support/testdata.ts` 里的 `resetTestData()` 内部函数一并删除（其能力被 `reset()` 的第 1–4 步完整覆盖）；
- `TestServer.cleanServerData()` **不存在**：清理是 `reset()` / `reprovision()` 内部的第 1 步，不是第二个入口（§3.3）；
- `flushServices()` **也不存在**：「先把缓冲写入落库」由 `app.close()` 里的逐单元 `dispose()` 承担——那是同一件事的同一个位置；
- `loadTestData()` 保留为**内部装载原语**（`TestDataContext` 不变），只被 `startServer`、`createTestServer` 与 `reset()` 的第 6 步 / `reprovision()` 调用；**不从包里导出**；
- `TestServer.testData`（已发现的脚本名单）**不存在**：它是装配期的中间产物，而它唯一的用法「再装一遍基线」正是 `reset()` 的第 6 步。外面既没有 `loadTestData` 可拿它做什么，也没有第二个入口需要它——挂出去只会让人以为「我该自己编排装载顺序」，与 `storeUnits` 是同一类外漏；

### 4.3 迁移：32 处 `beforeEach` 怎么写

account 里 `beforeEach(() => testServer.resetTestData())` 共 **32 处**（三仓合计更多）。统一改成：

```ts
const server = await createTestServer(app)   // beforeAll
beforeEach(async () => { await server.reset() })
afterAll(async () => { await server.app.close() })
```

两点必须写进迁移说明：

1. **`reset()` 保引用不变**，所以 `server` 可以 `const`、可以在 suite 级捕获；只有换环境时 `server = await server.reprovision()` 才需要 `let`（旧引用属于已关闭存储）。
2. **`init()` 每个实例只跑一次，`reset()` 不重跑它**，所以它不构成 `beforeEach` 的成本；反过来，**结构同步（`prisma migrate deploy` / `db push`）绝不能放在 `stores` 单元的 `init()` 里**——`reprovision()` 会重新装配，那等于把结构同步挂到每次换实例上。结构属于 **npm script / `globalSetup`（每个进程一次）**；`init()` 只做「打开连接、写角色基线」这类毫秒级动作。

> 换言之：`init()` 里能放什么，由「`init()` 是否会被重新装配重跑」倒推。这是上一版提案没有的约束，也是撤销 `syncTestSchemaStructure`（§2.3）之后唯一正确的落点。

### 4.4 验收

| 用例 | 期望 |
|---|---|
| 装配后查 `PermissionOperation` 表 | 与 swagger 声明一致 |
| `reset()` 后查 | **仍然一致**（`ctx.onReady` 重放，不再为空） |
| `reset()` 两次 | 幂等，不重复插入 |
| 用例里手工写的脏数据 → `reset()` | 消失 |
| 无 auth 客户端 | 不捕获、不重放，零行为变化 |
| 接口层面 | `TestServer` 上不存在 `resetTestData` / `cleanServerData` / `flushServices`（类型断言即可） |

---

## 5. T4：`reprovision()` —— 恢复到「刚装配完」

### 5.1 为什么它不是「清数据」的别名

清数据只能把**数据**拨回去。但装配期还发生过一堆**只跑一次**的事：

- `stores` 的 `init()`（建连接池、预热）；
- `config` 快照（内存里的配置对象）；
- `clients` / `services` 的实例与 `init()`；
- `assemble` 里的插件 / 系统路由 / 路由的注册；
- `onReady` 的钩子（swagger 文档、权限目录上报）；
- `app.ready()` 本身。

其中 **Fastify 的 `ready()` 是一次性的**：同一实例上不可能再跑一遍注册与钩子。所以「重跑完整生命周期」只有一条路——**关掉旧实例，重新装配一个新实例**。`reprovision()` 就是这件事，并把「关之前先清数据」串进去。

**这不是逐用例的默认动作**：单元内存态由各自的 `clean()` 复位、ready 副作用通过 `ctx.onReady` 登记成可重放任务，配置由 `reset()` 末尾重跑 `config` 工厂重新派生（`design.md` §7.5.3），因此逐用例复位用「闸门 + 四步」的 `reset()`、实例不变；`reprovision()` 只留给「装配产物身份必须换掉」的场景（env / 连接 / 路由表）。

### 5.2 API

```ts
interface TestServer {
  /** 用例间默认复位：闸门 + 四步，清数据 / 重放 ready 基线 / 重装 testdata / 刷新配置；实例不变。 */
  reset(): Promise<void>

  /**
   * 重新装配一个新的实例：清数据 → 关闭旧实例（四阶段） → 重新装配 → 重新装载基线。
   *
   * 返回**新的** `TestServer`；调用之后旧实例作废（`app` 已 close，存储已 dispose）。
   */
  reprovision(): Promise<TestServer>
}
```

为什么叫 `reprovision` 而不是 `resetServer`：它已经在 `TestServer.reprovision()` 下面，`Server` 是重复的；而且它的语义是「重新供给一份新的」，不是「把同一个拨回去」——`reset` 会误导人以为还是同一个实例。这也是两个名字最终并存的原因：`reset()` 拨回同一个实例，`reprovision()` 换一个。

**返回值里没有装配期产物**。`reprovision()` 内部需要 `StoreSetupUnit[]` 排清理序，但那是 **boot 层的类型**：

```ts
// ❌ 曾经这样（错）：装配产物往外漏
interface Assembly extends TestServer {
  readonly storeUnits: readonly StoreSetupUnit[]   // 下层实现细节变成上层公开契约
}

// ✅ 现在：单元只活在 assemble() 的闭包里
async function assemble(...): Promise<TestServer> { … }
```

理由是**分层职责**：`storeUnits` 存在唯一意义是给 `reset()` / `reprovision()` 排清理序，而这个能力已经下沉为 `cleanServerUnits()`（§3.3）。一旦它在返回值上，测试就能绕过这两个入口自己拼清理流程——那又是「两条路径」的老问题。

用法（`reprovision()` 只负责**换环境**这一稀有场景；逐用例默认复位是 `reset()`，实例不变、不重新装配）：

```ts
let server = await createTestServer(defineServer({ ... }))
beforeEach(async () => {
  await server.reset()                 // 默认：清数据 → 重放基线，实例不变
})
// 只有 env / 连接 / 路由表这类装配产物身份变化时才：
// server = await server.reprovision()
afterAll(() => server.app.close())
```

### 5.3 执行序（固定）

```text
cleanServerUnits()        用**旧实例**的连接清数据（此时它还没关）：存储声明序 → 服务声明序
  → app.close()         四阶段关闭：flushBackground → disposeServices → disposeClients → disposeStores
  → 重新装配          stores → core → config → clients → services → 系统路由 → assemble → ready
                       （装配末尾照常 loadTestData）
```

四点必须写进 docblock：

1. **env 快照沿用**，不重跑 `prepareTestDatabase()`：实例的身份就是测试，身份不该在生命周期中途被重新结算；重跑还会二次加载 `.env`，引入与「这次装配实际连的是哪个库」无关的漂移。
2. **`app.close()` 失败不阻断重装**：四阶段关闭是 `log.error` 后继续 + 聚合上报（`core/boot/shutdown.ts`），`reprovision()` 沿用同一语义——旧实例关不干净也要给出新实例，否则一次偶发关闭失败会让整个文件无法继续。
3. **数据清理必须在 close 之前**：close 之后连接已断，`clean()` 无从执行。
4. **ready 副作用不必单独重放**：`reprovision()` 紧接着就重新装配，新的 `onReady` 天然跑一遍——不需要一个独立的 `replayReadyEffects()`。

### 5.4 必须一起解决的三个已知问题

| 问题 | 现状 | 本项要求 |
|---|---|---|
| `flushServices()` 的失败被吞 | 曾经靠 `flushServices()` 把缓冲落库，而它的失败被 `disposeServices` 的 `try/catch` 吞掉 → `P2003` 类偶发红最难查 | **已解决**：`flushServices()` **删除**。缓冲落盘本就属于单元 `dispose()`，`app.close()` 会跑它 |
| `reset()` 与 `dispose()` 混用 | 两者都是「逐单元调某个方法」，`dispose()` 被要求幂等、可在中途执行（隐含契约靠各仓自觉） | **已解决**：`reset` 相位整体删除，`clean()` 是**可重复**相位，`dispose()` 只在 close 里 |
| 存储句柄失效 | 测试里缓存的 `server.stores.database` 在 close 后不可用 | 文档写明：`reset()` 保引用不变；`reprovision()` 之后只能用**返回的新实例**，旧引用属于已关闭存储 |

### 5.5 连带项（原 T7）：`accessControls` 的入参类型

`reprovision()` 的验收要覆盖「权限目录重注册后，非法 `accessControls` 值走既有错误分类」，而现在的签名写不出这个用例：

```ts
// account helpers/gateway/gateway.test.ts:160,171
accessControls: ['InvalidControl'] as any   // `as unknown as` 被交接 §1 禁止
```

根因是框架把入参写成**过窄的枚举联合**，而运行期本来就要处理未知值。二选一（倾向前者）：

1. **放宽入参**：`accessControls: readonly (AccessControl | (string & {}))[]` —— 保留字面量补全，同时允许未知字符串，运行期解析失败走既有错误分类；
2. 导出解析器 `parseAccessControls(value: readonly unknown[]): AccessControlResult`，测试直接验解析层。

两者都不改运行期语义；方案 1 零新增 API。

---

## 6. T5：`testServer.auth`（`issueSession()` / `revoke()`）

### 6.1 现状

两条路都难走：

- 三仓的 `createTestApp` 用手工 `decorateRequest('user'/'token')` + `onRequest` 塞假用户，调用点 **30 处**（expense 23 / release 4 / observai 3），还有 `token: {} as Token`；
- account 走真链路（`secretService.createSecret` + `signToken`），同一段签 token 的代码抄了 **15 处 / 10 文件**，另有 7 份「改基线用户名 + 绑超管 + 手工签 token」的 `beforeEach`——手工签 token **绕过了 `/sign-in`**，登录链路因此长期没有被证明过。

`AuthClient` 是**业务注入**的外部契约，框架不知道账号密码怎么校验——但它完全可以知道「登录之后这次请求带上什么」。所以框架该提供的是**会话的产物流**，而不是登录实现。

### 6.2 API（定稿，形状以 T3 为准）

```ts
interface TestServer {
  /** 认证面；服务端只有 auth，没有 sign-in 这个概念 */
  readonly auth: TestAuth
}

interface TestAuth {
  /** 调中间件注册的 auth 提供方的会话能力（`AuthSessionIssuer`） */
  issueSession(credentials: AuthCredentials): Promise<TestSession>
  /** 调提供方的可选 `revoke(token)` */
  revoke(session: TestSession): Promise<void>
}

/** 凭据的通用形状（提供方自定义部分走 `extra`）——定稿见 T3 §3.1 */
interface AuthCredentials {
  username: string
  password: string
  extra?: Readonly<Record<string, unknown>>
}

/** 提供方返回值的投影（不是框架重新拼出来的） */
export interface TestSession {
  token: string
  user?: unknown
  userId?: string                              // user.id 投影
  headers: Readonly<Record<string, string>>    // { authorization: 'Bearer <token>' }
}
```

配套的组合方式（同一个 T5 交付，定稿见 T3 §3.3）：替身注入就是把 `services` 槽位里产出 `auth` 的那一项换掉、再喂回 `defineServer`（`defineServer` 没有 `middlewares` 数组可替换）：

```ts
const serverWithStub = defineServer(
  { ...server, clients: (ctx) => ({ ...server.clients!(ctx), auth: testAuth.createStubAuthClient() }) },
  server.assemble,
)
```

用法（定稿见 `T3-shared-test-auth.md`）：

```ts
const session = await testServer.auth.issueSession(TEST_USER)
const res = await testServer.app.inject({ method: 'POST', url: '/user/list', headers: session.headers, payload: {} })
await testServer.auth.revoke(session)
```

### 6.3 实现方式：签发是 auth-provider 契约的可选伴生接口

**不声明路由、不注入路由、不做应用侧适配层**。`AuthClient`（`verify` + `registerPermissionOperations`）不变；同一模块新增可选的 `AuthSessionIssuer`，能签发的提供方实现它：

```ts
// common：auth-provider/types.ts
export interface AuthSessionIssuer {
  issueSession(credentials: AuthCredentials): Promise<AuthSession>   // { token, user? }
  revoke?(token: string): Promise<void>
}
export type AuthProvider = AuthClient & Partial<AuthSessionIssuer>

// account：提供方实现（与 POST /sign-in 共用同一段 Secret + signToken）
issueSession: async ({ username, password }) => {
  const user = await userService.getUserByUsernameOrThrow(username)
  if (!(await userService.isCorrectUserPassword(user.id, password))) throw new UserError('INCORRECT_PASSWORD')
  // …状态校验
  const { token } = await authSessionService.createSession(user.id, { metadata })
  return { token, user }
}

// 框架内部：中间件注册 client 时记入按 app 索引的 WeakMap，`auth.issueSession()` 直接调用
const provider = getAuthProvider(app)
if (!provider?.issueSession) throw new SystemError('TEST_AUTH_UNAVAILABLE')
const { token, user } = await provider.issueSession(credentials)
```

三点必须写进 docblock：

- **凭据由 `testdata/` 提供**：基线脚本里插的是一个**真实用户**（真实密码哈希，走应用自己的 `sign-up` / 哈希逻辑，不是伪造行）。`auth.issueSession()` 拿到的就是这份明文密码——所以密码必须写在 `testdata` 脚本里，或由脚本 `load` 时返回并登记。**不用假密码**：假密码会让「认证失败」与「鉴权失败」在测试里长得一样；
- **签发逻辑不复制**：`Secret` 行、`signToken`、密码与状态校验都在提供方的生产实现里；框架只定义 `{ token, user? }` 这个会话形状。上一版「声明 `authRoutes` 再 `inject` 登录路由」**作废**（T3 §0.2）；
- **不产出 cookie**：测试认证只承诺「一个能过 `verify` 的 token」。需要 cookie 的用例直接 `inject` 登录端点读 `Set-Cookie`；上一版「从登录响应读 cookie」与更早的「走 `resolveCookieNames` 重算」**均作废**。

`auth.revoke()` 同理调用提供方的可选 `revoke(token)`——不动用路由，也不在框架里解析 token。

### 6.4 边界

- **不提供 `issueSessionAs(user)` / `signIn()` / `signOut()`**：前一个是领域夹具（C2 不满足），进各仓 `testdata/`；后两个是端点 / 业务流程的名字，服务端只认识 auth（T3 §0.1）；
- **有真实签发能力的仓不替换 `auth` 插件**：`auth.issueSession()` 调的是插件实际使用的那个 `AuthProvider`，`verify` 仍是业务注入的那一个；
- **没有签发能力的消费方仓（鉴权委托外部提供方）**：用 `testAuth.createStubAuthClient()` 替换**提供方这一个项**（`services` 槽位 `auth` 键组合定义；预设把它交给内置 `auth` 插件）；替身**同样实现 `issueSession` / `revoke`**，所以 `testServer.auth` 在五仓同形。这与上一版「`createTestAuthClient` 一律不做」不同：替身只替换外部提供方，框架的 `auth` 插件、跳过判定与错误归类照常运行（T3 §0 D2）；
- **不提供 `defineTestAuth` / `testdata/auth.ts`**：那个间接层绕过了鉴权链路，还要顺手重写一遍 cookie 装配。会话能力直接挂在提供方接口上，不新增第三层；
- **不缓存会话**：每次 `auth.issueSession()` 都真签发；`reset()` 会清掉 Secret 行，缓存的会话只会变成伪绿。

### 6.5 验收

| 用例 | 期望 |
|---|---|
| `auth.issueSession()` 后带 `session.headers` 请求受保护路由 | 200，且 `request.user` 是提供方返回的用户 |
| **错误密码**调 `auth.issueSession()` | 提供方错误原样透出（account 是 `INCORRECT_PASSWORD`） |
| `auth.revoke()` 后用同一 `session` | `INVALID_TOKEN`（account 实现） |
| 未注册提供方 / 提供方没有 `issueSession` | 抛 `TEST_AUTH_UNAVAILABLE` |
| 提供方返回空 / 非字符串 token | 抛 `TEST_AUTH_SESSION_FAILED` |
| `reset()` 之后复用旧 `session` | 会话失效（`secret` 行已被清空） |
| `services` 槽位 `auth` 键组合定义（替换 auth 提供方） | 返回新定义；内置 `auth` 插件拿到替身，其余槽位 / `assemble` 内容不变 |
| 消费方仓用 `testAuth.createStubAuthClient()` | `auth.issueSession()` 返回替身配置的用户与 token；受保护路由 200；`createRejectingAuthClient()` → 401 |

---

## 7. T6：队列命名空间清理（降级）

### 7.1 现状

`expense/packages/server/source/test/redis.ts:22-42` 手工维护 10 个队列名清 Redis，实际队列有 11 个（已漏 `expense-service/transaction:pay`）。框架 `clearQueue(instance)` 只能按**已知实例**清，替代不了「按命名空间扫」。

### 7.2 结论

上一版把它当成框架级缺口，**判断偏了**：队列 key 属于「服务数据」，和数据库表是同一层东西。按 T2 的契约，它应该由**持有 Redis 的那个存储单元**声明：

```ts
// 各仓自己的 stores 定义里（一处，不是每个测试文件一处）
defineStore(redis, {
  clean: async (client) => {
    await clearQueueNamespace(client, `${env.REDIS_KEY_PREFIX}`)
    await clearQueueNamespace(client, `${env.REDIS_KEY_PREFIX}:cache`)
  },
})
```

框架只在 `redis-queue` 的 `test` 出口补一个纯工具（已有正确范本 `export * as test from './test-helpers.js'`）：

```ts
// @taicode/common-server/redis-queue（经 `test` 出口）
/**
 * 仅测试用：清空某前缀下的全部 key。
 * `KEYS` 会阻塞 Redis —— 只允许测试库调用，docblock 必须写「禁止生产」。
 */
export function clearQueueNamespace(
  redis: Pick<RedisClientType, 'keys' | 'del'>,
  namespacePrefix: string,
): Promise<number>
```

### 7.3 边界

- **不猜前缀**：调用方显式传（`'expense-service/'`），避免误清同库其它服务；
- **`KEYS` vs `SCAN`**：测试库数据量小，`KEYS` 的简单性优先，配文档警告；要保守就 `SCAN` 分批（多 15 行）；
- **不新增 `TestServer.clearQueue*` 方法**：`clean()` 已经把存储与服务单元全叫一遍（`cleanServerUnits()`），再开一个同义方法只会让「该调哪个」变成需要记的事。

---

## 8. T7：`verify()` 的 `accessControls` 入参（并入 T4）

设计见 §5.5，本节只保留证据。

### 8.1 背景

account `helpers/gateway/gateway.test.ts:160,171` 需要构造「运行期传入非法枚举值」，只能写：

```ts
// eslint-disable-next-line @typescript-eslint/no-explicit-any
accessControls: ['InvalidControl'] as any
```

而 `as unknown as` 是被禁止的（交接 §1），所以这里卡在「两害相权」上——根因是框架把入参写成了**过窄的枚举联合**，而它在运行期本来就要处理未知值。设计见 §5.5。

---

## 9. T8：可注入时钟（设计卡，不进 beta.10）

**裁定：符合预期，维持设计稿。** 本节内容不变，只是不进 beta.10 的落地批次。

### 9.1 现状

- account 生产侧 **63 处**直接读系统时间（`security-binding/service.ts:178,307,413,638`、`organization/service.ts:193`、限流 `retryAfter`…），测试因此有 **22 处容差断言**（`toBeGreaterThan(Date.now() + 55*60*1000)`）与一批「造过期数据」；
- 框架自己也直接读（`rate-limit/limiter.ts:14`、`redis/cache.ts:306`、`rate-limit/*-store.ts`）；
- 四仓 `vi.useFakeTimers()` = **0 处**（说明大家宁愿写容差断言，也不愿和假时钟搏斗）。

### 9.2 为什么不是「加个 ctx.clock 就完事」

`vi.useFakeTimers()` 只冻住进程内 `Date`，**数据库侧 `@default(now())` 完全不受影响**。于是「冻结时钟」会立刻暴露一致性裂缝：服务写 `createdTime = clock.now()`（假时间 2020），DB 默认列写真实时间 2026。
正确形态要求同时满足：

1. 框架与服务**不直接读** `Date`/`now()`，统一走 `ctx.clock.now()`；
2. 所有时间戳**显式传值**（不用 DB `@default(now())`），或 DB 侧也由同一时钟填充；
3. 缓存 TTL / 限流窗口 / 队列可见性超时都接受时钟参数（`RateLimitStore` 已经是「传进去的时间」，可复用）。

### 9.3 设计骨架（供后续展开）

```ts
export interface Clock {
  now(): Date
  /** 单调时钟，用于「耗时」而不是「时刻」 */
  monotonicMs(): number
}

/** 生产：systemClock；测试：createTestClock({ start: '2026-01-01T00:00:00Z' })，可 advance() */
export function createTestClock(options?: { start?: Date | string }): Clock & {
  advance(ms: number): void
  set(at: Date | string): void
}
```

接口放 `common-base`（`Clock` 类型）还是 `common-server`（`ctx.clock`）需要定；倾向 `common-base` 定义类型、`common-server` 注入实例。

### 9.4 排期建议

单独设计卡（含「时间戳显式传值」的迁移面：account 63 处 + 框架 8 处 + 四个仓的 DB 默认值），**不塞进 beta.10**。
近期缓解：对 `securityCode` / `securityBinding` 这类「有过期时间」的断言，用**显式传 `expiresTime` 的夹具**（account 的 `given.securityCode({ expiresIn })` 就是为此设计），而不是容差断言。

---

## 10. 落地顺序与验收

### 10.1 顺序（每步独立可发）

| 批 | 内容 | 为什么这个顺序 |
|---|---|---|
| **beta.10-a** | T1（取消 `syncTestSchemaStructure` 导出） | 三仓迁移的**前置**；纯删减，无新增 API |
| **beta.10-b** | T2 + T6 | `clean()` 契约先立起来；`clearQueueNamespace` 只是它的一个实现材料 |
| **beta.10-c** | T4 + T3 + T7 | `reset()` / `reprovision()` 两个原子操作、ready 重放、`accessControls` 放宽必须同批：它们互为验收前提 |
| **beta.10-d** | T5 | 独立、无前置；依赖 T4 的 `reset()` / `reprovision()` 做会话失效验收 |
| 设计卡 | T8 | 需要跨包（base/server）与四仓迁移面评估 |

### 10.2 统一验收口径

- 每个新增导出都要有**行为测试**（不是快照），并且覆盖 §各节的负向用例；
- 每个新增导出都要在 `app/index.ts` / `redis-queue/index.ts` 的 docblock 里写「谁提供功能谁提供测试工具」这一条理由（C1–C4 判据的具体命中项）；
- 不破坏既有语义：`createTestServer` 返回类型只增不改、`defineTestData` 的 `cleanup` 从必填降为**可选**（既存脚本无需改动）；
- **本轮是破坏性变更**：`resetTestData()` / `syncTestSchemaStructure` / `flushServices()` 三个 API 消失，仓库不升版就不能升 common；迁移说明必须与代码同一 PR；
- `reprovision()` 是本轮唯一会**让旧实例失效**的 API，文档与示例必须成对出现（`let server` 而非 `const`）；`reset()` 保引用不变，示例用 `const`；
- `createTestServer()` 的返回值保持「只有测试真正需要的东西」：**不得**往外挂装配期内部句柄（`StoreSetupUnit[]` 之类）。要新的能力，先问它是不是该落在 boot 层。

### 10.3 与 account 侧的关系

account 的 `packages/server/testing/`（请求包装 / `given.*` / 断言）**不依赖**本文任何一项，可以先做。交叉点只有两个：T4 落地后 `given.permissionOperation()` 与 `permission/router.test.ts:461-467` 的手工补数据可以删；T5 落地后 15 处 / 10 文件的 `signToken` 收口成「`testdata/` 里插一个真实用户 + `testServer.auth.issueSession(TEST_USER)`」，手工 `signToken` 只保留在「过期 / 篡改 token」负向用例里（T3 §4）。

---

## 11. 明确不做

| 项 | 判据 | 结论 |
|---|---|---|
| 工具进程的环境结算 API（`loadTestEnvironment` / `resolveTestDatabase` / …） | 与 §2 裁定冲突：顺序即安全前提，不能交回调用方 | 不导出 |
| **`syncTestSchemaStructure`（已存在的导出）** | 结构初始化是 npm script / 存储 `init()` 的事，框架不该再供第三条路径；且「同步策略」属于仓库 | **撤销**（§2.3）。各仓改用自家同步脚本，`schema-sync.ts` 与测试一起删 |
| **`resetTestData()`（已存在的方法与内部函数）** | 它与完整复位是两条并行重置路径，选错必漏 ready 副作用与内存态（§4.1 的真 bug） | **撤销**（§4）。复位收口为 `reset()`（闸门 + 四步，实例不变）与 `reprovision()`（四步，换实例） |
| **`cleanServerData()`（上一版提案里的公开方法）** | 清理必须是 `reset()` 的第 2 步、`reprovision()` 的第 2 步；开成公开方法就是“两条路径”重演 | **不提供**（§3.3）。能力下沉为 `core/boot/lifecycle.ts` 的 `cleanServerUnits()` |
| **`flushServices()`（已存在的公开方法）** | 它只是在代替单元 `dispose()` 做落盘，而 `app.close()` 已经会跑 `dispose()`；且它的失败被吞，是偶发红最难查的形态 | **撤销**（§4.2 / §5.4） |
| `TestServer.storeUnits`（装配期句柄） | 把 boot 层的 `StoreSetupUnit[]` 变成上层公开契约，测试就能绕过 `reset()` / `reprovision()` 自己编清理流程 | **不提供**（§5.2）。单元只活在 `assemble()` 的闭包里 |
| `truncateTestSchema` | 不存在「只清一部分」的合法场景（§3.4） | 不提供；由 `clean()` 契约替代 |
| 测试用 `AuthClient` 替身 | 原禁止项（「一律不做」）已**撤销并收窄**（T3 §0 D2）：只允许「鉴权委托外部提供方、本仓没有登录路由」的消费方仓使用 `testAuth.createStubAuthClient()`，且经 `services` 槽位 `auth` 键换掉**提供方这一个项**；**有真实签发能力的仓仍用生产提供方**，不得用替身绕开自己的登录与鉴权 | 限定用途后提供（`testAuth`） |
| `defineTestAuth` / `testdata/auth.ts` | 会话能力已经挂在 auth 提供方契约上（`AuthSessionIssuer`）；再开一条「应用侧登录适配器」等于多一条签发路径，还得顺手重写 cookie 装配 | **不提供**（§6.3/6.4）。`auth.issueSession()` 直接调用中间件注册的提供方，凭据来自 `testdata/` |
| 框架接管 `Date` 的可替换性（T9） | 不是 common 该考虑的；vitest 对 `Date` / 定时器的 mock 已足够 | 不做 |
| 装配末尾自动 reset（本文件上一版的 §6） | 与 `clean()` + `reset()` 的显式模型重复；「干净世界」交给 `beforeEach` 一句 `reset()` | 不做；写进迁移文档 |
| `inject` / `post` 请求语法糖 | C1 不满足（只有 account 有 15 份） | 进 account 仓内 kit |
| `waitFor` / `pollUntil` | C1/C4 不满足（四仓共 5 处 `setTimeout` 且非轮询） | 不做；队列已有 `waitQueueCompletion` |
| 确定性 ID 生成器 | C1 不满足（四仓 0 处 `randomUUID` 冲突证据；requestId 已有 `x-request-id` 注入缝） | 不做 |
| 领域夹具（用户/权限/组织/配置） | C2 不满足 | 进各仓 `testdata/` 与 `testing/` |
| 各仓 lite harness（`test/app.ts`） | **已推翻**：其 core-only 能力是重复动作，不是仓内特例（`design.md` §10-32） | **不进框架 API 的口径作废**：能力由 `createTestServer` + `reset()` 收编（真实装配的 app 直接 `inject`），鉴权仍走 T5 的 `testServer.auth.issueSession()`；`createTestRouterContext` / `createTestMiddlewareContext` / `requestUser` / `requestToken` 均已撤销（T2），迁移时直接删除仓内 `test/app.ts` |
| 跨文件共享装配（`isolate: false`） | 收益（35–70s）远小于偶发红风险 | 不做；提速走 reset 粒度/分片（另开卡） |
