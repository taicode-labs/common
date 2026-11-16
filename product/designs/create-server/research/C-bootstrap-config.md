# 调研 C：启动骨架 / config 与 env / 测试防御 / openapi-build

> 对象：`account` / `expense` / `notice` / `release` 四仓的 `packages/server`（只读，未改一字）。
> 目的：为把公共骨架抽成 `@taicode/common-server/app` 的 `defineServer()` 提供事实基线。
> 每条结论带 `file:line`；无法看准的一律标注「待确认」。

---

## 1. 汇总：每一块的最佳实现

| 区块 | 最佳实现 | 一句话理由 |
|---|---|---|
| 启动入口 / 优雅关闭信号处理 | **expense / notice** | 用 `catchIt` 收敛 `app.close()` 错误并区分 exit code（`index.ts:16-26`）；account 用 `console.*`（无 logger），release 用 try/catch，功能性等价但风格落后 |
| `createApp()` 初始化顺序 | **account（顺序）+ expense（覆盖面）** | account 的「停生产者 → 关服务 → 关 Redis → 关 DB」是唯一自洽的释放顺序；expense 的 `Disposer` 覆盖最全（redis/queue/cron/config/clients）但释放次序有瑕疵 |
| 分层 env 加载（外部注入优先） | **account / notice / release（三份字节相同）** | `load-env.ts` md5 三者一致（`4f5c6dd3…`）；expense 无此文件 |
| 测试库隔离防御 | **account / expense / release（三份字节相同）** | 脚本 md5 三者一致（`51e6849f…`）；notice 完全没有 |
| `openapi-build` 模式 | **expense / notice**（最严） | 四家都实现；account 漏了 GitHub OAuth 以外的细节最少，release 声明了 `'test'` 却不处理 |
| global-config 实现 | **account** | 唯一有「跨副本 Redis 失效通知 + 启动重试 + 失败抛出」（`global-config.ts:92-207`），其余三家静默吞错 |
| 外部客户端初始化 | **expense / notice** | `syncExternalClients` 由 config 订阅驱动、可重置、去重拦截器（`clients/index.ts:78-86`），并有单测 |
| openapi `serverUrl` 注入 | **expense** | 显式参数注入（app.ts:410），可测、不依赖 import 时机 |

**一句话总体：account 是「顺序与配置健壮性」的标杆；expense 是「启动骨架覆盖面（queue/cron/redis）」的标杆；notice 是中性但有 2 处欠债；release 是四家里最落后的一档（声明 `'test'` 不实现、`serverUrl` 走 `process.env`、无 runtimeInfo）。**
> 注意「不同 ≠ 差异」：`load-env.ts` / `check-test-database-isolation.ts` 三份完全同源（md5 相同），四家的 `vitest.config.ts` 除 expense 的 8 行 env 加载差异外也同源——这些是漂移，不是设计差异。

---

## 2. 四家 `createApp()` 初始化顺序对照（逐步骤）

### 2.1 逐步对照表

