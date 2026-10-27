# P1 落地提案：boot / shutdown 骨架

> 评审对象：`../design.md`（已合并）§3 / §4 / §5 / §6 / §8 / §9。
> 本文只回答一件事：**P1 具体要写哪些文件、每一步落在哪、notice 怎么换、怎么验、怎么退。**
> 本文不含新决策；凡与 design 不一致处，一律在 §10 列为待拍板项，不自行定案。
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

**P1 = 只搬「机制」，不搬「内核」。** 把四家 `createApp()` 里同构的**初始化次序、关闭次序、信号处理、env 分层加载**抽进 `@taicode/common-server/app`，让「顺序」只有一份，让「差异」变成槽位。

### 1.1 P1 做

| # | 交付 | 验收面 |
|---|---|---|
| 1 | `packages/server/source/app/`：`defineServer()` + 15 步骨架 + 7 步关闭 + 模块注册表（P1 子集） | 单测断言调用序列 |
| 2 | `loadEnvFiles()` 独立导出（含 `EXTERNAL_ENV` 快照语义） | 单测断言四层优先级 |
| 3 | 返回**原生 `FastifyInstance`**（不包 `fastify-plugin`、不返回包装对象） | 类型 + 运行期 |
| 4 | notice 试点替换（薄壳 `createApp`，`index.ts` 与 `build/openapi-gen.ts` 零改动） | `pnpm test` + `build:openapi` diff 为空 |

### 1.2 P1 **不**做（避免评审误读为「一次做完」）

- **response**：信封、404 message、`UserError`/`SystemError` 状态码映射、消息兜底 —— P3。
- **openapi**：`servers`/`version`/transform/`/reference` 基座 —— P2。P1 的 openapi 仍由各服务 `plugins/openapi.ts` 原样注册。
- **schema**：只搬「`setValidatorCompiler` + `setSerializerCompiler`」这两行机制；`responseSchema`/错误响应 schema（release D-R2 的雷）不动 —— P3。
- **cors**：语义与默认值一律不动（notice 版原样留在各服务）—— P3。
- **auth**：只搬「注册位置」不搬实现；`createAuth()` 仍由各服务经 `extraPlugins` 提供 —— P4。
- **rate-limit**：账号侧限流插件与 `RedisRateLimitStore` 接线 —— P3。
- **database 的 Prisma 默认实现**：`createPrismaDatabaseModule`（含 `PrismaPg` 适配、`classifyError`）—— P3 随 response 一起落。P1 只提供**端口 + 槽位**，`createClient` 由各服务注入（现状 `loadPostgresConfig → PrismaPg → PrismaClient` 三行原样保留在仓内）。
- **测试库隔离脚本下沉**（notice D-N1）—— 独立小 PR，不夹带。

---

## 2. 产物形态

`packages/server/source/app/` 新增；`package.json` 的 `exports["./*"]` 已把 `./app` 映射到 `./output/app/index.js`，`tsconfig.json` 的 `include: ["source"]` 已覆盖 —— **零配置改动，纯新增文件**。

| 文件 | 职责（一句话） |
|---|---|
| `index.ts` | 唯一对外入口：导出 `defineServer`、`loadEnvFiles`、全部公开类型 |
| `define-server.ts` | 装配 + 编排：校验模块 → 解析槽位 → 按固定 15 步顺序执行 → 注册 `onClose` |
| `module.ts` | 模块契约类型（`ServerModule` / `StepImplementations` / `ServerHooks` / `ShutdownImplementations`）与**封闭模块名集合**常量 |
| `assemble.ts` | 装配期校验（未知名 / 重复 / 键名不符 / `dependsOn` 被跳过）与槽位合并（模块 → 槽位 → 调用方覆盖） |
| `steps.ts` | 15 个步骤名常量（顺序即数组顺序）+ 步骤执行器（缺实现即空转，不报错） |
| `shutdown.ts` | 7 步关闭序列（固定次序，逐段 try/catch 后聚合，不吞第一个错误） |
| `signal.ts` | 信号处理（`SIGTERM`/`SIGINT`/`uncaughtException`/`unhandledRejection` → `app.close()` → `exit(0/1)`） |
| `env.ts` | `loadEnvFiles()`：`.env.dev < .env < .env.local` + `EXTERNAL_ENV` 快照还原（三仓同源实现原样搬入） |
| `define-server.test.ts` | 装配报错 5 类 + 15 步序列 + 跳过矩阵 + 覆盖语义 |
| `shutdown.test.ts` | 7 步序列 + 单步抛错不阻断后续 + 错误聚合 |
| `env.test.ts` | 四层优先级 + 外部注入不被文件覆盖 |

