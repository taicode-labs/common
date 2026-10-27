# 调研 A：response / openapi

范围：`account`、`expense`、`notice`、`release` 四个服务仓的 `packages/server/source/plugins/{response,openapi}.ts`，以及它们实际依赖的 `helpers/response`、`helpers/schema`、`errors.ts`、`app.ts`、`build/openapi-gen.ts`。

目标：为抽 `@taicode/common-server/app` 的 `defineServer()` 定基准。

> 行号来自当前工作区文件实测（`grep -n` / `sed -n`）。四个服务仓**只读**，本次未改动任何服务仓文件；唯一写入是本文件。
> 判定没有使用 md5：8 个文件逐行对读，并对 `console/build/openapi.json` 构建产物做了交叉验证。

---

## 1. 汇总：最佳实现是哪家

| 文件 | 最佳实现 | 具体好在哪 | 差距 |
|---|---|---|---|
| `response.ts` | **expense**（202 行） | 404 也走 `createErrorResponse` 且带可读 message（`expense/.../response.ts:14-20`）；5 类 Prisma 错误分支齐全、标签统一；配套 `helpers/response` 有错误消息兜底表 + 单测（`expense/.../helpers/response/index.ts:114-118`、`index.test.ts`） | 四家语义差异只有 4 处，约 95% 代码同构 |
| `openapi.ts` | **account**（50 行） | `servers` 用相对 URL `/`（`account/.../openapi.ts:22-27`），**构建期和运行期都不依赖环境变量/DB**，产物是 `"url": "/"`（`account/packages/console/build/openapi.json:32710`）；其余三家产物都是 `http://localhost:3000` | 另外三家属于同一类缺陷（见 §2.2 O1），不是三种设计 |
| `helpers/response`（错误体） | **expense** | 唯一有 `message || ERROR_MESSAGES[type] || 通用兜底`（`:117`） | account/notice 完全无兜底，release 无兜底且另有 schema 冲突 |
| `plugins/schema.ts`（compiler） | **account** | 唯一抽成独立可测插件（`plugins/schema.ts:8-11`，注册在 `app.ts:109`）；其余三家在 `app.ts` 内联两行（expense `389-390`、notice `163-164`、release `60-61`），**语义等价** | 纯结构性欠债，行为无差 |

**结论**：没有一个仓是两项都最好。**response 基线取 expense，openapi 基线取 account**；release 两项都不能当基线（见 §3）。

**“差多少”的量化**：

- `response.ts`：195 / 202 / 201 / 176 行，语义分歧仅 4 处（404、调试日志、UserError 日志字段、Prisma operation 标签），其余逐行同构。
- `openapi.ts`：50 / 61 / 55 / 50 行，语义分歧 4 处（servers 来源、version 来源、`openapi` 版本字段、logger）。
- 真正的行为鸿沟不在插件本身，而在两个**依赖文件**：`helpers/response`（消息兜底）和 `helpers/schema`（错误响应 schema）。release 在这两处的偏差会把 400 变成 500（§3 L2）。

---

## 2. 逐文件差异表（带分类）

分类：**有意**＝业务确实需要；**滞后**＝别家改进了没同步；**等价**＝写法不同、无语义差别。

### 2.1 `response.ts`

先说清“没有差异”的部分，避免把同构当差异：

- 状态码映射四家完全一致：`UserError → 400`、`SystemError → 500`、zod 校验失败 → 400、响应序列化失败 → 500、5 类 Prisma 错误 → 500、未知 → 500、未匹配路由 → 404。**没有任何按 `error.type` 细分状态码的逻辑**（所以 `TOO_MANY_REQUESTS` 实际也是 400，见 `account/plugins/rate-limit/plugin.ts:95-102`）。
- 响应体结构一致：`{ status, message, data: null }`（`helpers/response/index.ts:14-16`）。
- 请求 ID 只进日志、**不进响应体也不进 header**；四家都没有 `genReqId`、没有 `reply.header`、没有 `onSend`。
- **没有**大响应/流式响应分支（`sendStream`/`reply.raw` 在四个 server source 中零命中），错误处理器不参与正常响应路径。

