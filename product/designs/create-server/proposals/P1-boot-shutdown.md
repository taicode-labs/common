# P1 落地提案：boot / shutdown 骨架

> 评审对象：`../design.md`（已合并）§3 / §4 / §5 / §6 / §8 / §9。
> 本文只回答一件事：**P1 具体要写哪些文件、notice 怎么换、怎么验、怎么退。**
> 本文不含新决策；与 design 不一致处，一律以 `design.md` 为准。
> 事实基线：`notice` / `account` 工作区实测（`app.ts` 217 行、`index.ts` 50/46 行），四仓全程只读。

---

> ## ⛔ 已废弃（历史提案）
>
> **本文档为历史提案，已被 `../design.md` 取代，仅作演进记录，不得作为实现依据。** 正文保留原貌；与现行设计冲突处，一律以 `design.md` 为准。
>
> 本提案中以下各项已被否决 / 废弃：
>
> - **`ServerModule` 与 `modules` 装配入口**（含 `ModuleName` 封闭集合、`ModuleAssembly`、未知名 / 重复 / `name` 与键不符校验、「槽位合并」语义）：已从公共 API 彻底删除。需要非预置挂载单元时改用 `routers(ctx)` + `ctx.app.register(...)`。见 `design.md` §3.3 / §9。
> - **`ServerModule.dependsOn` 与拓扑 / 依赖校验**（`assemble.assertDependencies`、`Module "x" depends on "y" which is disabled`）：`services` 之间不得相互依赖，`dependsOn` 已从类型与契约移除；装配期只保留 `assertNoUnitDependencies` 守卫（`SystemError('SERVICE_DEPENDENCY_NOT_ALLOWED')`）。见 `design.md` §4.1 / §5.3 / §10-3。
> - **`messages`**（`ServerConfig.messages` 码 → 文案表）：已删除，错误只给稳定**码**，文案归前端 / i18n。见 `design.md` §10-6 / §10-14。
> - **`errors: { UserError, SystemError }` 配置项与 `mapStatus`**：已删除，错误类型强制、状态码映射固定（`UserError`→400 / `SystemError`→500）。见 `design.md` §5.1 / D7。
> - **`ServerConfig` 旧签名**（`serviceName` / `config` / `mode` / `extraPlugins` / `afterReady` / `messages` / `errors` 等）：与现行 §3.2 签名不一致；现行签名为 `service` / `title` / `description` / `version`（**必填、无默认**）/ `loadConfig` / `database` / `middlewares` / `clients` / `services` / `workers` / `routers` / `onReady` / `host` / `port`。见 `design.md` §3.2。
> - **15 步骨架 + 模块槽位 + 7 步关闭**：现行为 §7.1 的 prepare / compose / activate 三段与 §7.3 的 6 步关闭序，不再有模块槽位与「槽位覆盖」语义。见 `design.md` §7。
> - **`initGlobalConfig` / `globalConfig` / `disposeConfig` 作为框架槽位**：现行配置改为 `loadConfig` + `ctx.readConfig(key)`，配置变更由 Redis 失效通道主动触发（无周期轮询）。见 `design.md` §3.1 / §6 / §10-13。

---

## 1. 目标与范围

**P1 = 只搬「机制」，不搬「内核」。** 把四家 `createApp()` 里同构的**初始化次序、关闭次序、信号处理、env 分层加载**抽进 `@taicode/common-server/app`，让「顺序」只有一份。

### 1.1 P1 做

| # | 交付 | 验收面 |
|---|---|---|
| 1 | `packages/server/source/app/`：`defineServer()` + 固定步序骨架 + 关闭序 | 单测断言调用序列 |
| 2 | `loadEnvFiles()` 独立导出（含 `EXTERNAL_ENV` 快照语义） | 单测断言四层优先级 |
| 3 | 返回**原生 `FastifyInstance`**（不包 `fastify-plugin`、不返回包装对象） | 类型 + 运行期 |
| 4 | notice 试点替换（薄壳 `createApp`，`index.ts` 与 `build/openapi-gen.ts` 零改动） | `pnpm test` + `build:openapi` diff 为空 |

### 1.2 P1 **不**做（避免评审误读为「一次做完」）