| 步骤 | account (app.ts) | expense (app.ts) | notice (app.ts) | release (app.ts) |
|---|---|---|---|---|
| S1 建 Fastify（logger=config.debug, trustProxy:true） | 61-64 | 375-378 | 150-153 | 40-43 |
| S2 建 DB（`loadPostgresConfig` → `PrismaPg` → `PrismaClient`） | 67-69 | 380-384 | 155-159 | 46-48 |
| S2b 建 Redis / Disposer | — | 385-386 | 160 | — |
| S3 设 zod 编译器 | 通过插件 105+109（`plugins/schema.ts:5-9`） | 389-390 | 163-164 | 60-61 |
| S4 订阅 global config | — | 392-402 | 166-175 | — |
| S5 `initGlobalConfig(db)` | 73-80（带 redis 参数） | 404-405 | 177 | 51-53 |
| S5b 初始 `syncExternalClients` | — （靠 `initClients()` 覆盖） | 靠 S4 订阅首帧回调 | 178-180（显式再调一次） | — |
| S6 `initClients()` / LDAP | 142-155 | — | — | 56-58 |
| S7 注册核心插件（cors/openapi/response） | 105-109 | 408-411 | 183-186 | 63-70 |
| S8 建业务 services | 111-140 | 413 | 189-190 | 72-88 |
| S9 常驻内存 service `.init()` | —（account 无此概念） | 416-418 | — | — |
| S10 后台 worker（redis/queue/cron） | —（无 queue/cron） | 421-423 | — | — |
| S11 注册业务路由 | 170-197 | 426 | 193 | 93-99 |
| S12 `onClose` 钩子 | 200-212 | 429-441 | 196-204 | 102-115 |
| S13 `await fastify.ready()` | 214 | 443 | 206 | 117 |
| S14 ready **之后**的动作 | — | — | 209-213 `emailProcessor.start()` | — |

### 2.2 存在的依赖关系（必须固定的偏序）

1. **`initGlobalConfig` 必须先于 `initClients` / `syncExternalClients`** —— 客户端从 global config 读 `account`/`notice` 段。
   - release 显式串行：`initGlobalConfig`(51-53) → `initClients`(56-58)。
   - account 显式串行：`initGlobalConfig`(73-80) → `initClients`(142-155)。
   - expense/notice 用「先订阅、后 init，init 内部通知订阅者」实现同一顺序（expense 392-405，notice 166-180）。
   → 结论：**四家语义一致**，只是 account/release 用「先 init 再调」，expense/notice 用「订阅回调」。属于**等价/漂移**。
2. **`initGlobalConfig` 必须先于核心插件注册** —— 四家都满足（account 105、expense 408、notice 183、release 63 均在 init 之后）。
3. **`new Disposer()` 必须在向其中 `add` 之前**（expense 386、notice 160），否则清理函数丢失。
4. **expense 的 `startBackgroundWorkers` 必须在 `registerRouters` 之前**（421 → 426），因为部分 router 依赖 `services.redis` 已连接。
5. **notice 的 `emailProcessor.start()` 在 `await fastify.ready()` 之后**（206 → 209），与其余三家把「后台动作」放在 ready 前/内是**有意差异**（避免 ready 阻塞在消费循环上）。

### 2.3 顺序上的实质不一致（不是漂移）

- **account 的 `initClients()`/LDAP 夹在「建 services」和「注册核心插件」之间**（142-155 在 105-109 之后、157 之前），而其余三家把「initClients」放在核心插件注册**之前**。因两者无相互依赖，故**等价**；但抽取时应统一到一个位置。
- **account 的核心插件注册晚于 account cache 的 `connect()`**（95-103 → 105-109），其余三家的 Redis/后台资源都在插件之后。属**等价**。

---

## 3. 逐项差异表（带分类）

图例：**有意** = 业务需要；**滞后** = 欠债，谁落后；**等价** = 写法不同无语义差别。

