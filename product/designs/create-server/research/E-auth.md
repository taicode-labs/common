# 调研 E：auth 中间件现状

> ⚠️ **历史证据，不是规格。** 本文写于单元模型定案前，其中的实现建议已随设计改稿被否决或改写，**不得照此实现**；现行规格见 [`../design.md`](../design.md)（auth 契约见其 §5.2，单元与插件见 §4.5 / §4.7）。下文只保留仓内实测事实与其支撑的结论。

> 目标：裁定「auth 中间件能否内置 account HTTP 客户端作为默认实现」。
> 依据：当时的 `design.md`（`create-server-v2` 目录，现为 [`../design.md`](../design.md)）+ 五仓只读代码。文中 `§x.y` 指向旧稿，编号已随改稿作废；现行对应见 `../design.md` §4.7 / §5.2 / §10.1。
> 方法：只读代码，不改任何仓库。所有 file:line 相对 `/home/openclaw/Project/taicode/<repo>/packages/<pkg>/source/`。

---

## 0. 结论速览（TL;DR）

| 问题 | 裁定 |
|---|---|
| **Q1** 四家下游调的是否同一端点？ | **是同一端点**（`POST /gateway/verify`、`POST /permission/operation/register`），**请求/响应 JSON 形状一致**，但**客户端传输层与配置字段名不一致**。抽一个内置客户端**技术上可行**，但「配置读取」和「错误码映射」必须留给各仓。 |
| **Q2** 旧稿的 `verify` 签名是否够用？ | **不够**：`VerifyInput` / `VerifyResult` 当时从未定义，调用点漏了 `token` / `apiKey`，返回漏了 `id`，也无法区分「系统错误 vs 用户错误」。该签名已随改稿作废；现行契约是 `AuthService`（`../design.md` §5.2），上述缺口已在那里补齐。 |
| **Q3** 工厂式 auth 单元能否承载 account 全部逻辑？ | **不能，已否决**。GitHub OAuth / LDAP 根本不在 auth 中间件里（是普通路由）；account 的 gateway 校验需要 8 个 service + cache，超出当时中间件 ctx 的能力。现行做法是各仓写一个同名（`auth`）、带 `override: 'auth'` 的 service 单元实现 `AuthService`（外部客户端作为它的 `uses`）。 |
| **Q4** 有没有『无法默认化』的行为？ | **有**，见 §5：account 多域名 cookie 写入、release 的 skip 条件与错误分支缺失、notice 的 `SYSTEM_NOT_INITIALIZED` 前置拦截、observai 的 `skipAuth`/服务凭证签名/本地缓存。 |

---

## 1. 逐仓提取表（事实）