> `signal.ts` 是否内置取决于 §10-3 的拍板结果（design 第 15 步已含信号处理，P1 默认按 design 实现，可 `signal:false` 关闭）。

---

## 3. 模块注册表（P1 最小实现）

### 3.1 入参形状

```ts
type ModuleName =
  | 'env' | 'database' | 'redis' | 'context' | 'response'
  | 'cors' | 'schema' | 'rate-limit' | 'auth' | 'openapi'   // 封闭集合，§3.1 原文十项

type ModuleAssembly = Partial<Record<ModuleName, false | ServerModule>>
```

`ServerModule` 完全照抄 design §3.1 的四贡献面（`steps` / `plugins` / `hooks` / `shutdown`）+ `name` + 可选 `dependsOn`，**不新增字段**。

### 3.2 规则落点（= design §3.2 逐条，不改语义）

| 写法 | 落点 | 行为 |
|---|---|---|
| 未出现 | `assemble.resolve()` | 注册默认实现 |
| `false` | 同上 | 不注册；其占用步骤整段跳过（`database:false` ⇒ 3 与 §5-7 空转） |
| 对象 | 同上 | 整体覆盖，要求 `module.name === key` |
| 未知名 | `assemble.assertKnownNames()` | 抛 `Unknown module "x". Allowed: env, database, redis, context, response, cors, schema, rate-limit, auth, openapi` |
| 重复 / 键名不符 | `assemble.assertNamesMatch()` | 抛 `Module "x" registered twice` / `Module key "x" != module.name "y"` |
| `dependsOn` 指向 `false` | `assemble.assertDependencies()` | 抛 `Module "x" depends on "y" which is disabled` |
| 报错时机 | `defineServer()` 内、返回 promise resolve 之前 | 不拖到 `listen` |

### 3.3 P1 子集：哪些名字真的有默认实现

| 模块 | P1 | 占用槽位 | 说明 |
|---|---|---|---|
| `env` | ✅ | 骨架之前 | 独立导出，不参与装配期 |
| `schema` | ✅ | 2 | 默认 zod 两个 compiler |
| `database` | ✅（部分） | 3、§5-7 | `createClient`/`dispose` 走端口；**`classifyError` 声明但不接线**（response 还在 P3） |
| `redis` | ✅（透传） | 4、§5-6 | 骨架只持有 `{client, dispose}`；连接由调用方 `createRedis` 提供（notice 不传 ⇒ 第 4 步空转） |
| `context` | ✅ | 7 | 复用 `context/createContext`，仅作为插件注入用 |
| `response` / `cors` / `rate-limit` / `auth` / `openapi` | ⏳ | — | P2~P4 落地 |

**P1 过渡规则（唯一新增，待 §10-1 确认）**：这 5 个「已在封闭集合内、但 P1 无实现」的名字，**必须由调用方显式 `false`**；未出现则装配期报
`Module "response" is not implemented until P3; pass false to opt out`。
理由：静默 no-op 会让 notice 少注册 response 插件而**启动成功、错误响应裸奔**——报错比静默安全。P2 每落地一个模块，只需从告警名单里删一个名字。

---

## 4. 15 步 → 函数映射

