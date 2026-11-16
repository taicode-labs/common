# 调研 H：release 纸面迁移

> 目标：把 v2.1 的目标形态**完整落到 release 上**，验证「这份设计在真实仓里能不能干净落地」。
> 依据：`common/product/designs/create-server-v2/design.md` 全文（重点 §3.1 / §3.2 / §4.1 / §5 / §6 / §9），以及 `common/product/designs/create-server-v2/research/{E,F,G}` 的既有结论（本文不重复其论据，只引用并补 release 侧证据）。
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
**release 现在 `origin: true` 全开，且全仓没有任何代码/脚本写入 `SystemConfig.cors`**（setup 只写 `storage`/`account`/`server`，`setup/service.ts:65-77`）。切到 v2 默认「读 `globalConfig.cors`，无值 → 同源 + warn」后，**console 与第三方客户端的跨域会立刻全灭**。见 §4 F8。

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
| `source/plugins/cors.ts` | 9 | `@fastify/cors`，`origin: true, credentials: true`（:7），**完全不读配置** | **删除**（改由 `corsPlugin` 提供；原 `createCorsMiddleware` 工厂已删除，见 `../design.md` §10-37） |
| `source/plugins/openapi.ts` | 50 | swagger + scalar `/reference`；`version` 取 `config.version`（:19）、`servers` 取 `process.env.SERVER_URL \|\| localhost:3000`（:13）、`onListen` 打印 | **删除**（core 内置；原 `createOpenApiMiddleware` 工厂已删除） |
| `source/plugins/response.ts` | 176 | 404（:12-16，**直接 `send(error)` → 信封破损，D-R1**）、`UserError/SystemError` 分支（:19-36）、zod 校验错（:38-52）、序列化错（:54-69）、**5 个 Prisma 错误分支**（:72-154）、未知错误（:156-173） | **删除**（core 响应层 + `defineStore` 的 `classifyError`；原 `createResponseMiddleware` 工厂已删除） |
| `source/plugins/auth.test.ts` | 45 | 仅测 `extractPermissionOperations`（3 个用例） | **删除**（用例迁 common；见 §4 B5/测试计数） |
| `source/config/index.ts` | 6 | `loadConfig()` + `loadPostgresConfig` + `export * from './global-config'` | **改写** → `defineConfig()`（36 行） |
| `source/config/config.ts` | 130 | port（:18-34，`API_PORT`，默认 **8428**）、debug 派生（:48）、`version` 取 `SERVICE_VERSION \|\| '3.0.0-beta.10'`（:49）、URL/schema 解析（:56-116）、`loadPostgresConfig` / `loadTestPostgresConfig`（:121-130）、占位 DSN（:13-14） | **删除**（能力进 `defineConfig`/`preset`；URL 访问器见 F6） |
| `source/config/load-env.ts` | 39 | 三层 `.env` 加载 + 外部注入最高（与 notice md5 相同） | **删除**（`defineConfig` 自动执行；但 tooling 仍需要 `loadEnvFiles`，见 F6） |
| `source/config/global-config.ts` | 148 | 进程级单例：`server/cors/account/storage` 四 key（:9-22, :35）、`findMany` 加载（:34-48）、60s 定时刷新（:62-68）、`refreshGlobalConfig`（:75-79）、`disposeGlobalConfig`（:84-90）、便捷 getter（:95-148，其中 `getCookieNames`/`getCorsOrigins`/`isCorsEnabled`/`getServerUrl` **全仓零调用**） | **删除**（改由 `config` 槽位的 `ConfigFactory` 承担；原 `createGlobalConfigMiddleware` 工厂已删除；但 service 侧访问路径是 B1） |
| `source/config/config.mock.ts` | 15 | 测试用 `createMockConfig()` | **改写**（跟随新 config 形状） |
| `source/config/global-config.mock.ts` | 77 | 独立的假 globalConfig（含 storage 假值） | **删除**（改为注入假 API） |
| `source/helpers/config-loader.ts` | 55 | 废弃包装类，申明「已废弃」，构造参数 `_systemConfigService` **完全未使用**（:13），实际是 `await import('@root/config/global-config')` + null 检查（:20-53） | **删除**（archive 直接读 globalConfig；见 B1） |
| `source/helpers/context/index.ts` | 35 | `{ log }` 版 `RequestContext` + `createContext`（no-op logger 兜底） | **可删**（改用 `request.ctx`；否则保留） |
| `source/test/mock-context.ts` | 21 | `createMockRequestContext` | **删除**（全仓零调用点，已是死文件） |