| | account (`plugins/auth/auth.ts`) | expense (`plugins/auth.ts`) | notice (`plugins/auth.ts`) | release (`plugins/auth.ts`) | observai (`core/plugins/auth/auth.ts`) |
|---|---|---|---|---|---|
| **① 鉴权来源** | **直查本地**（进程内 `createGateway().verify`，无 HTTP） | HTTP 调 account（hey-api 生成客户端 `gatewayVerify`） | HTTP 调 account（生成客户端） | HTTP 调 account（生成客户端） | HTTP 调 account（**手写 fetch** + 服务凭证 JWT） |
| **② 校验流程与依赖** | `onRequest`(auth.ts:172)：`extractAuthFromRequest`(header `Bearer`→`token`/`apikey-`→`apiKey`；兜底 `cookie.token`) → `getGatewayVerifyRequest` → `gateway.verify(createContext(request), req)`(auth.ts:183-186)。依赖：8 个 service + `cache` + `globalConfig`(cookieNames) | `preValidation`(:224)；`@fastify/cookie`；`extractTokenFromRequest`(header 优先→cookie)；依赖 `@root/clients/account`(`gatewayVerify`) + `@errors`；baseUrl/interceptor 在 `clients/index.ts` 由 globalConfig 注入 | `preValidation`(:232)；`@fastify/cookie`；`extractTokenFromRequest`；依赖 `clients/account` + `getAccountServiceConfig()` + `@errors` | `onRequest`(:160)；`@fastify/cookie`(:159)；`extractTokenFromRequest`；依赖 `clients/account` + `getAccountServiceConfig()` + `@errors` | `onRequest`(:150)；`extractAuthFromRequest`；依赖 `@clients/account`(**手写**) + `loadAccountIntegrationConfig()`(env) + `@errors`；另有本地 LRU 缓存 |
| **③ 权限注册（onReady）** | `extractPermissionOperations(app.swagger())`(:193) → `permissionService.registerPermissionOperation({service:'account',version,operations})`(:196-200)；**门控 `mode !== 'openapi-build'`** | `extractPermissionOperations(app.swagger())`(:318) → `registerPermissionOperation({body:{service:'expense',version,operations}})`(:321-329)；门控 `mode !== 'openapi-build'`(:315) | 同结构，`service:'notice'`；门控 `mode !== 'openapi-build'` | 同结构，`service:'release'`；门控 `mode !== 'openapi-build'` | `extractPermissionOperations(app.swagger())`(:169) → `registerPermissionOperations(version, operations)`(:173)；门控 `mode !== 'openapi-build' && mode !== 'test'` |
| **④ skip 规则** | `OPTIONS`(:174)；`!routeOptions.url`(:179)；`/reference` 经 `routeAccessControlsPatch` 加 `NoLoginRequired`(:83-86)。**不在中间件层 skip `NoLoginRequired`**（交给 gateway 内部处理） | `OPTIONS`(:226)；`accessControls` 含 `NoLoginRequired`(:231)。**无** `!routeOptions.url` 跳过 → 潜在把 404 变 500 | `OPTIONS`(:236)；`!routeOptions.url`(:240)；含 `NoLoginRequired`(:245)；**未初始化时** `SYSTEM_NOT_INITIALIZED` 400(:250-256) | **仅当** `NoLoginRequired` **且** account 未配置 serviceUrl 才 skip(:163-165)。**无** OPTIONS skip、**无** unmatched skip | `OPTIONS`(:152)；`!routeOptions.url ‖ config.skipAuth`(:157) |
| **⑤ accessControls 取值** | `'NoLoginRequired' \| 'IgnorePermission' \| 'RequiredSecurityCode'`(:32) | 同三值(:24-28) | 同三值(:26-30) | 同三值(:45) | 同三值（`AccountAccessControl`，clients/account:36） |
| **⑥ 错误码映射** | 内部抛 `UserError`/`SystemError`（GatewayUserError: `AUTH_FAILED`/`INVALID_INPUT`/`INVALID_TOKEN`/`SECURITY_CODE_REQUIRED`/`PROHIBITED_BY_PERMISSION`，gateway.ts:21-25） | `INVALID_TOKEN`/`AUTH_FAILED`/`SECURITY_CODE_REQUIRED`/`PROHIBITED_BY_PERMISSION` → `UserError`；其余 → `SystemError('EXTERNAL_SERVICE_ERROR')`(:209)；`response==null` → `EXTERNAL_SERVICE_ERROR` | `UNKNOWN_ERROR`/`NOT_IMPLEMENTED` → `SystemError`(:272,278)；四类凭证错 → `UserError`(:288-301)；其余 → `SystemError('UNKNOWN_ERROR')`(:304)；另有 `SYSTEM_NOT_INITIALIZED` | `UNKNOWN_ERROR`/`NOT_IMPLEMENTED` → `SystemError`(:174,184)；`INVALID_TOKEN`/`AUTH_FAILED`/`PROHIBITED_BY_PERMISSION` → `UserError`；其余 → `UserError('AUTH_FAILED')`。**无 `SECURITY_CODE_REQUIRED` 分支** | `toUserError`：`AUTH_FAILED`/`INVALID_TOKEN`→`AUTH_FAILED`；`SECURITY_CODE_REQUIRED`/`PROHIBITED_BY_PERMISSION`/`USER_SUSPENDED`/`INVALID_INPUT` 各自映射；其余 → `throwAccountError('EXTERNAL_API_ERROR')`(clients/account:197-236) |
| **⑦ 行数** | `auth.ts` **207** + `plugins/cookie.ts` **80** | **346** | **349** | **270** | `auth.ts` **180** + `clients/account/index.ts` **317** |
| **⑧ 请求/响应契约** | 无 HTTP；但对**外暴露**下两项端点（见 §2） | `POST /gateway/verify` body `{token, service:'expense', operation, resource, accessControls, requestContext{ip,id,ips,referrer,userAgent}}`；`POST /permission/operation/register` body `{service,version,operations}` | 同上，`service:'notice'` | 同上，`service:'release'` | `POST /gateway/verify` body `{token,apiKey,service:'observai',operation,resource,accessControls,requestContext}` + header `Authorization: Bearer <服务凭证签名 JWT>`(clients/account:116-135)；`POST /permission/operation/register` body `{service,version,operations}` |

