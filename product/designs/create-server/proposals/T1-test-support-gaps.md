# 测试支撑能力缺口（beta.10 候选）

> 前置：`design.md` / `N1-define-server-slots.md` / `H-release-migration.md`。
> 来源：2026-11-04 四仓测试脚手架审计（`account/product/server-test-hygiene-audit.md`）。
> 状态：**设计草案，不代表已排期**。本文只设计 API 与行为，不改代码。
> 命名：`T*` = test-support 系列提案（与 `N*` 接口细化、`M*` 落地、`P*` 引导关闭并列）。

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

`createTestServer` / `createTestServiceContext` / `defineTestData` / `resetTestData` / `flushServices` / `syncTestSchemaStructure` / `RateLimitStore.clear` 已在 beta.8→beta.9 落地。
三仓（`expense` 3.7.11、`observai` 3.7.11、`release` 3.7.13）**尚未升级**，故仍各自持有 `source/test/*`（764 行）+ 配置 mock（127 行）+ 三份字节相同的 135 行自检（405 行）+ vitest DB 闸门（≈120 行）≈ **1,450 行重复**。
本文只处理「升级之后仍然缺」的部分。

---

## 1. 缺口总表

| ID | 缺口 | 判据 | 优先级 | 风险 | 预估新增 |
|---|---|---|---|---|---|
| **T1** | 工具进程的测试库结算出口（`loadTestEnvironment` / `resolveTestDatabase` / `assertTestDatabaseSchema` / `deriveTestDatabaseUrl`） | C1+C3+C4 | **P0** | 低 | ~30 行导出 |
| **T2** | 通用 `truncateTestSchema` | C1+C2+C4 | **P1** | 低 | ~60 行 + 测试 |
| **T3** | `resetTestData()` 后重放 `onReady` 注册（权限目录） | C1+C2+C3 | **P1** | 低-中 | ~40 行 + 测试 |
| **T4** | `createTestAuthClient`（测试用 `AuthClient`） | C1+C3 | **P1（需设计签字）** | 中 | ~80 行 + 测试 |
| **T5** | `createTestServer` 装配末尾补一次 `resetTestData()` | C2+C4 | **P2** | 低 | ~10 行 |
| **T6** | `clearQueueNamespace`（Redis 队列测试清理） | C1+C2 | **P2** | 低 | ~30 行 + 测试 |
| **T7** | `verify()` 允许未收窄的 `accessControls`（消灭 `as any`） | C1+C4 | **P2** | 低 | 类型放宽 |
| **T8** | 可注入时钟（`Clock` 接缝） | C1+C2+C3 | **设计卡（不进 beta.10）** | 高 | 待设计 |

---

## 2. T1：工具进程的测试库结算出口

### 2.1 现状（为什么必须框架做）

四仓的 `vitest.config.ts` / `global-setup.ts` 都要回答同一个问题：「这次测试连哪个库、这个库是否允许被清」。
三仓各写一遍（`expense/packages/server/vitest.config.ts:8-35`、`observai:12-42`、`release:7-39`），并且用一份 **135 行、三仓字节相同**的 `scripts/check-test-database-isolation.ts` 去**字符串断言配置文本里必须出现 `'hostname'`/`'port'`/`'process.env.ENV'`**。

框架里其实**已经有实现**（`core/test-support/database.ts`：`resolveTestDatabase` / `assertTestDatabaseSchema` / `deriveTestDatabaseUrl`，含 151 行测试），但：
- 没有从 `app` barrel 导出（业务仓拿不到）；
- `loadEnvironment({ mode: 'test' })` 未公开（只公开 `loadRuntimeEnvironment()`）。

### 2.2 API

