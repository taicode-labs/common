# 测试支撑能力缺口（T1，已落地）

> 前置：`design.md` §7（测试支撑）、`research/H-release-migration.md`（历史证据）。
> 来源：2026-11-04 四仓测试脚手架审计（`account/product/server-test-hygiene-audit.md`）。
> 状态：**已裁定并已实现**——`createTestServer` / `reprovision()` / `reset()` 已落地，现行契约以 `design.md` §7 为准；本文保留逐条裁定理由与尚未落地的部分（§7 交付项）。
> **2026-11-04 复核后修订（三处方向性修正）**：① 撤销 `syncTestSchemaStructure`（结构归 npm script，§2.3）；② 撤销 `resetTestData()`（重置只留 `reprovision()` 一条路，§4）；③ `signIn()`/`signOut()` 直接打**真实登录/登出路由 + 真实账号密码**，不设 `defineTestAuth` 适配层（§6.3）。
>
> **落地后二次修订（beta.10 实现真相）**：重置入口定名 **`reprovision()`**（不是 `resetServer()`——它已经在 `TestServer` 下面，不必重复 `server`）；`flushServices()` 与 `cleanServerData()` **都不作为公开 API 存在**：前者被 `app.close()` 里的逐单元 `dispose()` 完全替代，后者的职责下沉为 boot 层的清理步骤（§3.3，现为 `cleanSeeds()` / `cleanStores()`）；`reset` 相位**整体删除**（§3.2）；`createTestServer()` 的返回值**不得外漏装配期产物**（如 `UnitRegistry`，§5.2）。
> **口径同步（现行）**：`clean` 分两层，都叫 `clean`——`reset()` **没有选项**，先由 `store.clean` 按 store 声明序整体清空该 store 拥有的全部数据，再由 `seed.clean` 为没有 `store.clean` 的 store 按标记逆序精确回滚；后者只动自己的数据、可并行，前者不可与同库并行。数据初始化仍写在 `defineStoreSeed` 里；config 由 `reset()` 重跑，client / service 的内存态归 `reprovision()`（`design.md` §4.1 / §4.8 / §7.3）。本文早期章节的 `cleanUnits()`、以及「软复位 / 硬复位 + `reset({ full: true })`」的二分都已取消，保留为历史裁定；本文其它 `resources` / `setup()` 等旧生命周期名词，现行等价物是 `create` / `init`。
> 命名：`T*` = test-support 系列提案；同期的 `N*`（接口细化）、`M*`（落地）、`P*`（引导关闭）系列均已取代归档，见 `README.md`。

---

## 0. 判据：什么该进框架，什么不该

四条判据（缺一不可，防止「提前造能力」）：

| # | 判据 | 反例（不该进框架） |
|---|---|---|
| **C1** | **重复次数**：同一份实现或同一个绕过动作在 **≥2 个仓**（或同仓 ≥5 个文件）出现 | account 的 `inject` 包装 15 份——只在本仓，进仓内 kit |
| **C2** | **领域无关**：能力不含任何仓的业务概念 | `given.user()` / `signInAs`（依赖 account 的 Secret 表、cookie 名） |
| **C3** | **边界可注入**：它是「外部提供方」或「进程级资源」，天生应该可替换 | 领域夹具（BillingItemGroup、权限基线） |
| **C4** | **框架自己也需要**：框架测试、或框架引导链路要用同一份 | `waitFor` 轮询（四仓 0 处；队列已有 `waitQueueCompletion`） |

**参考实现**：`packages/server/source/redis-queue/index.ts:16` 的 `export * as test from './test-helpers.js'`。
它同时满足 C1–C4，并且示范了正确形态——**谁提供功能，谁提供配套测试工具**，测试工具与功能同出口、同版本、同文档。

### 0.1 已满足、只差「采用」的（不属于本文）

`createTestServer` / store seeds（`defineStoreSeed` 模块 + store 定义的 `seeds` 数组）/ `RateLimitStore.clear` 已在 beta 系列落地。
单 store / 单 service 的单元层入口见 `T5-unit-testing.md`（`createTestStore` / `createTestService`；旧架构的 `createTestServiceContext` 已随 define* 重构删除）。
（`syncTestSchemaStructure` 也在 beta.9 落地，但本轮裁定要**撤销**它，见 §2.3；`resetTestData()` / `flushServices()` 同理，见 §4。）
三仓（`expense` 3.7.11、`observai` 3.7.11、`release` 3.7.13）**尚未升级**，故仍各自持有 `source/test/*`（764 行）+ 配置 mock（127 行）+ 三份字节相同的 135 行自检（405 行）+ vitest DB 闸门（≈120 行）≈ **1,450 行重复**。
本文只处理「升级之后仍然缺」的部分。

### 0.2 本轮评审裁定（原清单逐条结论）

