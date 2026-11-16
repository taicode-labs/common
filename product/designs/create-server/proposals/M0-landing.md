# M0 落地提案：把「定义 / 启动 / 出文档」落到 common 与 5 个消费仓

> ⚠️ **本文是历史提案，不是现行规格**。落地顺序与「每仓改哪些文件」仍有参考价值，但凡涉及**契约形态**的内容一律以 `../design.md` 为准（本文写作时尚未定案的部分包括：`middlewares` 改为**有序数组**、`clients` 成为第 7 个槽位、`verify` → `AuthClient` 契约、`registerPermissions` → 无条件的 `onReady` 文档提取、`defaultMiddlewares` 已删除、关闭序固定**八步**且新增存储 `setup` / `dispose`；此外文中出现的 `createAuthMiddleware` / `createCorsMiddleware` / `createRateLimitMiddleware` / `createResponseMiddleware` / `createOpenApiMiddleware` 这组 `createXxxMiddleware` 工厂**已全部删除**——现行内置插件（`cors` / `auth` / `requestLimit`）由框架预设默认安装，业务不注册；`refreshConfig(app)` 也已删除）。冲突时**不要按本文实现**。
>
> 评审对象：`../design.md`（已合并，§3 / §4 / §6 / §7 / §9）与 `P1-boot-shutdown.md`。
> 本文只回答一件事：**common 侧还差什么、5 个仓按什么顺序改、每个仓改哪些文件、怎么验、怎么退。**
> 本文不含新决策；与 design 不一致处一律在 §8 列为待确认项，不自行定案。
> 事实基线：`release` / `account` / `expense` / `notice` / `open-trade` 工作区实测（只读），common 分支 `design/create-server`。

---

## 1. 目标与范围

**目标**：让 5 个服务仓从「各自组装一个 Fastify 服务器」变成「各自声明一个服务」。

| 层 | 交付 | 状态 |
|---|---|---|
| common | `@taicode/common-server/app` 三入口（`defineServer` / `startServer` / `generateOpenApi`）+ 统一 `ctx` + core 装配 + 标准中间件 + 生命周期校验 + 数据层默认实现 | ✅ 已实现（211 → 212 用例，新增端到端冒烟） |
| common | 端到端冒烟：真实装配路径、假 `DatabaseModule`、无 Postgres / 无 Redis | ✅ 本次新增 `packages/server/source/app/smoke.test.ts` |
| common | 权限操作自注册内置：`createAuthMiddleware` 的 `registerPermissions`（默认 `true`，`onReady` 阶段自注册）+ 内置 `extractPermissionOperations` | ✅ 本次新增（`source/app/permission-operations.ts`；测试 12 例：提取 5 + 自注册集成 7，server 包共 231 例） |
| 消费仓 | 删手写装配，改 `defineServer` + `startServer` + `generateOpenApi` | ⏳ 本提案 |

**M0 完成定义**：common 发布一个可用的 patch/minor 版本；5 个仓按 §2 顺序各自独立 PR 迁完，每仓 lint / test / build 全绿，且 `generateOpenApi` 产物可解释（§5）。

**范围外**：`observai`（design §9 提到，但不在本次 5 仓清单内，见 §8-1）；`console` / `web` 侧 SDK 一律不动（design §9）。

---

## 2. 落地顺序与理由

```text
common（已就绪，发布版本）
  └─ ① release        ← 风险探针
       └─ ② account    ← 签发方：其它服务用 createAuthMiddleware() 默认实现走 account HTTP 校验，account 自身用 createAuthMiddleware({ verify }) 自定义
            └─ ③ expense   ← 后台生产者最多（queue / crontab）
                 └─ ④ notice   ← 中等体量，emailProcessor
                      └─ ⑤ open-trade ← 最大、且有 websocket / prefix / 自定义 logger 特例
```

**为什么 `release` 先行**：

