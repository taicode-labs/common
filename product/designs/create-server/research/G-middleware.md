# 调研 G：中间件合并可行性

> 范围：设计稿 `common/product/designs/create-server-v2/design.md` §5（内置中间件清单）+ §7（不可动契约）。
> 代码基线：`account` / `expense` / `notice` / `release` / `observai` **只读**；`common/packages/{base,server}` 只读。
> 方法：逐文件对读 + `diff` 逐行比对（非 md5）；所有结论带 `file:line`。
> **红线确认**：本调研**只读**，未修改任何仓库、未写仓内文件、未 push。本文件是唯一产物。
> 证据引用沿用 v1 §7 欠债编号（D-A*/D-C*/D-E*/D-N*/D-R*）与 v1 调研 A/B/C/D。

---

## 0. 目标与判定口径

对六个中间件逐一裁定「能否安全地合并成 common 内置默认实现」。判定四要素：

1. **行数与同源度**（是否逐行同构 / 有无语义分叉）；
2. **drift 清单**（逐条，带 `file:line`）；
3. **依赖**（globalConfig / cache / db / 外部包 / 错误类）；
4. **默认值可统一性 + 合并后需暴露的参数**。

「能内置」分两层（沿用 §5.7 的注解）：
- **代码层内置**：工厂函数 + 零参默认结果存在 common；
- **装配层默认**：`DEFAULT_MIDDLEWARE` 里写不写这个 key（不写 = 默认不装）。

---

## 1. 总览矩阵

### 1.1 行数（`packages/{server|core}/source/plugins/`）

| 中间件 | account | expense | notice | release | observai | common 现有可复用 |
|---|---|---|---|---|---|---|
| `response.ts` | 195 | 202 | 201 | 176 | 195 | ❌ 无 |
| `cors.ts` | 9 | 9 | 21 | 9 | 9 | ❌ 无 |
| `openapi.ts` | 50 | 61 | 55 | 50 | 55 | ❌ 无 |
| `schema.ts` | 10 | 内联 `app.ts` | 内联 `app.ts` | 内联 `app.ts` | 10 | ❌ 无（但 `schema/index.ts` 有响应/查询 schema 工具） |
| `cookie.ts` | 80 | — | — | — | 80 | ❌ 无 |
| `rate-limit/` | plugin 107 + rate-limiter 82 + memory-store 61 + service 254 + types 50 + index 5 | — | — | — | 同 account（service 不同） | ✅ `rate-limiter/`（rate-limiter 73 + memory-store 61 + redis-store 139 + types 30 + index 4） |

> `schema`：expense/notice/release **未插件化**，内联在 `app.ts`（v1 D-E12/D-N7/D-C7）。
> `cookie`：只有 account、observai 有（v1 B §3.2）。
> `rate-limit` 插件：只有 account、observai 有（business 四家中只有 account；expense/notice/release 完全没有 —— D-E8/D-N5/D-R12）。

### 1.2 一页结论

| 中间件 | 代码可内置 | 默认值可统一 | 装配默认 | 关键前置/风险 |
|---|---|---|---|---|
| `schema` | ✅ 零行为差异 | ✅ | 装 | 无 |
| `response` | ✅（基准 = expense 形态 + account 的 404） | ✅（`messages` 表按服务） | 装 | **不得 import Prisma**，改走注入的 `database.classifyError()`（契约 #8） |
| `cors` | ✅（基准 = notice 形态） | ⚠️ **「同源+warn」不能作首发默认** | 装 | 与 v1 已记录决策冲突（design.md:604 / B §5.3-2） |
| `cookie` | ✅（account≡observai 逐字相同） | ✅（仅 `sameSite`/`secure` 为新增默认，D-A2） | 装（但只有 2 家需要） | 新增 `sameSite`/`secure` 默认会改变 cookie 属性 |
| `openapi` | ✅ | ❌ **不能零参** | 装 | 必须传 `version`（pkg.version）+ observai 需 transform 扩展点 |
| `rate-limit` | ✅（去重 D-A1 成立） | ✅ | **不装** | 需把 account 的 plugin 粘合层搬进 common |

> 注：`response` 最终收回 core 并**锁定不可替换**（`../design.md` §5.1）；本文关于「把 `response` 做成可替换中间件 / 暴露 `messages`、`mapStatus` 参数」的建议均未采纳，`messages` / `mapStatus` 已删除（`../design.md` §10-6 / §10-14）。