- **response**：信封、404 message、`UserError`/`SystemError` 状态码映射、消息兜底 —— P3。
- **openapi**：`servers`/`version`/transform/`/reference` 基座 —— P2。P1 的 openapi 仍由各服务 `plugins/openapi.ts` 原样注册。
- **schema**：只搬「`setValidatorCompiler` + `setSerializerCompiler`」这两行机制；`responseSchema`/错误响应 schema（release D-R2 的雷）不动 —— P3。
- **cors**：语义与默认值一律不动（notice 版原样留在各服务）—— P3。
- **auth**：只搬「注册位置」不搬实现；`createAuthMiddleware()` 仍由各服务自行提供 —— P4。
- **rate-limit**：账号侧限流插件与 `RedisRateLimitStore` 接线 —— P3。
- **database 的 Prisma 默认实现**：`createPrismaDatabaseModule`（含 `PrismaPg` 适配、`classifyError`）—— P3 随 response 一起落。P1 只提供**端口**，`createClient` 由各服务注入（现状 `loadPostgresConfig → PrismaPg → PrismaClient` 三行原样保留在仓内）。
- **测试库隔离脚本下沉**（notice D-N1）—— 独立小 PR，不夹带。

---

## 2. 产物形态

`packages/server/source/app/` 新增；`package.json` 的 `exports["./*"]` 已把 `./app` 映射到 `./output/app/index.js`，`tsconfig.json` 的 `include: ["source"]` 已覆盖 —— **零配置改动，纯新增文件**。

| 文件 | 职责（一句话） |
|---|---|
| `index.ts` | 唯一对外入口：导出 `defineServer`、`loadEnvFiles`、全部公开类型 |
| `define-server.ts` | 编排：按固定步序执行 → 注册 `onClose` |
| `steps.ts` | 步骤名常量（顺序即数组顺序）+ 步骤执行器（缺实现即空转，不报错） |
| `shutdown.ts` | 关闭序列（固定次序，逐段 try/catch 后聚合，不吞第一个错误） |
| `signal.ts` | 信号处理（`SIGTERM`/`SIGINT`/`uncaughtException`/`unhandledRejection` → `app.close()` → `exit(0/1)`） |
| `env.ts` | `loadEnvFiles()`：`.env.dev < .env < .env.local` + `EXTERNAL_ENV` 快照还原（三仓同源实现原样搬入） |
| `define-server.test.ts` | 固定步序序列断言 + 模式跳过矩阵 |
| `shutdown.test.ts` | 关闭序列 + 单步抛错不阻断后续 + 错误聚合 |
| `env.test.ts` | 四层优先级 + 外部注入不被文件覆盖 |

---

## 3. 试点路径：notice → account

### 3.1 开关 = 一层薄壳（不引入运行时双路径）

```ts
// notice: source/app.ts（全部内容）
export async function createApp(options: CreateAppOptions = {}) {
  return defineServer({ /* 逐条填 notice 的现有函数 */ })
}
```

- **切换开关**：`source/app.ts` 这一个文件。`index.ts`、`build/openapi-gen.ts` 的 `import { createApp } from '@root/app'` 完全不动 → 生产入口与构建入口零改动。
- **可回退**：旧实现原样另存 `source/app.legacy.ts`（不被任何文件 import，仅作回退样本，保留一个发布周期）。回退 = `app.ts` 改回 `export { createApp } from './app.legacy.js'`，**单文件、单 commit、无需数据迁移**。
- **建议不加 env 开关**（如 `SERVER_BOOT=legacy`）：defineServer 返回原生 Fastify，双路径同时存在只会让「顺序」重新分叉，与 P1 的目的相反。若评审要求灰度，再加只读开关。

**切换伪代码（草案）**：

```ts
// notice/source/app.ts（新）—— 默认走薄壳
export { createThinApp as createApp } from './app.thin.js';
// notice/source/app.legacy.ts（新增）：现状 createApp 全文，**不被任何文件 import**（仅回退样本，@deprecated 保留一周期）
// 回退 = 把上面那行改为 `export { createApp } from './app.legacy.js'`（单文件、单 commit、无迁移）
// 不加 env 灰度开关（SERVER_BOOT=legacy）：双路径并存会让「顺序」重新分叉，与 P1 目的相反
```

### 3.2 具体替换清单（notice，PR 2）

| 文件 | 动作 |
|---|---|
| `source/app.ts` | 改为薄壳（~40 行），业务 services/routers 函数原样保留在本文件或拆到 `services.ts` |
| `source/app.legacy.ts` | 新增：现状 `createApp` 全文，仅作回退样本 |
| `source/index.ts` | 若 `signal` 内置 → 收缩为 `await createApp()`；否则保持现状（P1 允许不动） |
| `source/config/load-env.ts` | 改为 `export { loadEnvFiles } from '@taicode/common-server/app'`（`config.ts:4` 调用点不变） |
| `source/plugins/*` | **一字不改**，按现状注册 |