1. **体量最小**：`source/app.ts` 仅 **119 行**（account 293 / expense 445 / notice 217 / open-trade 197），插件面也最小（只有 `auth` / `cors` / `openapi` / `response` 四个，无 `cookie` / `schema` / `rate-limit`）。
2. **无特例**：没有 websocket、没有 queue consumer / crontab、没有 LDAP、没有自建 logger —— 这些正是「框架预置能力覆盖不到、必须走逃生口」的东西。
3. **它恰好是最需要修 bug 的一个**：design §1 点名的「404 破坏信封」「错误响应 schema 过期」都出自 release；先迁它等于先验证 core `response` / `openapi` 的行为是否真的补齐，风险暴露最快、回滚代价最低。
4. **P1 已经给出回退范式**（`app.legacy.ts` 单文件回退），release 体量足以在一天内完成「迁 → 观察 → 回退演练」。

后续顺序理由：`account` 是签发方（`auth` 的 provider 形态只有它能验证）→ `expense` 生产者最多（验证 `disposer` / 关闭序）→ `notice` 平稳 → `open-trade` 最后（特例集中，且体量最大，前面四家已把通用坑位踩完）。

> ⚠️ 与 design §9 的落点顺序（M1 = release + notice、M2 = expense + observai、M3 = account）不同，见 §8-2。

---

## 3. 每仓改造清单

### 3.1 通用清单（5 仓都要做）

> 路径按各仓实际根目录写：`release` / `account` / `expense` / `notice` 为 `packages/server/`，`open-trade` 为 `server/`。

| # | 动作 | 具体 |
|---|---|---|
| 1 | **删手写装配** | 删除 `source/app.ts` 里的 `createApp()` 全流程（`Fastify()` 构造、`loadPostgresConfig` → `PrismaPg` → `PrismaClient`、`setValidatorCompiler` / `setSerializerCompiler`、插件逐个 `register`、`createServices` 收集、`registerRouters` 调用、`onClose` 清理、`listen`）。迁移期可先另存 `source/app.legacy.ts`（仅回退样本，不被任何文件 import），一个发布周期后删除 |
| 2 | **新增 `source/server.ts`** | 只写 `defineServer({...})`：`app` 身份块（`service` / `title` / `version`，**必填**，`version` 从自身 `package.json` 读入；缺失将编译失败）/ `stores` / `config` / `services` / `middlewares` / `routers`（**六槽位全部必填**，无业务路由写 `() => {}`）。目标 ≤ 30–40 行（design §9） |
| 3 | **改写 `source/index.ts`** | 收缩为 `startServer(server).catch(...)`；删除自建 `app.listen` 与 `process.on('SIGTERM' / 'SIGINT' / 'uncaughtException' / 'unhandledRejection')`（框架在 `listen: true` 时统一装） |
| 4 | **删 `config/load-env.ts`** | `startServer` 固定加载 `.env.dev < .env < .env.local`（`ENV=test` 追加 `.env.test.local`）；仓内不再有第二份 env 加载实现 |
| 5 | **`config/global-config.ts` 收敛** | `initGlobalConfig` / `disposeGlobalConfig` / 配置重载（**由 Redis 失效通道主动触发，无周期轮询**）/ 失效订阅全部交给框架；文件只保留**服务专属值 schema**（不删文件，design §3.1 ③ / §10-13） |
| 6 | **删 `config/index.ts` 的 `export const config = loadConfig()`** | 配置改为 `defineServer({ config })` 的返回值，并以 `ctx.config` 快照交给 `services` / `middlewares`；模块级单例读取点全部改为 `ctx` 访问 / 入参传递（design §6 / §10-10） |
| 7 | **删 `source/plugins/*`** | `cors` / `cookie` / `openapi` / `response` / `schema` / `rate-limit` 收归 core 或标准中间件（design §5.1 / §5.2）；`auth` 改为 `createAuthMiddleware()`（account 改为 `createAuthMiddleware({ verify })` 整体替换校验实现）；错误只给稳定**码**，文案归前端 / i18n（design §10-6，框架不再承载 `messages`）。**同时删除自写的 `extractPermissionOperations` 与对 account SDK `registerPermissionOperation` 的调用**（权限操作自注册改由 `createAuthMiddleware` 内置，design §5.2 / §10-11；`release` / `notice` / `observai` 各有一份） |
| 8 | **`source/errors.ts` 改造** | 业务错误统一用 `@taicode/common-base` 的 `UserError` / `SystemError`（框架不重复实现错误类，只做状态码映射）；删除本地错误类工厂（design §5.1 / D7） |
| 9 | **`prisma.config.ts`** | 改用 `import { loadEnvFiles } from '@taicode/common-server/app'` + `loadEnvFiles()`（替换各仓本地 `load-env` / `dotenv/config`） |
| 10 | **`vitest.config.ts`** | 同上（`loadEnvFiles(['.env.test.local'])`）；构建工具进程必须显式加载（design §3.1 ①「工具进程」） |
| 11 | **`source/test/global-setup.ts`** | 同上；`test/prisma.ts` / `test/setup.ts` 保持职责不变，只换 env 来源 |
| 12 | **测试 `config.mock.ts` 改注入** | 不再 mock 模块级 `config` 单例，改为「测试里构造一个 `defineServer({ config: () => mockConfig })`」或直接注入返回 mock 的 `config`；`createApp({ mode: 'test' })` 全部改为 `startServer(server, { listen: false })` |
| 13 | **`build/openapi-gen.ts`** | 改为 `generateOpenApi(server)` + 写文件；删除 `createApp({ mode: 'openapi-build' })` |
| 14 | **`@fastify/websocket` / 自建 logger 等非预置能力** | 只能走 `routers(ctx)` 里 `ctx.app.register(...)`（design §3.3 L3；`configure` 已删除）；core 不提供插件面 |
| 15 | **依赖版本** | `@taicode/common-server` 升到 common 新版本；删除因收编而不再直接使用的依赖（`@fastify/cors` / `@fastify/cookie` / `@fastify/swagger` / `@scalar/fastify-api-reference` / `fastify-type-provider-zod`，以各仓实际引用为准） |