---

## 2. `response`：五家信封/错误处理/404 逐条 diff

### 2.1 行为差异（drift）

| # | 维度 | account | expense | notice | release | observai | 证据 |
|---|---|---|---|---|---|---|---|
| R-1 | **404 body** | `createErrorResponse(new SystemError('NOT_IMPLEMENTED',{feature:url}))`（**无第三参 message**） | 带第三参 message `接口不存在：${method} ${url}` | 同 expense | **`reply.code(404).send(error)`（原样发 Error 对象，信封被破坏）** | 同 account（无 message） | account `response.ts:12-17`；expense `:12-21`；notice `:12-21`；release `:12-16`；observai `:12-17`。**D-R1**（唯一破信封处）、**D-A8**（account message 空） |
| R-2 | **入口调试日志** | 无 | `request.log.info({error},'错误处理器被调用')`（**常态 400 也刷**） | 同 expense | 无 | 无 | expense `response.ts:24`（**D-E13**）；notice `:24`（**D-N8**） |
| R-3 | 用户错误日志字段 | 仅 `{err}` | `{err}` | `{err}` | `{err,requestId,url}` | 仅 `{err}` | account `:22`；release `:21` |
| R-4 | **Prisma operation 标签** | `ClientKnown`/`ClientUnknown`/`PrismaClientValidation`/`PrismaClientInitialization`/`PrismaClientRustPanic` | `ClientKnown`/`ClientUnknown`/`ClientValidation`/`ClientInitialization`/`RustPanic` | 同 expense | 同 expense | 同 expense | account `:85,108,126,143,161`；expense `:87,109,128,146,165`（**v1 A-R5**，account 独异） |
| R-5 | **Prisma 依赖方式** | 直接 `import { Prisma } from '@prisma/generated/client'` | 同 | 同 | 同 | 同 | 五家 `response.ts:1`；**契约 #8** 禁止 common 引用 |
| R-6 | 错误类 alias | `@errors` | `@errors` | `@errors` | **`@root/errors`** | `@errors` | release `response.ts:2` |
| R-7 | **message 兜底表** | 无 | 有 `ERROR_MESSAGES`（~88 条，`messages/type/generic` 三级兜底） | 无 | 无 | 无 | expense `helpers/response/index.ts:21-108,114-120`；**D-C8/D-A9** |
| R-8 | 分支顺序 | User→System→zod→serde→Prisma→unknown | 同 | 同 | 同 | 同 | 五家一致（契约 §7 状态码映射） |

> 五家**分支骨架与状态码完全同构**（400/500/404，禁止按 `error.type` 细分 —— 契约 §7），差异只在 R-1~R-7。

### 2.2 依赖

| 依赖 | 用途 | 能否进 common |
|---|---|---|
| `@errors`（`UserError`/`SystemError`，来自 `@taicode/common-base` 的 `.define()`） | `UserError.is()`/`SystemError.is()` 判定 | ✅ 判定走 `Symbol.for` 品牌（`base/source/error/error.ts:54-60,78-80,107-109`），跨 define 子类可识别 |
| `@helpers/response`（`createErrorResponse`/`createSuccessResponse`） | 信封 | ✅ 需一并上移（common 目前**没有**；`createSuccessResponse` 五家逐字相同；`createErrorResponse` 仅 expense 带兜底表） |
| `Prisma` 命名空间 | `instanceof` 判 5 类 Prisma 错误 | ❌ **改为注入** `database.classifyError()`（`common/packages/server/source/app/database.ts:63-73` 已实现，返回 `SystemError('DATABASE_ERROR',{operation},label)`） |
| `zod-validation-error` / `fastify-type-provider-zod` | zod 校验错、序列化错判定 | ✅ 纯外部包 |

### 2.3 默认值与暴露参数（呼应 §5.2）

- 默认：信封（§7 契约 `{status,message,data}`；错误 `data:null`）+ 404（`NOT_IMPLEMENTED`，**采纳 expense 的 message 文案**）+ errorHandler 六分支。
- **opts 暴露**：`messages`（各服务文案表，落 `helpers/response`）、`mapStatus`（默认**不传 = 禁用**，契约 §7 红线）、`envelope`（极少用）。
- `database.classifyError()` 由注册期 `MiddlewareContext` 提供，**替换掉 R-5 的 Prisma import**。

