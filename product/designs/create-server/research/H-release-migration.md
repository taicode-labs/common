# 调研 H：release 纸面迁移

> ⚠️ **历史证据，不是规格。** 本文写于单元模型定案前，其中的目标形态代码、删除清单与设计修订建议已随设计改稿被否决或删除，**不得照此实现**；现行规格见 [`../design.md`](../design.md)，迁移口径见其 §9。下文只保留 release 仓的实测事实、摩擦清单与其支撑的结论。

> 目标：把当时的目标形态落到 release 上，验证「这份设计在真实仓里能不能干净落地」。
> 依据：当时的 `design.md`（`create-server-v2` 目录，现为 [`../design.md`](../design.md)）全文，以及同目录 `research/{E,F,G}` 的既有结论（本文不重复其论据，只引用并补 release 侧证据）。文中 `§4.1` / `§5.8` / `§5.9` 等是旧稿编号，旧稿已被 `../design.md` 取代、编号不再对应，一律以现行文档为准。
> 方法：只读通读 `release/packages/server/source/` 全量 + `build/` + `package.json` + `vitest.config.ts` + `prisma.config.ts` + `tsconfig.json` + `scripts/`。
> 基线：`release@main f538b14`，`@taicode/common-server 3.7.11`。
> 红线：**未修改 release 或任何仓库，未写仓内文件，未 push**。本文件只落在 workspace `state/`。

---

## 0. 结论速览（TL;DR）

**裁定：release 是 v2.1 最干净的落点，但「干净」不等于「零改动」。** 四个中间件全部命中内置表（无一个非预置插件），无 worker、无 Redis、无 queue、无 cron，`app.ts` 确实只剩装配税。按纸面迁移可以做到 **server.ts ≈ 62 行**、**index.ts 7 行**、**openapi-gen 22 行**。

但有 **6 个 P0 阻塞**，其中 4 个是设计/文档本身的问题（不是 release 的问题）：

| # | 阻塞 | 性质 |
|---|---|---|
| B1 | `services(ctx)` 的 `ctx` **没有 `globalConfig`**，而 release 的 archive / system-config / setup 三个 service 都必须在运行期读 `storage`/`account` 配置并触发 `refreshGlobalConfig()` | **设计缺口**（§6.3 类型与 §5.8 能力不匹配） |
| B2 | 内置 `auth` 的默认 skip 规则与 release 的「公开路由也要带用户」语义冲突，且 `skip` 拿不到 `globalConfig`，无法表达「account 未配置时放行」→ 系统 setup 引导页会被打死 | **设计缺口**（§5.9） |
| B3 | §4.1 的 release 示例**照抄会错**：端口 `8410`（实际 8428）、`globalConfig.keys` 漏 `storage`、`env` 漏 `TEST_DATABASE_URL`、`createSystemRouter({ services: Object.values(services) })` 漏必填 `systemConfigService`（TS 编译不过） | **文档缺陷** |
| B4 | 删除 `plugins/auth.ts` 会带走 `declare module 'fastify'`（`request.user` / `request.token` / `config.accessControls`），6 个业务 router 的 `accessControls` 与 3 处 `request.user` 立即类型崩 | **设计缺口**（§5.9 未把类型契约列为框架交付物） |
| B5 | 测试基建：`vi.mock('@root/config/global-config')` 的模块被删；`vitest.config.ts` / `prisma.config.ts` / `test/global-setup.ts` / `scripts/seed-test-data.ts` 直接 import 被删的 `config/config.ts`、`load-env.ts`；`scripts/check-test-database-isolation.ts` 用**字符串断言**检查 `getPostgresSchema`，会把 `pnpm test` 的第一道闸门直接判失败 | **迁移范围漏项**（§10 只提了 `createApp({mode:'test'})`） |
| B6 | account 客户端去留未定（§11-2）：删掉 `clients/` 19,271 行（其中 19,233 行是生成代码） vs 保留并写 `verify` 适配器，两条路的删除清单、测试、构建脚本完全不同 | **待决**（纸面迁移无法单方面拍板） |

另有一个**上线即事故**的业务风险（不是设计错误，是迁移副作用）：
**release 现在 `origin: true` 全开，且全仓没有任何代码/脚本写入 `SystemConfig.cors`**（setup 只写 `storage`/`account`/`server`，`setup/service.ts:65-77`）。切到 v2 后**允许来源只由 config 的 `cors` 键给出**（`../design.md` §5.2），生产库没有这一行就等于没有来源，**console 与第三方客户端的跨域会立刻全灭**。见 §4 F8。

**净减行数**（只算 release 包内）：
- 变体 B（保留自生成 account SDK）：**-1,101 行**
- 变体 A（改用框架内置 auth 客户端，删 `clients/`）：**-20,372 行**（其中 19,271 行是 `clients/` 目录，19,233 行为生成代码；业务与装配代码净减约 1.1k 行）

---

## 1. release 现状结构清单

路径基准：`release/packages/server/`。行数为实测 `wc -l`。

> **目录映射**（与设计稿假设的 `services/` `routers/` `context/` 不同）：release **没有** 顶层 `services/`、`routers/`、`context/` 目录。service 工厂与 router 工厂同放在 `modules/<domain>/{service,router,schema}.ts`；请求上下文在 `helpers/context/`（`{log}` 版）与 `types/request-context.ts`（审计元数据版）两处。v2.1 §9 的目录结构只描述 common 自己，不要求业务仓改名——本文按 release 现状组织。

### 1.1 运行期骨架（v2.1 的改造面）