> 注：「改为」列中的 v2.1 API（`defineConfig` / `preset` / `createGlobalConfigMiddleware` / `createOpenApiMiddleware` / `createResponseMiddleware` 等）多数已被现行 `../design.md` 取代；其中 `createXxxMiddleware` 这组工厂**已全部删除**（现行是标准 Fastify 插件值 + `config` 槽位，`../design.md` §10-37）。本表仅作 v1 文件盘点与迁移历史记录。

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
| `source/test/app.ts` | 74 | 自建 lite Fastify（zod compiler + response handler + 可选伪造用户装饰 + 路由注入） | **保留并改写**（换 v2 response middleware；见 F13） |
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

---

## 2. 目标形态（v2.1 纸面，可直接照抄）

> 前提：`@taicode/common-server@4.0.0` 已发布且导出 `./app`。**注意现状 3.7.11 根本没有 `app/` 子路径**（`release/node_modules/@taicode/common-server/package.json` 的 `exports` 仅 `./*`，`output/` 下无 `app/`），所以 M0 不过、release 一行都编译不了。

### 2.1 `source/config/index.ts`（6 → 36 行）

```ts
import { defineConfig, preset } from '@taicode/common-server/app'

/**
 * release 的配置声明。
 *
 * 与设计稿 §4.1 的差异（均为实测修正，见 H §1.5）：
 *  - API_PORT 默认 8428（不是 8410）
 *  - globalConfig 必须含 `storage`（archive service 依赖）
 *  - env 必须含 TEST_DATABASE_URL（测试派生 + 隔离闸门）
 *  - 不声明 REDIS_URL / REDIS_KEY_PREFIX：release 全仓零 Redis 消费
 */
export const { config, loadPostgresConfig, loadTestPostgresConfig, globalConfig } = defineConfig({
  service: 'release',

  env: {
    ENV: preset.enum(['development', 'production', 'test'], 'production'),
    API_PORT: preset.port(8428),
    DATABASE_URL: preset.postgres(
      'postgresql://postgres:***@localhost:5432/taicode-labs?schema=release',
    ),
    TEST_DATABASE_URL: preset.optionalPostgres(),
  },

  globalConfig: {
    keys: {
      server: preset.passthrough(),
      cors: preset.passthrough(),
      account: preset.passthrough(),
      storage: preset.passthrough(),
    },
    refreshIntervalMs: 60_000,
    startupRetries: 3,
    redisInvalidation: false, // 无 Redis
  },
})

export type Config = typeof config
```

**注 1**：`DATABASE_URL` 的默认值应保留仓库现状（`config/config.ts:13-14` 的 dev 集群 DSN），上面写成 localhost 只是脱敏占位；**迁移时不要换值**，否则 `build:openapi` 在无 env 的 CI/Docker 里行为改变。
**注 2**：`preset.passthrough()` 会**丢掉 release 现在对 `storage`/`account`/`server` 的 zod 校验能力**（现状写入时校验、读取时不校验）。若要保留「校验后使用」，需 §11-1 的 `preset.systemConfig()` 或允许 `keys: { storage: StorageConfigSchema }`。见 §4 F11。
**注 3**：`TEST_DATABASE_URL` 的「空字符串 = 未设置」语义必须由 `preset.optionalPostgres()` 保留（现状 `config/config.ts:87` 用 truthy 判断，隔离自检的探针正是注入空串）。见 §4 F7。

### 2.2 `source/server.ts`（新增，62 行）