| # | 项目 | account | expense | notice | release | 分类 | 判定 |
|---|---|---|---|---|---|---|---|
| 1 | `CreateAppOptions.mode` 类型 | `'openapi-build'` | `'openapi-build' \| 'test'` | `'openapi-build' \| 'test'` | `'openapi-build' \| 'test'` | **滞后** | release 声明 `'test'` 但函数体从不判断（app.ts:20-22 vs 51/56 只查 openapi-build）→ 死类型；account 无 `'test'`（account 没有 createApp 级测试） |
| 2 | `mode:'test'` 实际生效 | 无 | ✅ 关后台 worker（373） | ✅ 关后台 worker（148） | ❌ 未实现 | **滞后** | release 落后 |
| 3 | `mode:'openapi-build'` 跳过项 | db 初始化配置+clients+LDAP+GitHub OAuth（73/96/142/189） | 配置+内存服务+后台（392/416/421） | 配置+后台（166/148） | 配置+clients（51/56） | **等价** | 四家都实现了 openapi-build，只是跳过集合按各自依赖不同 |
| 4 | zod 编译器安装 | `createSchemaHandler()` 插件（105+109） | 直接 `setValidatorCompiler`（389-390） | 直接（163-164） | 直接（60-61） | **等价/漂移** | account 多包一层插件，语义相同 |
| 5 | `.env.dev` 已提交 dev 默认值 | ✅ | ❌（只有本机 `.env`，且被 gitignore） | ✅ | ✅ | **滞后** | **expense 落后**：新克隆无 `DATABASE_URL`，`pnpm dev` 起不来 |
| 6 | 分层 env 加载器 `load-env.ts` | ✅ (md5 4f5c6dd3…) | ❌ 只有 `config()`（config.ts:4） | ✅ 同 md5 | ✅ 同 md5 | **滞后** | **expense 落后**：无「外部注入优先」保障、无 `.env.local` 覆盖层 |
| 7 | `prisma.config.ts` 的 env 加载 | `loadEnvFiles()`(6) | `import 'dotenv/config'`(1) | `loadEnvFiles()`(6) | `loadEnvFiles()`(6) | **滞后** | expense 与运行时加载策略不一致（迁移与运行时可能读到不同的库） |
| 8 | `tests` 中的 env 加载 | `loadEnvFiles(['.env.test.local'])`(8) | `config({path:['.env.test.local','.env']})`(8) | 同 account | 同 account | **滞后** | expense 落后（无 EXTERNAL_ENV 快照） |
| 9 | 测试库隔离自检脚本 | ✅ | ✅ | ❌ | ✅ | **滞后** | **notice 落后**：`test` 脚本只有 `vitest run`（package.json），没有 `check:test-isolation` |
| 10 | vitest 运行时闸门（ENV / 隔离） | ✅ 双闸门 (22-36) | ✅ | ✅ | ✅ | **等价** | 四家 `vitest.config.ts` 除 env 加载段外同源 |
| 11 | global-setup Schema 闸门（`_test`） | ✅ | ✅ | ✅ | ✅ | **等价** | 四份 `test/global-setup.ts` 相同 |
| 12 | global-config：刷新失败处理 | 显式抛 `SystemError` + 3 次重试（61-107） | 静默吞错（73 `if (!configs.isError())`） | 记日志并 **throw**（92-95） | 不 try/catch，异常冒泡 | **滞后** | expense 静默最弱；release 无间隔控制 |
| 13 | global-config：跨副本失效 | ✅ Redis pub/sub + `channelPrefix`（36-173） | ❌ | ❌ | ❌ | **有意 + 能力领先** | account 是鉴权中心，多副本必须立刻收敛，属业务需要 |
| 14 | global-config 更新通知订阅者 | 无（靠 `initClients` 轮询态） | ✅ `subscribeGlobalConfig`（94-100） | ✅（116-121） | ❌ | **滞后** | release 落后 |
| 15 | 外部客户端初始化 | `initClients()` 读 notice 配置（clients/index.ts:99-109） | `syncExternalClients` + reset（78-86） | 同 expense（49-55） | `initClients()`（11-38） | **滞后** | release 的 `initClients` 无 reset、且被 try/catch 全吞（35-37） |
| 16 | openapi `serverUrl` 来源 | 硬编码相对 `'/'`（plugins/openapi.ts:22-27） | 参数注入 `getServerUrl()`（app.ts:410） | 插件内部读 `getServerUrl()`（openapi.ts:16） | `process.env.SERVER_URL`（openapi.ts:13） | **滞后 + 有意** | account「相对 URL」是有意（注释 21）；**release 落后**：绕过了 global config |
| 17 | system router 的 `runtimeInfo` | ❌ 未传（app.ts:197） | ✅（app.ts:335-338） | ✅（app.ts:136-139） | ❌ 未传（app.ts:98） | **滞后** | account/release 落后：硬编码 `cookieNames:['token']`（release router.ts:110） |
| 18 | 优雅关闭信号 | try/catch + `console.*`（index.ts:11-38） | `catchIt` + `logger`（index.ts:12-42） | 同 expense | try/catch + `logger`（index.ts:12-39） | **等价/漂移** | account 用 console 属风格落后 |
| 19 | 关闭钩子的资源顺序 | config→services→cache(redis)→db（200-212） | disposer(redis→consumers→crons)→services→db（429-441） | emailProcessor→disposer→db（196-204） | config→services→db（102-115） | **滞后** | 见 §5 详表；expense 有次序瑕疵，account 漏 LDAP |
| 20 | 后台资源抽象 | 无 | `Disposer`（common-base） | `Disposer` | 无 | **有意** | expense 独有 queue/cron，需要统一释放器 |
| 21 | 只有本仓才有的步骤 | account cache+LDAP+rate-limit store+cookie 插件 | 11 个 queue consumer + 10 个 cron + `initMemoryServices` | `emailProcessor` start/stop | 无 | **有意** | 见 §6，必须做成 hook |
| 22 | `test/` 目录 | app/global-setup/mock-context/prisma/setup | + `redis.ts`、`prisma.test.ts`（226 行业务种子） | 同 account 基础集 | 同 account 基础集 | **有意** | expense 独有 redis 清理助手，因 queue 用例 |