| # | 差异点 | account | expense | notice | release | 分类 |
|---|---|---|---|---|---|---|
| R1 | 404 响应如何构造 | `createErrorResponse(new SystemError(...))`（`12-16`） | 同左 + 第三参 message（`14-20`） | 与 expense 逐字相同（`14-20`） | **直接 `reply.code(404).send(error)`，发的是 Error 实例**（`12-15`） | release＝**滞后（契约破坏）**；account＝**滞后（缺 message）** |
| R2 | 404 message 内容 | 空字符串 | `` `接口不存在：${method} ${url}` `` | 同 expense | 无（且 message 丢失） | expense/notice＝**基准**；account＝滞后 |
| R3 | 每个错误入口的调试日志 | 无 | `request.log.info({ error }, '错误处理器被调用')`（`24`） | 同 expense（`24`） | 无 | expense/notice＝**滞后（调试残留）** |
| R4 | UserError 日志字段 | `{ err }`（`22`） | `{ err }`（`27`） | `{ err }`（`27`） | `{ err, requestId, url }`（`21`） | release＝**领先**（另三家可吸收，属等价增强） |
| R5 | Prisma `operation` 标签 | `PrismaClientValidation` / `PrismaClientInitialization` / `PrismaClientRustPanic`（`126/144/161`） | `ClientValidation` / `ClientInitialization` / `RustPanic`（`129/148/166`） | 同 expense（`129/148/166`） | 同 expense（`111/128/144`） | **等价/漂移**（只影响日志与 `context.operation` 字面量） |
| R6 | handler 入参类型 | `(error, ...)` | `(error: unknown, ...)`（`23`） | 同 expense（`23`） | `(error, ...)`（`18`） | **等价** |
| R7 | 空 message 兜底（依赖 helper） | 无，直接返回 `error.message`（`helpers/response/index.ts:14-16`） | 有：`message` → `ERROR_MESSAGES[type]` → 通用兜底（`helpers/response/index.ts:117`） | 同 account | 同 account（`helpers/response/index.ts:14-16`） | 机制＝**滞后**（account/notice/release 落后）；具体文案表＝**必须参数化**，不能硬编码进 common |

关键代码（R1 的破坏面）：

```ts
// release/packages/server/source/plugins/response.ts:14-15
const error = new SystemError('NOT_IMPLEMENTED', { feature: request.url })
return reply.code(404).send(error)
```

按 Error 自有可枚举属性推导（并用同构类做过 node 复现），实际 404 body 是：

```json
{"name":"SystemError","type":"NOT_IMPLEMENTED","context":{"feature":"/x"}}
```

没有 `status`、没有 `message`、没有 `data`。这是四家里唯一一个**响应信封被打破**的地方，控制台/其它服务的生成客户端按 `status` 分支会拿到 `undefined`。

R7 的实证：account 大量抛错不传 message，例如 `account/.../modules/organization/service.ts:58`、`:186`、`:292`；因此线上 400 body 的 `message` 是空串。expense 的兜底表就是为这个场景加的，单测名直接叫 “fills a helpful message for user errors without explicit message”（`expense/.../helpers/response/index.test.ts:7-15`）。

### 2.2 `openapi.ts`

四家共有的骨架（逐字同构）：`createJsonSchemaTransform({ skipList: [] })`、`@fastify/swagger` transform、`security: [{ bearerAuth: [] }]` + `bearerAuth(http/bearer)`、`@scalar/fastify-api-reference` 挂 `/reference`、`onListen` 打两条地址日志。文档路径四家都是 `/reference` 与 `/reference/openapi.json`。