### 3.2 逐仓差异（实测）

| 仓 | `source/app.ts` | `plugins/` | `clients/` | 特例 | 现依赖 |
|---|---|---|---|---|---|
| `release` | 119 行 | auth / cors / openapi / response | account | 公开路由也要 verify 取 `user`（用 `createAuthMiddleware({ skip })` 显式表达）；`mode: 'openapi-build' \| 'test'` | `^3.7.11` |
| `account` | 293 行（另有 `app.legacy.ts`） | auth / cookie / cors / openapi / rate-limit / response / schema | notice | 签发方：auth 用 `createAuthMiddleware({ verify })` 自定义校验（其它服务走 `createAuthMiddleware()` 默认实现）；cookie 名 / domain 来自配置；`rateLimit` 显式加入数组；LDAP 启停；`cache.connect()` | `^3.8.0` |
| `expense` | 445 行 | auth / cors / openapi / response | account / notice | 后台生产者最多：`queue/` consumer + `crontab/`（9 个任务）；`app.test.ts` 用 `createApp({ mode: 'test' })` | `^3.7.11` |
| `notice` | 217 行 | auth / cors / openapi / response | account | `emailProcessor` 的 start / stop 时机 | `^3.7.11` |
| `open-trade` | 197 行 | auth / cors / logger / openapi / response | account / notice | `@fastify/websocket` 全局注册 + `/ws/stream` websocket 路由；路由大量 `{ prefix: '/api/...' }`；自定义 pino 序列化器 / request child logger | `^3.1.0` |

#### release（风险探针）