### 3.3 account 跟随（PR 3）

同样的薄壳；额外 3 处「位置归一」必须在 PR 描述里单独列出（P1 只搬位置、不改行为）：`cache.connect()`（现 95-103）→ 建 Redis 连接；`initClients()` + LDAP（现 142-155，夹在 services 之后）→ `clients` / `services`；`RedisRateLimitStore` + `createCookie` → `middlewares`。LDAP 的 `stop()` 进关闭序（修 D-A6）。

---

## 4. 验收标准（可执行）

1. `pnpm -C packages/server test` 绿；新增 3 个测试文件覆盖：
   - **固定步序序列断言**（spy 记录，`toEqual` 精确数组，不写 `toContain`）
   - 跳过矩阵：`test` / `openapi-build` 两模式的跳过步骤集与 design 一致
   - **关闭序列断言** + 单步抛错不阻断 + 错误聚合
   - `env.test.ts`：外部注入 > `.env.local` > `.env` > `.env.dev`
2. `pnpm turbo run lint` 绿（`eslint && tsc --noEmit`，含 `defineServer` 内不出现 `fastify-plugin` 的 review 项）。
3. **顺序日志**：dev 下每步 `logger.debug({ step, name }, '[boot]')`；notice 替换前后各抓一次 `pnpm dev` 启动 + `SIGTERM` 关闭日志，逐行 diff 仅允许时间戳/端口差异。
4. **openapi 产物不变**：notice `pnpm build:openapi` 后 `git diff --stat packages/console/build/openapi.json` **为空**（P1 不改任何插件，spec 必须字节级不变）。
5. notice `pnpm test` 全绿（现状基线先记录：替换前后用例数与结果一致）。
6. account 同 1~5（额外确认 LDAP `stop()` 在关闭序首步被调用——用 spy 断言，不必真起服）。

---

## 5. 回滚方案

1. **返回原生 `FastifyInstance`** ⇒ 调用方拿到的对象与今天完全同类：`listen`/`inject`/`swagger`/`decorate` 都可用。回退时**不需要**改调用方签名，也不需要「适配层」。
2. **回退粒度 = 单文件**：`source/app.ts` 一行改回 `app.legacy.ts`；common 侧即使不回滚（其他仓没用）也不影响。
3. **无状态迁移**：P1 不新增 env 变量、不改 DB schema、不改 HTTP 契约（design §8 红线原样），因此回滚不涉及下游/客户端协调，也不需要数据修复。
4. **发布顺序即回滚缓冲**：notice 先合、观察至少一个生产部署周期，再动 account；account 不回滚则 common 的问题面仍只影响一家。
5. 若已发布版本有问题：`@taicode/common-server` 侧发 patch 版本回退 `output/app/*`，各仓**无需**改代码即可回到旧行为（因为顺序差异是本次唯一变量，且已由 1、2 兜住）。

---

## 6. 风险与缓解

| 风险 | 缓解 |
|---|---|
| **锁步**：顺序错 → 四家同时故障 | 单测精确序列断言 + notice 先合观察一周期 + account 后跟 + 单文件回滚 + 四期均「先 notice 后 account」 |
| 「顺手归一」变成行为变更（compilers 提前、initClients 前移、plugin 顺序变化） | P1 只允许**中间无注册动作**的相邻步骤归一；每处归一必须在 PR 描述写「为何等价」的一句话依据（本提案已预备 2 条） |
| `defineServer` 被 `fastify-plugin` 包裹打穿封装 | code review 硬门槛（design 决策 #3）；eslint 追加 `no-restricted-imports` 于 `source/app/**` |
| 关闭次序「看起来一样、实际变了」（notice 的 `emailProcessor.stop` 从最先 → 关闭序首步） | 关闭序首步内部按「先 stop 生产者、再断消费者」排序；验收第 3 条的日志 diff 覆盖 |
| `db: undefined` 在 openapi-build 传导到 `createServices` | P1 沿用现状（不跳 database 构造），P2 再统一；若选「跳过」必须补一条 `createServices` 在无 db 下可构造的断言 |
| 与既有 `config()` 并存导致 env 双重加载 | `loadEnvFiles()` 用 `EXTERNAL_ENV` 快照保证外部注入优先、文件层逐层 override（幂等）；notice 只保留一处调用点（`config.ts:4`） |
| 旧路径被遗忘，长期双份维护 | `app.legacy.ts` 标注 `@deprecated 仅保留一个发布周期`，下一个周期删除 |