---

## 4. 落后清单（按仓聚合）

### expense（最大欠债：env 体系）
- ❌ 无 `source/config/load-env.ts`，`config.ts:4` 直接 `config()` → 只认 `.env`，**没有 `.env.dev`（未提交）+ `.env.local` 覆盖链**。
- ❌ 没有提交 `.env.dev`（`git ls-files` 只有 `.env.example`）→ **新克隆无法开箱 `pnpm dev`**；本机靠一份被 gitignore 的 `.env`（含真实 `ACCOUNT_SECRET_KEY/VALUE`）。
- ❌ `prisma.config.ts:1` 用 `import 'dotenv/config'`，与运行时加载策略不一致。
- ❌ `vitest.config.ts:8` 用 `config({path:[...]})`，缺「外部注入优先」保证。
- ⚠️ `global-config.ts:73` 刷新失败被静默吞掉（`if (!configs.isError())`）。
- ⚠️ 关闭顺序：`redis.disconnect()` 排在 `consumers.disconnect()` **之前**（见 §5）。

### notice
- ❌ **缺 `scripts/check-test-database-isolation.ts`**，`package.json` 的 `test` 仅 `vitest run`（无 `check:test-isolation`）。→ 运行时闸门还在，但**没有防「闸门被改弱」的自检**，属防御纵深缺口。
- ⚠️ `app.ts:202` `disposeGlobalConfig()` 与 disposer 内的同名调用**重复**（幂等但冗余）。
- ⚠️ 无 committed `REDIS_URL`（`.env.dev` 未含），因无 queue/cron，暂不构成问题。

### release
- ❌ `CreateAppOptions` 声明 `'test'`（app.ts:20-22）但**函数体不处理** → 死类型。
- ❌ `plugins/openapi.ts:13` 用 `process.env.SERVER_URL`，绕过 global config（`getServerUrl()` 已存在却不用）。
- ❌ `modules/system/router.ts:110` 硬编码 `cookieNames:['token']`，不接 `runtimeInfo`（account 同病）。
- ❌ 无 `subscribeGlobalConfig`，`initClients()`（clients/index.ts:11-38）无 reset、整体 try/catch 吞错（35-37）。
- ⚠️ `global-config.ts:34-48` 无重试/无变更检测，刷新失败仅靠 timer catch。