- `source/server.ts`：`app: { service: 'release', ... }`；`config` 返回原 `globalConfig` 的业务值（`server` / `cors` / `account` / release 专属值）；`routers` 保留现有 `createReleaseRouter` / `createArchiveRouter` / `createContentRouter` / `createUpdateRouter` / `createProductRouter` 的注册顺序（系统路由已由框架自动注册，删除 `createSystemRouter`）。
- `source/index.ts`：`startServer(server)`（框架装信号）。
- `createAuth({ mode })` → `createAuthMiddleware(ctx, { skip })`：把「公开路由 + `NoLoginRequired`」显式写进 `skip`，不依赖默认值（design §9 release 特例）。
- 删除 `plugins/{auth,cors,openapi,response}.ts`、`config/{config,load-env,index,global-config}.ts` 里的机制部分；`clients/account` 删除（改用框架内置 account HTTP 客户端）。
- **删自写权限提取 / 注册**：`plugins/auth.ts` 里的 `extractPermissionOperations` 与 `registerPermissionOperation` 调用一并删除（改由 `createAuthMiddleware` 内置自注册，`service` / `version` 取自 `app` 身份块，必填不可省——各服务**必须**在 `defineServer` 的 `app.version` 提供 `version`（从自身 `package.json` 读入），缺失将编译失败；design §5.2 / §10-11）。
- `mode: 'test'` → `startServer(server, { listen: false })`；`mode: 'openapi-build'` → `generateOpenApi(server)`。

#### account（签发方）

- `source/server.ts`：`middlewares` 显式写成 `(ctx) => ({ ...defaultMiddlewares(ctx), auth: createAuthMiddleware(ctx, { verify: authorize }), rateLimit: createRateLimitMiddleware(ctx, { defaultLimit }) })`（键序 `cors → context → auth → rateLimit`；design §3.2 示例）。
- 原鉴权逻辑整体搬进 `verify`（签名 `(input: AuthVerifyInput & { service: string }, ctx: MiddlewareContext) => Promise<AuthVerifyResult>`，design §5.2.1）。
- `cache.connect()` 删除（规则 A：惰性包装不建连）；`RedisRateLimitStore` 与 `createCookie` 删除（core / 标准单元已覆盖）；cookie 名 / domain 由 `config` 返回的配置提供。
- LDAP 启停：`init` 放 `services` 单元的 `init()`、`stop()` 放该单元的 `dispose()`（关闭步 4 `disposeServices`；design §7.3）；design §1 点名的「`onClose` 漏 `ldapServerService.stop()`」由此修掉。
- `app.legacy.ts` 继续保留到 account 迁完并观察一个周期。

#### expense（生产者最多）

- `crontab/*` 与 `queue/` consumer 统一改成返回带可选 `init()` / `dispose()` 的单元对象：`init()` 启动、`dispose()` 停止；或经 `ctx.disposer.add(...)` 登记释放。
- 关闭序按框架固定 6 步：`flushServices`（consumer / cron 经 `ctx.disposer` 登记）**早于** `flushStores`（修 design §1 的「`redis.disconnect()` 排在 consumer 之前」）。
- `app.test.ts` 的两处 `createApp({ mode: 'test' })` 改为 `startServer(server, { listen: false })`；并确认 worker 不在测试里启动。
- `queue` / `crontab` 的 Redis 客户端改由 `ctx.stores.redis` 提供（未配置 `REDIS_URL` 时须有明确降级或直接失败，按本仓现状决定，不夹带行为变更）。

#### notice

- `emailProcessor` 的启动放该单元 `init()`，`stop()` 放 `dispose()`；保持「stop 在 `db.$disconnect()` 之前」。
- `plugins/{auth,cors,openapi,response}.ts` 删除；`clients/account` 删除。
- **删自写权限提取 / 注册**：`plugins/auth.ts` 的 `extractPermissionOperations` 与 `registerPermissionOperation` 调用删除（改由框架内置自注册，`service: 'notice'`；design §5.2 / §10-11）。

#### open-trade（特例集中，最后做）