| 文件 | 行 | 职责 | v2.1 处置 |
|---|---:|---|---|
| `source/app.ts` | 119 | 手工装配：Fastify 构造（`logger: config.debug` / `trustProxy: true`，:40-43）、Prisma adapter（:46-48）、`mode` 跳过 globalConfig/clients（:51-58）、注册 zod compiler（:60-61）、注册 4 个插件（:63-70）、创建 7 个 service（:72-88）、注册 7 个 router（:93-99）、`onClose` 手工清理（:102-115）、`ready()`（:117） | **删除** → `server.ts`（定义） |
| `source/index.ts` | 47 | `createApp()` → `listen` → 手写 4 个信号/异常处理（:27-39）→ 日志 | **删除** → 7 行 `startServer(server)` |
| `source/plugins/auth.ts` | 270 | 下游 token 校验：cookie/header 解析（:54-69）、`accessControls` 与 `/reference` 补丁（:71-87）、`operationId` 补丁（:89-107）、组装 gateway body（:109-129）、`extractPermissionOperations`（:131-153）、`onRequest` 校验 + 错误码映射 + `request.id/user/token` 覆写（:160-237）、`onReady` 权限注册（:239-268，吞错 :261-266） | **删除**（能力进 common；类型增强必须由 common 提供，见 B4） |
| `source/plugins/cors.ts` | 9 | `@fastify/cors`，`origin: true, credentials: true`（:7），**完全不读配置** | **删除**（改用 `createCorsPlugin`；来源只读 config 的 `cors` 键） |
| `source/plugins/openapi.ts` | 50 | swagger + scalar `/reference`；`version` 取 `config.version`（:19）、`servers` 取 `process.env.SERVER_URL \|\| localhost:3000`（:13）、`onListen` 打印 | **删除**（openapi 由 core 内置） |
| `source/plugins/response.ts` | 176 | 404（:12-16，**直接 `send(error)` → 信封破损，D-R1**）、`UserError/SystemError` 分支（:19-36）、zod 校验错（:38-52）、序列化错（:54-69）、**5 个 Prisma 错误分支**（:72-154）、未知错误（:156-173） | **删除**（response 由 core 内置；Prisma 错误改由本仓单元自己翻译，`../design.md` D7） |
| `source/plugins/auth.test.ts` | 45 | 仅测 `extractPermissionOperations`（3 个用例） | **删除**（用例迁 common；见 §4 B5/测试计数） |
| `source/config/index.ts` | 6 | `loadConfig()` + `loadPostgresConfig` + `export * from './global-config'` | **改写** → `defineConfig()`（36 行） |
| `source/config/config.ts` | 130 | port（:18-34，`API_PORT`，默认 **8428**）、debug 派生（:48）、`version` 取 `SERVICE_VERSION \|\| '3.0.0-beta.10'`（:49）、URL/schema 解析（:56-116）、`loadPostgresConfig` / `loadTestPostgresConfig`（:121-130）、占位 DSN（:13-14） | **删除**（能力进 config 单元与环境阶梯；URL 访问器见 F6） |
| `source/config/load-env.ts` | 39 | 三层 `.env` 加载 + 外部注入最高（与 notice md5 相同） | **删除**（`defineConfig` 自动执行；但 tooling 仍需要 `loadEnvFiles`，见 F6） |
| `source/config/global-config.ts` | 148 | 进程级单例：`server/cors/account/storage` 四 key（:9-22, :35）、`findMany` 加载（:34-48）、60s 定时刷新（:62-68）、`refreshGlobalConfig`（:75-79）、`disposeGlobalConfig`（:84-90）、便捷 getter（:95-148，其中 `getCookieNames`/`getCorsOrigins`/`isCorsEnabled`/`getServerUrl` **全仓零调用**） | **删除**（配置改由 config 单元声明、经 `ctx.configs` 读取；service 侧访问路径见 B1） |
| `source/config/config.mock.ts` | 15 | 测试用 `createMockConfig()` | **改写**（跟随新 config 形状） |
| `source/config/global-config.mock.ts` | 77 | 独立的假 globalConfig（含 storage 假值） | **删除**（改为注入假 API） |
| `source/helpers/config-loader.ts` | 55 | 废弃包装类，申明「已废弃」，构造参数 `_systemConfigService` **完全未使用**（:13），实际是 `await import('@root/config/global-config')` + null 检查（:20-53） | **删除**（archive 改读 config 单元；见 B1） |
| `source/helpers/context/index.ts` | 35 | `{ log }` 版 `RequestContext` + `createContext`（no-op logger 兜底） | **可删**（改用 `request.ctx`；否则保留） |
| `source/test/mock-context.ts` | 21 | `createMockRequestContext` | **删除**（全仓零调用点，已是死文件） |

> 注：「改为」列中的 v2.1 API（`defineConfig` / `preset` / `createGlobalConfigMiddleware` / `createOpenApiMiddleware` / `createResponseMiddleware` 等）多数已被现行 `../design.md` 取代或删除（§3.1 / §5.1），本表仅作 v1 文件盘点与迁移历史记录。

### 1.2 客户端与生成代码

| 路径 | 行 | 说明 | v2.1 处置 |
|---|---:|---|---|
| `source/clients/index.ts` | 38 | `initClients()`：从 globalConfig 取 account 配置 → 设 SDK baseUrl + 请求拦截器用 `@taicode/auth-sdk` 签服务令牌；**吞掉所有异常**（:35-37） | 变体 B → `clients` hook；变体 A → **删除** |
| `source/clients/account/**` | 19,233 | `@hey-api/openapi-ts` 生成：`sdk.gen.ts` 3,555 / `types.gen.ts` 13,746 / `client/*` 843 / `core/*` 1,069 | 变体 A → **整目录删除**；变体 B → 保留并另置生成脚本 |
| **小计** | **19,271** | | |

### 1.3 业务模块（v2.1 **不动**）