```ts
// @taicode/common-server/app

/** = loadEnvironment({ mode: 'test' })：三层开发分层 + .env.test + .env.test.local，外部注入优先 */
export function loadTestEnvironment(): ConfigEnv

/**
 * 结算「测试用哪个库」：显式 TEST_DATABASE_URL 优先，否则从 DATABASE_URL 派生（schema 加 `_test`）。
 * 不合法（派生失败 / 非 _test / 与 appDatabaseUrl 同 schema）直接抛错，不做静默回退。
 */
export function resolveTestDatabase(options: { env: string; testDatabaseUrl?: string }): string

/** `_test` 后缀闸门：不满足直接抛，错误信息带上当前 schema 值 */
export function assertTestDatabaseSchema(testDatabaseUrl: string): void

/** 把 app 连接串的 schema 改成 `<name>_test`（供 `resolveTestDatabase` 缺省派生时复用） */
export function deriveTestDatabaseUrl(appDatabaseUrl: string): string
```

### 2.3 采用后的形态

```ts
// vitest.config.ts —— ~55 行 → ~12 行
import { loadTestEnvironment, resolveTestDatabase } from '@taicode/common-server/app'

const env = loadTestEnvironment()
const testDatabaseUrl = resolveTestDatabase({ env: env.ENV })

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    env: { ENV: 'test', DATABASE_URL: testDatabaseUrl, TEST_DATABASE_URL: testDatabaseUrl },
    pool: 'forks', fileParallelism: false, hookTimeout: 60_000,
  },
})
```

```ts
// global-setup.ts —— 一行
export default () => syncTestSchemaStructure({ command: 'pnpm', args: ['exec', 'prisma', 'db', 'push'] })
```

### 2.4 行为规格与负向用例

| 输入 | 期望 |
|---|---|
| `TEST_DATABASE_URL=…?schema=app_test` | 原样返回，闸门放行 |
| 只有 `DATABASE_URL=…?schema=app` | 派生 `…?schema=app_test` |
| `schema=app`（既无 TEST 也没法派生） | 抛错，信息含 schema 名 |
| `ENV=production` | 抛错（沿用 `assertCleanableEnvironment` 口径） |
| 外部注入 `TEST_DATABASE_URL` + 仓库 `.env.test` 有另一个值 | **外部注入胜**（`loadLayers` 末尾恢复 `EXTERNAL_ENV`） |

**验收**：`database.test.ts` 现有用例全部复用；新增 1 条「派生 + 闸门 + 外部注入优先」的端到端用例。
**前置**：三仓要补**可提交**的 `.env.test`（键 `ENV=test` + `TEST_DATABASE_URL`，对齐 account），否则 `loadTestEnvironment()` 后 `ENV` 为空仍会被闸门拒。
**顺带**：`check-test-database-isolation.ts` 应该**删除**，不要缩成字符串匹配——行为断言已经由本 API 的测试覆盖。

---

## 3. T2：通用 `truncateTestSchema`

### 3.1 现状

account `testdata/01-database.ts` 的 138 行里约 **70 行是纯 DB 通用逻辑**：`current_schema()` 闸门 → `information_schema` 读全部表 → `TRUNCATE ... CASCADE`（含自引用表）。它刻意**不维护表清单**（新增 model 零改动）。
三仓现在各有一份**手维护的 `deleteMany` 清单**（expense 26 张、observai 14 张、release 5 张），已经出现「新增表忘了改」的漂移。
四仓迁移到 4.x 后，这段逻辑必然被抄成第 4/5 份。

### 3.2 API

```ts
// @taicode/common-server/app

/** 结构类型：框架不依赖 Prisma，只要求这两个方法 */
export interface TruncateSchemaClient {
  $queryRawUnsafe<T = unknown>(sql: string, ...values: unknown[]): Promise<T>
  $executeRawUnsafe(sql: string, ...values: unknown[]): Promise<number>
}

/**
 * 清空「本次连接实际所在 schema」的全部表：
 * 1) 读 `current_schema()` 并断言以 `_test` 结尾（不在分支里跳过，直接抛）；
 * 2) 从 `information_schema.tables` 现读表清单（base table）；
 * 3) `TRUNCATE "t1","t2" ... RESTART IDENTITY CASCADE` 一条语句完成（自引用表靠 CASCADE）。
 */
export function truncateTestSchema(db: TruncateSchemaClient): Promise<{ schema: string; tables: number }>
```