| # | 差异点 | account | expense | notice | release | 分类 |
|---|---|---|---|---|---|---|
| O1 | `servers[0].url` 来源 | 常量 `'/'`（`22-27`） | `options.serverUrl \|\| 'http://localhost:3000'`（`16,29`），调用方 `app.ts:410` 传 `getServerUrl()` | `getServerUrl() \|\| 'http://localhost:3000'`（`16,28`） | `process.env.SERVER_URL \|\| 'http://localhost:3000'`（`13,25`） | account＝**基准**；另三家＝**滞后** |
| O2 | `info.version` 来源 | `pkg.version`（`17`） | `pkg.version`（`23`） | `pkg.version`（`22`） | `config.version`（`19`）→ 来自 `SERVICE_VERSION`，默认 `3.0.0-beta.10`（`config/config.ts:49`） | release＝**滞后**：package.json 是 `3.0.0-beta.17`，产物写的是 `3.0.0-beta.10` |
| O3 | OpenAPI 版本字段 | 不写，取 @fastify/swagger 默认 `3.0.3` | 显式 `openapi: '3.0.0'`（`21`） | 不写 → `3.0.3` | 不写 → `3.0.3` | expense＝**滞后/漂移**（把补丁版本钉回 3.0.0，无注释说明理由） |
| O4 | 日志 | `app.log.info`（`46-47`） | `logger.info`（common-base，`52-56`） | 同 expense（`50-51`） | `console.info`（`46-47`） | release＝**滞后**（绕过 logger 配置，无结构化字段） |
| O5 | 参数化形状 | 无参数，硬编码 title | 唯一有 `OpenapiOptions`（`10-12`） | 无参数 | 无参数 | expense＝**领先（结构最佳）**，但被 O1 抵消 |
| O6 | Scalar 版本 | `^1.48.0` | `^1.46.0` | `^1.46.0` | `^1.46.0` | **等价/漂移**（版本差，无 API 用法差） |
| O7 | 每个路由的安全声明 | 全部继承根 `security` | 同左 | 同左 | 同左 | 四家共同缺陷（**非差异**）：`/auth/email/sign-up` 这类公开接口在文档里也标了 `bearerAuth`（`account/packages/console/build/openapi.json` 中 `op.security=undefined` + 根 `security:[{bearerAuth:[]}]`） |

O1 的关键证据（构建产物，均为 build 时 `app.swagger()` 落盘）：

| 仓 | 产物 | `servers[0].url` | 行 |
|---|---|---|---|
| account | `account/packages/console/build/openapi.json` | `/` | `32710` |
| expense | `expense/packages/console/build/openapi.json` | `http://localhost:3000` | `42267` |
| notice | `notice/packages/console/build/openapi.json` | `http://localhost:3000` | `20577` |
| release | `release/packages/console/build/openapi.json` | `http://localhost:3000` | `6380` |

原因不是“配错了”，而是**构建期拿不到运行时配置**：`openapi-build` 模式下三家都跳过 `initGlobalConfig`（expense `app.ts:404`、notice `app.ts:177`、release `app.ts:52`），所以 `getServerUrl()` 返回 `null` → 落回 `localhost:3000`。release 更绕：它根本不读 DB，只读 `process.env.SERVER_URL`（`openapi.ts:13`），而 release 的 `.env*` 里没有这个变量（grep 零命中）。

release 的注释与代码不符，属明确欠债：

```ts
// release/packages/server/source/plugins/openapi.ts:12-13
// 在构建时使用占位 URL，运行时会从数据库读取真实配置
const serverUrl = process.env.SERVER_URL || 'http://localhost:3000'
```

运行期也没有任何“从数据库读取”的代码；`initGlobalConfig(db)` 在 `app.ts:52` 执行了，但 openapi 不消费它。

O2 的产物证据：`release/packages/console/build/openapi.json:4` = `"version": "3.0.0-beta.10"`，而 `release/packages/server/package.json` = `3.0.0-beta.17`。

### 2.3 相关依赖（只写与 response/openapi 有耦合的部分）

| 文件 | 情况 | 分类 |
|---|---|---|
| `plugins/schema.ts` | 仅 account 有（`8-11` 设两个 compiler）；另三家在 `app.ts` 内联（expense `389-390`、notice `163-164`、release `60-61`） | account **领先**，另三家**滞后**（纯结构） |
| `helpers/schema/index.ts` | account/expense/notice 用 `@taicode/common-server` 的 `responseSchema(t, u, e)`；release 仍是本地 fork | release **滞后**（见 §3 L2） |
| `errors.ts` | 四家都用 `BaseUserError.define()/BaseSystemError.define()`，错误码集合各服务自定义 | **有意差异**（业务错误码本来就该分服务） |
| `plugins/cookie.ts` | 仅 account，被 `app.ts:106` 注册；response/openapi **不依赖**它 | 有意（account 域特定），不进首批骨架 |
| `plugins/rate-limit/` | 仅 account；错误最终以 `UserError('TOO_MANY_REQUESTS')` 抛出（`plugin.ts:95-102`），因此经 response handler 变成 **400 而非 429** | 依赖关系存在、但只是“错误源”；不建议进 `defineServer` v1 |

---

## 3. 落后清单（谁落后、差什么、补上要动哪里）

按影响排序。