### account
- ⚠️ 启动日志用 `console.*` 而非 `common-base/logger`（index.ts:12-45）。
- ⚠️ **LDAP server 启动后未释放**：`ldapServerService.start()`（app.ts:152）但 `onClose`（200-212）未调用其 `stop()`（方法确实存在：`modules/auth/ldap/server-service.ts:78`）。
- ⚠️ system router 未传 `runtimeInfo`（app.ts:197）。
- （能力领先项不列为欠债：#13 跨副本失效、#4 缓存、rate-limit Redis store。）

---

## 5. 优雅关闭：资源释放顺序详表

`index.ts` 四家都只做 `await app.close()`（触发 `onClose`）+ 信号处理，真正的释放顺序在 `onClose`：

| 次序 | account (app.ts:200-212) | expense (app.ts:429-441) | notice (app.ts:196-204) | release (app.ts:102-115) |
|---|---|---|---|---|
| 1 | `disposeGlobalConfig()`（停 60s 刷新） | `disposer.dispose()`（见下展开） | `emailProcessor.stop()`（仅非 test/build） | `disposeGlobalConfig()` |
| 2 | `services[].dispose()`（allSettled） | `services[].dispose()`（allSettled） | `disposer.dispose()` | `services[].dispose()`（allSettled） |
| 3 | `cache.dispose()`（redis.disconnect，helpers/cache/cache.ts:106-108） | `db.$disconnect()` | `disposeGlobalConfig()`（重复） | `db.$disconnect()` |
| 4 | `db.$disconnect()` | — | `db.$disconnect()` | — |

> 注：表中 `disposeGlobalConfig` 的「停 60s 刷新」为 v1 现状。现行设计里刷新节拍**由框架持有，应用侧没有任何开关**（内部固定 60s），定时器登记在 `config` 阶段的 `Disposer` 上随关闭流程自动清除，业务不再自己 `setInterval` / `disposeGlobalConfig`；也不再需要 Redis 失效订阅，**更没有「手动刷新」入口**（`refreshConfig(app)` 已删除）——唯一显式重跑发生在 `TestServer.reset()` 末尾（`../design.md` §10-13 / §10-37）。

expense 的 `disposer.dispose()` 实际执行顺序 = **add 的注册顺序**（`common-base` Disposer 按序执行，`disposer.ts:18-24`）：
1. `unsubscribeGlobalConfig()` + `resetExternalClients()`（app.ts:399-402）
2. `disposeGlobalConfig()`（405）
3. `redis.disconnect()`（180，注册于 `startBackgroundWorkers` 开头）
4. `consumers[i].disconnect()` ×11（226）
5. `crons[i].stop()` ×10（253）

**结论：**
- **最全 = expense**：唯一同时覆盖 config 订阅、外链客户端、Redis、queue consumer、cron。但**顺序有瑕疵**——`redis.disconnect()`（第 3 位）先于 `consumers.disconnect()`（第 4 位），而 consumer 共享同一 `redis` client（app.ts:182-228），关闭后 consumer 的 disconnect 可能报错（被 Disposer 内部 catch 吞掉，`disposer.ts:19-23`）。
- **最正确顺序 = account**：「停生产者(定时器/配置) → 关服务 → 关 Redis → 关 DB」，与 DB 隔离语义一致；但**漏了 LDAP `stop()`**。
- notice 覆盖 mail 处理器 + config + db，资源少所以无暴露问题；但 disposeGlobalConfig 重复调用。
- release 覆盖最少（无 redis/queue/cron，也无 clients 清理）。

**抽取建议**：采用 **account 的顺序骨架 + expense 的 Disposer 覆盖面**，并把「停生产者（cron/worker/processor）→ 退订配置 → dispose 服务 → 断 Redis → 断 DB」固化为不可变次序。

---

## 6. 只有某一家才有的步骤（必须成为 hook）