| 模块 | 文件（行） | 备注 |
|---|---|---|
| `modules/product` | index 3 / router 85 / router.test 544 / schema 134 / service 290 / service.test 241 | 纯 CRUD |
| `modules/release` | index 10 / router 186 / router.test 1,464 / schema 285 / service 561 / service.test 190 | 聚合 release + content + archive |
| `modules/release/archive` | index 4 / router 54 / router.test 409 / schema 233 / service 705 / service.test 257 | **S3 客户端 + storage 配置**（v2 的 B1 现场） |
| `modules/release/content` | index 4 / router 76 / schema 191 / service 415 / service.test 327 | 纯 CRUD |
| `modules/system` | index 1 / router 117 / router.test 268 / schema 49 | health / info / root |
| `modules/system/config` | index 3 / router 108 / router.test 309 / sanitize 46 / sanitize.test 105 / schema 180 / service 285 / service.test 219 | 配置 CRUD + `refreshGlobalConfig()`（:136-141, :235-240） |
| `modules/system/setup` | index 3 / schema 51 / service 128 | 初始化写 3 个 key + `refreshGlobalConfig()`（:4,:117） |
| `modules/update` | index 3 / router 48 / router.test 334 / schema 81 / service 123 / service.test 49 | `request.user?.id` 记 track（router:24,40） |
| **小计** | **9,178** | 全保留 |

### 1.4 测试 / 构建 / 配置

| 文件 | 行 | 职责 | v2.1 处置 |
|---|---:|---|---|
| `source/test/app.ts` | 74 | 自建 lite Fastify（zod compiler + response handler + 可选 `withAuth` 用户装饰 + 路由注入） | **保留并改写**（换 v2 response middleware；见 F13） |
| `source/test/setup.ts` | 7 | `vi.mock('@root/config')` + `vi.mock('@root/config/global-config')` | **重写**（后者模块将不存在） |
| `source/test/global-setup.ts` | 26 | `prisma db push` 到 `*_test`；import 被删的 `config/config` | **必须改**（F6） |
| `source/test/prisma.ts` | 36 | `createTestDb()` 用 `loadTestPostgresConfig()`（:3,:9） | **改 import** |
| `source/helpers/response/index.ts` | 76 | 信封 helper + **错误类型 module augmentation** + `userErrorStatus` / `systemErrorStatus` | **部分保留**（augmentation 与状态表属业务契约；`createSuccessResponse` 建议改用框架导出） |
| `source/helpers/schema/index.ts` | 142 | 分页/过滤/`responseSchema`/`routerSchema` 组合 | **保留**（`responseSchema` 的错误枚举改由 `UserError.types` 生成，修 D-R2） |
| `source/errors.ts` | 79 | `UserError.define({...})` 17 类 + `SystemError.define({...})` 9 类 | **保留原样**（新增用例见 §4 F10） |
| `source/types/{index,request-context,pg.d}.ts` | 1 / 20 / 10 | 审计用请求元数据 DTO；pg 类型补丁 | **保留** |
| `build/openapi-gen.ts` | 104 | ① `createApp({mode:'openapi-build'})` + `swagger()` + 写 `../console/build/openapi.json`（:11-28）；② **从远端 account 拉 spec 生成 SDK**（:30-69）；③ 删生成文件里的 TODO（:90-102） | **拆分**：spec 写文件 → 22 行；SDK 生成 → 变体 B 需迁到独立脚本，变体 A 删除 |
| `package.json` | 63 | scripts（:7-18）；`@taicode/common-server ^3.7.11`（:50） | **改** scripts/deps |
| `vitest.config.ts` | 56 | 测试隔离三闸门（ENV / host+port+db+schema / `_test`） | **必须改**（F6） |
| `prisma.config.ts` | 17 | `loadEnvFiles()` + `env('DATABASE_URL')` | **必须改**（F6） |
| `scripts/check-test-database-isolation.ts` | 152 | 对 `vitest.config.ts` / `global-setup.ts` 做**字符串断言** | **必须同步改**（F6，否则 `pnpm test` 第一道命令就红） |
| `scripts/seed-test-data.ts` | — | `loadPostgresConfig` from `@root/config/config`（:4,:73） | **改 import** |

### 1.5 设计稿里对 release 的几处数字/事实不准（先校正，后文按实测走）

| 设计稿说法 | 实测 | 证据 |
|---|---|---|
| §4.1 `API_PORT: preset.port(8410)` | **8428** | `config/config.ts:18`、`.env.dev:9` |
| §4.1 `globalConfig.keys: { server, cors, account }` | 实际四 key，**缺 `storage`** | `config/global-config.ts:35`、`modules/system/config/schema.ts:161-168` |
| §4.1 `env` 不含 `TEST_DATABASE_URL` | 测试派生依赖它 | `config/config.ts:86-96`、`vitest.config.ts:11` |
| §4.1 删除清单含 `plugins/response.ts`（202 行）、`plugins/schema.ts` | response **176 行**；**不存在 plugins/schema.ts**（compiler 在 `app.ts:60-61` 内联） | `wc -l` |
| §4.1 / §5.9 未列 `plugins/auth.ts`（346 行） | auth **270 行**；且 §5.9 表格写 release auth 346 行 | `wc -l` |
| §1.2 称 global-config「294～415 行/仓」 | release **148 行** | `wc -l` |
| §4.1 `routers` 示例 `createSystemRouter({ services: Object.values(services) })` | 该工厂**必填** `systemConfigService`，否则 TS 报错 | `modules/system/router.ts:14-20` |

## 4. 摩擦 / 阻塞清单

### P0（不补设计/不改范围就迁不动）

---

**B1｜`services(ctx)` 没有 `globalConfig`，但 3 个 service 必须在运行期读它**

证据：
- `modules/release/archive/service.ts:36` `new ConfigLoader(createSystemConfigService(db))`；`:42` `storageConfig = await configLoader.getStorageConfig()`；`:676-679` `generateStorageId()` 每次请求都读 `uploadPrefix`。
- `modules/system/config/service.ts:136-141`、`:235-240`：写/删配置后 `await import('@root/config/global-config')` → `refreshGlobalConfig()`。
- `modules/system/setup/service.ts:4`、`:117`：初始化后 `refreshGlobalConfig()`。
- `helpers/config-loader.ts:20-53`：唯一桥接，且**构造参数早已未使用**（`:13` `_systemConfigService`）。
- 设计 §6.3：`ServiceContext = BaseContext`（`app/log/config/db/redis/cache/disposer`），**没有 `globalConfig`**；而 §6.1 的内部步序（`initGlobalConfig` 在 `createServices` 之前）保证它此刻**已经可用**。