- `@fastify/websocket`：**非预置插件**，在 `routers(ctx)` 里 `ctx.app.register(websocket)`（必须在 `/ws/stream` 路由注册之前，且与路由在**同一个 `routers` 函数内**）；框架不提供插件面，`configure` 已删除（design §3.3 / §10-9）。
- 路由 `prefix`：`ctx.app.register(router, { prefix: '/api/webhooks' })` 原样保留；`defineServer` 不管 prefix，`generateOpenApi` 产出的路径必须与迁移前一致（§5 逐条比对）。
- 自定义 logger（`plugins/logger.ts`：Error / P&L 序列化器、request child logger 注入）：core `logging` **固定不可改**（design §5.1），迁移后这些自定义序列化器**不再生效**。处置见 §4-3（建议保留为业务侧独立 logger 模块，或接受字段变化并在 PR 描述列出）。
- `config/load-env.ts` 原本就不存在（`config/config.ts` 直接用 `dotenv`，`prisma.config.ts` 用 `dotenv/config`，`vitest.config.ts` 用 `config()`）：三处统一改用 `loadEnvFiles()`。
- 无 `source/test/global-setup.ts`（只有 `setup.ts` / `mock-context.ts` / `prisma.ts`）：env 加载点迁到 `vitest.config.ts` 与 `setup.ts`，不新增多余文件。
- `clients/{account,notice}`：两套生成 SDK 都删（框架内置 auth 客户端；notice 侧如仍需调用，改手写薄客户端并经 `clients(ctx)` 注入）。

---

## 4. 已知风险点与处置

| # | 风险 | 影响 | 处置 |
|---|---|---|---|
| 1 | **`@fastify/websocket`（open-trade）** | 非预置插件；`/ws/stream` 依赖 `{ websocket: true }` 路由选项，注册顺序错会在 `ready()` 阶段报错 | 在 `routers(ctx)` 最前面 `ctx.app.register(websocket)`；迁移后必须实测一条 websocket 连接（`app.inject` 不支持 ws，用本地 `listen` + 客户端） |
| 2 | **路由 `prefix`（open-trade 为主）** | `generateOpenApi` 的 `paths` 会随 prefix 变化；下游 SDK（`@hey-api/openapi-ts` / `openapi-typescript`）生成物可能整体漂移 | 迁移前先落一份基线 spec；迁移后 `diff` 只允许「有意的修复」（如 404 / 错误 schema），其余必须为空 |
| 3 | **自定义 pino 配置（open-trade）** | core `logging` 固定：`LOG_LEVEL` + 固定 `redact`；原 `serializeError` / `serializePnl` / `request child logger` 失效 | 二选一：(a) 接受字段变化并列出；(b) 保留 `plugins/logger.ts` 作为业务侧 logger（业务代码显式使用），不进 core。**需阿来拍板**（§7-3） |
| 4 | **账号 SDK / auth 客户端** | 各仓 `clients/account` 是生成代码；删除后若仍有非鉴权用途（如权限点注册、用户信息查询）会缺失 | 迁移前逐仓盘点 `clients/account` 的调用点：只有 verify / 权限注册的删除（二者均已由框架内置：`/gateway/verify` + `/permission/operation/register`，design §5.2 / §10-11）；其余经 `clients(ctx)` 注入自写薄客户端 |
| 5 | **`mode: 'test'` / `'openapi-build'` 消失** | 现有代码/脚本/CI 里按 mode 分支的行为（跳过 DB、跳过 listen、跳过 signal）需要落位 | 两个入口一一对应：`startServer(server, { listen: false })` / `generateOpenApi(server)`；`plugins/auth.ts` 里的 `mode !== 'openapi-build'` 分支随插件删除一并消失（出 spec 路径读 `ctx.config` 会抛 `CONFIG_UNAVAILABLE`，任何单元不得在构造期读它，design §3.2 规则 B 补充 / §10-10） |
| 6 | **日志「始终开启」** | 原 `logger: config.debug` 在测试/dev 下是关闭的；迁移后 always on | 各环境确认日志采集 / 轮转，注入 `LOG_LEVEL`；测试里断言日志的用例改用记录型 logger（`createRecordingLogger`） |
| 7 | **`cors` 开始读配置** | 未配置即放行任意源 + 启动 warn | 迁移前人工核对各环境 `systemConfig.cors` 行（design §9「迁移注意」） |
| 8 | **中间件为「对象」（键即名字、键序即注册序）** | 自建对象若把 `rateLimit` 放在 `auth` 前，限流键拿不到 `user`；键名用纯数字会被 JS 重排到最前 | 各仓 `middlewares` 里显式保证 `auth` 早于 `rateLimit`（account）；键名避免纯数字（design §4.2） |
| 9 | **全局单例配置移除** | `import { config } from '@root/config'` 的调用点必须改成 `ctx.config` / 入参 | 用 `rg "from '@root/config'"` 列出全部调用点，逐个改；不许保留「模块级配置兜底」 |
| 10 | **测试 mock 方式变化** | `vi.mock('@root/config')` 这类对单例的 mock 全部失效 | 每仓测试统一改为「同一个 `defineServer` + 注入 mock `config`」，见 §3.1-12 |