```ts
import { Prisma, PrismaClient } from '@prisma/generated/client'
import { PrismaPg } from '@prisma/adapter-pg'

import { createPrismaDatabaseModule, defineServer } from '@taicode/common-server/app'
import { config } from '@root/config'
import { SystemError, UserError } from '@root/errors'
import { createProductRouter, createProductService } from '@modules/product'
import {
  createArchiveRouter,
  createArchiveService,
  createContentRouter,
  createContentService,
  createReleaseRouter,
  createReleaseService,
} from '@modules/release'
import { createSystemRouter } from '@modules/system'
import { createSystemConfigRouter, createSystemConfigService } from '@modules/system/config'
import { createSystemSetupService } from '@modules/system/setup'
import { createUpdateRouter, createUpdateService } from '@modules/update'
import packageJson from '../package.json'

/** 一份定义：index.ts 拿去启动，build/openapi-gen.ts 拿去出 spec */
export const server = defineServer({
  title: 'Taicode Release Service',
  description: 'Basic Release services', // 保持现值（openapi.ts:21），不要顺手改文案
  version: packageJson.version, // ← 与现状 config.version(=SERVICE_VERSION) 不同，见 F9

  config,

  database: createPrismaDatabaseModule({
    PrismaClient,
    PrismaNamespace: Prisma,
    createClientArgs: ({ postgres }) => [{ adapter: new PrismaPg(postgres, { schema: postgres.schema }) }],
  }),

  errors: { UserError, SystemError },

  // middleware 全部省略：
  //   schema / response / cors / cookie / openapi / context / globalConfig 走默认；
  //   rateLimit 不写 = 不装（现状本来就没有）。
  // ⚠️ 但 CORS 默认值会从「全开」变「读 globalConfig.cors → 无值即同源」，见 F8。

  services: ({ db }) => {
    // ⚠️ B1：archive / system-config / setup 在运行期需要 globalConfig；
    //        v2.1 的 ServiceContext 没有这个字段。见 §4 B1 的三种处置。
    const systemConfigService = createSystemConfigService(db)
    const systemSetupService = createSystemSetupService(db)

    return {
      releaseService: createReleaseService(db),
      updateService: createUpdateService(db),
      archiveService: createArchiveService(db),
      productService: createProductService(db),
      contentService: createContentService(db),
      systemConfigService,
      systemSetupService,
    }
  },

  routers: ({ app, services }) => {
    const {
      productService,
      releaseService,
      archiveService,
      contentService,
      updateService,
      systemConfigService,
      systemSetupService,
    } = services

    app.register(createProductRouter({ productService }))
    app.register(createReleaseRouter({ releaseService, productService, archiveService, contentService }))
    app.register(createArchiveRouter({ archiveService }))
    app.register(createContentRouter({ contentService }))
    app.register(createUpdateRouter({ updateService, releaseService }))

    // 注意：systemConfigService 是必填项（modules/system/router.ts:14-20），
    // 设计稿 §4.1 的 `createSystemRouter({ services: Object.values(services) })` 编译不过。
    app.register(createSystemRouter({
      services: [releaseService, updateService, archiveService, productService, contentService],
      systemConfigService,
    }))
    app.register(createSystemConfigRouter({ systemConfigService, systemSetupService }))
  },
})
```

**关于 `trustProxy: true`**：v1 在 `common/packages/server/source/app/define-server.ts:75` 写死 `Fastify({ logger: ..., trustProxy: true })`，release 也写死（`app.ts:42`）。v2 的 `ServerConfig` 没有该字段，`configure(app)` 也**改不了构造函数选项**。若 v2 不保留这个写死值，release 的 `request.ip`（鉴权 body 的 `requestContext.ip`）与限流 key 全部失真。见 §4 F5。
>
> 注：`configure(app)` 逃生口已删除（`../design.md` §10-9）；本节所述限制仍成立，Fastify 构造选项无公共逃生口。

**关于注册顺序**：不需要额外的 `origin.ts` / 路由清单文件；`routers` 里 `app.register` 的书写顺序就是现状顺序（`app.ts:93-99`），且 `ready` 在 `routers` 之后（§6.1），Fastify 自己保证注册与 `inject` 顺序一致。

### 2.3 `source/index.ts`（47 → 7 行）

```ts
import { startServer } from '@taicode/common-server/app'
import { server } from './server'

startServer(server).catch((error) => {
  console.error(error)
  process.exit(1)
})
```

现状 `index.ts:27-39` 的 4 个信号/异常处理在 v1 的 `app/signal.ts:13-55` 已有等价实现（`SIGTERM/SIGINT/uncaughtException/unhandledRejection` → `app.close()` → `exit`），**唯一行为差异**：崩溃路径现状 `exit(0)`，v2 是 `exit(1)`（修正，不是回退）。

### 2.4 `build/openapi-gen.ts`（104 → 22 行；变体 A 的完整形态）

```ts
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { generateOpenApi } from '@taicode/common-server/app'
import { server } from '../source/server'

const spec = await generateOpenApi(server)

const outputDir = resolve(process.cwd(), '../console/build')
const outputPath = join(outputDir, 'openapi.json')

await mkdir(outputDir, { recursive: true })
await writeFile(outputPath, JSON.stringify(spec, null, 2), 'utf-8')

console.log(`   Output: ${outputPath}`)
console.log(`   Version: ${spec.info.version} | Endpoints: ${Object.keys(spec.paths ?? {}).length}`)
```

**变体 B**（保留自生成 SDK）必须在同一 PR 里补一个 `scripts/generate-account-client.ts`，把现状 `build/openapi-gen.ts:30-69` + `:90-102` 原样搬过去，并保留 `CI=true` 防交互（:35-36）。否则 `build` 不再刷新 SDK，客户端会**静默变旧**。见 §4 F12。

### 2.5 附录 A：`clients` hook（仅变体 B）