影响：这是「配置声明化」与「业务服务读配置」之间的唯一缺口。现状靠模块级单例（`@root/config/global-config`）绕过，而 v2.1 正是删掉这个模块。若不补，release 只有两条歪路：让 archive 自己再 `findMany` 一次（复制框架逻辑），或把 storage 配置塞进 `config`（那是 DB 配置，不是 env）。

> 裁定（现行口径）：当时的三条补法均未采纳，缺口由 config 单元本身解决——没有 `globalConfig` 快照，也没有 `ctx.readConfig` 访问器；配置由 config 单元声明、以 Proxy 活视图暴露在 `ctx.configs`，框架按内部固定 60s 节拍重跑，需要「写完立刻生效」时调 `refreshConfig(app)`（`../design.md` §4.4 / §10-13）。release 的 `ConfigLoader` 因此可以整类删除：`storage` 由 config 单元声明，archive 直接读 `ctx.configs.storage`，`setConfig` / `deleteConfig` / `setupSystem` 写库后调 `refreshConfig(app)` 即可。

---

**B2｜内置 auth 的默认 skip 与 release 的「公开路由也带用户」冲突，且 `skip` 无法表达「未初始化放行」**

证据：
- `plugins/auth.ts:160-167`：
  ```ts
  if (accessControls.includes('NoLoginRequired') && !getAccountServiceConfig()?.serviceUrl) return
  ```
  即：**只有 account 未配置时**才跳过公开路由；account 配好之后，连 `NoLoginRequired` 也照常 verify（为了拿到 `request.user`）。
- `plugins/auth.ts:231-235`：verify 成功后 **覆写 `request.id`**（改成 account 的 request id），并挂 `user`/`token`。
- `update/router.ts:24,40`：`const userId = request.user?.id || null`，用于 `createReleaseTrack`。`release/router.ts:60,166` 的公开读接口也吃同一份 auth 上下文。
- `archive/router.ts:41`：`const userId = request.user!.id`（上传票据路径，**非空断言**）→ 一旦 auth 不装/被 skip，这里不是 401，而是 TypeError → 500。
- 设计 §5.9 默认 skip：`OPTIONS` → 未匹配 → **`NoLoginRequired`** → `docPath`。**没有**「account 未配置」这一条。
- 设计给的签名：`skip?: (request: FastifyRequest) => boolean` —— **拿不到 ctx / globalConfig**。

影响：
1. 按默认 skip，`/product/list`、`/release/get/:productKey/:version`、`/update/check/*` 全部不再 verify → `request.user` 永为 `undefined` → **更新检查的访问归因（releaseTrack.userId）静默丢失**。
2. 若为了保住 1 而把 `NoLoginRequired` 从 skip 里去掉，则**首次部署**必挂：`/system/setup` 是 `NoLoginRequired`（`modules/system/config/router.ts:94-103`），此时 DB 里没有 `account` 配置，SDK baseUrl 为空 → verify 直接网络错误 → 引导页永远进不去。
3. `request.id` 覆写不在 §5.9 的「decorateRequest('user'/'token')」里，日志关联会变。

> 裁定（现行口径）：auth plugin 的跳过判定与错误归类都**固定不可配**（`../design.md` §5.2），`request.user` / `request.token` / `request.id` 的类型增强由 common 统一提供（§8）。上面两条现状约束（release 的公开读接口依赖匿名归因、首次部署的 setup 引导页必须匿名可用）是迁移时要逐条验证的验收点，不能靠框架开关绕开。

---

**B3｜§4.1 的 release 示例照抄即错（编译/运行）**

已在 §1.5 列表：端口 8410→8428、漏 `storage`、漏 `TEST_DATABASE_URL`、`createSystemRouter` 漏 `systemConfigService`（`:14-20` 必填）。另：
- 示例写 `description: 'Release management services'`，现状 openapi 是 `'Basic Release services'`（`plugins/openapi.ts:21`）。若不是有意改文案，M1 的 openapi diff 会多一条无意义差异。
- 示例 `services: ({ db, cache }) => createServices(db, cache)`：release 的 `createServices` 不存在，且**不消费 cache**；照抄会引入一个未用参数和一层多余抽象。
- 示例 `version: pkg.version`：现状 openapi 的 version 来自 `SERVICE_VERSION`（默认 `3.0.0-beta.10`，`config.ts:49`），而 package.json 是 `3.0.0-beta.17`。**迁移后 openapi `info.version` 会从 beta.10 跳到 beta.17**（这是修正，但必须写进 M1 的预期 diff 白名单，并删掉 `.env.dev:16` 的 `SERVICE_VERSION`）。

> 结论：release 的真实取值以本文 §1.5 为准（端口 8428、`storage` key、`TEST_DATABASE_URL`、`systemConfigService` 必填、description 不改），旧稿示例里的数字不可照抄。

---

**B4｜删 `plugins/auth.ts` 会带走 Fastify 类型增强**

证据：`plugins/auth.ts:38-47`
```ts
declare module 'fastify' {
  interface FastifyRequest { user: ...; token: ... }
  interface FastifyContextConfig { accessControls: Array<'NoLoginRequired' | 'IgnorePermission' | 'RequiredSecurityCode'> }
}
```
消费面：`accessControls` 出现在 6 个业务 router（`release/router.ts:60,166`、`update/router.ts:23,39`、`product/router.ts`、`archive/router.ts`、`system/router.ts:38,46`、`system/config/router.ts:96`）；`request.user` 出现在 `update/router.ts:24,40`、`archive/router.ts:41`（**非空断言** `request.user!.id`）、`test/app.ts:3,7,61-65`。