> 注：`opts` 里的 `messages` / `mapStatus` 均已删除，`response` 不可替换（`../design.md` §5.1 / §10-6 / §10-14）。

---

## 3. `cors`：notice 配置驱动 vs 其余

| 维度 | account | expense | notice | release | observai |
|---|---|---|---|---|---|
| 形态 | `{origin:true,credentials:true}` | 同 account + `await` + `{name:'expense-cors'}` | `origin(origin,cb)`：`!isCorsEnabled()||!origin → 放行`；否则 `getCorsOrigins().includes(origin)` | 同 account | 同 account |
| 行 | `cors.ts:6-8` | `:6-8` | `:9-19` | `:6-8` | `:6-8` |
| 是否读配置 | ❌ 有 `getCorsOrigins/isCorsEnabled` 却不用 | ❌ 同 | ✅ **唯一真消费** | ❌ 同 | ❌ 同 |

**关键事实**：
- 四家的配置函数**实现逐字一致**：`cors?.origins ?? []` / `cors?.enabled ?? false`（account `global-config.ts:285,292`；expense `:186,193`；notice `:171,175`；release `:132,139`）—— v1 B §3.1:38。
- **默认值**：`isCorsEnabled()` 默认 `false` ⇒ notice 在「配置缺失/禁用」时走 `!isCorsEnabled()` 分支 = **放行任意源**（D-N6）。
- 四家 `origin:true` = **反射任意 Origin + `credentials:true`**。⇒ **五家当前的有效行为高度接近**（都≈放行任意源），差别只在 notice 在配置启用时会收紧。

**是否破坏现线行为（Q2 核心）**：
- v2 §5.3 默认 = 「同源 + 启动期 warn」（`origin:false`）。`origin:false` = 不发 CORS 头 ⇒ **跨源浏览器请求会被浏览器拦下**。
- 若某环境 `systemConfig` 无 `cors` 行：现状四家=反射任意源、notice=放行；改为「同源」会**直接破坏跨源 console**。
- 若某环境 `cors.enabled=true`：现状四家**忽略**它（D-E10），合并后**开始生效** ⇒ origin 不在白名单的调用方会被拒（更严，但属**线上行为变更**）。
- ⚠️ **与 v1 已记录决策冲突**：`create-server/design.md:604`「cors 收紧默认改变现网 → 先保持『配置未启用＝全放行』，收紧留独立变更（B §5.3-2、D-N6）」；v1 调研 B:225 同结论。**v2 §5.3 的「同源+warn」与这条决策直接矛盾。**

**依赖 / 暴露参数**：`@fastify/cors` + `globalConfig.cors`（`{enabled,origins}`）。opts：`origins` / `credentials`。

---

## 4. `openapi`：servers / version / docPath 真实取值 + console 消费 + `generateOpenApi` 可行性

### 4.1 真实取值（`file:line`）

| 维度 | account | expense | notice | release | observai |
|---|---|---|---|---|---|
| `servers[0].url` | `'/'`（相对） | `options.serverUrl \|\| 'http://localhost:3000'`，`app.ts:410` 传 `getServerUrl()` | `getServerUrl() \|\| 'http://localhost:3000'` | `process.env.SERVER_URL \|\| 'http://localhost:3000'`（注明「运行期从 DB 读」但**代码没读**） | `'/'`（相对） |
| 证据 | `openapi.ts:22-27` | `:16,29` | `:16,28` | `:13,25` | `:27-32` |
| `info.version` | `pkg.version` | `pkg.version` | `pkg.version` | **`config.version`**（默认 `3.0.0-beta.10`，`config/config.ts:49`；pkg 为 `.17`） | `pkg.version` |
| `openapi` 字段 | 不写 → `3.0.3` | **显式 `'3.0.0'`** | 不写 → `3.0.3` | 不写 | 不写 |
| 日志出口 | `app.log`（`http://localhost:${config.port}`） | `common-base/logger` | `common-base/logger` | **`console.info`** | `app.log` |
| transform | `createJsonSchemaTransform({skipList:[]})` | 同 | 同 | 同 | **+ `schemaTransformObject`（`createJsonSchemaTransformObject({schemaRegistry})`）**：递归/自引用 schema 需落到 `components.schemas` 具名条目（`openapi.ts:12-15`） |
| docPath | `/reference` | `/reference` | `/reference` | `/reference` | `/reference` |