| # | 原主张 | 裁定 | 落点 |
|---|---|---|---|
| **T1** | 导出 `loadTestEnvironment` / `resolveTestDatabase` / `assertTestDatabaseSchema` / `deriveTestDatabaseUrl` 给工具进程 | **否**。业务只提供基础 ENV，其余 `.env` 分层由 common 按场景自动加载；不导出这一堆、也不定义「common 会自动加载哪些环境变量」的清单 | §2 |
| **T1b** | `syncTestSchemaStructure` 作为框架 API 存在 | **删除该 API**。数据库结构初始化本来就是 npm script 里跑 prisma 的事；store 的 `create` / `init` 每次装配都会执行一次，同样能做这件事。框架不需要第三条路径 | §2.3 |
| **T2** | 新增通用 `truncateTestSchema` | **改为契约**：清数据本来就是实例重置的一部分；**不单独暴露公开方法**，能力下沉为 `seed.clean`（精确回滚）与 `store.clean`（整体清空），由 boot 层的 `cleanSeeds()` / `cleanStores()` 编排 | §3 |
| **T3** | `truncateTestSchema` 作为独立场景 / 独立代码存在 | **删除**。不存在这个场景，也不存在这个 API | §3.4 |
| **T3b** | `resetTestData()` 吸收清理与 `onReady` 副作用重放 | **删除该方法**。清理、ready 重放与内存态重置都归 `reprovision()`——只清数据必然漏掉 ready 副作用与内存态，那正是原 bug 的根因 | §4 |
| **T4** | `resetServer()`：清数据 **+** 重跑 server 完整生命周期，把实例恢复到「刚装配完」 | **采纳并改名 `reprovision()`**，作为「重置的唯一入口」——**它同时取代 `resetTestData()` 与 `cleanServerData()`**（两者都不存在，见 T3b） | §5 |
| **T5** | —（新增） | `TestServer` 提供 `signIn()` / `signOut()`，走**真实登录/登出路由**与真实账号密码，不做任何替身 | §6 |
| **T6** | `clearQueueNamespace` 上提框架 | **降级**：队列 key 属于「服务数据」，整体清 namespace 归持有队列的 store 的 `clean()`（复位第一道），精确回滚归对应 seed 的 `clean()`（store 没有 `clean` 时兜底）；框架只留 `redis-queue` 的 `test` 出口 | §7 |
| **T7** | `verify()` 的 `accessControls` 放宽 | **并入 T4**：它是「构造非法值验证降级」的连带需求，跟 `reprovision()` 的验收一起做 | §5.5 |
| **T8** | 可注入 `Clock` | **符合预期**，维持设计卡，不进 beta.10 | §9 |
| **T9** | 框架接管 `Date` 的可替换性 | **不做**。不是 common 该考虑的；vitest 对 `Date` 的 mock 支持已经够用 | §11 |

---

## 1. 缺口总表

| ID | 缺口 | 判据 | 优先级 | 风险 | 预估 |
|---|---|---|---|---|---|
| **T1** | 环境加载收口（**不新增导出**）+ **删除 `syncTestSchemaStructure`**（结构归 npm script） | C4 | **P0** | 低 | 净减 ~120 行 |
| **T2** | 数据清理契约 `seed.clean()` / `store.clean()` + boot 层 `cleanSeeds()` / `cleanStores()`（**无公开方法**） | C1+C4 | **P0** | 中 | ~120 行 + 测试 |
| **T3** | `ready` 副作用重放（`reprovision()` 的内部环节，**不再有 `resetTestData()`**） | C1+C4 | **P1** | 中 | 并入 T4 |
| **T4** | `TestServer.reprovision()`（**取代 `resetTestData()` / `cleanServerData()`**：清理 + ready 重放 + 重新装配） | C1+C4 | **P1（已实现）** | 高 | ~170 行 + 测试 |
| **T5** | `TestServer.signIn()` / `signOut()` | C1+C4 | **P1** | 中 | ~80 行 + 测试 |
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
2. **store 的 `init()`**：`buildStores` 在每个 store `create` 之后按声明序调用一次，写在里面的逻辑天然「每次装配执行一次」。

两条通道都成立。**测试场景优先第一条**：`reprovision()` 会重跑装配（§5.3），所以 `init()` 里的东西会被逐用例触发一次，只适合放毫秒级动作（开连接、预热）。这条约束写在 §4.3。

所以：

- **删除 `syncTestSchemaStructure`**（现导出在 `source/app/index.ts:244`，实现 `core/test-support/schema-sync.ts`）——它是「框架判断该不该同步结构」的越界：同步策略（跑什么命令、要不要 `db push`）永远是仓库的决定，框架只该提供「启动时有个地方能跑一次」。
- 各仓现有的 `setup: () => syncTestSchemaStructure(connectionString)` 改成**直接跑自己的同步脚本**（或干脆什么都不写，交给 npm script；store 不再有 `setup` 槽位）：
  - `account/packages/server/source/resources.ts:139`
  - `account/packages/server/source/helpers/database/index.ts:37`（本地包装层一并删除）
- `_test` 后缀闸门不该由框架的代用函数承担：它是**连接串结算**的一部分，已经在 `resolveTestDatabase` / `assertTestDatabaseSchema` 里，`prepareTestDatabase()` 每次装配都会过。

> 净效果是**减 API 而不是加 API**：beta.9 已有的 `syncTestSchemaStructure`（120 行 + 一个测试文件 + 各仓包装层）整片消失，四个仓的结构初始化回到「自己的 npm script 自己跑」。

### 2.4 边界与验收