```ts
// source/server.ts 里追加
clients: ({ globalConfig }) => {
  const accountConfig = globalConfig.getConfig<AccountServiceConfig>('account')
  if (!accountConfig?.serviceUrl) return

  client.setConfig({ baseUrl: accountConfig.serviceUrl })
  client.interceptors.request.clear()
  client.interceptors.request.use((request) => {
    if (request.headers.has('Authorization')) return request
    const token = auth.signToken(
      { secretKey: accountConfig.accessKey, secretValue: accountConfig.secretKey },
      { createdTime: dayjs().toISOString(), data: {} },
    )
    request.headers.append('Authorization', `Bearer ${token}`)
    return request
  })
},
```

同时 auth 侧必须交出 `AuthClient`（把 `gatewayVerify` + 错误码映射包成 `verify`，作为 `services.auth` 产出、由框架预设交给内置 `auth` 插件，`../design.md` §10-23 / §10-24 / §10-38），**不能再吃默认值**。这等于把 `plugins/auth.ts` 的 270 行搬进 `server.ts`，与「server.ts ≤ 30 行」的验收目标冲突 → 变体 B 实际只能把 adapter 留在 `source/auth/verify.ts`。见 F12。

### 2.6 附录 B：测试基建的最小改法（不在任务要求的 4 个文件内，但不改则测试跑不起来）

```ts
// vitest.config.ts —— 现状 :4-11 的四个符号两个模块都没了
import { config, loadPostgresConfig, loadTestPostgresConfig } from './source/config'  // defineConfig 产物
import { loadEnvFiles } from '@taicode/common-server/app'             // 需要框架继续导出（F7）

loadEnvFiles(['.env.test.local'])

// 隔离闸门改为消费解析后的结构，而不是 URL 字符串：
const appConfig = await loadPostgresConfig()   // 或 config.databaseUrl
const testConfig = await loadTestPostgresConfig()
const sameTarget =
  appConfig.host === testConfig.host &&
  (appConfig.port ?? 5432) === (testConfig.port ?? 5432) &&
  appConfig.database === testConfig.database &&
  appConfig.schema === testConfig.schema
```

```ts
// scripts/check-test-database-isolation.ts:62 的断言必须同步改：
// - 现状 expectContains(configSource, 'getPostgresSchema', ...)
// - 改为检查 'schema' / 'loadTestPostgresConfig' 等新符号
// 否则 `pnpm test` 的第一条命令（package.json:7）结构性判失败。
```

`source/test/global-setup.ts:12-13` 需要的**是 URL 字符串**（喂给 `prisma db push` 的 `DATABASE_URL`），而 `loadTestPostgresConfig()` 返回的是 `ClientConfig` 字段（无原始密码编码）。这是纸面迁移里唯一「必须由 common 增加 API」才能等价重写的地方 → 见 F6 的建议：`defineConfig` 至少额外返回 `databaseUrl` / `testDatabaseUrl` 两个字符串。

---

## 3. 删除清单与净减行数

### 3.1 变体 B（保留 account SDK，改 `verify` 适配）— 推荐先走这条

| 删除 | 行 |
|---|---:|
| `source/app.ts` | 119 |
| `source/plugins/auth.ts` | 270 |
| `source/plugins/auth.test.ts` | 45 |
| `source/plugins/cors.ts` | 9 |
| `source/plugins/openapi.ts` | 50 |
| `source/plugins/response.ts` | 176 |
| `source/config/config.ts` | 130 |
| `source/config/load-env.ts` | 39 |
| `source/config/global-config.ts` | 148 |
| `source/config/config.mock.ts` | 15 |
| `source/config/global-config.mock.ts` | 77 |
| `source/helpers/config-loader.ts` | 55 |
| `source/helpers/context/index.ts` | 35 |
| `source/test/mock-context.ts` | 21 |
| `source/test/setup.ts` | 7 |
| `build/openapi-gen.ts`（改写为 22 行 + 迁移 SDK 生成） | 104 |
| **删除合计** | **1,300** |

新增/改写：`server.ts` 62 + `config/index.ts` 36（原 6）+ `index.ts` 7（原 47）+ `openapi-gen.ts` 22 + `test/app.ts` 60（原 74）+ `errors.ts` +12（吸收 augmentation）= **199 行**。

**净减 ≈ 1,101 行**（改造面骨架共 1,503 行，净减约 73%；`modules/` 9,178 行不动）。

### 3.2 变体 A（改用框架内置 auth 客户端）— 额外收益与代价

在 3.1 基础上再删：

| 删除 | 行 |
|---|---:|
| `source/clients/**`（含 `index.ts` 38、`sdk.gen.ts` 3,555、`types.gen.ts` 13,746、`client/*` 843、`core/*` 1,069） | 19,271 |

**净减 ≈ 20,372 行**。同时可移除依赖：`@taicode/auth-sdk`、`@hey-api/openapi-ts`；`build` 不再需要网络（现状 `build:openapi` 会去 `https://account.taicode.app` 拉 spec，CI 无网时**静默跳过**，见 `build/openapi-gen.ts:54-68`）。