---

## 5. 每步验收与回滚

### 5.1 每仓验收（缺一不可）

1. `pnpm -C <仓> lint` 绿（`eslint && tsc --noEmit`）。
2. `pnpm -C <仓> test` 绿，且**用例数不减少**（迁移前先记录基线数字）。
3. `pnpm -C <仓> build` 绿。
4. `pnpm -C <仓> build:openapi`（或 `build/openapi-gen.ts`）：产物 diff **可解释** —— 允许的只有「本次设计明确要修的」（404 信封、错误响应 schema、`servers: [{url: '/'}]`、`securitySchemes.bearerAuth`），其它一律视为回归。
5. 冒烟：`startServer(server, { listen: false })` 起一次，`/reference/openapi.json` 与一条业务路由各 `inject` 一次；或本地 `listen` 后 `curl` 健康检查。
6. `SIGTERM` 关闭日志：6 步关闭序各打印一行，无「先断 Redis 再停 consumer」这类顺序错误（`expense` / `account` 必查）。
7. PR 描述里逐条列出「行为变更」（日志常开、cors 读配置、中间件对象键序、去掉的插件、去掉的 SDK）。

### 5.2 回滚

- **回滚粒度 = 单仓**：`git revert` 该仓迁移 commit（或回退到迁移前 commit）；common 历史不动、不需要降级 common。
- 迁移期保留 `app.legacy.ts`（release / account 已有先例）：紧急回退 = 把 `source/index.ts` 的 import 指回 `app.legacy`，单文件、单 commit。
- **无状态迁移**：不新增 env 变量（除 `LOG_LEVEL` 注入）、不改 DB schema、不改 HTTP 契约 → 回滚不需要数据修复、不需要下游协调。
- **发布顺序即回滚缓冲**：release 合入并观察 ≥ 1 个生产部署周期，再动 account；任一仓出问题只影响该仓。

---

## 6. 分阶段节奏（建议）

| 阶段 | 内容 | 出口条件 |
|---|---|---|
| M0-a | common：三入口 + core + lifecycle + smoke（本次） | common 四项验证全绿；版本可发布 |
| M0-b | release 迁移（探针） | §5.1 全部通过 + 观察一周期 |
| M0-c | account 迁移 | 同上；LDAP `stop()` 有 spy 断言 |
| M0-d | expense 迁移 | 同上；关闭序日志逐行核对 |
| M0-e | notice 迁移 | 同上 |
| M0-f | open-trade 迁移 | 同上 + websocket 实测 + spec 基线 diff |

每仓一个独立 PR，**不跨仓合批**（design §9）。

---

## 7. 待定项（需阿来拍板）