- `vitest.config.ts` **不再需要** `DATABASE_URL`：测试目标由 `createTestServer()` 内部结算，配置里再写一份就是第二份事实来源。`pool` / `hookTimeout` 这类与本提案无关的配置照旧。
- `check-test-database-isolation.ts` **删除**，不要缩成字符串匹配——行为断言已由 `database.test.ts` 覆盖。
- 验收：`database.test.ts` 现有用例全复用；`schema-sync.test.ts` **随实现一起删除**；各仓装配后「表已存在」（由 npm script 保证，不再是框架断言）。

---

## 3. T2：数据清理契约 —— seed / store 的 `clean()`

> **口径已定型**：早期裁定把 `clean` 作为 store 槽位、把编排放在 `cleanUnits()`。现行实现保留
> **两个同名钩子**：`store.clean` 整体清空它拥有的数据（复位第一道），`seed.clean` 在所属
> store 没有 `clean` 时按标记精确回滚。`cleanStores()` / `cleanSeeds()` 负责编排，
> `reset()` 没有选项（`design.md` §4.1 / §4.8 / §7.3）。下面保留原始判断，并列出现行两层的边界。

### 3.1 现状

- account 的 `testdata/01-database.ts` 用 138 行做「`current_schema()` 闸门 → `information_schema` 读表 → `TRUNCATE ... CASCADE`」，刻意**不维护表清单**；
- 三仓各自维护**手写 `deleteMany` 清单**（expense 26 张、observai 14 张、release 5 张），已经出现「新增表忘了改」的漂移；
- 旧的 `defineTestData` 要求每个脚本自带 `cleanup()`，但 `cleanup` **只能删掉脚本自己插进去的东西**——测试里手工 `create` 的行、上一次失败留下的半套数据，它一概看不见。

所以真正的缺口不是「缺一个 truncate 函数」，而是**框架没有「清数据」这个契约**：谁写下数据，谁才知道按什么标记回滚；框架负责在正确的时机、按正确的顺序把所有人叫一遍。

### 3.2 现行契约：seed 声明 `clean()`，框架负责编排

```ts
export const baselineTodosSeed = defineStoreSeed<MemoryStore>({
  name: 'baseline-todos',
  load(store) { store.todos.set('seed-milk', { … }) },
  /** 复位时逆序调用：只删自己写下的行，可重复执行 */
  clean(store) { store.todos.delete('seed-milk') },
})
```

为什么**保留两层**：一个 store 的数据有多种来源（预置数据、服务运行期写入、测试手工写入）。

- `store.clean` 回答「这些数据存在哪、怎么全清」：`TRUNCATE` / 删 key 前缀 / 清内存结构，
  连运行期与手工写入一起清掉。它是 `reset()` / `reprovision()` 的第一道；要求没有在途请求，
  且不能与同库并行测试文件同时使用；
- `seed.clean` 回答「我写了什么」：按标记逐条回滚，只动自己的数据，因此适合同库并行——
  但它只在所属 store 没有 `clean` 时兜底。

`reset()` 先按 store 声明序清空声明了 `clean` 的 store，再跳过这些 store 下 seed 的 `clean`
（数据已经没了）；其余 store 只跑自己的 `seed.clean`，清不到的部分就留着。

config 由 `reset()` 整体重跑；client / service 的内存态（限流桶、缓存）属于「重新装配」，那是
`reprovision()` 的事（`design.md` §4.1 / §7）。

结构（表 / 索引 / 序列）不归 `clean` 管：它在 store 的 `create` / `init` 或 npm script 里
就已经被建好了（§2.3）。`store.clean` 只清数据，不 `DROP` 结构。

（旧的 `reset` 相位**整体删除**：不复位实例却想复位世界，必然漏掉装配期只跑一次的东西；内存态一律交给重新装配。）

### 3.3 编排在 boot 层：`cleanSeeds()` / `cleanStores()`，没有公开方法

清理需要两件事：知道有哪些 seed / store、知道先清谁。**这两件事都是装配层的事实**，所以编排落在
`core/boot/seeds.ts` 与 `core/boot/modules.ts`：

```ts
// 框架内部（core/design/server/boot/modules.ts）：复位第一道，按 store 声明序整体清空
export async function cleanStores(registry: UnitRegistry): Promise<ReadonlySet<string>> {
  const cleaned = new Set<string>()
  for (const slot of registry.layers.store) {
    const definition = getModuleDefinition(slot.unit)
    if (definition.clean === undefined) continue
    await definition.clean(registry.stores[slot.key])
    cleaned.add(slot.key)
  }
  return cleaned   // 交给 seed 清理跳过
}

// 框架内部（core/boot/seeds.ts）：seed 执行序的逆序；第一个失败即冒泡
export async function cleanSeeds(registry: UnitRegistry, options: CleanSeedsOptions = {}): Promise<void> {
  const order = resolveSeedOrder(registry.definition)
  for (const entry of [...order].reverse()) {
    if (options.skipStores?.has(entry.storeName) === true) continue   // 已被 store.clean 整体清空
    const definition = getStoreSeedDefinition(entry.seed)
    if (definition.clean === undefined) continue
    await definition.clean(registry.stores[entry.storeName], { env: registry.env, log: registry.log })
  }
}
```

`TestServer` 上**没有** `cleanServerData()`：清理必须在 `app.close()` **之前**跑（连接一断就清不了），所以它天生是 `reset()` / `reprovision()` 内部的**一个步骤**，不是一个能单独调用的入口。多开一个公开方法只会重新造出「我该调哪个」那道题——那正是撤销 `resetTestData()` 的同一个理由。