- 产物交叉验证（v1 A §2）：`servers[0].url` 落盘值 account=`/`、expense/notice/release=`http://localhost:3000`（`*/packages/console/build/openapi.json`）。
- 根因：`openapi-build` 跳过 `initGlobalConfig` ⇒ 构建期 `getServerUrl()` 返回 `null` → 落回 localhost（v1 A:95）。

### 4.2 console 如何消费（找读 `openapi.json` 的地方）

**同仓 console 读的是「构建期落盘的本地文件」，不是活服务**：

- `*/packages/console/build/api-gen.ts` → `input: join(__dirname,'openapi.json')` = `packages/console/build/openapi.json`（account `api-gen.ts:9,15`；notice `:9,17`；release `:10,16`；observai `:9,15`；expense `:37,43`）。
- 该文件由 `*/packages/{server|core}/build/openapi-gen.ts` 生成：`createApp({mode:'openapi-build'})` → `(app as any).swagger()` → `writeFile(resolve(process.cwd(),'../console/build/openapi.json'))`（account `openapi-gen.ts:10-17`；release `:14-22`）。

**跨服务 client 读的是「活服务的 URL」**：

| 生成方 | 消费的远端 spec |
|---|---|
| account `build/openapi-gen.ts:34` | `https://notice.service.taicode.app/reference/openapi.json` |
| expense `console/build/api-gen.ts:54`、`build/openapi-gen.ts:63,89` | `https://account.service.taicode.app/reference/openapi.json`、notice 同域 |
| notice `console/build/api-gen.ts:33`、`build/openapi-gen.ts:41` | `https://account.taicode.app/api/reference/openapi.json` |
| release `console/build/api-gen.ts:32`、`build/openapi-gen.ts:39` | `https://account.service.taicode.app/reference/openapi.json` / `account.taicode.app/api/...` |

> ⚠️ 注意 **account 有两个对外前缀**：`https://account.taicode.app/api/reference/openapi.json`（release/notice 用）与 `https://account.service.taicode.app/reference/openapi.json`（expense 用）。

### 4.3 `generateOpenApi` 不连 Redis 是否真可行 —— **可行（已验证）**

- `openapi-build` 模式跳过 `[initGlobalConfig, initClients, initServices, backgroundWorkers, afterReady, listen]`（`common/packages/server/source/app/steps.ts:38-45`）。
- **真正的 Redis 建连发生在 `afterInit`（第 9 步）**：`account/packages/server/source/app.ts:224` `cache.connect()`（`helpers/cache/cache.ts:93-104` 里才 `redis.connect()`）—— 而第 9 步**被跳过**。
- 第 4 步 `createRedis` 只**返回句柄**（`common/.../app/default-modules.ts:18-30`），不建连；`createRedisClient` 只 `createClient(...)`（`redis-cache.ts:363-381`，redis 客户端是懒连接）。
- account 的 `cache.redis` 仅在 `REDIS_URL` 存在时创建（`helpers/cache/cache.ts:53-55` + `config/config.ts` `resolveRedisUrl()` 无默认值）。
- 第 3 步 `database.createClient` **未跳过**：会 `Reflect.construct(PrismaClient,…)`（`app/database.ts:59-62`）+ `loadPostgresConfig()`（`app/define-server.ts:103-107`），但 Prisma 懒连接；`resolveDatabaseUrl()` 有 `DEFAULT_DATABASE_URL` 兜底（`config.ts`，注释明言「保证镜像构建（build:openapi）…也能走完启动流程」）。

⇒ **结论**：`generateOpenApi` 在不连 Redis、不连 DB 的前提下可生成完整 spec（第 7/8/11 步保留 ⇒ `app.swagger()` 完整，`steps.ts:32-34` 注释同义）。**唯一残留**：仍需 env/`DEFAULT_DATABASE_URL` 能构造 Prisma client（非连接）。

---

## 5. `rate-limit`：account 实现 vs common `RedisRateLimitStore`（D-A1）

### 5.1 去重成立性（逐文件 `diff`）