### L1. release：404 响应破坏统一信封
- 位置：`release/.../plugins/response.ts:14-15`。
- 现状：`send(error)`，body 为 `{name,type,context}`，无 `status/message/data`。
- 修：改成 `createErrorResponse(new SystemError('NOT_IMPLEMENTED', { feature: request.url }, \`接口不存在：${request.method} ${request.url}\`))`，与 expense/notice 对齐。
- 影响面：所有未实现/拼错的路由；前端与生成客户端都受影响。

### L2. release：错误码清单与错误响应 schema 双重过期（会把 400 变成 500）
- `release/.../helpers/response/index.ts:56-76` 的 `userErrorStatus` 是**手工维护**的：
  - 多出 6 个 `errors.ts` 里不存在的码：`CONTENT_NOT_FOUND`、`INVALID_RELEASE_STATE`、`INVALID_STORAGE_ID`、`INVALID_VERSION_FORMAT`、`PRODUCT_ALREADY_DELETED`、`SECURITY_CODE_REQUIRED`；
  - 漏掉 9 个真实存在的码：`AUTH_TOKEN_EXPIRED`、`FILE_TOO_LARGE`、`INVALID_FILE_TYPE`、`PRODUCT_ALREADY_EXISTS`、`RELEASE_VERSION_INVALID`、`SYSTEM_ALREADY_INITIALIZED`、`TOO_MANY_REQUESTS`、`UPLOAD_ALREADY_EXISTS`、`UPLOAD_NOT_FOUND`。
- `release/.../helpers/schema/index.ts:75-83` 的 400/500 schema 与实现不一致：缺 `data`、且 `message: z.string().min(1)`。
- 为什么不是“只是文档错”：`fastify-type-provider-zod` 的 serializer 会 `safeParse` 后再 `JSON.stringify`，失败就抛 `ResponseSerializationError`（`release/node_modules/fastify-type-provider-zod/dist/cjs/core.cjs:123-132`）。因此：
  1. 凡是套了这套 schema 的 release 路由（基本覆盖业务路由，如 `modules/release/schema.ts:122,171,238`），400/500 body 会被 **strip 掉 `data` 字段**，与另三家 `{status,message,data:null}` 不一致；
  2. `release/.../modules/system/setup/service.ts:103` 抛 `new UserError('SYSTEM_ALREADY_INITIALIZED', {})`（空 message 且该码不在枚举里）→ 序列化失败 → 客户端收到 **500**，不是 400。
- 修：删掉本地 `responseSchema`/`userErrorStatus`/`systemErrorStatus` 与 `declare module` 死代码（`helpers/response/index.ts:18-54`），改用 `@taicode/common-server` 的 `responseSchema(t, z.enum(UserError.types), z.enum(SystemError.types))`，与 account/expense/notice 完全一致。
- 附带：release 的 `userErrorStatus` 里还留着 `INVALID_VERSION_FORMAT`/`CONTENT_NOT_FOUND` 等 `errors.ts` 里已不存在的码，说明这份清单没有跟着 `errors.ts` 演进（是否属于“旧码残留”需查 git 历史，此处置信度：高）。

### L3. expense / notice / release：构建期把 `localhost:3000` 固化进 spec
- 位置：`expense/openapi.ts:16,29`、`notice/openapi.ts:16,28`、`release/openapi.ts:13,25`；产物行号见 §2.2。
- 差什么：account 用 `'/'` 免疫；三家绝对 URL 在 build 时必然是占位值。
- 修（两种都行，推荐前者）：
  1. 默认 `'/'`，运行期需要绝对地址时用 getter 注入；
  2. 保留绝对地址，但把 `servers` 改成 `{ url: serverUrl ?? '/' }` 且 build 模式强制 `/`。
- 注意：notice/expense 在**运行期**其实是对的（`initGlobalConfig` 已执行，`getServerUrl()` 能读到 DB 配置），错的只有 build 产物；release 是 build 和运行期都错（不读 DB）。

### L4. release：`info.version` 取错源
- 位置：`release/openapi.ts:19` + `config/config.ts:49`。
- 现状：`3.0.0-beta.10`（产物 `release/packages/console/build/openapi.json:4`）vs 包版本 `3.0.0-beta.17`。
- 修：与另三家一致改用 `pkg.version`；`config.version` 若要保留，应默认取 `package.json` 而不是写死字符串。