清完后**紧接着就重新装配**（§5），所以不存在「清了但没重建」的中间态：那个状态本来就是最难用的（数据空了，但内存态还是旧的）。

### 3.4 边界

- **不提供 `truncateTestSchema`**：不存在「只清某张表 / 某个 schema」的合法场景。清理粒度由写下数据的 seed（精确回滚）或 store（整体清空）界定；SQL 属于各仓 store / seed 的实现细节（它才认识自己的连接对象与方言），框架只认两个 `clean`——这正是 C2 的界。
- **两层各管一段**：`reset()` 先跑 `store.clean`（整体清空），再跳过这些 store 的 seed `clean`；没有 `store.clean` 的 store 才跑它的 `seed.clean`，两边都没写的就残留。`cleanSeeds()` 对未声明 `clean` 的 seed 不兜底。
- **不提供 `cleanServerData()`**：见 §3.3，它的职责就是 `reset()` / `reprovision()` 内部的一个步骤。
- **不保留 `flushServices()`**：它原本的唯一用途是「在 truncate 之前把缓冲区写入落库」，而这件事在 `app.close()` 里已经白送了——关闭流程的 `disposeServices()` 逐单元调 `dispose()`，缓冲落盘本来就归 `dispose()`。保留 `flushServices()` 会造出「`dispose()` 兼任 flush」这条靠人自觉的隐含契约，删掉它反而把语义理清了。
- **闸门不变**：`reset()` / `reprovision()` 先过 `assertCleanableEnvironment(env.ENV)`，且看的是**装配快照**（事后改 `process.env.ENV` 不改变结论）。
- **失败即抛出**：清理没做干净还继续跑，后面全是伪绿；任一 `clean` 失败即中止，后续 store / seed 都不再清理。
- **不碰结构**：任何 `DROP` / `ALTER` / `prisma db push` 都不属于这里。表结构在 store 的 `create` / `init` 或 npm script 里建，`clean` 只清数据（详见 §2.3 的撤销裁定）。
- **预置数据声明 `load`，按需配 `clean`**：`reset()` 由「`cleanStores()`（整体清空）→ `cleanSeeds({ skipStores })`（兜底回滚）→ 重放 readyTasks → 重放 store seeds → 重跑 configs」完成。`store.clean` 可选，有它就连手工 / 运行期数据一起清掉，代价是不能与同库并行；没有它才需要 `seed.clean` 兜底。

### 3.5 验收

| 用例 | 期望 |
|---|---|
| seed `load` 写入的行，且声明了 `clean` | `reset()` 后消失，`load` 重放后回到基线 |
| seed `load` 写入的行，未声明 `clean` | `reset()` 后**残留**（框架不兜底） |
| 测试里手工 `create` 一行（不经 seed）后 `reset()`，store 无 `clean` | 保留；用例靠唯一数据隔离 |
| 测试里手工 `create` 一行后 `reset()`，store 有 `clean` | 消失，store 被整体清空后重新装载基线 |
| store 声明了 `clean` | 按 store **声明序**执行；这些 store 的 seed `clean` 被跳过 |
| store 未声明 `clean` | 跳过整体清空，它的 seed 仍按标记回滚 |
| 任一 `clean` 抛错 | 冒泡，后续 store / seed 的 `clean` 与重放都不执行 |
| `ENV=production` | 抛错，一个 `clean` 都不跑 |
| 多个 seed 声明了 `clean` | 按 seed 执行序**逆序**执行 |
| `TestServer` 的键集 | **只有** `app / env / stores / configs / clients / services / log / routes / api / reset / reprovision`（`api` 由 T3 提案追加），没有 `registry` / `testData` / `cleanServerData` / `flushServices` |
| `defineStore({ clean })` | 类型层面可写；`clean` 必须是函数，定义期校验 |

---

## 4. T3：`resetTestData()` 撤销 —— 重置只保留一条路

### 4.1 现状（真实 bug，不只是脏）

框架内置 `auth` 能力在 `onReady` 里把 swagger 收集到的权限目录**注册一次**（`submitPermissionOperations`）。
`resetTestData()` 清空 `PermissionOperation` 表之后 **`onReady` 不会重跑** → 第一次 reset 之后权限目录永久为空。

后果：account `permission/router.test.ts:461-467` 手工 `permissionOperation.createMany` 补数据；四个接 auth 的仓都会踩。这是「框架能力缺口转嫁给测试」的典型。

**根因不是「忘了重放」，而是这个方法的边界画错了**：它试图在**不复位实例**的前提下复位世界。而装配期只跑一次的东西至少有三类——`onReady` 副作用、`config` 快照、`clients`/`services` 的内存态（限流桶、连接池、缓存）——这三类永远不可能靠「清表 + 装数据」拨回去。

### 4.2 裁定：删掉 `resetTestData()`，重置统一走 `reprovision()`

给出两个名字、两条路径，唯一的后果就是每次写测试都要先想「我该调哪个」，而选错的那个方向（轻的那个）永远会漏掉 ready 副作用与内存态——**这正是 4.1 那个 bug 的成因**。所以：