| # | 步骤 | 执行函数 | 默认实现来源 | 调用方槽位 | 跳过模式 |
|---|---|---|---|---|---|
| 1 | `createFastify` | `define-server.runCreateFastify` | 内置：`Fastify({ logger: config.debug, trustProxy: true })` | — | — |
| 2 | `setupCompilers` | `steps.run('setupCompilers')` | `schema` 模块（zod） | `setupCompilers?` 覆盖 | — |
| 3 | `database.createClient` | 同上 | `database` 模块 → 调用方 `createClient` | `database` 覆盖 | openapi-build ⚠️§10-3 |
| 4 | `createRedis` | 同上 | `redis` 模块（透传） | `createRedis?` | openapi-build |
| 5 | `initGlobalConfig` | 同上 | 空实现 | `initGlobalConfig?`（返回 `dispose`） | openapi-build |
| 6 | `initClients` | 同上 | 空实现 | `initClients?`（返回 `unsubscribe`） | openapi-build |
| 7 | `registerCorePlugins` | 同上 | `context` 模块 + 各模块 `plugins` | `extraPlugins?` | — |
| 8 | `createServices` | 同上 | 无（必填） | `createServices` | — |
| 9 | `initServices` + `afterInit` 尾 | 同上 | 空实现 | `initServices?` / `afterInit?`（返回 disposer） | openapi-build |
| 10 | `backgroundWorkers` | 同上 | 空实现 | `backgroundWorkers?` | openapi-build、test |
| 11 | `registerRouters` | 同上 | 无（必填） | `registerRouters` | — |
| 12 | `app.addHook('onClose', …)` | `shutdown.connect` | 内置 | `shutdown?` 整体覆盖 | — |
| 13 | `await app.ready()` | 内置 | — | — | — |
| 14 | `afterReady` | `steps.run('afterReady')` | 空实现 | `afterReady?` | openapi-build、test |
| 15 | `listen` + 信号 | `signal.attach` | 内置 | `serverOptions` / `signal:false` | openapi-build |

**notice 现状 → 上表的对照（含 2 处必须说明的「归一」）**

| notice `app.ts` 现状 | 落到 | 是否等价 |
|---|---|---|
| `155-159` 建 Prisma → `163-164` 设 compiler | 第 2 步在 3 之前 | 等价：两者之间无任何 `register`/`decorate`，提前不改变任何语义（PR 描述必须写明） |
| `166-175` 订阅 + disposer | 第 6 步 `initClients` 内注册订阅、返回 `unsubscribe` | 等价：订阅是「一次性注册」，骨架保证在第 5 步之后调用 |
| `177` `initGlobalConfig(db)` | 第 5 步 | 一致 |
| `178-180` 显式 `syncExternalClients` | 第 6 步首次同步 | 一致 |
| `183-186` auth/cors/openapi/response | 第 7 步 `extraPlugins`（顺序保持 auth→cors→openapi→response） | 一致 |
| `189-190` `createServices` + `emailProcessor` | 第 8 步（`emailProcessor` 进 `createServices` 返回值） | 一致 |
| `193` `registerRouters` | 第 11 步 | 一致 |
| `196-204` `onClose` | 第 12 步 → §5 | 顺序有变（见 §5） |
| `206` `ready()` → `209` `start()` | 第 13 → 14 步 | 一致（保住「start 在 ready 之后」的有意差异） |

---

## 5. 关闭 7 步

骨架**自己持有**三类清理句柄，调用方不再往 `Disposer` 里塞 config/client 清理（修 notice D-N2 重复 `disposeGlobalConfig`）：

| # | 步骤 | P1 实现 | 句柄来源 |
|---|---|---|---|
| 1 | `stopProducers` | `disposer.dispose()`（cron / queue consumer / `emailProcessor` / 限流定时器 / `afterInit` 的 LDAP） | `backgroundWorkers` 的 `Disposer` + `afterInit` 返回值 |
| 2 | `unsubscribeConfig` | 依次调用骨架记录的 unsubscribe + `resetExternalClients` | `initClients` 返回值 |
| 3 | `disposeConfig` | 调用骨架记录的 config dispose（**只调一次**） | `initGlobalConfig` 返回值 |
| 4 | `disposeServices` | `Promise.allSettled(services[].dispose())` | `createServices` 返回值 |
| 5 | `disposeClients` | 调用方 `disposeClients?`（P1 无默认实现） | 新槽位（§10-1 一并确认） |
| 6 | `disposeRedis` | `redis.dispose()` | `createRedis` 返回值 |
| 7 | `disposeDb` | `database.dispose(db)` | `database` 模块 |

- `beforeShutdown?` 在 7 步**之前**执行；任一步抛错记录错误后继续下一步，最终聚合上报（避免「config 报错导致 DB 没关」）。
- 固定次序实现对 notice 的实际变化：`disposeGlobalConfig()` 从「`disposer` 之后又显式调一次」变为「步骤 3 唯一一次」；`emailProcessor.stop()` 从「最先」变为「步骤 1 内」，仍在 `db.$disconnect()` 之前。**外部可观测行为不变。**

---

## 6. 试点路径：notice → account