### 3.3 边界

- **只管表，不管缓存/队列/内存态**：那些归 `resetServiceUnits`（`services` 的 `reset()`）与各仓 `testdata` 的 `cleanup`。
- **不允许传 schema 名**：只信「当前连接实际所在 schema」，避免参数被误传成 `public`。
- **失败信息**：带当前 schema + 表数量 + 是否 `_test`，便于定位「连错库」。

### 3.4 验收

| 用例 | 期望 |
|---|---|
| `search_path=app_test` 连接 | 返回 `{ schema: 'app_test', tables: N }`，且清空后可读空表 |
| `search_path=public` | 抛错，未执行任何 TRUNCATE |
| 空 schema（0 张表） | 返回 `{ tables: 0 }`，不报错 |

---

## 4. T3：`resetTestData()` 后重放 `onReady` 注册

### 4.1 现状（真实 bug，不只是脏）

框架 auth 中间件在 `onReady` 里把 swagger 收集到的权限目录**注册一次**（`source/auth/index.ts:299-300`，`submitPermissionOperations`）。
`resetTestData()` 会 `TRUNCATE` 掉 `PermissionOperation` 表，而 **`onReady` 不会重跑** → 第一次 reset 之后权限目录永久为空。

后果：account `permission/router.test.ts:461-467` 手工 `permissionOperation.createMany` 补数据；四个接 auth 的仓都会踩。这是「框架能力缺口转嫁给测试」的典型。

### 4.2 设计（推荐方案 A）

框架在 TestServer 装配时**捕获 ready 阶段的注册 payload**，reset 后重放：

```ts
// 内部：TestServer 增加一次性捕获
interface ReadyEffect { name: string; replay(): Promise<void> }

// 对外：可选的手动重放（一般不需要，resetTestData 自带）
testServer.flushReadyEffects(): Promise<void>
```

时序（写进 `resetTestData()` 的 docblock）：

```
flushServices() → cleanup(逆序) → load(正序) → resetServiceUnits() → replayReadyEffects()
```

**为什么放最后**：`onReady` 注册的其实是「路由声明」这类**静态数据**，必须落在 `load()` 之后（否则被基线脚本覆盖），并且要在 `reset()` 之后（否则服务缓存又会认为目录是空的）。

### 4.3 备选方案 B（成本更低但不通用）

`TestDataContext` 暴露 `app: FastifyInstance`，让 `testdata/06-*` 自己调 `app.swagger()` 重注册。
缺点：每个仓都要写一段，且要重新实现「收集 swagger → 提交」这段（框架的 200 行 `collectPermissionOperations`），违背 C1。**不推荐**。

### 4.4 验收

| 用例 | 期望 |
|---|---|
| 装配后查 `PermissionOperation` 表 | 与 swagger 声明一致 |
| `resetTestData()` 后查 | **仍然一致**（不再为空） |
| `resetTestData()` 两次 | 幂等，不重复插入（走 upsert 语义） |
| 无 auth 客户端（`client` 缺省） | 不捕获、不重放，零行为变化 |

---

## 5. T4：`createTestAuthClient`（需设计签字）

### 5.1 现状

`AuthClient` 是框架**显式可替换的外部契约**（`core/modules/auth-provider/types.ts`）。三仓测试却选择绕过整台服务器：`createTestApp({ withAuth: true })` 手工 `decorateRequest('user'/'token')` + `onRequest` 塞假用户，调用点 **30 处**（expense 23 / release 4 / observai 3），还有 `token: {} as Token`。

account 因为已迁到 `createTestServer`，被迫走真链路（`secretService.createSecret` + `signToken`），代价是同一段签 token 代码抄了 **17 份**。两边都是同一个缺口的两种绕法。