- `TestServer.resetTestData()` **从接口删除**；`core/test-support/testdata.ts` 里的 `resetTestData()` 内部函数一并删除（其能力被 §3 的 seed `clean` 契约与 §5 的 `reprovision()` 完整覆盖）；
- `TestServer.cleanServerData()` **不存在**：清理是 `reprovision()` 内部的第 2 步，不是第二个入口（§3.3）；
- `flushServices()` **也不存在**：「先把缓冲写入落库」由 `app.close()` 里的逐单元 `dispose()` 承担——那是同一件事的同一个位置；
- 装载 / 清理原语保留为**内部函数**（`core/boot/seeds.ts` 的 `runSeeds()` / `cleanSeeds()`、`core/boot/modules.ts` 的 `cleanStores()`），只被装配链路（`startServer` / `buildApp`）与 `reset()` / `reprovision()` 调用；**不从包里导出**（业务侧只写 `defineStoreSeed` 模块并列进 store 的 `seeds` 数组，见 `design.md` §4.8）；
- `TestServer.seeds`（已发现的 seed 名单）**不存在**：它是装配期的中间产物，而它唯一的用法「再装一遍基线」正是 `reprovision()` 本身。外面既没有 `runSeeds` 可拿它做什么，也没有第二个入口需要它——挂出去只会让人以为「我该自己编排装载顺序」，与 `registry` 是同一类外漏；

### 4.3 迁移：32 处 `beforeEach` 怎么改

account 里 `beforeEach(() => testServer.resetTestData())` 共 **32 处**（三仓合计更多）。**不要机械替换成逐用例 `reprovision()`**：它要重建连接与实例，是整条链路里最贵的一步。改成文件级装配、按需复位：

```ts
let server: TestServer<...>
beforeAll(async () => { server = await createTestServer(app) })
afterAll(async () => { await server.app.close() })
```

三点必须写进迁移说明：

1. **默认不在 `beforeEach` 里复位**：用例靠唯一数据（唯一 email / 业务键 / `randomUUID()`）互相隔离，读基线数据的断言不受影响。
2. **只有需要基线的用例才 `await server.reset()`**：放在最小的 `describe` 里，一次 `beforeEach` 覆盖该组；`reset()` 仍是真实清库 + 重放 seed，不能当全局默认动作。
3. **`reprovision()` 只在确实要清内存态（限流桶、缓存、客户端连接）时用**：它返回新实例，所以 `server` 不能是 `const`；用例内一律读 `server`，旧引用属于已关闭单元。结构同步（`prisma migrate deploy` / `db push`）仍然只能在 **npm script / `globalSetup`** 里跑一次，绝不放进 store 的 `create` / `init`。

> 换言之：store 的 `create` / `init` 里能放什么，由「它会不会被 `reset()` / `reprovision()` 反复执行」倒推。逐用例路径只允许 `reset()`，而 `reset()` 也必须保持最小：seed 的 `clean` 只删自己写下的行，seed 只放基线必需的数据。

### 4.4 验收

| 用例 | 期望 |
|---|---|
| 装配后查 `PermissionOperation` 表 | 与 swagger 声明一致 |
| `reprovision()` 后查 | **仍然一致**（`onReady` 重放，不再为空） |
| `reprovision()` 两次 | 幂等，不重复插入 |
| 用例里手工写的脏数据 → `reprovision()` | 消失 |
| 无 auth 客户端 | 不捕获、不重放，零行为变化 |
| 接口层面 | `TestServer` 上不存在 `resetTestData` / `cleanServerData` / `flushServices`（类型断言即可） |

---

## 5. T4：`reprovision()` —— 恢复到「刚装配完」

### 5.1 为什么它不是「清数据」的别名

清数据只能把**数据**拨回去。但装配期还发生过一堆**只跑一次**的事：

- store 的 `create` / `init`（建连接池、预热）；
- config 的取值与活视图（内存里的配置对象）；
- clients / services 的实例与 `init()`；
- `plugins` / 系统路由 / 业务路由的注册；
- `onReady` 的钩子（swagger 文档、权限目录上报）；
- `app.ready()` 本身。

其中 **Fastify 的 `ready()` 是一次性的**：同一实例上不可能再跑一遍注册与钩子。所以「重跑完整生命周期」只有一条路——**关掉旧实例，重新装配一个新实例**。`reprovision()` 就是这件事，并把「关之前先清数据」串进去。

### 5.2 API

```ts
interface TestServer<Env, Stores, Configs, Clients, Services> {
  /**
   * 重新装配一个新的实例：清数据 → 关闭旧实例（units 逆序 dispose） → 重新装配 → 重新装载基线。
   *
   * 返回**新的** `TestServer`；调用之后旧实例作废（`app` 已 close，单元已 dispose）。
   */
  reprovision(): Promise<TestServer<Env, Stores, Configs, Clients, Services>>
}
```

为什么叫 `reprovision` 而不是 `resetServer`：它已经在 `TestServer.reprovision()` 下面，`Server` 是重复的；而且它的语义是「重新供给一份新的」，不是「把同一个拨回去」——`reset` 会误导人以为还是同一个实例。

**返回值里没有装配期产物**。`reprovision()` 内部需要 `UnitRegistry`（单元定义与实例表）来排清理序，但那是 **boot 层的类型**：

```ts
// ❌ 曾经这样（错）：装配产物往外漏
interface Assembly<...> extends TestServer<...> {
  readonly registry: UnitRegistry   // 下层实现细节变成上层公开契约
}

// ✅ 现在：单元只活在 assemble() 的闭包里
async function assemble(...): Promise<TestServer<...>> { … }
```