| 文件 | account vs common | 结论 |
|---|---|---|
| `memory-store.ts` | `diff` **rc=0（字节相同）** | ✅ 完全重复 |
| `rate-limiter.ts` | 仅差：account 多一行 `export { MemoryRateLimitStore } from './memory-store.js'` + 1 处空白 | ✅ 语义相同 |
| `types.ts` | account = common + `RateLimitKeyType`（`types.ts:38`）+ `RateLimitRule`（`:43-50`） | ✅ 需把两者并入 common |
| `redis-store.ts` | **common 独有**（139 行，`RedisRateLimitStore`） | ✅ account **已在用**（`app.ts:21,260`） |
| `plugin.ts` | account 独有（107 行）；observai `plugin.ts` **逐字相同** | ⚠️ **粘合层未在 common**，需上移 |
| `service.ts` | account 254 行（含 legacy signIn/signUp，依赖 `systemConfigService`）；observai 无参版 | ⚠️ 分叉：legacy 部分不建议进 common |
| `index.ts` | account 5 行 re-export；observai 同 | — |

> **D-A1 判定：成立**。`rate-limiter.ts`/`memory-store.ts` 与 common 逐行同源、`types.ts` 为超集，`RedisRateLimitStore` 已是 common 能力且 account 已消费。**唯一缺口**：`createRateLimitPlugin`（`buildKey` + `preHandler` + `TOO_MANY_REQUESTS` 映射 **400**）只在 account/observai 各有一份 —— common 需新增该插件。

### 5.2 装配默认与行为变更（关键）

- 现状注册方：**仅 account、observai**（account `app.ts:258-261`；observai `app.ts:122`）。expense/notice/release **无任何限流**（D-E8/D-N5/D-R12）。
- 插件语义：**无 `config.rateLimit` 的路由直接 return**（`plugin.ts:62-64`）⇒ 默认装上但没配规则 = **no-op**。
- **account 现状**：注入 `rateLimitService` + `RedisRateLimitStore`（`prefix: ${resolveCachePrefix()}:rate-limit:`，`app.ts:258-261`）——多副本全局生效；`TOO_MANY_REQUESTS` 经 `UserError` → **400**（`plugin.ts:95-102`，契约 §7 红线）。
- **默认关闭**：design §5.7「装配默认不装」。因当前只有 2 家装、且需要注入 store/service，默认装会把「是否限流」变成框架替你做的决定 —— 影响面虽小（无规则=no-op），但**语义上不宜默认为开**。
- 结论：**「默认关闭」不造成行为变更**（现状未装的 3 家保持未装；装的 2 家显式声明即可）。若强行默认打开，也不会改变任何路由行为（无规则），但会改变「新服务默认限流阈值」这一定义 —— 不推荐。

### 5.3 依赖 / 暴露参数

- 依赖：common `rate-limiter`（store/limiter）、`UserError`、可选 Redis client（经 `MiddlewareContext.cache`）。
- opts（§5.7）：`store: 'redis'|'memory'`（默认 `redis`，未配 Redis 自动降级 memory + warn）、`defaultLimit`；按路由 `config.rateLimit` 覆盖（`RateLimitRule`：`limit/window/keys(默认['ip'])`）。

---

## 6. `cookie` 与 `schema`

### 6.1 `cookie`

- **`diff account/plugins/cookie.ts observai/plugins/cookie.ts` → rc=0（逐字相同，80 行）** ⇒ 合并零分歧。
- 依赖：`@fastify/cookie`（`hook:'onRequest'`）+ `globalConfig.server.cookieNames`（`getCookieNames()`）；`decorateReply('setAuthCookie')`；域名层级推导（`extractDomainLevels`，`cookie.ts:16-38`）。
- **drift/缺口**：`setAuthCookie` **未设 `sameSite`/`secure` 默认**（D-A2，安全缺口）——调用点只传 `expires`。
- 暴露参数（§5.4）：`names` / `domainFrom` / `sameSite`（默认 `'lax'`）/ `secure`（默认 `ENV==='production'`）。**新增这两个默认会改变 cookie 实际属性**（属有意修复；需列入变更说明）。
- 顺序：必须早于 `auth`（auth 读 cookie），由 `MIDDLEWARE_ORDER` 保证。

### 6.2 `schema`

- account/observai `schema.ts` **逐字相同**（10 行，`setValidatorCompiler`+`setSerializerCompiler`）；expense/notice/release 内联在 `app.ts`（D-E12/D-N7/D-C7）。
- **零行为差异**，纯结构性欠债 ⇒ 合并**零风险**。修正项：release 的错误响应 schema 过期（D-R2）由框架统一生成 `responseSchema(z.enum(UserError.types), z.enum(SystemError.types))`（common `schema/index.ts:179-185` 已有该工具）。