**但代价**：release 的 `FastifyRequest.user` 类型来自 `clients/account` 的生成类型（`plugins/auth.ts:7,40-41`；`test/app.ts:3,7`），删掉后必须由 common 导出 `GatewayUser` / `GatewayToken`；`onReady` 权限注册必须完全由框架接管（release 现在**吞错不失败**，`:261-266`，框架默认行为未在 §5.9 定义）。

> 结论：**变体选择应由 E 线（auth）的裁定先落定**，否则本文件的删除清单只能是两套。

---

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

建议（三选一，按推荐度）：
1. **把 `globalConfig` 加进 `ServiceContext`**（一行类型改动；§6.2 表里 `services` 的 ctx 字段补上即可）。release 侧签名变成 `createServices(db, globalConfig)`，archive 的 `ConfigLoader` 可以整类删除（`helpers/config-loader.ts:20` 换成 `globalConfig.getConfig('storage')` + 现有的 null 抛错文案）。
2. 框架从 `@taicode/common-server/app` 导出进程级 `getGlobalConfig()`（等价现状 `@root/config/global-config`，迁移成本最低，但把单例暴露成公共 API）。
3. 不改类型，允许 service 直接 `import { getGlobalConfig } from '@taicode/common-server/app'` —— 等价 2，只是不写进 ctx。

**同时**：`GlobalConfigApi` 必须包含 `refreshGlobalConfig()`（§5.8 已列），且 **`services` 层能拿到它**（同上缺口）。否则 `setConfig`/`deleteConfig`/`setupSystem` 写库后进程缓存 60s 才更新，是**功能回归**。

> 注：本项建议最终未采纳——现行设计无 `globalConfig` / `ctx.config` 快照，配置一律 `ctx.readConfig(key)`（每次现读）；配置变更由 Redis 失效通道主动触发，无 60s 轮询（`../design.md` §6 / §10-10 / §10-13）。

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

建议：
- `skip` 签名改为 `(request, ctx: MiddlewareContext) => boolean`（与 `verify` 一致）；或者加一个显式选项 `verifyPublicRoutes?: boolean`（release 传 `true`）。
- §5.9 的默认规则补一条：**`NoLoginRequired` 只表示「不强制权限」，不等于「不验证明文 token」**；默认仍尝试 verify，失败时若 `NoLoginRequired` 则降级为匿名而**不抛错**。这一条能同时满足 release 的归因需求和 setup 引导（account 未配置 → verify 不可用 → 匿名放行）。
- 明确 `request.id = accountRequestId` 是否保留（release 依赖它做日志/审计串联，`:231-235`）。

---

**B3｜§4.1 的 release 示例照抄即错（编译/运行）**

已在 §1.5 列表：端口 8410→8428、漏 `storage`、漏 `TEST_DATABASE_URL`、`createSystemRouter` 漏 `systemConfigService`（`:14-20` 必填）。另：
- 示例写 `description: 'Release management services'`，现状 openapi 是 `'Basic Release services'`（`plugins/openapi.ts:21`）。若不是有意改文案，M1 的 openapi diff 会多一条无意义差异。
- 示例 `services: ({ db, cache }) => createServices(db, cache)`：release 的 `createServices` 不存在，且**不消费 cache**；照抄会引入一个未用参数和一层多余抽象。
- 示例 `version: pkg.version`：现状 openapi 的 version 来自 `SERVICE_VERSION`（默认 `3.0.0-beta.10`，`config.ts:49`），而 package.json 是 `3.0.0-beta.17`。**迁移后 openapi `info.version` 会从 beta.10 跳到 beta.17**（这是修正，但必须写进 M1 的预期 diff 白名单，并删掉 `.env.dev:16` 的 `SERVICE_VERSION`）。

建议：把 §4.1 的 release 段整体替换为本文 §2.1–§2.4 的内容（含 `systemConfigService` 与 `storage` key）。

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

建议：§5.9 明确「框架交付物」包含 ① `fastify` module augmentation；② 导出 `GatewayUser` / `GatewayToken` / `AccessControl` 类型；③ `accessControls` 三值常量。release 的 `test/app.ts` 改为引用框架类型。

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