---

## 2. Q1 —— 端点/契约是否同一？能否内置？

### 2.1 服务端契约（account 提供方）

- `POST /gateway/verify`：`modules/gateway/router.ts:40`，`accessControls:['NoLoginRequired']`，body schema = `GatewayVerifyRequestSchema`（`helpers/gateway/gateway.ts:44-53`）：
  `{ token?, apiKey?, service(!empty), operation(!empty), resource?(record), accessControls?(enum[3]), requestContext?{ip,referrer,userAgent,id,ips[]} }`。
  响应 = `createSuccessResponse(result)`，即统一信封 `{status,message,data:{id,user?,token?}}`（`modules/gateway/schema.ts` `GatewayVerifyResultSchema`）。
- `POST /permission/operation/register`：`modules/permission/router.ts:77`，body `{service,version,operations}`，返回信封。

### 2.2 四家下游调用

- expense/notice/release：**同一份 hey-api/openapi-ts 生成客户端**，`sdk.gen.ts` 里 `gatewayVerify` 走 `.post`（expense `sdk.gen.ts:1001`），`registerPermissionOperation`（:1749）；baseUrl + 服务凭证 interceptor 在 `clients/index.ts` 里按 `globalConfig` 注入（expense `clients/index.ts:24-42`，notice `:23-40`，release `:16-30`）。
- observai：**完全手写的 fetch 客户端**（`core/clients/account/index.ts:116-135`），同样打 `/gateway/verify`（:210）与 `/permission/operation/register`（:242），但用 `auth.signToken` 签服务凭证放 **header**（:121-127）。

### 2.3 判定

**端点一致、请求体字段一致、响应信封一致** → 抽一个内置 HTTP 客户端**可行**。
但「一致到可以完全内置」**不成立**，三处必须留给各仓：

1. **配置字段名不一致**：
   - expense：`account.public.serviceUrl` + `account.private.secretKey/secretValue` + `enabled`（`modules/system/config/schema.ts:8-23`）
   - notice：`account.public?.serviceUrl` + `account.private?.secretKey/secretValue` + `enabled`（`config/global-config.ts:16-24`）
   - release：**扁平** `account.serviceUrl` + `account.accessKey/secretKey`（`modules/system/config/schema.ts:8-12`）
   - observai：**env** `ACCOUNT_SERVICE_URL/ACCOUNT_ACCESS_KEY/ACCOUNT_SECRET_KEY`（`config/config.ts:23-30`）
   → 内置客户端要么统一读一种形状（需各仓改配置），要么把「取 baseUrl/凭证」作为注入点。
2. **错误码映射每家不同**（见 §1 ⑥ 列）：release **没有** `SECURITY_CODE_REQUIRED` 分支；expense 把一切非常规错归 `EXTERNAL_SERVICE_ERROR`；observai 用 `EXTERNAL_API_ERROR` 且额外有 `USER_SUSPENDED`。**旧稿承诺的「完整错误码映射统一行为」与现状不符**，必须逐仓裁定，不能直接内置。
3. **observai 的传输语义不同**：签名放 header、走 env 配置，并且 `verifyEmployeeApiKey` 复用 `/gateway/verify` + `accessControls:['NoLoginRequired']`（clients/account:290-294）做「员工 API Key」，这是 **auth 中间件之外**的调用（属 §11-3 网关协议场景）。