---

## 7. 必须回答（Q1–Q5）

### Q1 `response` 能否合成一个？有无「必须保留的分家行为」？

**能合成一个**，基准 = expense 的处理器骨架（含 404 第三参 message、无冗余 import 差异）+ `database.classifyError()`。**必须保留/处理的分家点**（都可参数化，不构成「必须分家」）：

| 分家点 | 处理方式 |
|---|---|
| 404 文案：account/observai 为空；expense/notice 有文案 | 统一采纳 **expense 文案**（修 D-A8）；release 的 `send(error)` 是**缺陷**，必须改（D-R1） |
| message 兜底表（仅 expense） | 暴露 `messages`（修 D-C8/D-A9） |
| Prisma operation 标签（account 独异，A-R5） | 已由 `database` 模块 `operationLabels` 参数承载（`app/database.ts:55`），common 不硬编码 |
| 直接 import Prisma | **禁止**（契约 #8）→ `database.classifyError()`（`app/database.ts:63-73`） |
| 入口 `log.info({error})`（expense/notice，D-E13/D-N8） | 删除 |

结论：**无「必须分家」行为**；`mapStatus` 默认禁用是契约 §7 红线，不得打开。

### Q2 `cors` 默认「同源+warn」会不会破坏现线行为？

**会（有破坏风险），且与 v1 记录决策冲突**：

1. 现状四家 = `origin:true`（反射任意源 + credentials），notice 在配置未启用时 = 放行 ⇒ 改成 `origin:false`（同源）会**移除 CORS 头**，跨源浏览器（console）请求被拦。
2. 四家一直**忽略** `cors.enabled/origins`（D-E10）；合并后开始生效 ⇒ 即便保留放行默认，只要某环境配了 `cors.enabled=true`，行为也会从「全放行」变「白名单」。
3. `design.md:604` + 调研 B:225 明确：**先保持「配置未启用＝全放行」，收紧留独立变更**。v2 §5.3 的「同源+warn」默认**违背**该决策。
4. 无法确认各环境 `systemConfig` 里 `cors` 行的真实值（仓内 grep 零命中，见 §8）⇒ 不能断言「同源默认」安全。

**建议**（供 v2 收敛）：首发默认 = **配置缺失/禁用时放行 + 启动期 warn**（保持现状语义，同时修 D-E10「配置形同虚设」），把「同源收紧」做成**显式 opts / 独立变更**。

### Q3 `openapi` 真实取值 + console 消费 + `generateOpenApi` 不连 Redis 可行性

- **取值**：见 §4.1（servers：account/observai=`'/'`，其余=localhost 占位；version：仅 release 取 `config.version` 且值错 D-R4；`openapi` 字段：仅 expense 钉 `3.0.0`；docPath 统一 `/reference`）。
- **console 消费**：见 §4.2 —— 同仓 console 读**构建期落盘的 `packages/console/build/openapi.json`**（非活服务）；跨服务 client 读**活服务 URL**（account/notice/expense 互调）。
- **不连 Redis 可行**：**是**（§4.3，已核到 `steps.ts:38-45` + `app.ts:224` + `redis-cache.ts:363-381` + `config.ts` 兜底）。唯一前置：需能构造 Prisma client（懒连接，不建连）。
- **内置约束**：工厂**必须**接受 `version`（pkg.version）与 transform 扩展点（observai 的 `schemaRegistry`/`transformObject`），否则 observai 递归 `$ref` 回归、release 版本号继续错。

### Q4 `rate-limit` 去重成立 + 默认关闭是否造成行为变更

- **D-A1 去重成立**：`memory-store.ts` 字节相同、`rate-limiter.ts` 仅差 re-export 行、`types.ts` 为超集、`RedisRateLimitStore` 已在 common 且 account 已用（§5.1）。缺口 = 插件粘合层（`plugin.ts`）需上移 common。
- **默认关闭 = 无行为变更**：未装的 3 家保持未装；已装的 2 家保持显式声明（account 需继续注入 Redis store + service）。即便默认打开，也因「无 `config.rateLimit` 即 no-op」而不改路由行为 —— 但**定义上不该默认**（是否限流属服务决策）。

### Q5 是否有中间件「不适合默认内置」？