影响：删掉即 **tsc 红一片**，且 `createTestApp` 的 `overrideUser: Partial<User>` 失去 `User` 类型来源（`test/app.ts:3,7` 从 `clients/account` 取 `GatewayVerifyResponses`，变体 A 下该模块也没了）。

> 裁定（现行口径）：`request.user` / `request.token` / `request.id` 与 `routeOptions.config.accessControls` 的 `fastify` module augmentation 由 common 统一提供（`../design.md` §8），迁移时删掉 release 自己那份；`GatewayUser` / `GatewayToken` 这类提供方类型仍归 release 的 client 单元。

---

**B5｜测试基建的改造面远大于 §10 所列（且有一道硬闸门）**

现状事实：
- `source/test/setup.ts:6-7` 同时 mock `@root/config` 与 `@root/config/global-config`；后者模块将被删除 → `vi.mock` 解析失败。
- **12 个测试文件**写 `vi.mock('@root/config', () => ({ config: createMockConfig() }))`：`helpers/version`、`system/router`、`system/config/service`、`product/router`、`product/service`、`update/router`、`update/service`、`release/content/service`、`release/archive/router`、`release/archive/service`、`release/router`、`release/service`。
- **13 个文件** import `config.mock`。
- **6 个文件 / 7 个调用点**用 `createTestApp`（不是 `createApp({mode:'test'})`）：`system/router.test:32`、`system/config/router.test:27,135`、`product/router.test:25`、`update/router.test:26`、`archive/router.test:24`、`release/router.test:69`。
- `createApp({mode:'test'})` 在 release **0 个调用点**；`mode` 只在 `build/openapi-gen.ts:14` 用 `'openapi-build'`。设计 §10 举的 expense/notice 例子在 release 不成立。
- **硬闸门**：`package.json:7` 的 `test` 先跑 `scripts/check-test-database-isolation.ts`，该脚本 `:62` 断言 `vitest.config.ts` 源码含 `getPostgresSchema`、`:59-61` 断言 `hostname`/`port`/`pathname`、`:64-68` 数 `process.exit(1)` 出现次数、`:71` 断言 `global-setup.ts` 含 `endsWith('_test')`。删 `config/config.ts` 后这些断言**必然失败**，`pnpm test` 连 vitest 都进不去。
- 依赖被删配置模块的 5 类工具入口：`vitest.config.ts:4-8`、`prisma.config.ts:3-6`、`test/global-setup.ts:3,12`、`scripts/seed-test-data.ts:4,73`、`build/openapi-gen.ts:6,9`（F 线 §5 已列同一结论，release 侧全部命中）。

迁移落点（按现行设计）：
1. 五类工具进程（`vitest.config.ts` / `prisma.config.ts` / `test/global-setup.ts` / `scripts/seed-*` / `build/openapi-gen.ts`）改调 `loadRuntimeEnvironment()`，不再 import 被删的 `source/config/*`（`../design.md` §3.2 / §9）。
2. 12 个 `vi.mock('@root/config')` 改为从测试入口的 `server.configs.*` 取配置；`config.mock.ts` 的假对象只留给不装配的纯单元测试。
3. 隔离自检脚本与 vitest 配置**同 PR 改**，并保留 `endsWith('_test')` 字面量（脚本 `:71` 的结构断言靠它）。
4. 测试计数口径：现在 **202** 个用例；`plugins/auth.test.ts` 的 3 个（`extractPermissionOperations`）随插件删除 → release 侧剩 **199**。验收「测试用例数不减少」需改为「**业务用例不减少（199/199）** + auth 语义的 3 条断言迁到 common 并计入 common 套件」。

---

**B6｜account SDK 去留未定，删除清单有两套**

见 §1 现状结构清单。当时的 design 稿只有「倾向」，两套删除清单的代价见下文 F12。**现行裁定：保留 account SDK**——它作为 client 单元实现 `AuthClient`，由 auth plugin 注入（`../design.md` §4.5 / §5.2），19,271 行生成代码不删。

---

### P1（能绕，但要么改设计、要么付行为代价）

> 编号说明：P0 的 B1–B4 即本轮评审的 F1–F4（globalConfig 访问 / auth skip / 文档示例 / 类型增强），已合并到上节，此处从 F5 继续，避免重复叙述。

---

**F5｜`trustProxy: true` 没有入口**

证据：`app.ts:42`（release）、`common/.../app/define-server.ts:75`（v1 写死）。v2 `ServerConfig` 无该字段；`configure(app)` 在 `createFastify` 之后，**Fastify 构造选项不可后改**。
影响：反代后 `request.ip` 变成代理 IP → 鉴权 body 的 `requestContext.ip`（`plugins/auth.ts:121-127`）和限流 key 失真。
> 裁定（现行口径）：`trustProxy: true` 是 `createFastify(env)` 的固定行为，不开放入口；core 没有参数面（`../design.md` §10-5 / §10-9），迁移时删掉 release 自己的那一行即可。

---

**F6｜配置 URL 字符串不可达（工具链）**

见 B5 建议 1。补充：`prisma.config.ts:13-16` 用 Prisma 原生 `env('DATABASE_URL')`，需要 `process.env` 在**它自己的进程**里已被填充；现状靠 `prisma.config.ts:6` 的 `loadEnvFiles()`。v2 若只靠「import release config 触发副作用」，`prisma.config.ts` 就得 import 业务 config（顺带把 zod/defineConfig 拉进 Prisma CLI 进程），或者框架继续导出 `loadEnvFiles`。两条都行，但**必须明写**，否则 `pnpm deploy`（`prisma migrate deploy`）会在 CI 里缺 env。

---

**F7｜`defineConfig` 自动加载与「额外层 / 空串」语义**