1. **`configure` 去留（已拍板：删除）**：已裁定从公共契约删除 `configure(app)` 逃生口（design §3.2 / §3.3 / §10-9）。open-trade 的 websocket / 自建注册全部改走 `routers(ctx)` 里 `ctx.app.register(...)`，与 `/ws/stream` 路由在**同一个 `routers` 函数内**注册。**已拍板。**
2. **5 仓清单是否含 `observai`**：design §9 写的是 account / expense / notice / release / observai；本次任务给的是 account / expense / notice / release / open-trade。本提案按任务清单执行（不含 observai），observai 是否另起一轮待确认（§8-1）。
3. **open-trade 自定义 logger 的处置**：接受字段变化，还是保留业务侧 logger 模块（§4-3）。**未拍板。**
4. **`release` 是否为唯一探针**：若希望更早暴露 account 自定义 `verify` 路径，可把 account 提前到 release 之后立即做（本提案已如此安排），但 account 体量 293 行 + LDAP，风险高于 release；是否接受这层额外风险待确认。
5. **`expense` 无 `REDIS_URL` 时的行为**：queue consumer / cron 在无 Redis 环境（本地、CI）下应「降级」还是「启动失败」。属该仓现状语义，本提案不擅自改变，仅要求在迁移 PR 中写明。

---

## 8. 与 design 的不一致 / 需要写回的地方

1. **第 5 个仓是 `open-trade` 还是 `observai`**：design §1 / §9 写「四个业务仓 + observai」；实际工作区里 `open-trade` 与 `observai` 是两个独立仓，且 `open-trade` 有自己的 server（`open-trade/server`，含 websocket）。本提案按任务清单纳入 open-trade、不含 observai。**建议 design §9 明示这份 5 仓清单。**
2. **落点顺序**：design §9 是 `M0` → `M1`（release + notice）→ `M2`（expense + observai）→ `M3`（account）；本提案按「release 探针 → account → expense → notice → open-trade」单仓串行。差异原因：单仓串行能让「回滚粒度 = 单仓」始终成立，且 account 自定义 `verify` / 生产者的风险点提前暴露。**建议 design §9 更新顺序表。**
3. **`load-env.ts` 的实际分布**：design §3.1 ③ 说「三仓 md5 相同、`expense` 缺失」；实测 `release` / `notice` / `account` 有（account 已是转发到 common 的薄壳），`expense` 用 `dotenv` 直连，`open-trade` 完全没有该文件。迁移清单据此调整（§3.1-4 / §3.2）。
4. **`release` 的插件面比 design 描述更小**：只有 4 个插件（无 `cookie` / `schema` / `rate-limit`），因此「删 `plugins/*`」在 release 上是 4 个文件而不是 6 个。
5. **open-trade 的自定义 logger 与 core `logging` 冲突**：design §5.1 把 `logging` 定为不可改，但 open-trade 现状依赖自定义序列化器。这属于 design 未覆盖的消费方差异，**需要写回 design/提案作为已知取舍**（§4-3 / §7-3）。
6. **`generateOpenApi` 与 `@fastify/websocket`**：design §3.2 的跳过集没有讨论 websocket 插件在出 spec 路径的注册（它只是注册插件、不建连，理论安全）。open-trade 迁移时需实测 `generateOpenApi` 在注册 websocket 后仍能出 spec；若不行，需要给 websocket 注册加 `phase` 判断（逃生口内自行处理，不改框架）。

---

## 9. 附：改造后的文件形态示意（单仓）

```text
<仓>/source/
  server.ts        ← defineServer({ app, stores, config, services, middlewares, routers })
  index.ts         ← startServer(server).catch(...)
  services/        ← 原 createServices 产物，改成返回带可选 `init()` / `dispose()` 的扁平对象
  routers/         ← 原样；错误改抛 UserError / SystemError
  config/          ← 只留服务专属值 schema（global-config.ts 只留 schema 与默认值）
  clients/         ← 只留「框架内置客户端覆盖不到」的薄客户端（经 clients(ctx) 注入）
  errors.ts        ← 只 re-export 或删除
<仓>/build/openapi-gen.ts  ← generateOpenApi(server) + 写文件
<仓>/prisma.config.ts      ← loadEnvFiles()
<仓>/vitest.config.ts      ← loadEnvFiles(['.env.test.local'])
<仓>/source/test/global-setup.ts ← loadEnvFiles()
```