### 5.2 API

```ts
// @taicode/common-server/app
export interface TestAuthClientOptions {
  /** verify 成功写入 request.user；缺省 { id: 'test-user', username: 'testuser' } */
  user?: unknown
  /** 写入 request.token；缺省 {} */
  token?: unknown
  /** 无凭证时匿名放行（缺省 true）；false → 抛 UserError('AUTH_FAILED') */
  allowAnonymous?: boolean
  /** 观察 onReady 的权限目录注册（T3 捕获的同一入口；测试可用于断言） */
  onRegisterPermissionOperations?: (payload: RegisterPermissionOperationsPayload) => void
}

export function createTestAuthClient(options?: TestAuthClientOptions): AuthClient
```

### 5.3 使用形态

```ts
const testServer = await createTestServer(defineServer({
  ...server,
  middlewares: (ctx) => [
    ...server.middlewares(ctx).filter(u => u.name !== 'auth'),
    createAuthMiddleware(ctx, { client: createTestAuthClient({ user: { id: BENCH_USER_ID } }) }),
  ],
}))
```

### 5.4 签字条件（不满足不进 beta.10）

1. **文档必须限定**：「只替换**外部鉴权提供方**，不替换框架 auth 语义（免登录跳过、错误归类、权限自注册）」。否则它会退化成第三条绕过路径。
2. **前置覆盖**：common 的 auth 行为测试**当前为 0 个文件**（`source/auth/*.test.ts` 不存在）。删各仓 `plugins/auth.test.ts` 之前，common 必须先补：免登录、错误分类、`onReady` 注册、`401/403` 映射四类行为用例。
3. **不导出 `user`/`token` 的默认值常量**：默认值进文档，不进 API 面（否则各仓会把它当基线断言）。

---

## 6. T5：装配末尾补一次 reset

### 6.1 现状

`createTestServer` 只 `loadTestData()`、**不 `cleanup()`**（`core/test-support/test-server.js:60-73`）。
于是文件 A 最后一条用例留下的数据会带进文件 B 的 `beforeAll`：`01.load` 是 `upsert + update: {}`，**不会修复被改过的基线行**（account 有 10 处把基线用户改名成 `admin`，靠「每个文件第一条断言前必 `resetTestData()`」的自觉才不出事）。

### 6.2 设计

装配末尾执行一次完整 `resetTestData()`（flush → cleanup → load → reset → replayReadyEffects）。
理由：**装配的唯一职责是「给我一份干净基线」**，现在它只做到一半；把约束写成代码比写成文档可靠（文档约束会被第 36 个测试文件忘掉）。

### 6.3 代价与边界

- 装配时间 +1 次 reset（account 实测 reset ≈0.3–0.6s）→ 35 个文件 ≈ +10–20s。可接受；若不可接受，退化为 `createTestServer({ resetOnAssemble: false })` 显式关。
- 装配期 `load()` 里依赖「上一文件残留」的用例属于隐藏耦合，本改动会**主动暴露它们**（这是想要的）。

---

## 7. T6：`clearQueueNamespace`

### 7.1 现状

`expense/packages/server/source/test/redis.ts:22-42` 手工维护 10 个队列名清 Redis，实际队列有 11 个（已漏 `expense-service/transaction:pay`）。框架 `clearQueue(instance)` 只能按**已知实例**清，替代不了「按命名空间扫」。

### 7.2 API

```ts
// @taicode/common-server/redis-queue
/**
 * 仅测试用：清空某命名空间前缀下的全部 key（含 :pending/:processing/:completed/:failed/:task:*）。
 * `KEYS` 会阻塞 Redis —— 只允许在测试库调用，docblock 与 README 都要写「禁止生产」。
 */
export function clearQueueNamespace(
  redis: Pick<RedisClientType, 'keys' | 'del'>,
  namespacePrefix: string,
): Promise<number>
```

### 7.3 边界