建议（按序）：
1. `defineConfig` 额外返回 `databaseUrl` / `testDatabaseUrl`（字符串），让 `global-setup`（要喂 `prisma db push`）与隔离闸门能等价重写；否则 F6 的「URL 不可达」是硬阻塞。
2. `loadEnvFiles(extraLayers)` 从框架导出（`vitest.config.ts:8` 需要 `.env.test.local` 这一层，`defineConfig` 自动加载做不到）。
3. mock 落点改成两件：`config.mock.ts`（新形状：`{ config, loadPostgresConfig, loadTestPostgresConfig, globalConfig }`）+ **把 globalConfig 作为 service 入参注入**（B1），测试直接传假对象，不再 `vi.mock` 一个不存在的模块。
4. 隔离自检脚本与 vitest 配置**同 PR 改**，并保留 `endsWith('_test')` 字面量（脚本 `:71` 的结构断言靠它）。
5. 测试计数口径：现在 **202** 个用例；`plugins/auth.test.ts` 的 3 个（`extractPermissionOperations`）随插件删除 → release 侧剩 **199**。M1 验收「测试用例数不减少」需改为「**业务用例不减少（199/199）** + auth 语义的 3 条断言迁到 common 并计入 common 套件」，否则这条验收天然不可能满足。

---

**B6｜account SDK 去留未定，删除清单有两套**

见 §3.2 / §2.5。设计 §11-2 只有「倾向」。这不是 release 能决定的：它决定 19,271 行是否删除、`build` 是否需要网络、`request.user` 类型从哪来、`onReady` 权限注册由谁负责。**建议在 M1 开始前由 E 线裁定**，本文两套清单都保留。

---

### P1（能绕，但要么改设计、要么付行为代价）

> 编号说明：P0 的 B1–B4 即本轮评审的 F1–F4（globalConfig 访问 / auth skip / 文档示例 / 类型增强），已合并到上节，此处从 F5 继续，避免重复叙述。

---

**F5｜`trustProxy: true` 没有入口**

证据：`app.ts:42`（release）、`common/.../app/define-server.ts:75`（v1 写死）。v2 `ServerConfig` 无该字段；`configure(app)` 在 `createFastify` 之后，**Fastify 构造选项不可后改**。
影响：反代后 `request.ip` 变成代理 IP → 鉴权 body 的 `requestContext.ip`（`plugins/auth.ts:121-127`）和限流 key 失真。
建议：设计里把 `trustProxy: true` 写成**固定行为**（与 v1 一致），或加 `fastifyOptions?: FastifyServerOptions`（比 `configure` 更诚实的 escape hatch）。

> 注：`configure` 已删除，且 core 无参数面（`../design.md` §10-5 / §10-9）；`fastifyOptions` 未采纳。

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
- v2 默认：读 `globalConfig.cors` → `{enabled:false}` → `origin:false`（同源）+ warn（§5.3）。

影响：`packages/console`（独立前端域）与所有第三方 release 客户端跨域请求全部被浏览器拦。这不是「行为微调」，是**对外可用性中断**。

建议：
1. M1 前必须在每个环境执行 `select key,value from "SystemConfig" where key='cors'`，无值则先写入 `{enabled:true, origins:[console 域]}`；把这条写进 §10 风险表（现在只写了「核对 globalConfig.cors.origins 是否已配置」，没写「release 从来没有写入方」这个事实）。
2. 或 release 首版保留 `corsPlugin` 的默认全开行为（现行 `corsPlugin` 不接受 options，收紧要另立决策），再单独一次变更收紧（推荐：把行为变更与框架迁移解耦，避免排障时两个变量同时动）。

---

**F9｜版本来源统一带来 openapi diff（要白名单）**

`config.version`（`SERVICE_VERSION`，默认 beta.10）→ `packageJson.version`（beta.17）。预期 diff：`info.version`、`servers[0].url`（`SERVER_URL`/localhost:3000 → `/`）、400/500 响应 schema 的 status 枚举（见 F10）。M1 验收要求「openapi 产物 diff 只有预期差异」，这三类必须提前登记，否则会被判失败。

---

**F10｜错误状态表已经漂移，v2 统一后会「暴露旧账」**

证据：
- `helpers/response/index.ts:56-71` 的 `userErrorStatus`（14 项）≠ `errors.ts:10-53` 的 `UserError.types`（17 项）：schema 里**少了** 9 项 `AUTH_TOKEN_EXPIRED`、`SYSTEM_ALREADY_INITIALIZED`、`PRODUCT_ALREADY_EXISTS`、`RELEASE_VERSION_INVALID`、`UPLOAD_NOT_FOUND`、`UPLOAD_ALREADY_EXISTS`、`FILE_TOO_LARGE`、`INVALID_FILE_TYPE`、`TOO_MANY_REQUESTS`；又**多了** 6 项 `SECURITY_CODE_REQUIRED`、`PRODUCT_ALREADY_DELETED`、`INVALID_VERSION_FORMAT`、`CONTENT_NOT_FOUND`、`INVALID_STORAGE_ID`、`INVALID_RELEASE_STATE`（`errors.ts` 里根本没有这 6 个 type）。
- `systemErrorStatus` 只有 2 项（`:73-76`），实际 `SystemError.types` 有 9 项（`errors.ts:55-79`）。