**没有「完全不能内置」的**，但有 **2 个不能按「零配置默认」落地**，另有 1 个默认值必须收回：

| 中间件 | 裁定 | 理由 |
|---|---|---|
| `openapi` | ⚠️ **内置工厂，但不能零参默认** | ① `version` 必须来自各仓 `package.json`（release 现状取错，D-R4）；② observai 必须传 `schemaRegistry`（`openapi.ts:12-15`），否则递归 schema 的 `$ref` 指向不存在的 `schema0`；③ 与各仓 build/console/cross-service codegen 脚本绑定。⇒ 必须暴露 `version` + transform 扩展点。 |
| `rate-limit` | ⚠️ **内置工厂，但装配默认「不装」** | 仅 account/observai 现状有；需注入 store/service；「新服务默认是否限流」是产品决策，不该由框架替你开（§5.7 已如此定）。 |
| `cors` | ⚠️ **代码可内置，默认值不可收紧** | 「同源+warn」与 v1 决策（`design.md:604`/B §5.3-2）冲突，且可能破坏跨源 console（Q2）。 |
| `response` | ✅ 最适合内置 | 最大去重收益；注意事项已在 Q1（`messages` + `classifyError` + 禁 Prisma）。 |
| `cookie` | ✅ 适合 | account≡observai 逐字相同；仅新增 `sameSite`/`secure` 默认需公示。 |
| `schema` | ✅ 最适合（零风险） | 零行为差异，纯结构欠债。 |

---

## 8. 未确认项（需运行期/部署侧信息，仓内无法证实）

1. **各环境 `systemConfig` 表里 `cors` 行**的 `{enabled,origins}` 实际值 —— 仓内 seed/migration grep **零命中**，故无法判定「同源默认」或「配置生效」是否破坏现网（**Q2 的直接阻塞项**）。
2. 各环境 `server.serverUrl` 实际值（决定 notice/release 运行期 spec 的 `servers`）。
3. 生产是否注入 `REDIS_URL`（决定 rate-limit 的 Redis store 是否真全局生效；account 现阶段靠 `cache.redis` 存在性决定 —— `app.ts:260`）。
4. `release/packages/console/build/openapi.json` 与 source 是否同一次构建产物（v1 A:239 遗留）。
5. release 是否仍在生产服役（影响 D-R*/D-E* 的优先级与风险等级）。
6. observai 的 `cookie`/`cors` 在 `openapi-build` 下也注册（`app.ts:88-92`），是否影响产物（可复现，未测）。
7. `@fastify/cors` 在 `origin:false` 下「同源」是否与前端既有调用完全兼容（需前端侧确认）。
8. expense 采用远端 `account.service.taicode.app` 而 notice/release 采用 `account.taicode.app/api` —— 两套前缀是否等价（影响 cross-service codegen 的 `servers` 解析）。

---

## 9. Verdict 摘要

- **response**：✅ 可合一（基准 = expense 骨架 + 404 文案；`messages` 参数化；Prisma 走 `database.classifyError()`，禁 import）。release 的 404 `send(error)` 是**必须修**的破信封缺陷（D-R1），非「分家行为」。
- **cors**：✅ 代码可合一（基准 = notice 配置驱动）；❌ **默认「同源+warn」不能首发** —— 与 v1 决策冲突且有破坏跨源 console 风险。建议默认「配置未启用＝放行 + warn」。
- **openapi**：✅ 可内置；⚠️ **必须传 `version`（pkg.version）** 并支持 transform 扩展点（observai `schemaRegistry`）；`generateOpenApi` 不连 Redis **已验证可行**；console 读的是**构建期落盘 spec**，跨服务 client 读**活服务 URL**。
- **rate-limit**：✅ D-A1 去重成立（memory-store 字节相同 / limiter 逐行同源 / types 超集 / `RedisRateLimitStore` 已在 common）；⚠️ 缺口是**插件粘合层**需上移；**装配默认不装**，默认关闭**不造成行为变更**。
- **cookie**：✅ 完全可合一（account≡observai 逐字相同）；新增 `sameSite`/`secure` 默认（D-A2）属有意修复，需公示。
- **schema**：✅ 零风险合一（零行为差异）。

> **一句话**：六个中间件都能进 common；**唯二的硬约束是 `openapi` 不能零参、`rate-limit` 不能默认装**；`cors` 的问题只在**默认值**（不在代码），且必须回到 v1 已记录决策。