理由是**分层职责**：`UnitRegistry` 存在唯一意义是给 `reprovision()` 排清理序，而这个能力已经下沉为 `cleanSeeds()` / `cleanStores()`（§3.3）。一旦它在返回值上，测试就能绕过 `reprovision()` 自己拼清理流程——那又是「两条路径」的老问题。

用法（**只在需要重新供给内存态时调用**，不是 `beforeEach` 的默认动作）：

```ts
let server = await createTestServer(defineServer({ ... }))
afterAll(() => server.app.close())

it('限流桶从零开始', async () => {
  server = await server.reprovision()   // 仅这一组需要干净内存态
  // …
})
```

日常用例靠唯一数据隔离；需要回到数据基线时调用 `server.reset()`（实例与连接不变），
不要把 `reprovision()` 放进文件级 `beforeEach`——每次都会重建连接与实例。

### 5.3 执行序（固定）

```
cleanSeeds()              用**旧实例**的连接按 seed 逆序回滚（此时它还没关）
  → app.close()          services → clients → configs → stores，各按逆声明序 dispose
  → 重新装配          createFastify → stores → core → configs → clients → services
                       → plugins → 系统路由 → 业务路由 → app.ready() → onReady 基线任务
  → runSeeds()           基线装载（写数据后刷新一次 configs）
```

四点必须写进 docblock：

1. **env 快照沿用**，不重跑 `prepareTestDatabase()`：实例的身份就是测试，身份不该在生命周期中途被重新结算；重跑还会二次加载 `.env`，引入与「这次装配实际连的是哪个库」无关的漂移。
2. **`app.close()` 失败不阻断重装**：`disposeUnits()` 是 continue-on-error（单点失败记录后继续），`reprovision()` 沿用同一语义——旧实例关不干净也要给出新实例，否则一次偶发关闭失败会让整个文件无法继续。
3. **数据清理必须在 close 之前**：close 之后连接已断，seed 的 `clean` 无从执行。
4. **ready 副作用不必单独重放**：`reprovision()` 紧接着就重新装配，新的 `onReady` 天然跑一遍——不需要一个独立的 `replayReadyEffects()`。

### 5.4 必须一起解决的三个已知问题

| 问题 | 现状 | 本项要求 |
|---|---|---|
| `flushServices()` 的失败被吞 | 曾经靠 `flushServices()` 把缓冲落库，而它的失败被 `disposeServices` 的 `try/catch` 吞掉 → `P2003` 类偶发红最难查 | **已解决**：`flushServices()` **删除**。缓冲落盘本就属于单元 `dispose()`，`app.close()` 会跑它 |
| `reset()` 与 `dispose()` 混用 | 两者都是「逐单元调某个方法」，`dispose()` 被要求幂等、可在中途执行（隐含契约靠各仓自觉） | **已解决**：`reset` 相位整体删除，seed 的 `clean` 是**可重复**相位，`dispose()` 只在 close 里 |
| 单元句柄失效 | 测试里缓存的 `server.stores.database` 在 close 后不可用 | 文档写明：`reprovision()` 之后只能用**返回的新实例**；旧引用属于已关闭单元 |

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

## 6. T5：`signIn()` / `signOut()`

### 6.1 现状

两条路都难走：

- 三仓用 `createTestApp({ withAuth: true })` 手工 `decorateRequest('user'/'token')` + `onRequest` 塞假用户，调用点 **30 处**（expense 23 / release 4 / observai 3），还有 `token: {} as Token`；
- account 走真链路（`secretService.createSecret` + `signToken`），同一段签 token 的代码抄了 **17 份**。

`AuthService` 是**业务注入**的外部契约，框架不知道账号密码怎么校验——但它完全可以知道「登录之后这次请求带上什么」。所以框架该提供的是**会话的产物流**，而不是登录实现。

### 6.2 API

```ts
interface TestServer<...> {
  /** 走一次**真实登录路由**，返回可直接喂给 `app.inject()` 的凭证 */
  signIn(credentials: Record<string, unknown>): Promise<TestSession>
  /** 走一次**真实登出路由**，并作废该会话 */
  signOut(session: TestSession): Promise<void>
}

/** 可直接展开进 inject / fetch 的凭证 */
export interface TestSession {
  /** `Authorization: Bearer <token>`（若登录返回了 token） */
  headers: Record<string, string>
  /** 按配置的 `server.cookieNames` 装配好的 cookie 串 */
  cookies: string
  /** 登录返回的原始载荷（业务断言用） */
  payload: unknown
}
```

用法：

```ts
const session = await server.signIn({ username: 'admin', password: 'admin-123456' })
const res = await server.app.inject({ method: 'GET', url: '/users', headers: session.headers })
await server.signOut(session)
expect((await server.app.inject({ url: '/users', headers: session.headers })).statusCode).toBe(401)
```

### 6.3 实现方式：`app.inject()` 打应用自己的登录路由

**不做任何替身、不做应用侧接入层**。`signIn()` 就是把 `credentials` `POST` 到应用**真实的**登录路由：