### L5. account / notice / release：错误消息无兜底
- 位置：`account/.../helpers/response/index.ts:14-16`、`notice/.../helpers/response/index.ts:14-16`、`release/.../helpers/response/index.ts:14-16`。
- 差什么：`new UserError('X', ctx)` 的 message 默认 `''`（`common/packages/base/source/error/error.ts` 构造函数第三参默认 `''`），于是 body 的 `message` 是空串。account 侧实例见 `modules/organization/service.ts:58,186,292`。
- 修：先在 common 里做统一兜底（`explicit || perServiceMap[type] || generic`），各服务只提供自己的文案表；不要把 expense 那张 70+ 条的业务表塞进 common。

### L6. account：404 message 为空
- 位置：`account/.../response.ts:14-16`（只传 type + context，不传第三参）。
- 现状：body 为 `{"status":"NOT_IMPLEMENTED","message":"","data":null}`；expense/notice 同场景有 `接口不存在：METHOD URL`。
- 修：抄 expense `14-20` 的第三参。
- 注：这是 account 单家的问题，notice 没有。

### L7. expense / notice：错误入口的调试日志
- 位置：`expense/.../response.ts:24`、`notice/.../response.ts:24`。
- 差什么：每收到一个错误（含常态的 400 参数校验失败）先 `log.info({ error })` 打一份完整错误对象，再由后续分支再打一份。
- 修：删除；需要排障时用 `debug` 级别。

### L8. release：`fastify-type-provider-zod` 落后一个大版本
- 位置：`release/packages/server/package.json` → `^5.1.0`；另三家 `^6.1.0`（zod 都是 `^4.3.6`）。
- 为什么列为欠债而不是等价：`createJsonSchemaTransform`、`hasZodFastifySchemaValidationErrors`、`isResponseSerializationError` 都是这个包导出的，版本不同意味着 common 里的 openapi/response 插件在 release 上编译/运行的前提不同。
- 修：抽 common 之前先把 release 升到 `^6.1.0`（`fastify` 也已从 `^5.7.4` 落后于 account 的 `^5.8.1`，可一并处理）。

### L9. expense：`openapi: '3.0.0'` 硬钉
- 位置：`expense/openapi.ts:21`。
- 现状：另三家产物是 `3.0.3`，expense 是 `3.0.0`（产物第 1 行可验）。
- 修：删掉该字段，或显式统一成 `3.0.3`。无注释说明为何要回退，归为漂移而非有意。

### L10. expense / notice / release：schema compiler 未插件化
- 位置：`expense/app.ts:389-390`、`notice/app.ts:163-164`、`release/app.ts:60-61`。
- 修：统一用 account 的 `plugins/schema.ts` 形态（纯结构，风险最低）。

### 不属于“落后”的两处，别误判
- **错误码集合不同**（`errors.ts`）：有意差异，各服务业务不同，common 不能统一。
- **`openapi.ts` 的 title/description**：有意差异，必须参数化。

---

## 4. 抽象建议：哪些直接提、哪些必须留 hook

### 4.1 可以直接进 `common-server/app`（零参数、零分歧）

1. **schema compiler 插件**：`setValidatorCompiler` + `setSerializerCompiler`（account `plugins/schema.ts:8-11` 原样）。
2. **404 handler 骨架**：`setNotFoundHandler` → `createErrorResponse(SystemError('NOT_IMPLEMENTED', { feature: url }, message))`。
3. **错误处理主流程**：`UserError → 400`、`SystemError → 500`、zod 校验 → 400、序列化 → 500、未知 → 500 的固定顺序（这是四家逐行一致的部分，也是对外契约）。
4. **`createSuccessResponse` / `createErrorResponse` 的信封形状**：`{ status, message, data }`，错误 `data: null`。
5. **openapi 基座**：transform、`securitySchemes.bearerAuth`、`/reference` + `/reference/openapi.json`、`onListen` 日志（用 `app.log`）。

### 4.2 必须参数化（缺一个就会踩上面某个坑）