### 6.1 开关 = 一层薄壳（不引入运行时双路径）

```ts
// notice: source/app.ts（全部内容）
export async function createApp(options: CreateAppOptions = {}) {
  return defineServer({ /* §4 表里的槽位逐条填 notice 的现有函数 */ })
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

### 6.2 具体替换清单（notice，PR 2）

| 文件 | 动作 |
|---|---|
| `source/app.ts` | 改为薄壳（~40 行），业务 services/routers 函数原样保留在本文件或拆到 `services.ts` |
| `source/app.legacy.ts` | 新增：现状 `createApp` 全文，仅作回退样本 |
| `source/index.ts` | 若 `signal` 内置 → 收缩为 `await createApp()`；否则保持现状（P1 允许不动） |
| `source/config/load-env.ts` | 改为 `export { loadEnvFiles } from '@taicode/common-server/app'`（`config.ts:4` 调用点不变） |
| `source/plugins/*` | **一字不改**，经 `extraPlugins` 注册 |

### 6.3 account 跟随（PR 3）

同样的薄壳；额外 3 处「位置归一」必须在 PR 描述里单独列出（P1 只搬位置、不改行为）：
`cache.connect()`（现 95-103）→ 第 4 步 `createRedis`；`initClients()` + LDAP（现 142-155，夹在 services 之后）→ 第 6 步 / 第 9 步 `afterInit`；`RedisRateLimitStore` + `createCookie` → 第 7 步 `extraPlugins`。LDAP 的 `stop()` 进步骤 1（修 D-A6）。

---

## 7. 验收标准（可执行）

1. `pnpm -C packages/server test` 绿；新增 3 个测试文件覆盖：
   - 装配期 5 类报错（未知名 / 重复 / 键名不符 / `dependsOn` 被跳 / P1 未实现模块未显式 false）
   - **15 步序列断言**（spy 记录，`toEqual` 精确数组，不写 `toContain`）
   - 跳过矩阵：test 模式缺 10/14；openapi-build 缺 5/6/9/10/14/15（第 3/4 步按 §10-3 结论）
   - **7 步关闭序列断言** + 单步抛错不阻断 + 错误聚合
   - `env.test.ts`：外部注入 > `.env.local` > `.env` > `.env.dev`
2. `pnpm turbo run lint` 绿（`eslint && tsc --noEmit`，含 `defineServer` 内不出现 `fastify-plugin` 的 review 项）。
3. **顺序日志**：`config.debug`（dev）下每步 `logger.debug({ step, name }, '[boot]')`；notice 替换前后各抓一次 `pnpm dev` 启动 + `SIGTERM` 关闭日志，逐行 diff 仅允许时间戳/端口差异。
4. **openapi 产物不变**：notice `pnpm build:openapi` 后 `git diff --stat packages/console/build/openapi.json` **为空**（P1 不改任何插件，spec 必须字节级不变）。
5. notice `pnpm test` 全绿（现状基线先记录：替换前后用例数与结果一致）。
6. account 同 1~5（额外确认 LDAP `stop()` 在步骤 1 被调用——用 spy 断言，不必真起服）。

---

## 8. 回滚方案

1. **返回原生 `FastifyInstance`** ⇒ 调用方拿到的对象与今天完全同类：`listen`/`inject`/`swagger`/`decorate` 都可用。回退时**不需要**改调用方签名，也不需要「适配层」。
2. **回退粒度 = 单文件**：`source/app.ts` 一行改回 `app.legacy.ts`；common 侧即使不回滚（其他仓没用）也不影响。
3. **无状态迁移**：P1 不新增 env 变量、不改 DB schema、不改 HTTP 契约（§6 红线原样），因此回滚不涉及下游/客户端协调，也不需要数据修复。
4. **发布顺序即回滚缓冲**：notice 先合、观察至少一个生产部署周期，再动 account；account 不回滚则 common 的问题面仍只影响一家。
5. 若已发布版本有问题：`@taicode/common-server` 侧发 patch 版本回退 `output/app/*`，各仓**无需**改代码即可回到旧行为（因为顺序差异是本次唯一变量，且已由 1、2 兜住）。

---

## 9. 风险与缓解（对齐 design §9.1）

| 风险 | 缓解 |
|---|---|
| **锁步**：顺序错 → 四家同时故障 | 单测精确序列断言 + notice 先合观察一周期 + account 后跟 + 单文件回滚 + 四期均「先 notice 后 account」 |
| 「顺手归一」变成行为变更（compilers 提前、initClients 前移、plugin 顺序变化） | P1 只允许**中间无注册动作**的相邻步骤归一；每处归一必须在 PR 描述写「为何等价」的一句话依据（§4 表已预备 2 条） |
| `defineServer` 被 `fastify-plugin` 包裹打穿封装 | code review 硬门槛（design 决策 #3）；eslint 追加 `no-restricted-imports` 于 `source/app/**` |
| 关闭次序「看起来一样、实际变了」（notice 的 `emailProcessor.stop` 从最先 → 步骤 1） | 步骤 1 内部按「先 stop 生产者、再断消费者」排序；§7-3 的日志 diff 覆盖 |
| `db: undefined` 在 openapi-build 传导到 `createServices` | 由 §10-3 拍板决定（沿用现状 or 按 §4.3 跳过）；选「跳过」时必须补一条 `createServices` 在无 db 下可构造的断言 |
| 与既有 `config()` 并存导致 env 双重加载 | `loadEnvFiles()` 用 `EXTERNAL_ENV` 快照保证外部注入优先、文件层逐层 override（幂等）；notice 只保留一处调用点（`config.ts:4`） |
| 旧路径被遗忘，长期双份维护 | `app.legacy.ts` 标注 `@deprecated 仅保留一个发布周期`，下一个周期删除 |

---

## 10. 需要用户拍板的点

**10-1（模块注册表的 P1 过渡语义）** design §3.1 的模块表把 `database` 的落位写成「3、5、6、§5-7」，但 §4.2 又把 `initGlobalConfig`（第 5 步）与 `initClients`（第 6 步）写成「调用方提供」。P1 建议：**5/6 归调用方，`database` 只占 3 与 §5-7**；同时 P1 对「封闭集合内但尚未实现」的 5 个模块（response/cors/rate-limit/auth/openapi）要求调用方**显式 `false`**，否则装配期报错。
→ 请确认：(a) 5/6 归属按建议修正 design 表述；(b) 接受「显式 false」这条过渡规则（否则改为 P1 只认 5 个名字，P2 起逐步加名）。

**10-2（`Db` 类型怎么下传）** design §3.4 只有 `defineServer<S = unknown>`，且各处 `db: unknown`。各仓 `createServices` 的形参是 `PrismaClient`，用 `unknown` 必须 `as PrismaClient` 强转（四个仓各一处，容易掩盖真实类型错误）。
→ 请确认 P1 是否改为 `defineServer<Db = unknown, S = unknown>(options)`，由 `database` 模块 `createClient` 的返回类型推断 `Db`（推荐）；还是保持 design 原样 + 各仓强转。

**10-3（openapi-build 是否在 P1 就跳过第 3 步）** design §4.3 写「跳过 [3,4,5,6,9,10,14,15]」，但四家现状**都建了（懒连接的）Prisma client**，且 `createServices(db)` 依赖它。P1 若照 §4.3 跳第 3 步，`createServices` 会收到 `undefined`（产物预期仍不变，但多一条运行时假设）。
→ 请选：(a) P1 沿用现状跳过集合（不跳 3/4），P2 统一切到 §4.3 —— **推荐，风险最低、验收最硬**；(b) P1 直接按 §4.3，并补 `createServices` 无 db 构造的断言。

---

## 11. 附：示例伪代码（**草案 / draft**）

> **已定**（逐字搬 design）：模块契约字段、装配报错文案、15 步 / 7 步次序（§3.1/§3.2/§4.1/§5）。**待 §10 拍板**：`§10-1`=`database` 占哪几步（本例按「只占 3 与 §5-7」示意）；`§10-2`=`Db` 泛型（本例用 `defineServer<Db, S>`）；`§10-3`=openapi-build 是否跳过第 3 步。与 design 不一致处只在 §11.8 标注，**不自行定案**。

### 11.1 调用方视角：notice 怎么调 `defineServer`

```ts
// notice/packages/server/source/app.ts —— 草案
import { PrismaClient } from '@prisma/generated/client';   // 各仓自己那份，common 不引用
import { defineServer } from '@taicode/common-server/app';
// P1 过渡（§3.3，待 §10-1(b)）：无实现的 5 个模块须显式 false，否则装配期报错
const p1OptOut = { response: false, cors: false, 'rate-limit': false, auth: false, openapi: false } as const;
// ① 默认用法：不写 / 少写 modules ⇒ 十项全走 common 默认实现（§3.2 第一行；P2 起完整可用）
export async function createApp(options: CreateAppOptions = {}) {
  return defineServer<PrismaClient, ReturnType<typeof createServices>>({   // 泛型写法见 §10-2
    serviceName: 'notice', title: 'Notice', description: '…', mode: options.mode,
    config, errors: { UserError, SystemError }, messages,
    modules: p1OptOut,                         // 「省略 modules」才是 P2 形态
    initClients: ({ db, redis, globalConfig }) => noticeInitClients(),
    createServices: ({ db }) => createServices(db as PrismaClient),
    registerRouters,
    afterReady: ({ services }) => services.emailProcessor.start().catch(/* … */), // 第 14 步（notice 有意差异）
    serverOptions: { port: config.port },
  });
}
// ② 跳过：database:false ⇒ §3.2「其占用步骤整段跳过」（第 3 步 + §5-7 空转）；代价：createServices 的 db === undefined ⇒ 调用方须自证不碰数据层（不能出现 Prisma）
//    defineServer<undefined, S>({ …①…, modules: { ...p1OptOut, database: false } })
// ③ 覆盖：契约相同（name + 四贡献面）即可整体替换（§3.2），要求 module.name === key；形状见 §11.3
//    modules: { database: myDatabaseModule }
```

### 11.2 模块契约类型草案（**已定**：§3.1）

```ts
type ModuleName = 'env' | 'database' | 'redis' | 'context' | 'response' | 'cors' | 'schema' | 'rate-limit' | 'auth' | 'openapi';
type ModuleAssembly = Partial<Record<ModuleName, false | ServerModule>>;
interface ServerModule {                         // §3.1：四贡献面 + name + dependsOn（名字是封闭集合）
  name: ModuleName;
  steps?: Partial<StepImplementations>;          // §4.1 的 15 步既定槽位，不得新增/重排
  plugins?: FastifyPluginAsync[];                // 第 7 步 registerCorePlugins
  hooks?: Partial<ServerHooks>;                  // §4.2 表
  shutdown?: Partial<ShutdownImplementations>;   // §5 的 7 步
  dependsOn?: ModuleName[];
}
```

### 11.3 `database` port + 默认 Prisma 实现草案（端口已定 §3.3；默认实现 P3 落地 §1.2，此处只示意写法）

```ts
interface DatabaseModule<Db = unknown> {
  name: 'database';
  createClient(p: { config: ConfigModule; postgresConfig: unknown }): Db | Promise<Db>;  // 步骤 3
  classifyError(error: unknown): SystemError | null;   // 命中→DATABASE_ERROR；未命中→null
  dispose?(db: Db): Promise<void>;                     // §5-7
}
// PrismaNamespace = 各仓生成的那份（5 个 Ctor，跨包 instanceof 不可靠，决策 #9）；operationLabels? 可选覆盖标签
function createPrismaDatabaseModule({ PrismaClient, PrismaNamespace: P, operationLabels: L = {} }: { PrismaClient: new (...a: any[]) => unknown; PrismaNamespace: PrismaErrorCtors; operationLabels?: PrismaOperationLabels }): DatabaseModule {
  return {
    name: 'database',
    createClient: ({ postgresConfig }) => new PrismaClient(/* … PrismaPg(postgresConfig) … */),
    classifyError(error) {
      const hit = (Ctor: Function, label: string) => (error instanceof Ctor ? label : null);
      const label =                                  // 用「传入的命名空间」判 instanceof
        hit(P.PrismaClientKnownRequestError, L.known ?? '已知请求错误') ??
        hit(P.PrismaClientUnknownRequestError, L.unknown ?? '未知请求错误') ??
        hit(P.PrismaClientValidationError, L.validation ?? '参数校验错误') ??
        hit(P.PrismaClientInitializationError, L.initialization ?? '初始化错误') ??
        hit(P.PrismaClientRustPanicError, L.rustPanic ?? '引擎崩溃');
      return label ? new SystemError('DATABASE_ERROR', { operation: label }, label) : null;   // 未命中 → UNKNOWN_ERROR（P3）
    },
    dispose: (db: any) => db.$disconnect(),
  };
}
```

### 11.4 非 Prisma 数据层替换示例（drizzle；**仅示意 port 形状**）

```ts
// §3.3 边界 3：非 Prisma 栈 = 整块替换，而非把 Prisma 从 common 剔干净
const drizzleModule: DatabaseModule<DrizzleDb> = {
  name: 'database',                             // 名字必须仍是 'database'，否则键名不符报错
  createClient: () => drizzle(sql, { schema }), // 步骤 3
  classifyError: () => null,                    // 返回 null ⇒ 走 UNKNOWN_ERROR
  dispose: async (db) => { await db.$client.end(); },   // §5-7
};
```

### 11.5 15 步装配伪代码（骨架次序**写死**在数组里）

```ts
const STEP_ORDER = ['createFastify', 'setupCompilers', 'database.createClient', 'createRedis',
  'initGlobalConfig', 'initClients', 'registerCorePlugins', 'createServices', 'initServices',
  'backgroundWorkers', 'registerRouters', 'onClose', 'ready', 'afterReady', 'listen'] as const;