```ts
// 框架内部（伪代码）
signIn: async (credentials) => {
  const res = await app.inject({ method: 'POST', url: signInPath, payload: credentials })
  if (res.statusCode >= 400) throw new SystemError('TEST_SIGN_IN_FAILED', res.body)
  return { headers: pickAuthHeader(res), cookies: res.headers['set-cookie'], payload: res.json() }
}
```

这要求装配期知道登录路由在哪。两个可选做法（**倾向前者**）：

1. **装配期在 `defineServer` 上声明**：`defineServer({ ..., testAuth: { signIn: 'POST /sign-in', signOut: 'POST /sign-out' } })`——显式、可校验、与 `routers` 的注册前缀走同一套解析；
2. 约定路径：默认 `POST /sign-in` / `POST /sign-out`，可在 `defineServer` 覆盖。

两点必须写进 docblock：

- **凭据由 store seed 提供**：基线 seed 里插的是一个**真实用户**（真实密码哈希，走应用自己的 `sign-up` / 哈希逻辑，不是伪造行）。`signIn()` 拿到的就是这份明文密码——所以密码必须写在 seed 里，或由 `load` 时返回并登记。**不用假密码**：假密码会让「登录失败」与「鉴权失败」在测试里长得一样；
- **会话的 cookie 名走 `resolveCookieNames(config)`**（与内置 `auth` 能力同一个解析），所以 `session.headers` / `session.cookies` 与生产请求同形。

`signOut()` 同理 `POST` 到登出路由，并把 `session.headers` 带上——不动用任何内部服务。

### 6.4 边界

- **不提供 `signInAs(user)`**：那是领域夹具（C2 不满足），进各仓的 store seeds；
- **不替换 auth 能力**：`signIn()` 打真实路由，`AuthService` 仍是业务注入的那一个。`createTestAuthService` **不做**——它会让测试绕开整条鉴权链路，与「测试必须跑在生产同一套装配上」冲突；
- **不提供 `defineTestAuth` / 单独的 auth seed**：上一版设计想在应用侧写一个登录适配器（`ctx.services.auth.login()`）。**这个间接层不该存在**——它绕过了路由、绕过了中间件、还要顺手重写一遍 cookie 装配，是第三条路径。真实路由就是唯一入口；
- **不缓存会话**：每次 `signIn()` 都真登一次，避免「共享 session 导致登出互相影响」这类跨用例耦合。

### 6.5 验收

| 用例 | 期望 |
|---|---|
| `signIn()` 后带 `headers` 请求受保护路由 | 200，且 `request.user` 是登录返回的用户 |
| **错误密码**调 `signIn()` | 抛 `TEST_SIGN_IN_FAILED`，且 `payload` 含登录路由的原始 4xx 响应（证明走的是真路由） |
| `signOut()` 后用同一 `headers` | 401 |
| 未声明 / 找不到登录路由 | 抛 `TEST_AUTH_UNAVAILABLE`，错在装配期可见 |
| `server.cookieNames` 配了自定义名 | `session.cookies` 用该名字 |
| `reprovision()` 之后 | 会话失效（`secret` 行已被清空） |

---

## 7. T6：队列命名空间清理（降级）

### 7.1 现状

`expense/packages/server/source/test/redis.ts:22-42` 手工维护 10 个队列名清 Redis，实际队列有 11 个（已漏 `expense-service/transaction:pay`）。框架 `clearQueue(instance)` 只能按**已知实例**清，替代不了「按命名空间扫」。

### 7.2 结论

上一版把它当成框架级缺口，**判断偏了**：队列 key 属于「服务数据」，和数据库表是同一层东西。按现行设计，整体清 namespace 由**持有 Redis 的那个 store** 的 `clean` 承担（复位第一道），精确回滚由挂在它上面的 seed 的 `clean` 在 store 没有 `clean` 时兜底（`design.md` §4.8）：