- `vitest.config.ts:8` 需要 `.env.test.local` 作为最高层；`defineConfig` 的 `loadEnvFiles()` 无参 → 必须在框架侧保留可传层的导出。
- 隔离探针注入 `TEST_DATABASE_URL: ''`（`check-test-database-isolation.ts:86`），依赖现状 `if (explicitTestDatabaseUrl)`（`config.ts:87`）把空串当未设置。若 `preset.optionalPostgres()` 用 `z.string().optional()` 解析，`''` 会通过并按空串连库 → 探针从「隔离成立放行」变成「崩溃」，自检报 `测试配置无法结算`。
- 另一处：`defineConfig` 在 import 时加载 `.env.dev`，而 `.env.dev:5` 是**真实 dev 集群 DSN**。`prisma.config.ts` / `vitest.config.ts` 一旦 import release config，就会把这个 DSN 送进 Prisma CLI 与测试进程（现状已如此，但 v2 让它更隐蔽）。

---

**F8｜CORS 默认收紧 = 上线即事故（release 特有）**

证据：
- 现状 `plugins/cors.ts:7`：`origin: true, credentials: true`（全开）。
- `config/global-config.ts:132-141` 有 `getCorsOrigins()` / `isCorsEnabled()`，**全仓零调用**（`rg` 只有定义）。
- `SystemConfig` 允许 key `cors`（`modules/system/config/schema.ts:161-168`），但**唯一写入方 `setupSystem` 只写 `storage`/`account`/`server`**（`setup/service.ts:65-77`）；`scripts/` 与 `prisma/` 也没有插入 `cors`。→ **生产库大概率没有 `cors` 这一行**。
- v2 口径：CORS 来源只读 config 的 `cors` 键（`../design.md` §5.2）；本仓不写这一行 = 没有来源。

影响：`packages/console`（独立前端域）与所有第三方 release 客户端跨域请求全部被浏览器拦。这不是「行为微调」，是**对外可用性中断**。

> 迁移动作：M1 前在每个环境查 `select key,value from "SystemConfig" where key='cors'`，无值则先写入 `{enabled:true, origins:[console 域]}`。现行设计的 cors 允许来源只由 config 的 `cors` 键给出（`../design.md` §5.2），缺这一行就是「没有来源」，release 的 console 与第三方客户端会被浏览器拦。

---

**F9｜版本来源统一带来 openapi diff（要白名单）**

`config.version`（`SERVICE_VERSION`，默认 beta.10）→ `packageJson.version`（beta.17）。预期 diff：`info.version`、`servers[0].url`（`SERVER_URL`/localhost:3000 → `/`）、400/500 响应 schema 的 status 枚举（见 F10）。M1 验收要求「openapi 产物 diff 只有预期差异」，这三类必须提前登记，否则会被判失败。

---

**F10｜错误状态表已经漂移，v2 统一后会「暴露旧账」**

证据：
- `helpers/response/index.ts:56-71` 的 `userErrorStatus`（14 项）≠ `errors.ts:10-53` 的 `UserError.types`（17 项）：schema 里**少了** 9 项 `AUTH_TOKEN_EXPIRED`、`SYSTEM_ALREADY_INITIALIZED`、`PRODUCT_ALREADY_EXISTS`、`RELEASE_VERSION_INVALID`、`UPLOAD_NOT_FOUND`、`UPLOAD_ALREADY_EXISTS`、`FILE_TOO_LARGE`、`INVALID_FILE_TYPE`、`TOO_MANY_REQUESTS`；又**多了** 6 项 `SECURITY_CODE_REQUIRED`、`PRODUCT_ALREADY_DELETED`、`INVALID_VERSION_FORMAT`、`CONTENT_NOT_FOUND`、`INVALID_STORAGE_ID`、`INVALID_RELEASE_STATE`（`errors.ts` 里根本没有这 6 个 type）。
- `systemErrorStatus` 只有 2 项（`:73-76`），实际 `SystemError.types` 有 9 项（`errors.ts:55-79`）。

影响：任何抛出 `TOO_MANY_REQUESTS` 或 `DATABASE_ERROR` 之外错误类型的接口，其错误响应在**序列化**阶段会被 400/500 的 `status` 枚举拒绝 → 变成 `RESPONSE_SERIALIZATION_ERROR` 500（现状已有潜在 bug，只是没人触发）。v2 改成 `z.enum(UserError.types)` 后：① openapi 枚举变化；② 部分此前被掩盖的错误开始正常返回 400/500（**这是修复**，但会让若干现有测试的预期文案/状态码需要复核）。
迁移动作：M1 单独一条 commit「响应 schema 枚举与 errors.ts 对齐」，并在迁移前后跑一遍全量 router 测试做对照。

补充：`common-server 3.7.11` **已经导出**三参版 `responseSchema(t, u: ZodEnum, e: ZodEnum)`（`common-server/output/schema/index.d.ts:150`），release 却自己写了一份单参版（`helpers/schema/index.ts:68-90`），共 **26 个调用点**分布在 8 个 `*.schema.ts`（另有 2 处在 `helpers/schema` 内部包装里）。逐个改调用点没必要：保留 `helpers/schema` 的单参包装，内部改为 `responseSchema(t, z.enum(UserError.types), z.enum(SystemError.types))` 即可——1 个文件、零调用点 churn。

---

**F11｜`preset.passthrough()` 丢掉配置值校验**

现状：写入时校验（`system/config/service.ts:83-102` → `s.parseSystemConfig`），读取时只判 null（`config-loader.ts:24-27`）。v2 §5.8 承诺「值 schema 校验后使用，非法配置启动期 warn 到具体 key」——但 §4.1 示例全用 `passthrough()`，等于放弃。
> 裁定（现行口径）：值 schema 校验写在各仓的 config 单元解析里（`../design.md` §3.2 / §4.4）。把 `storage` / `account` / `server` / `cors` 四个纯值 schema 从 `modules/system/config/schema.ts` 抽到 release 自己的 config 模块，避免配置层反向依赖业务路由 schema。