**结论**：内置可覆盖的只有**「传输 + 信封解析」**；**baseUrl/凭证来源** 与 **错误码映射** 必须留给各仓。现行落点是各仓在 service 单元实现 `AuthService` 并 `override: 'auth'`（地址与凭证来自它 `uses` 的 config / client），框架固定调用点与错误归类（`../design.md` §5.2）。

---

## 3. Q2 —— 旧稿的 `verify` 签名为何不够（已作废的形态）

当时的草案只给了 `verify(input)` 这一个入口，且 `VerifyInput` / `VerifyResult` 从未定义。对照真实实现，缺口四处：

1. **两个类型悬空**：全文只命中一处引用，没有定义体，字段无从确认。
2. **调用点漏了 `token` / `apiKey`**。四家下游构造 body 都必须有 `token`/`apiKey`（expense `getGatewayVerifyRequest` :152-172；notice :122-142；release :104-124；observai clients/account:213-220），草案的调用点列举里没有这两项。
3. **返回值漏了 `id`**。四家下游都写 `request.id = verifyResult.data.data.id`（expense :309；notice :311；release :236；observai auth :164 写 `request.user/token`，`id` 在 client 内部）。
4. **无法表达「系统错误 vs 用户错误」的区分**。现状里「account 不可达 / 非 JSON / HTTP≥400 且无 error body」全部映射成系统错误（expense:200-215 `createGatewaySystemError`；notice 同；observai `throwAccountError`），单入口签名表达不了。

**结论**：单入口的 `verify` 不够用，该形态已被摒弃。现行 `AuthService` 把「校验」与「权限操作注册」拆成两个方法，并给出显式的入参/返回类型（`../design.md` §5.2）。

---

## 4. Q3 —— 工厂式 auth 单元为何被否决

当时的草案想用一个 `check` 闭包承载 account 的全部鉴权逻辑。四处事实决定了它不成立：

1. **前提错误**：GitHub OAuth 与 LDAP **不在 auth 中间件里**。它们是 account 的**普通路由**：
   - `modules/auth/oauth2/router.ts:46` `GET /auth/github/sign-in`、`:64` `/auth/github/callback`，`accessControls:['NoLoginRequired']`；
   - `modules/auth/ldap/router.ts:46` `POST /auth/ldap/sign-in`，`accessControls:['NoLoginRequired']`。
   `plugins/auth/auth.ts` 全程只做 `gateway.verify`（token/API Key/安全码/权限）——**没有** OAuth/LDAP 分支。
2. **API Key / 安全码 / 权限确实在 gateway.verify 内**（`helpers/gateway/gateway.ts`：`parseApiKey` :184、`verifySecurityCode` :284、`verifyPermission` :263），这部分本可由工厂承载。
3. **依赖超出中间件 ctx**：account 的鉴权需要 8 个 service + cache（`plugins/auth/auth.ts:19-29`；装配处 `app.ts:250-254` `createAuth({...serviceMap, cache, mode})`），而当时的中间件 ctx 不含 services。
4. **闭包/时序冲突**：工厂在 `server.ts` **顶层**调用（当时 db/redis/globalConfig 都还不存在），而 services 是在 `services: (ctx)=>S` 运行时回调里创建的。顶层闭包抓不到 services；改在内部现建又与单例/dispose 归属冲突。

**结论**：工厂式 `check` 无法承载 account 全部逻辑，**已否决**。现行做法是各仓在 service 单元实现 `AuthService` 并 `override: 'auth'`（account 自身用进程内实现，不绕 HTTP 回自己）；见 `../design.md` §4.6 / §5.2 / §10.1-20。

---

## 5. Q4 —— 『无法默认化』清单