async function defineServer<Db, S>(options: DefineServerOptions<Db, S>) {
  const modules = assemble(options.modules);    // 未知名 / 重复 / 键名不符 ⇒ 抛（§3.2）
  assertDependencies(modules);                  // dependsOn 指向 false ⇒ 抛（loadEnvFiles 不在 15 步内，须先调）
  const app = Fastify({ logger: options.config.debug, trustProxy: true });   // 1
  for (const step of STEP_ORDER) {
    if (shouldSkip(step, options.mode)) continue;  // §4.3 openapi-build 跳 [3,4,5,6,9,10,14,15]（P1 是否跳 3/4 见 §10-3）
    await runStep(step, { app, modules, options });  // 找对应模块贡献；**没有就空转，不报错**
  }
  return app;                                   // 原生 FastifyInstance（不包 fastify-plugin，决策 #3）
}
```

### 11.6 关闭 7 步 + 信号接入位置（**已定**：§5）

```ts
const SHUTDOWN_ORDER = ['stopProducers', 'unsubscribeConfig', 'disposeConfig', 'disposeServices',
  'disposeClients', 'disposeRedis', 'disposeDb'] as const;     // §5 次序，写死
async function shutdown(signal: string) {
  const errors: unknown[] = [];
  if (options.beforeShutdown) errors.push(...await tryStep(options.beforeShutdown));  // 7 步**之前**
  for (const step of SHUTDOWN_ORDER) {
    try { await runShutdownStep(step, handles); }
    catch (e) { errors.push(e); }               // 记录后继续：避免「config 报错导致 DB 没关」
  }
  if (errors.length) reportAggregated(errors);  // 聚合上报，不吞第一个错误
}
app.addHook('onClose', () => shutdown('onClose'));   // 第 12 步接入
// signal.ts（第 15 步尾部；§10-3：默认内置，可 signal:false 关掉 —— 与 §4.1 第 15 步一致）：
//   SIGTERM/SIGINT/uncaughtException/unhandledRejection ⇒ closeAndExit() = app.close() → exit(0/1)
```

### 11.7 装配期报错样例（文案**逐字**对齐 §3.2）

```ts
defineServer({ modules: { foo: false } });   // → Unknown module "foo". Allowed: env, database, redis, context, response, cors, schema, rate-limit, auth, openapi
defineServer({ modules: { database: a, database: b } });   // → Module "database" registered twice
defineServer({ modules: { database: { name: 'redis' /* … */ } } });   // → Module key "database" != module.name "redis"
defineServer({ modules: { database: false, redis: { name: 'redis', dependsOn: ['database'] } } });   // → Module "redis" depends on "database" which is disabled
defineServer({ modules: { response: false /* 其余 4 个未显式 false */ } });   // → Module "cors" is not implemented until P3; pass false to opt out
```

### 11.8 与 design 的**待确认不一致**（只标注，不自行定案）

- `database` 落位：design §3.1 写「3、5、6、§5-7」，§4.2 却把第 5/6 步归**调用方**；本例按 §10-1 建议「只占 3 与 §5-7」示意。`env` / `Db` 泛型 / openapi-build 第 3 步分别见 §10-1、§10-2、§10-3，本例均按「待拍板」处理。