| 仓 | 独有步骤 | 位置 | 抽取形态 |
|---|---|---|---|
| account | `createAccountCache({redisUrl,prefix})` + `cache.connect()` | app.ts:95-103 | `createRedisCache?` hook（返回 `{connect,dispose,redis}`） |
| account | LDAP server 启动 | app.ts:146-155 | `afterInit` hook + 返回 disposer（**必须补 `stop()`**） |
| account | `RedisRateLimitStore` 限流插件 | app.ts:165-168 | `extraPlugins` hook |
| account | `createCookie()` 插件 | app.ts:106 | `extraPlugins` hook |
| expense | `createClient({url: config.redisUrl})` | app.ts:385 | `createRedis` hook（可空） |
| expense | 11 个 queue consumer 连接 | app.ts:182-228 | `backgroundWorkers` hook（返回 disposer 列表） |
| expense | 10 个 cron 启动 | app.ts:230-255 | 同上（cron 与 queue 可同一 hook） |
| expense | `initMemoryServices(services)` | app.ts:158-167 | `initServices` hook |
| expense | `subscribeGlobalConfig` → `syncExternalClients` | app.ts:392-402 | `onGlobalConfigChange` hook（默认空） |
| notice | `emailProcessor` 创建 / `start()` / `stop()` | app.ts:190,209,199 | `createWorkers` + `afterReady` + `disposeWorkers` hook |
| notice | 显式二次 `syncExternalClients` | app.ts:178-180 | 由 `initClients` hook 覆盖，无需单独暴露 |
| release | `initClients()`（仅 account 客户端） | app.ts:56-58 | 归入统一 `initClients` hook |

---

## 7. 抽象建议：`defineServer()` 的固定顺序与 hook 边界

### 7.1 固定（不可被 hook 打乱）的骨架顺序

```
0. loadEnvFiles()                      // 必须在任何 config 读取前；默认 .env.dev < .env < .env.local，外部注入最高
1. Fastify({ logger: config.debug, trustProxy: true })
2. setupCompilers(app)                 // 默认 zod（validator+serializer）
3. db  = createPrismaClient(await loadPostgresConfig())
4. redis = createRedis?.(config)       // 可空；返回 client + disposer
5. initGlobalConfig(db, { redisUrl, channelPrefix })   // 仅 !openapi-build
6. initClients({ db, redis, globalConfig })            // 仅 !openapi-build；必须在 5 之后
7. registerCorePlugins(app)            // cors / openapi({serverUrl: getServerUrl()}) / response  [+ extraPlugins]
8. services = createServices({ db, redis })
9. initServices({ services })          // 仅 !openapi-build
10. startBackgroundWorkers({...})      // 仅 !openapi-build && !test；返回 disposer[]
11. registerRouters(app, { services }) // 固定最后
12. app.addHook('onClose', shutdown)   // 次序见 7.3
13. await app.ready()
14. afterReady({ app, services })      // notice emailProcessor.start() 落在这里
15. listen({ port: config.port, host: '0.0.0.0' }) + 信号处理（内置）
```

### 7.2 Hook 名单（建议命名）