---

**F12｜账户 SDK 两条路的具体代价（当时供裁定；现行取变体 B）**

变体 A（框架内置）：
- 删 19,271 行 + 2 个依赖；`build` 不再联网（现状 `build/openapi-gen.ts:39` 拉远端 spec，失败**静默**，`:64-68`）。
- 必须由框架提供：`GatewayUser`/`GatewayToken` 类型、`registerPermissions` 的 onReady 行为、**失败策略**（release 现状是 log 后继续，`:261-266`；若框架改成 throw，启动会因 account 未就绪而失败 → 又回到 B2 的引导问题）。
- `accessControls` 的 `/reference` 补丁（`:71-87`）与 `operationId` 补丁（`:89-107`）必须在框架内置，否则 `/reference` 会被要求登录或被判「operationId undefined」抛错。

变体 B（保留）：
- `server.ts` 写不下（要带 270 行 verify 适配），需新增 `source/auth/verify.ts` 或 `source/clients/verify.ts`；`server.ts ≤ 30 行` 的验收目标需改为 `≤ 45 行`。
- 仍要当时的 `clients` hook，仍要另置 SDK 生成脚本。
- 好处：`request.id` 覆写、错误码映射、权限注册的**行为零变更**，可先止血上线。

---

**F13｜`createTestApp` 与 v2 的「测试入口」

release **没有** `createApp({mode:'test'})`；取而代之是自建 lite app（`test/app.ts:21-73`），只装 zod compiler + response handler + 假用户，**不碰 DB、不碰 auth、不 listen**，7 个调用点共用。改成 `startServer(server,{listen:false})` 会：连 `DATABASE_URL`（不是 `TEST_DATABASE_URL`）、装全量 auth（需要 account 可达）、注册全部 router（慢 3-5 倍）、`request.user` 变成真实的 undefined 而非测试假用户。→ **这 7 个调用点不应迁**。
> 裁定（现行口径）：这 7 个调用点不迁。框架的测试入口是 `createTestServer`（`../design.md` §7.4），但它要装配全量单元；`test/app.ts` 这类不碰 DB / auth 的轻量 harness 仍是仓内正当做法，不进迁移清单。

---

### P2（顺带修，值得在 M1 同 PR 处理）

1. **`dispose` 没被 await**（现状 bug，v2 自动修）：`app.ts:107-111` 的 `map` 回调**不返回** `service.dispose()` 的 promise，`Promise.allSettled` 等的是 `[undefined,...]` → 实际没等任何清理。现行设计按层逆声明序逐个 `await dispose`（`../design.md` §7.2），正好覆盖这里。
2. **`S3Client` 没有 dispose 路径**：`archive/service.ts:32-47` 持有 `s3Client`，现状 onClose 不关；框架只调单元自己的 `dispose()`，而 AWS SDK v3 是 `destroy()`。迁移时 archive service 必须自己补 `dispose()`，否则连接一直不关。
3. **`env` 里的死变量**：`SERVICE_VERSION`（`config.ts:49`、`.env.dev:16`、`.env.example:19`）迁移后无人读；`SERVER_URL`（`plugins/openapi.ts:13`）不进 `Config` 类型也不进 `loadConfig()`，是 shadow 变量（F 线已记）。两个都该删。
4. **`getCookieNames()` 死代码**：`global-config.ts:125-127` 与 `auth.ts:63` 的硬编码 `request.cookies.token` 并存。现行 auth plugin 的 `cookieNames` 按「显式参数 → `server.cookieNames` → `['token']`」请求期解析，若某环境 `server.cookieNames=['session']`，行为会**变**（现状仍读 `token`）。属于修正，但要写进变更说明。
5. **404 信封**（D-R1）：`plugins/response.ts:12-16` `reply.send(error)` 发的是 `Error` 实例 → JSON 序列化为 `{}`。v2 修；release 现有测试**没有 404 断言**（`rg 404 source --glob '*.test.ts'` 零命中），所以不会有测试失败，但这是行为变更，需人工确认前端容错。
6. **`system/router.ts:110`** 硬编码 `cookieNames: ['token']`（注释「固定配置」），与 `getCookieNames()` 并存 → 迁移时改成走 auth plugin 的 `cookieNames` 解析。
7. **cookie 重复注册**：release 的 `@fastify/cookie` 现由 auth 内部注册（`auth.ts:159`，`hook:'onRequest'`）；v2 cookie 中间件恒装。现行设计里 cookie 由 core 恒装、auth plugin 不再自己注册（`../design.md` §5.1 / §5.2），迁移时去掉 auth 里的注册，否则 Fastify 抛 `FST_ERR_DEC_ALREADY_PRESENT`。

---

## 5. 哪些内容确实不适合塞进 `defineServer`

按「为什么不该进」分类，附 release 证据。