| Hook | 形态建议 | 解决哪个坑 |
|---|---|---|
| `errors: { UserError, SystemError }` | 传服务 `define()` 出来的类 | 错误码必须分服务。**注意**：`define()` 返回的是 `class extends Error`，不是 `UserError` 的子类（`common/packages/base/source/error/error.ts`），所以 common 内部必须用 `UserError.is()`（`Symbol.for` 品牌）而不是 `instanceof` |
| `messages?: Record<string, string>` / `resolveMessage(type, ctx, explicit)` | 每服务一张表；common 提供 `explicit \|\| map \|\| generic` 兜底 | L5（account/notice/release 空 message） |
| `version` | 显式传入，默认 `pkg.version`；**不要**从 env/DB 推导 | L4（release 版本号错） |
| `serverUrl: string \| (() => string \| null)` | 默认 `'/'`；函数在**注册时**求值（此时运行期配置已就绪） | L3（build 期 localhost） |
| `title` / `description` | 必填 | 四家都硬编码自己的服务名 |
| `openapiVersion?` | 默认 `'3.0.3'` | L9（expense 钉 3.0.0） |
| `docPath?` | 默认 `'/reference'` | 目前四家一致，留口子即可 |
| `log?` | 默认 `app.log`，可注入 common-base `logger` | O4（release 用 `console.info`） |
| `database?` | **不能直接 `import { Prisma } from '@prisma/generated/client'`**：四家都是各仓生成的 client（各自 `tsconfig` alias）。要么传 `Prisma` 命名空间，要么提供 `mapDatabaseError(error): SystemError \| null` | 这是把 `response.ts` 搬进 common 的最大硬阻塞（**已定**：design §3.3 采用 `database` 模块——默认 Prisma 实现 + 生成 client 经**模块参数**注入） |
| `mapStatus?` | 可选，默认不启用（全部 UserError→400） | 保留未来 429/404 的能力，但**现在不要改**，否则客户端契约破裂 |

> 注：本表多数参数项最终未采纳——`errors` / `messages` / `mapStatus` 已删除；`openapi`（`serverUrl` / `openapiVersion` / `docPath`）与 `log` 随 core 锁定不再参数化；`version` 必填、无默认。现行设计见 `../design.md` §3.2 / §5.1 / §10-6 / §10-14。

### 4.3 必须留在各服务（不能进 common）

- `errors.ts` 的错误码定义与 `context` 形状（公共 API 的一部分，前端按码分支）。
- `helpers/response` 里的业务文案表（expense 的 70+ 条）。
- `auth` / `cookie` / `rate-limit` 插件（account 域特定，且 rate-limit 与 common 已发布的 `rate-limiter` 有重复，见调研 B）。
- `title`/`description`/`docPath` 之外的一切品牌信息。

### 4.4 迁移顺序建议（风险从低到高）

1. `schema.ts`（零行为变化）→ 2. `createSuccessResponse`/`createErrorResponse`（先保持字节级输出不变，兜底表留空）→ 3. 404 + error handler（此时才引入 `database` hook）→ 4. openapi（最后做，因为要改 `servers` 语义，会影响 console 的 try-it 与生成客户端）。

### 4.5 不能动的东西（回归红线）

1. **信封字段名与错误时的 `data: null`**：console、account/expense/notice 的生成客户端都按 `status/message/data` 解析。
2. **`status` 里放的是错误码字符串**（不是 `"ERROR"`），且 `400/500` 的粗粒度映射不能细化——大量前端逻辑依赖“业务错误=400”。
3. **文档路径 `/reference` 与 `/reference/openapi.json`**：`notice/build/openapi-gen.ts:41`、`release/build/openapi-gen.ts:39` 在构建期硬编码拉取这些 URL。
4. **错误码本身**：`INVALID_TOKEN`、`SECURITY_CODE_REQUIRED` 等被下游用作重新登录/二次验证的触发条件，不能在抽公共层时顺手重命名。

---

## 5. 待确认

- `common` 本地仓 source 是 `3.1.0`（`common/packages/server/package.json`），而四个服务实际解析到已发布的 `@taicode/common-server@3.7.12`（`account/node_modules/@taicode/common-server/package.json`）。新增 `./app` 时以哪条版本线为准，需要确认；`responseSchema` 的 API 两边一致（本地 `common/packages/server/source/schema/index.ts:179-185`，已发布版 `output/schema/index.js:163-169`），暂无兼容风险。
- `release` 的 `console/build/openapi.json` 与 `source` 是否同一次构建产物未验证（版本号与 `config.ts:49` 的默认值一致，倾向于是同源，但严格说只能确认“产物与源码默认值一致”）。
- 四家 `openapi-build` 模式是否还有别处依赖 DB（本次只核对了 `initGlobalConfig`/`initClients`/cache 三处，auth 的 `onReady` 已确认会跳过）。