- **不猜命名空间**：调用方显式传前缀（`'expense-service/'`），避免误清同库其它服务。
- **改用 `SCAN` 还是 `KEYS`**：测试库数据量小，`KEYS` 的简单性优先；若要保守，用 `SCAN` 分批（多 15 行）。设计上倾向前者 + 文档警告。

---

## 8. T7：`verify()` 的 `accessControls` 入参

### 8.1 现状

account `helpers/gateway/gateway.test.ts:160,171` 需要构造「运行期传入非法枚举值」，只能写：

```ts
// eslint-disable-next-line @typescript-eslint/no-explicit-any
accessControls: ['InvalidControl'] as any
```

而 `as unknown as` 是被禁止的（交接 §1），所以这里卡在「两害相权」上——根因是框架把入参写成了**过窄的枚举联合**，而它在运行期本来就要处理未知值。

### 8.2 设计（二选一，倾向前者）

1. **放宽入参**：`accessControls: readonly (AccessControl | (string & {}))[]` —— 保留字面量补全，同时允许未知字符串；运行期解析失败走既有的错误分类。
2. **导出解析器**：`export function parseAccessControls(value: readonly unknown[]): AccessControlResult`，测试直接验解析层，不碰 `verify()` 签名。

两者都不改运行期语义；前者零新增 API。

---

## 9. T8：可注入时钟（设计卡，不进 beta.10）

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
| **beta.10-a** | T1 + T5 | T1 是三仓迁移的**前置**；T5 只有 10 行、立刻消除跨文件残留窗口 |
| **beta.10-b** | T2 + T6 + T7 | 都是小而独立的新增/放宽，不动既有语义 |
| **beta.10-c** | T3 | 需要改 `resetTestData()` 的时序，必须单独验证幂等与顺序 |
| **beta.10-d** | T4 | 需要先补 common 的 auth 行为测试（当前 0 个文件），设计签字后才能动 |
| 设计卡 | T8 | 需要跨包（base/server）与四仓迁移面评估 |

### 10.2 统一验收口径

- 每个新增导出都要有**行为测试**（不是快照），并且覆盖 §各节的负向用例；
- 每个新增导出都要在 `app/index.ts` / `redis-queue/index.ts` 的 docblock 里写「谁提供功能谁提供测试工具」这一条理由（C1–C4 判据的具体命中项）；
- 不改既有语义：`resetTestData()` 签名、`createTestServer` 返回类型、`RateLimitStore` 接口都保持不变（新增可选参数/可选字段）。

### 10.3 与 account 侧的关系

account 的 `packages/server/testing/`（装配/身份/请求/`given.*`）**不依赖** beta.10 的任何一项，可以先做；
T3（权限目录重放）落地后，account 的 `given.permissionOperation()` 与 `permission/router.test.ts:461-467` 的手工补数据可以删掉——这是两边唯一的交叉点。

---

## 11. 明确不做

| 项 | 判据 | 结论 |
|---|---|---|
| `inject` / `post` 请求语法糖 | C1 不满足（只有 account 有 15 份） | 进 account 仓内 kit |
| `waitFor` / `pollUntil` | C1/C4 不满足（四仓共 5 处 `setTimeout` 且非轮询） | 不做；队列已有 `waitQueueCompletion` |
| 确定性 ID 生成器 | C1 不满足（四仓 0 处 `randomUUID` 冲突证据；requestId 已有 `x-request-id` 注入缝） | 不做 |
| 领域夹具（用户/权限/组织/配置） | C2 不满足 | 进各仓 `testdata/` 与 `testing/` |
| 各仓 lite harness（`test/app.ts`） | `H-release-migration.md` F13 已裁定为「正当 L3」 | 迁移后由 T4 替代，但不进框架 API |
| 跨文件共享装配（`isolate: false`） | 收益（35–70s）远小于偶发红风险 | 不做；提速走 reset 粒度/分片（另开卡） |