影响：任何抛出 `TOO_MANY_REQUESTS` 或 `DATABASE_ERROR` 之外错误类型的接口，其错误响应在**序列化**阶段会被 400/500 的 `status` 枚举拒绝 → 变成 `RESPONSE_SERIALIZATION_ERROR` 500（现状已有潜在 bug，只是没人触发）。v2 改成 `z.enum(UserError.types)` 后：① openapi 枚举变化；② 部分此前被掩盖的错误开始正常返回 400/500（**这是修复**，但会让若干现有测试的预期文案/状态码需要复核）。
建议：M1 单独一条 commit「响应 schema 枚举与 errors.ts 对齐」，并在迁移前后跑一遍全量 router 测试做对照。

补充（低成本落法）：`common-server 3.7.11` **已经导出**三参版 `responseSchema(t, u: ZodEnum, e: ZodEnum)`（`common-server/output/schema/index.d.ts:150`），release 却自己写了一份单参版（`helpers/schema/index.ts:68-90`），共 **26 个调用点**分布在 8 个 `*.schema.ts`（另有 2 处在 `helpers/schema` 内部包装里）。若照 §5.1「各仓不再手写」直接换三参版 = 26 处机械改动；更稳的做法是**保留 `helpers/schema` 的单参包装，内部改为** `responseSchema(t, z.enum(UserError.types), z.enum(SystemError.types))`——1 个文件、零调用点 churn，同时兑现「枚举只有一个真相」。建议把这个「包装仍可留在仓内」写进 §5.1，否则 §5.1 与 §4.1 的删除清单会互相矛盾。

---

**F11｜`preset.passthrough()` 丢掉配置值校验**

现状：写入时校验（`system/config/service.ts:83-102` → `s.parseSystemConfig`），读取时只判 null（`config-loader.ts:24-27`）。v2 §5.8 承诺「值 schema 校验后使用，非法配置启动期 warn 到具体 key」——但 §4.1 示例全用 `passthrough()`，等于放弃。
建议：在 `config` 槽位的 `ConfigFactory` 里直接返回经 zod 解析的值（该工厂本来就能 import 业务 schema），release 传 `StorageConfigSchema` / `AccountServiceConfigSchema` / `ServerConfigSchema` / `CorsConfigSchema`。代价是 `config` 工厂所在文件会 import `modules/system/config/schema.ts`（该文件又 import `@taicode/common-server` 的 `routerSchema`）→ **配置层依赖业务路由 schema**，分层难看。替代：把 4 个纯值 schema 从 `modules/system/config/schema.ts` 抽到 `source/config/schema.ts`（业务无感，纯粹搬家）。这条不阻塞，但会影响「启动期校验」这个卖点是否兑现。

---

**F12｜账户 SDK 两条路的具体代价（供裁定）**

变体 A（框架内置）：
- 删 19,271 行 + 2 个依赖；`build` 不再联网（现状 `build/openapi-gen.ts:39` 拉远端 spec，失败**静默**，`:64-68`）。
- 必须由框架提供：`GatewayUser`/`GatewayToken` 类型、`registerPermissions` 的 onReady 行为、**失败策略**（release 现状是 log 后继续，`:261-266`；若框架改成 throw，启动会因 account 未就绪而失败 → 又回到 B2 的引导问题）。
- `accessControls` 的 `/reference` 补丁（`:71-87`）与 `operationId` 补丁（`:89-107`）必须在框架内置，否则 `/reference` 会被要求登录或被判「operationId undefined」抛错。

变体 B（保留）：
- `server.ts` 写不下（要带 270 行 verify 适配），需新增 `source/auth/verify.ts` 或 `source/clients/verify.ts`；`server.ts ≤ 30 行` 的验收目标需改为 `≤ 45 行`。
- 仍要 `clients` hook（§2.5），仍要另置 SDK 生成脚本。
- 好处：`request.id` 覆写、错误码映射、权限注册的**行为零变更**，可先止血上线。

---

**F13｜`createTestApp` 与 v2 的「测试入口」

release **没有** `createApp({mode:'test'})`；取而代之是自建 lite app（`test/app.ts:21-73`），只装 zod compiler + response handler + 假用户，**不碰 DB、不碰 auth、不 listen**，7 个调用点共用。改成 `startServer(server,{listen:false})` 会：连 `DATABASE_URL`（不是 `TEST_DATABASE_URL`）、装全量 auth（需要 account 可达）、注册全部 router（慢 3-5 倍）、`request.user` 变成真实的 undefined 而非测试假用户。→ **这 7 个调用点不应迁**。
建议：`test/app.ts` 不做替换（响应层归 core，自建 lite app 若保留则继续用自己的 handler），并在设计里承认「**仓库自有测试 harness 是正当的 L3 用法**」，不要把它写进 migration checklist 强制迁移。