| # | 内容 | 证据 | 为什么不该进 `defineServer` |
|---|---|---|---|
| 1 | **业务对 globalConfig 值的类型化解读**（`storage`/`account`/`server`/`cors` 的 zod schema 与便捷 getter） | `modules/system/config/schema.ts:8-53`；`helpers/config-loader.ts` | 这是**业务契约**，不是「配置声明」。框架只该提供「按 key 取 + 按声明校验」，不该知道 `uploadPrefix` / `secretId` 这些字段。F 线 §5 已结论：8 项并集覆盖不了真实消费面 |
| 2 | **配置 CRUD / 初始化 REST 面** | `modules/system/config/{router,service,sanitize}.ts`、`modules/system/setup/*` | 是产品功能（管理员改 CORS/存储/账户、首装引导），不是框架生命周期。且它写入的正是框架要读的 globalConfig → 框架若接管会产生「框架 API 改自己的配置表」的循环 |
| 3 | **account SDK 生成**（远端 spec → TS 代码） | `build/openapi-gen.ts:30-69` | 供应链/代码生成职责；框架不得知道下游服务的 spec 地址，也不该在 `build` 里发网络请求（现状已因无网静默跳过，是隐患） |
| 4 | **每个路由的 response schema / `routerSchema` 组合** | `helpers/schema/index.ts:119-140`；8 个 `*.schema.ts` | 端点的 200/400/500 形状是领域契约。框架只能提供「错误枚举从哪个类生成」的机制，不能替业务写 schema |
| 5 | **审计用 `RequestContext` DTO**（id/ip/ips/referrer/userAgent） | `types/request-context.ts:9-20`；`release/router.ts:14-22`；`product/router.ts:10-18` | 与框架的请求级 `ctx`（log）是两回事：这是要**落库/透传**的业务元数据。硬塞进 `ctx` 会让框架 API 绑死业务字段 |
| 6 | **health 端点的组成策略** | `modules/system/router.ts:10-31,45-80`；`app.ts:91`（手工挑 5 个服务） | 「哪些服务算健康」「health 的语义」是运维契约。框架可以提供 `services` 遍历，但不能决定 release 把 `systemSetupService` 排除在外 |
| 7 | **测试 harness `createTestApp`** | `test/app.ts:21-73`，7 个调用点 | 见 F13：它故意不跑真 auth、不连真库，是为了隔离；`startServer` 无法表达这种「半装配」。框架若强推唯一入口，等于把测试策略也框死 |
| 8 | **Prisma schema / migrations / seed / `prisma.config.ts`** | `prisma/**`、`scripts/seed-test-data.ts` | 数据层所有权在仓内；框架只接 `PrismaClient` + `PrismaNamespace` 构造参数（§9 已如此） |
| 9 | **错误码集合与中文文案** | `errors.ts:10-79`；`helpers/response/index.ts:18-54` | 已明确「permission code / 错误码留在服务」（§7）。框架只做 `.is()` 判定与状态码映射 |
| 10 | **权限点与 operationId 的业务命名** | 各 `*.schema.ts` 的 `operationId` | 直接决定 account 里的权限注册结果，是产品契约 |
| 11 | **`SystemConfig` 的 key 白名单** | `modules/system/config/schema.ts:161-168` | 框架的 `globalConfig.keys` 是「我要读哪些」，业务的是「允许写哪些」；两者会漂移（现状 `cors` 可写但没人写），合并反而掩盖问题 |
| 12 | **`/reference` 上的 accessControls 补丁** | `plugins/auth.ts:71-87` | 属于**框架自带的文档路径**，反而**应该**进框架（不是「不适合」，是「必须进」）；列在此处是为了提醒：它现在在业务仓里，迁移时不能丢 |

**一句话**：`defineServer` 应该只关心「**什么时候、用什么依赖、按什么顺序**调用业务代码」；凡是回答「**这些字段是什么意思、这段数据长什么样**」的，都留在仓内。release 恰好是这句话的最干净样本——它的 4 个插件零特殊，特殊全在「业务怎么读配置」上。

## 7. release 专用验收清单（纸面 → 实做时逐条打勾）

- [ ] `server.ts` ≤ 62 行（不含 hooks 里的业务映射也可拆到 `source/create-services.ts` 进一步压到 45）
- [ ] `index.ts` ≤ 10 行；`build/openapi-gen.ts` ≤ 25 行
- [ ] `plugins/`、`config/{config,load-env,global-config}.ts`、`helpers/config-loader.ts` 全部消失
- [ ] `tsc --noEmit` 通过（重点：`request.user`/`accessControls` 类型来源）
- [ ] `pnpm test` 的隔离自检全部通过（现状 9 项断言）；vitest 业务用例 **199/199**
- [ ] openapi diff 仅限：`info.version`（beta.10→beta.17）、`servers[0].url`（`/`）、400/500 枚举、`description`（若改）
- [ ] `GET /health`、`POST /system/info`、`POST /system/setup`（未初始化库）三条链路手工回归
- [ ] **setup 引导页可用**：空库 + 无 account 配置时 `/system/setup` 不被 auth 拦截
- [ ] **公开接口仍带用户**：配好 account 后 `POST /update/check/:k/:v` 能写入 `releaseTrack.userId`
- [ ] CORS：console 域跨域预检 200，`Access-Control-Allow-Origin` 正确
- [ ] 反向代理后 `request.ip` 是客户端 IP（trustProxy 生效）
- [ ] `SIGTERM` 后：globalConfig 定时器停、prisma 断开、进程退出码 0；`systemConfigService.dispose()` 被 await
- [ ] `generateOpenApi` 在**无 `DATABASE_URL`、无 Redis、无网络**的干净容器里成功

---

## 8. 本文的边界与未验证项

- **未运行**：`pnpm test` / `pnpm build` 一次都没跑（只读约束 + 需要 dev 数据库）。所有行数、调用点、符号引用均为静态通读 + `rg` 结果。
- **未验证**：`@taicode/common-server@4.0.0` 的实际导出面（v2 尚未实现，仓库 `main` 仍是 v1 + `PENDING_MODULES`，见 `common/packages/server/source/app/index.ts`）。
- **未验证**：Prisma 7 在「无 `DATABASE_URL`、`prisma generate` 已跑」的容器里 `new PrismaClient({ adapter: new PrismaPg(...) })` 是否真的完全惰性。release 现状的 `build:openapi` 依赖这个假设（`config.ts:73-74` 注释明确写了「PrismaPg 采用懒连接」），但 v2 把它变成框架的结构性承诺（§3.2 规则 A/B），值得在 M0 用一个最小 demo 实测。
- **依赖外部裁定**：B6（account SDK 去留）与 B2（auth 默认 skip）应分别以 E 线的结论为准；本文给的是「若按各自方案，release 要付什么代价」。