| hook | 签名（建议） | 谁用 |
|---|---|---|
| `config` | `ConfigModule`（`loadConfig/loadPostgresConfig/resolveRedisUrl?/resolveCachePrefix?`） | 全部 |
| `setupCompilers` | `(app) => void` | 覆盖默认 zod |
| `createPrismaClient` | `(postgresConfig) => PrismaClient` | 全部 |
| `createRedis` | `(config) => { client, dispose } \| undefined` | expense |
| `createCache` | `({ redisUrl, prefix }) => { connect, dispose, redis? }` | account |
| `initGlobalConfig` | `(db, { redisUrl, channelPrefix }) => void` | 需覆盖行为时 |
| `onGlobalConfigChange` | `(config) => void` | expense / notice（syncExternalClients） |
| `initClients` | `({ db, redis, globalConfig }) => void` | 全部 |
| `extraPlugins` | `FastifyPluginAsync[]` | account（cookie / rate-limit） |
| `createServices` | `({ db, redis, globalConfig }) => S` | 全部 |
| `initServices` | `({ services }) => Promise<void>` | expense |
| `backgroundWorkers` | `({ db, redis, services, disposer }) => Promise<void>` | expense |
| `registerRouters` | `(app, { services, ctx }) => void` | 全部 |
| `afterInit` | `({ db, services, ctx }) => Promise<disposer>` | account（LDAP） |
| `afterReady` | `({ app, services }) => Promise<void>` | notice（emailProcessor.start） |
| `beforeShutdown` | `() => Promise<void>` | 需要时 |
| `disposeServices` | `({ services }) => Promise<void>` | 覆盖默认 allSettled |
| `shutdown` | `(signal) => Promise<void>` | 覆盖信号处理 |
| `serverOptions` | `{ port, host='0.0.0.0' }` | 全部（端口来自 `config.port`） |
| `mode` | `'openapi-build' \| 'test' \| 'production'` | 统一（消除 release 的死类型） |

### 7.3 固定的关闭次序（hook 只能插入，不能重排）

```
1. stopProducers        // cron.stop / workers.disconnect / emailProcessor.stop / rateLimit 定时器
2. unsubscribeConfig    // unsubscribeGlobalConfig + resetExternalClients
3. disposeConfig        // disposeGlobalConfig
4. disposeServices      // services[].dispose()（Promise.allSettled）
5. disposeClients       // 外链客户端 interceptors 清理
6. disposeRedis         // cache.dispose() / redis.disconnect()
7. disposeDb            // db.$disconnect()
```
> 关键修正（相对现状）：**Redis 必须晚于 queue/cache 消费者**（修 expense 的次序瑕疵）；**LDAP 等 afterInit 资源必须进第 1/4 步**（补 account 的泄漏）。

### 7.4 env / 测试防御的抽取形态（建议随 `app` 一起下沉）

- 把 `load-env.ts`（三份 md5 相同）原样搬进 `@taicode/common-server/app`，并让 `config.ts` / `prisma.config.ts` / `vitest.config.ts` 统一调用 `loadEnvFiles()`；**expense 只需补一行调用 + 提交 `.env.dev`** 即可对齐。
- 把 `check-test-database-isolation.ts`（三份 md5 相同）+ `vitest.config.ts` 的两道闸门 + `global-setup.ts` 的 Schema 闸门作为**模板/共享脚本**下沉；notice 只要挂回 `check:test-isolation` 即可补齐。

### 7.5 `openapi-build` 的统一语义

固定：`isOpenapiBuild => 跳过 [5,6,9,10] 与一切连库/连 Redis 的动作，但仍注册 [7,8,11] 以保证 `.swagger()` 完整`。
- account 额外跳过 GitHub OAuth 路由（app.ts:189）→ 统一为「路由自判」或 hook 开关。
- release 需要补 `'test'` 的 `isTestMode` 判定（对齐 expense/notice 的 app.ts:373/148）。

---

## 8. 待确认（未看准，不猜）

1. `@taicode/common-server` 当前安装版（3.7.12，`node_modules/@taicode/common-server/output/`）已含 `redis-cache`（`createRedisClient`）与 `rate-limiter/redis-store`（`RedisRateLimitStore`），但**本地 `common/packages/server/source` 尚未含这两个目录** —— 说明 common 源落后于已发布版本，抽取 `app` 时需先确认发布基线（**待确认**：SOURCE 与 PUBLISHED 哪个为准）。
2. account 未在 `onClose` 调 LDAP `stop()`，是否会真正导致进程/端口泄漏（index.ts 有 `process.exit(0)` 兜底），**待确认**（未实际起服验证）。
3. release `initClients` 的 try/catch 是否掩盖了「配置缺失」的真实故障，**待确认**（未追调用点）。