```ts
// 各仓自己的 store 定义里（一处，不是每个测试文件一处）
const queueNamespaceSeed = defineStoreSeed<RedisClient>({
  name: 'redis-queue-namespace',
  load() {},   // 没有基线数据，只登记复位动作
  clean: async (client, { env }) => {
    await clearQueueNamespace(client, `${env.REDIS_KEY_PREFIX}`)
    await clearQueueNamespace(client, `${env.REDIS_KEY_PREFIX}:cache`)
  },
})

defineStore({
  name: 'redis',
  create: (ctx) => createRedisClient(ctx.env),
  seeds: [queueNamespaceSeed],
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
- **不新增 `TestServer.clearQueue*` 方法**：`cleanSeeds()` 已经把每个 seed 的 `clean` 叫一遍，再开一个同义方法只会让「该调哪个」变成需要记的事。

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

> 下面的 `beta.10-*` 批次是当时的排期记录，已按 beta 系列落地；未落地的项见 §9.4（`Clock`）与 `T3` / `T5`。

| 批 | 内容 | 为什么这个顺序 |
|---|---|---|
| **beta.10-a** | T1（取消 `syncTestSchemaStructure` 导出） | 三仓迁移的**前置**；纯删减，无新增 API |
| **beta.10-b** | T2 + T6 | 清理契约先立起来（现由 seed `clean` 承担）；`clearQueueNamespace` 只是它的一个实现材料 |
| **beta.10-c** | T4 + T3 + T7 | 一个重置入口（`reprovision()`）、ready 重放、`accessControls` 放宽必须同批：它们互为验收前提 |
| **beta.10-d** | T5 | 独立、无前置；依赖 T4 的 `reprovision()` 做会话失效验收 |
| 设计卡 | T8 | 需要跨包（base/server）与四仓迁移面评估 |

### 10.2 统一验收口径

- 每个新增导出都要有**行为测试**（不是快照），并且覆盖 §各节的负向用例；
- 每个新增导出都要在 `app/index.ts` / `redis-queue/index.ts` 的 docblock 里写「谁提供功能谁提供测试工具」这一条理由（C1–C4 判据的具体命中项）；
- 不破坏既有语义：`createTestServer` 返回类型只增不改、store `seeds` 是可选槽位（不写就与以前完全一致）；
- **本轮是破坏性变更**：`resetTestData()` / `syncTestSchemaStructure` / `flushServices()` 三个 API 消失，仓库不升版就不能升 common；迁移说明必须与代码同一 PR；
- `reprovision()` 是本轮唯一会**让旧实例失效**的 API，文档与示例必须成对出现（`let server` 而非 `const`）；
- `createTestServer()` 的返回值保持「只有测试真正需要的东西」：**不得**往外挂装配期内部句柄（`UnitRegistry` 之类）。要新的能力，先问它是不是该落在 boot 层。

### 10.3 与 account 侧的关系

account 的 `packages/server/testing/`（装配/身份/请求/`given.*`）**不依赖**本文任何一项，可以先做。
交叉点只有两个：T4 落地后 `given.permissionOperation()` 与 `permission/router.test.ts:461-467` 的手工补数据可以删；T5 落地后 17 份 `signToken` 收口成一份「store seed 里插一个真实用户 + `server.signIn({ username, password })`」。

---

## 11. 明确不做

| 项 | 判据 | 结论 |
|---|---|---|
| 工具进程的环境结算 API（`loadTestEnvironment` / `resolveTestDatabase` / …） | 与 §2 裁定冲突：顺序即安全前提，不能交回调用方 | 不导出 |
| **`syncTestSchemaStructure`（已存在的导出）** | 结构初始化是 npm script 的事，框架不该再供第三条路径；且「同步策略」属于仓库 | **撤销**（§2.3）。各仓改用自家同步脚本，`schema-sync.ts` 与测试一起删 |
| **`resetTestData()`（已存在的方法与内部函数）** | 它与 `reprovision()` 是两条并行重置路径，选错必漏 ready 副作用与内存态（§4.1 的真 bug） | **撤销**（§4）。重置只留 `reprovision()` |
| **`cleanServerData()`（上一版提案里的公开方法）** | 清理必须在 `app.close()` 之前，注定是 `reprovision()` 的第 2 步；开成公开方法就是“两条路径”重演 | **不提供**（§3.3）。能力下沉为 boot 层的 `cleanSeeds()` / `cleanStores()`（原 `cleanUnits()`） |
| **`flushServices()`（已存在的公开方法）** | 它只是在代替单元 `dispose()` 做落盘，而 `app.close()` 已经会跑 `dispose()`；且它的失败被吞，是偶发红最难查的形态 | **撤销**（§4.2 / §5.4） |
| `TestServer.registry`（装配期单元表） | 把 boot 层的 `UnitRegistry` 变成上层公开契约，测试就能绕过 `reprovision()` 自己编清理流程 | **不提供**（§5.2）。单元只活在 `assemble()` 的闭包里 |
| `truncateTestSchema` | 不存在「只清一部分」的合法场景（§3.4） | 不提供；由 seed `clean` 契约替代 |
| `createTestAuthService`（测试用 `AuthService`） | 让测试绕开整条鉴权链路，与「同一套装配」冲突 | 不提供；改 `signIn()` / `signOut()` |
| `defineTestAuth` / 单独的 auth seed | 登录就是应用自己的路由，再加一层适配器等于绕过路由与中间件，还要重写 cookie 装配 | **不提供**（§6.3/6.4）。`signIn()` 直接 `inject` 真实登录路由 + 真实账号密码 |
| 框架接管 `Date` 的可替换性（T9） | 不是 common 该考虑的；vitest 对 `Date` / 定时器的 mock 已足够 | 不做 |
| 装配末尾自动 reset（本文件上一版的 §6） | 与 seed `clean` + `reset()` / `reprovision()` 的显式模型重复；复位是真实 IO，不能默认每用例执行 | 不做；迁移文档要求文件级装配、按需复位 |
| `inject` / `post` 请求语法糖 | C1 不满足（只有 account 有 15 份） | 进 account 仓内 kit |
| `waitFor` / `pollUntil` | C1/C4 不满足（四仓共 5 处 `setTimeout` 且非轮询） | 不做；队列已有 `waitQueueCompletion` |
| 确定性 ID 生成器 | C1 不满足（四仓 0 处 `randomUUID` 冲突证据；requestId 已有 `x-request-id` 注入缝） | 不做 |
| 领域夹具（用户/权限/组织/配置） | C2 不满足 | 进各仓的 store seeds 与 `testing/` |
| 各仓 lite harness（`test/app.ts`） | `H-release-migration.md` F13 已裁定为「正当 L3」 | 迁移后由 T5 替代，但不进框架 API |
| 跨文件共享装配（`isolate: false`） | 收益（35–70s）远小于偶发红风险 | 不做；提速走 reset 粒度/分片（另开卡） |