> 注：`createResponseMiddleware` 已收回 core、不再对外提供（`../design.md` §5.1 / §5.2），该工厂本身也已删除（§10-37）；该项替换建议不再适用。

---

### P2（顺带修，值得在 M1 同 PR 处理）

1. **`dispose` 没被 await**（现状 bug，v2 自动修）：`app.ts:107-111` 的 `map` 回调**不返回** `service.dispose()` 的 promise，`Promise.allSettled` 等的是 `[undefined,...]` → 实际没等任何清理。v2 §6.5 的正确性正好覆盖这里。
2. **`S3Client` 没有 dispose 路径**：`archive/service.ts:32-47` 持有 `s3Client`，现状 onClose 不关；v2 的自动扫描只认 `dispose()`，而 AWS SDK v3 是 `destroy()`。→ 给 archive service 加 `dispose() { this.s3Client?.destroy() }` 才能被 §6.5 接住。**设计稿没有这条，建议补进 §6.5 的「迁移注意」。**
3. **`env` 里的死变量**：`SERVICE_VERSION`（`config.ts:49`、`.env.dev:16`、`.env.example:19`）迁移后无人读；`SERVER_URL`（`plugins/openapi.ts:13`）不进 `Config` 类型也不进 `loadConfig()`，是 shadow 变量（F 线已记）。两个都该删。
4. **`getCookieNames()` 死代码**：`global-config.ts:125-127` 与 `auth.ts:63` 的硬编码 `request.cookies.token` 并存。v2 默认 auth 改读 `globalConfig.server.cookieNames` 后，若某环境 `server.cookieNames=['session']`，行为会**变**（现状仍读 `token`）。属于修正，但要写进变更说明。
5. **404 信封**（D-R1）：`plugins/response.ts:12-16` `reply.send(error)` 发的是 `Error` 实例 → JSON 序列化为 `{}`。v2 修；release 现有测试**没有 404 断言**（`rg 404 source --glob '*.test.ts'` 零命中），所以不会有测试失败，但这是行为变更，需人工确认前端容错。
6. **`system/router.ts:110`** 硬编码 `cookieNames: ['token']`（注释「固定配置」），与 `getCookieNames()` 并存 → 迁移时顺手改成读 globalConfig，或保留并记录。
7. **cookie 重复注册**：release 的 `@fastify/cookie` 现由 auth 内部注册（`auth.ts:159`，`hook:'onRequest'`）；v2 cookie 中间件恒装。注意 auth 骨架**不要重复注册** `@fastify/cookie`，否则 Fastify 抛 `FST_ERR_DEC_ALREADY_PRESENT`。设计 §5.4 与 §5.9 交界处应写明「auth 不再自己注册 cookie」。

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

---

## 6. 对 `design.md` 的具体修订建议（可直接替换）

1. **§4.1 release 段整体替换**为本文 §2.1–§2.4（8428 / `storage` key / `TEST_DATABASE_URL` / `systemConfigService` 必填 / 不改 description）。
2. **§6.3 `ServiceContext` 增加 `globalConfig`**（或明确「框架导出进程级 `getGlobalConfig()`」）。同时 §6.2 表格 `services` 行的 ctx 字段补 `globalConfig`。
3. **§5.9 `skip` 签名加 ctx**，并补「`NoLoginRequired` ≠ 不 verify」的默认语义；补 `request.id` 覆写是否保留。
4. **§5.9 交付物**补：fastify module augmentation（`user`/`token`/`accessControls`）+ `GatewayUser`/`GatewayToken`/`AccessControl` 类型导出。
5. **§3.1/§3.2 的 `defineConfig` 返回值**补 `databaseUrl` / `testDatabaseUrl`（或明确等价访问器），并保留 `loadEnvFiles(extraLayers)` 导出——否则 vitest/prisma/global-setup 无法等价重写。
6. **§10 迁移范围**补 release 的 5 类工具入口 + `scripts/check-test-database-isolation.ts` 的结构断言；把「`createApp({mode:'test'})` 调用点」改为「各仓自建 test harness（release 7 处、notice/expense 另有）不强制迁移」。
7. **§10 验收**「测试用例数不减少」改为「业务用例不减少；随插件删除的用例须在 common 有等价覆盖」。
8. **§10 风险表**补「release 从未写入 `SystemConfig.cors`」→ 迁移前必须预置 CORS 行。
9. **§6.5** 补「`destroy()` 不认、需业务自己包 `dispose()`」的例子（archive S3Client）。
10. **§1.1/§5.9 的数字修正**：release response 176（非 202）、auth 270（非 346）、global-config 148（非 294-415）、无 `plugins/schema.ts`。

---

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