| # | 行为 | 证据 | 为何无法默认化 |
|---|---|---|---|
| 1 | account 多域名 cookie 写入 `setAuthCookie` | `plugins/cookie.ts:47-71`（按 `request.hostname` 逐级 set-cookie 到 `.tld`/`.sub.tld`） | 提供方专属 + 依赖运行时 hostname；下游不需要 |
| 2 | release 的 skip 条件 | `release/.../auth.ts:163-165`：`NoLoginRequired && !getAccountServiceConfig()?.serviceUrl` 才 skip | 与 expense/notice「含 NoLoginRequired 即 skip」**相反**；且无 OPTIONS/unmatched skip |
| 3 | release 缺 `SECURITY_CODE_REQUIRED` 分支 | 对比 expense:293 / notice:293，release 无对应 case | 会把「需安全码」降级成 `AUTH_FAILED`，语义丢失 |
| 4 | notice `SYSTEM_NOT_INITIALIZED` 前置拦截 | `notice/.../auth.ts:219-256`（`isAccountServiceConfigured()`；未配置 → 400） | 可默认化（内置客户端能读 globalConfig），但**语义必须保留**，不能吞成 500 |
| 5 | observai 路由级 `skipAuth` + `test` mode | `observai/core/.../auth.ts:22,157,168` | 属网关协议场景（§11-3 已声明不纳入框架） |
| 6 | observai 服务凭证签名 + env 配置 | `core/clients/account/index.ts:116-135`、`config/config.ts:23-30` | 与生成客户端路径并存，内置客户端需兼容两种配置源 |
| 7 | account 的鉴权需 8 services + cache | `plugins/auth/auth.ts:19-29`、`app.ts:250-254` | 见 §4：依赖超出中间件 ctx，必须由 client 单元 + 进程内实现承载 |

> 附：**expense 无 `!routeOptions.url` 跳过**（对比 notice:240、account:179）→ 未匹配路由会因 `expectOperationIdFromRequest` 抛错，可能把 404 变 500（notice 的 `auth.test.ts:30-37` 正是为此修的回归）。这是**现状 bug**，统一为「跳过未匹配」已写入现行 plugin 的固定语义。

---

## 6. 『无证据 / 未能确认』清单

1. **hey-api 包装返回的确切泛型**：从用法（`verifyResult.response.status`、`verifyResult.data.data.user`、`verifyResult.error.status`）可推断为 `{response, data, error}`，但**未逐字核对** `sdk.gen.ts` 的 `GatewayVerifyResponses` 映射细节。
2. **observai 鉴权的装配点**：本次未核对其 core 应用的注册代码（是否走 `mode`/`skipAuth` 全局）——**未确认**。
3. **account 的配置键名**：account 作为提供方没有 `globalConfig.account`（`config/global-config.ts` 无该键），其 cookieNames 取自 `globalConfig.server.cookieNames ?? ['token']`（`config/global-config.ts:265`）——已确认；四家下游则是**硬编码读 `cookie.token`**，与 account 不一致，迁移时需补。
4. **`docPath` 自动带 `NoLoginRequired`**：旧稿承诺，但**五家现状都没有 docPath 处理**（只有 `/reference` 的 `routeAccessControlsPatch`）。属**新增行为**，无现状证据。

---

## 7. verdict 摘要

1. **端点同、传输与映射不同**：四家下游都打 `POST /gateway/verify` + `POST /permission/operation/register`，请求体与响应信封一致；但 expense/notice/release 用生成客户端、observai 用手写 fetch，且**配置字段名（4 种）与错误码映射（4 套）各不相同** → 可内置的只有「传输 + 信封」。
2. **单入口 `verify` 不够用**：当时缺 `token`/`apiKey`、缺 `id`，也区分不了系统错误与用户错误；现行 `AuthService` 已把这两件事拆成两个方法并给全类型。
3. **工厂式 `check` 前提错误**：GitHub OAuth / LDAP 是 `NoLoginRequired` 普通路由，不在 auth 中间件里；account 的鉴权需要 8 services + cache，超出中间件 ctx。
4. **默认化边界**：可内置的 = cookie 解析 + token/apikey 抽取 + `OPTIONS`/未匹配/`NoLoginRequired`/`docPath` skip + 权限注册骨架；**必须外置**的 = release 的 skip 与缺失分支、notice 的 `SYSTEM_NOT_INITIALIZED`、account 多域名 cookie、observai 网关协议场景。
5. **内置实现的成立条件**：配置形状与错误码映射必须在仓内定死（现行落点是同名（`auth`）、带 `override: 'auth'` 的 service 单元里的 `AuthService` 实现），否则内置默认值会与 release / observai 的现状冲突。
