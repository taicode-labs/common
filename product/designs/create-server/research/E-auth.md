# 调研 E：auth 中间件现状

> 目标：裁定 `auth` 插件能否内置 account HTTP 客户端作为默认实现。
> 依据：`common/product/designs/create-server-v2/design.md` §3.2 / §5.9 / §11-2 + 五仓只读代码。
> 方法：只读代码，不改任何仓库。所有 file:line 相对 `/home/openclaw/Project/taicode/<repo>/packages/<pkg>/source/`。

---

## 0. 结论速览（TL;DR）

| 问题 | 裁定 |
|---|---|
| **Q1** 四家下游调的是否同一端点？ | **是同一端点**（`POST /gateway/verify`、`POST /permission/operation/register`），**请求/响应 JSON 形状一致**，但**客户端传输层与配置字段名不一致**。抽一个内置客户端**技术上可行**，但必须把「配置读取」和「错误码映射」拆出去给各仓。 |
| **Q2** ~~`createAuthMiddleware({ verify })` 的 `verify` 签名是否够用？~~（该选项已删除，见 `design.md` §10-24） | **不够 / 文档欠定义**。`VerifyInput`、`VerifyResult` 在 design.md 里**从未定义**（只被引用一次）；调用点漏了 `token/apiKey`，返回类型漏了 `id`，且无法表达「account 不可达 / 非 JSON / 4xx 无 error body」这类**系统错误与用户错误的区分**。—— 这正是后来改用 `AuthClient` 契约（`verify` / `registerPermissionOperations`，实现方自己抛标准错误）的原因。 |
| **Q3** 工厂式 auth 单元（`createProviderAuthMiddleware({ check })`，**已从设计中删除，见 §10-15**）能否承载 account 全部逻辑？ | **不能承载 → 已否决，工厂已删除**；改用 **`AuthClient` 契约**作为唯一校验注入点（插件侧 `ctx.app.register(authPlugin, { client })`，`design.md` §10-23 / §10-24）。原「部分能、前提是错的」的**坑点清单保留**（那正是选「实现方注入」而不是另立骨架的理由）：GitHub OAuth 与 LDAP **根本不在 auth 中间件里**（它们是普通路由）；`check` 的入参 `ctx` 是 `MiddlewareContext`，**不含 `services`**，而 account 的 gateway.verify 需要 8 个 service + cache —— 存在**闭包/时序**问题。 |
| **Q4** 有没有『无法默认化』的行为？ | **有**，见 §5：account 多域名 cookie 写入、release 的 skip 条件与错误分支缺失、notice 的 `SYSTEM_NOT_INITIALIZED` 前置拦截、observai 的 `skipAuth`/服务凭证签名/本地缓存。 |

---

## 1. 逐仓提取表

| | account (`plugins/auth/auth.ts`) | expense (`plugins/auth.ts`) | notice (`plugins/auth.ts`) | release (`plugins/auth.ts`) | observai (`core/plugins/auth/auth.ts`) |
|---|---|---|---|---|---|
| **① 鉴权来源** | **直查本地**（进程内 `createGateway().verify`，无 HTTP） | HTTP 调 account（hey-api 生成客户端 `gatewayVerify`） | HTTP 调 account（生成客户端） | HTTP 调 account（生成客户端） | HTTP 调 account（**手写 fetch** + 服务凭证 JWT） |
| **② 校验流程与依赖** | `onRequest`(auth.ts:172)：`extractAuthFromRequest`(header `Bearer`→`token`/`apikey-`→`apiKey`；兜底 `cookie.token`) → `getGatewayVerifyRequest` → `gateway.verify(createContext(request), req)`(auth.ts:183-186)。依赖：8 个 service + `cache` + `globalConfig`(cookieNames) | `preValidation`(:224)；`@fastify/cookie`；`extractTokenFromRequest`(header 优先→cookie)；依赖 `@root/clients/account`(`gatewayVerify`) + `@errors`；baseUrl/interceptor 在 `clients/index.ts` 由 globalConfig 注入 | `preValidation`(:232)；`@fastify/cookie`；`extractTokenFromRequest`；依赖 `clients/account` + `getAccountServiceConfig()` + `@errors` | `onRequest`(:160)；`@fastify/cookie`(:159)；`extractTokenFromRequest`；依赖 `clients/account` + `getAccountServiceConfig()` + `@errors` | `onRequest`(:150)；`extractAuthFromRequest`；依赖 `@clients/account`(**手写**) + `loadAccountIntegrationConfig()`(env) + `@errors`；另有本地 LRU 缓存 |
| **③ 权限注册（onReady）** | `extractPermissionOperations(app.swagger())`(:193) → `permissionService.registerPermissionOperation({service:'account',version,operations})`(:196-200)；**门控 `mode !== 'openapi-build'`** | `extractPermissionOperations(app.swagger())`(:318) → `registerPermissionOperation({body:{service:'expense',version,operations}})`(:321-329)；门控 `mode !== 'openapi-build'`(:315) | 同结构，`service:'notice'`；门控 `mode !== 'openapi-build'` | 同结构，`service:'release'`；门控 `mode !== 'openapi-build'` | `extractPermissionOperations(app.swagger())`(:169) → `registerPermissionOperations(version, operations)`(:173)；门控 `mode !== 'openapi-build' && mode !== 'test'` |
| **④ skip 规则** | `OPTIONS`(:174)；`!routeOptions.url`(:179)；`/reference` 经 `routeAccessControlsPatch` 加 `NoLoginRequired`(:83-86)。**不在中间件层 skip `NoLoginRequired`**（交给 gateway 内部处理） | `OPTIONS`(:226)；`accessControls` 含 `NoLoginRequired`(:231)。**无** `!routeOptions.url` 跳过 → 潜在把 404 变 500 | `OPTIONS`(:236)；`!routeOptions.url`(:240)；含 `NoLoginRequired`(:245)；**未初始化时** `SYSTEM_NOT_INITIALIZED` 400(:250-256) | **仅当** `NoLoginRequired` **且** account 未配置 serviceUrl 才 skip(:163-165)。**无** OPTIONS skip、**无** unmatched skip | `OPTIONS`(:152)；`!routeOptions.url ‖ config.skipAuth`(:157) |
| **⑤ accessControls 取值** | `'NoLoginRequired' \| 'IgnorePermission' \| 'RequiredSecurityCode'`(:32) | 同三值(:24-28) | 同三值(:26-30) | 同三值(:45) | 同三值（`AccountAccessControl`，clients/account:36） |
| **⑥ 错误码映射** | 内部抛 `UserError`/`SystemError`（GatewayUserError: `AUTH_FAILED`/`INVALID_INPUT`/`INVALID_TOKEN`/`SECURITY_CODE_REQUIRED`/`PROHIBITED_BY_PERMISSION`，gateway.ts:21-25） | `INVALID_TOKEN`/`AUTH_FAILED`/`SECURITY_CODE_REQUIRED`/`PROHIBITED_BY_PERMISSION` → `UserError`；其余 → `SystemError('EXTERNAL_SERVICE_ERROR')`(:209)；`response==null` → `EXTERNAL_SERVICE_ERROR` | `UNKNOWN_ERROR`/`NOT_IMPLEMENTED` → `SystemError`(:272,278)；四类凭证错 → `UserError`(:288-301)；其余 → `SystemError('UNKNOWN_ERROR')`(:304)；另有 `SYSTEM_NOT_INITIALIZED` | `UNKNOWN_ERROR`/`NOT_IMPLEMENTED` → `SystemError`(:174,184)；`INVALID_TOKEN`/`AUTH_FAILED`/`PROHIBITED_BY_PERMISSION` → `UserError`；其余 → `UserError('AUTH_FAILED')`。**无 `SECURITY_CODE_REQUIRED` 分支** | `toUserError`：`AUTH_FAILED`/`INVALID_TOKEN`→`AUTH_FAILED`；`SECURITY_CODE_REQUIRED`/`PROHIBITED_BY_PERMISSION`/`USER_SUSPENDED`/`INVALID_INPUT` 各自映射；其余 → `throwAccountError('EXTERNAL_API_ERROR')`(clients/account:197-236) |
| **⑦ 行数** | `auth.ts` **207** + `plugins/cookie.ts` **80** | **346** | **349** | **270** | `auth.ts` **180** + `clients/account/index.ts` **317** |
| **⑧ 请求/响应契约** | 无 HTTP；但对**外暴露**下两项端点（见 §2） | `POST /gateway/verify` body `{token, service:'expense', operation, store, accessControls, requestContext{ip,id,ips,referrer,userAgent}}`；`POST /permission/operation/register` body `{service,version,operations}` | 同上，`service:'notice'` | 同上，`service:'release'` | `POST /gateway/verify` body `{token,apiKey,service:'observai',operation,store,accessControls,requestContext}` + header `Authorization: Bearer <服务凭证签名 JWT>`(clients/account:116-135)；`POST /permission/operation/register` body `{service,version,operations}` |

---

## 2. Q1 —— 端点/契约是否同一？能否内置？

### 2.1 服务端契约（account 提供方）

- `POST /gateway/verify`：`modules/gateway/router.ts:40`，`accessControls:['NoLoginRequired']`，body schema = `GatewayVerifyRequestSchema`（`helpers/gateway/gateway.ts:44-53`）：
  `{ token?, apiKey?, service(!empty), operation(!empty), store?(record), accessControls?(enum[3]), requestContext?{ip,referrer,userAgent,id,ips[]} }`。
  响应 = `createSuccessResponse(result)`，即统一信封 `{status,message,data:{id,user?,token?}}`（`modules/gateway/schema.ts` `GatewayVerifyResultSchema`）。
- `POST /permission/operation/register`：`modules/permission/router.ts:77`，body `{service,version,operations}`，返回信封。

### 2.2 四家下游调用

- expense/notice/release：**同一份 hey-api/openapi-ts 生成客户端**，`sdk.gen.ts` 里 `gatewayVerify` 走 `.post`（expense `sdk.gen.ts:1001`），`registerPermissionOperation`（:1749）；baseUrl + 服务凭证 interceptor 在 `clients/index.ts` 里按 `globalConfig` 注入（expense `clients/index.ts:24-42`，notice `:23-40`，release `:16-30`）。
- observai：**完全手写的 fetch 客户端**（`core/clients/account/index.ts:116-135`），同样打 `/gateway/verify`（:210）与 `/permission/operation/register`（:242），但用 `auth.signToken` 签服务凭证放 **header**（:121-127）。

### 2.3 判定

**端点一致、请求体字段一致、响应信封一致** → 抽一个内置 HTTP 客户端**可行**。
但「一致到可以完全内置」**不成立**，三处必须外置：

1. **配置字段名不一致**：
   - expense：`account.public.serviceUrl` + `account.private.secretKey/secretValue` + `enabled`（`modules/system/config/schema.ts:8-23`）
   - notice：`account.public?.serviceUrl` + `account.private?.secretKey/secretValue` + `enabled`（`config/global-config.ts:16-24`）
   - release：**扁平** `account.serviceUrl` + `account.accessKey/secretKey`（`modules/system/config/schema.ts:8-12`）
   - observai：**env** `ACCOUNT_SERVICE_URL/ACCOUNT_ACCESS_KEY/ACCOUNT_SECRET_KEY`（`config/config.ts:23-30`）
   → 内置客户端要么统一读一种形状（需各仓改配置），要么把「取 baseUrl/凭证」作为注入点。
2. **错误码映射每家不同**（见 §1 ⑥ 列）：release **没有** `SECURITY_CODE_REQUIRED` 分支；expense 把一切非常规错归 `EXTERNAL_SERVICE_ERROR`；observai 用 `EXTERNAL_API_ERROR` 且额外有 `USER_SUSPENDED`。**design §5.9 承诺「完整错误码映射」是统一行为，与现状不符**，需明确以谁为准。
3. **observai 的传输语义不同**：签名放 header、走 env 配置、并且 `verifyEmployeeApiKey` 复用 `/gateway/verify` + `accessControls:['NoLoginRequired']`（clients/account:290-294）做「员工 API Key」，这是 **auth 中间件之外**的调用（属 §11-3 网关协议场景）。

**结论**：内置客户端可以做**「传输 + 信封解析」**，但 **baseUrl/凭证来源** 与 **错误码映射** 必须参数化 —— 即 `auth` 插件（`AuthClient` 作为 `services.auth` 产出、由框架预设交给插件）的「默认实现」只能是「读统一配置形状 + 返回规范化结果」，各仓仍要贡献 `mapError` 之类的东西。

---

## 3. Q2 —— `verify` 签名是否够用？

> 注记（补充）：以下 §5.9 及其行号针对旧稿 `create-server-v2/design.md`，已随多轮改稿漂移而**失效**；现行 `design.md` §5.2 / §5.2.1 已补齐 `AuthVerifyInput` / `AuthVerifyResult` 等契约，故「`VerifyInput` 悬空引用」一条已随之消解。本文其余内容按原样保留。

design §5.9 的原始声明（design.md:770-780）：

```ts
verify?: (input: VerifyInput & { ctx: MiddlewareContext }) => Promise<VerifyResult>
```
调用点（design.md:782，§5.9 默认表内）：`verify({service, operation, store, accessControls, requestContext})`。

**对照真实实现，缺口四处：**

1. **`VerifyInput` / `VerifyResult` 在 design.md 中从未定义**。全文 grep 只命中 `design.md:773` 一处引用（`verify?: (input: VerifyInput & { ctx: MiddlewareContext }) => Promise<VerifyResult>`），无类型定义。**「无证据」**：无法确认它们是否在 v1 或其他仓存在。
2. **调用点漏了 `token` / `apiKey`**。四家下游构造 body 都必须有 `token`/`apiKey`（expense `getGatewayVerifyRequest` :152-172；notice :122-142；release :104-124；observai clients/account:213-220）。§5.9 的调用点列举里**没有**这两项。要么 `verify` 自己从 `request` 再抽一次（但 §5.9 明确只给它 `VerifyInput`，不给 `request`），要么 `VerifyInput` 隐含它们 —— **两说，文档矛盾**。
3. **`VerifyResult` 漏了 `id`**。四家下游都写 `request.id = verifyResult.data.data.id`（expense :309；notice :311；release :236；observai auth :164 写 `request.user/token`，`id` 在 client 内部）。design §5.9 只提 `decorateRequest('user'/'token')`，**没提 `id`**。
4. **无法表达「系统错误 vs 用户错误」的区分**。现状里「account 不可达 / 非 JSON / HTTP≥400 且无 error body」全部映射成 **SystemError**（expense:200-215 `createGatewaySystemError`；notice 同；observai `throwAccountError`）。若 `verify` 只 `Promise<VerifyResult>`，则这套分类要么塞进 `verify` 内部（**违反「common 只提供机制、权限与策略留各仓」的不变量**），要么塞进 `VerifyResult` 的判别联合（design 未给）。

**结论**：**不够用**。至少需要：`VerifyInput` 含 `token/apiKey/service/operation/store/accessControls/requestContext`；`VerifyResult` 为判别联合，能同时表达 `{ok:true,id,user?,token?}` 与 `{ok:false,kind:'user'|'system',code,message,status?,cause?}`。这些**当前 design 均缺**。

---

## 4. Q3 —— 工厂式 auth 单元能否承载 account 全部逻辑？

> 注：本节讨论的工厂式 auth 单元（即原 `createProviderAuthMiddleware({ check })`）**已从设计中删除（§10-15）**；下列分析作为「为何改用注入 `AuthClient`、而不是另立一套骨架」的论据保留。现行做法：account 在 `services` 工厂里产出 `auth: createAccountAuthClient(ctx)`，由框架预设交给内置 `auth` 插件（业务不注册，`../design.md` §10-38）。

design §5.9（旧稿 `design.md:789-793`，行号已失效，仅存论点）：

```ts
check: (input: { ctx: MiddlewareContext; request: FastifyRequest }) => Promise<AuthResult>
```

**四点：**

1. **前提错误**：GitHub OAuth 与 LDAP **不在 auth 中间件里**。它们是 account 的**普通路由**：
   - `modules/auth/oauth2/router.ts:46` `GET /auth/github/sign-in`、`:64` `/auth/github/callback`，`accessControls:['NoLoginRequired']`；
   - `modules/auth/ldap/router.ts:46` `POST /auth/ldap/sign-in`，`accessControls:['NoLoginRequired']`。
   `plugins/auth/auth.ts` 全程只做 `gateway.verify`（token/API Key/安全码/权限）——**没有** OAuth/LDAP 分支。所以「`check` 要含 GitHub OAuth、LDAP 分支」的命题**不成立**：这些应随 `routers` 走，不进 `check`。
2. **API Key / 安全码 / 权限确实在 gateway.verify 内**（`helpers/gateway/gateway.ts`：`parseApiKey` :184、`verifySecurityCode` :284、`verifyPermission` :263），可由 `check` 覆盖。
3. **`ctx` 不含 `services`**：`MiddlewareContext`（design.md:372-378）= `{config, log, db, redis?, cache, globalConfig}`，**没有 services**。account 的 `createAuth` 需要 8 个 service + cache（`plugins/auth/auth.ts:19-29`；装配处 `app.ts:250-254` `createAuth({...serviceMap, cache, mode})`）。
4. **闭包/时序冲突**：工厂式 auth 单元在 `server.ts` **顶层**调用（design §5:601 明确「工厂在顶层调用，db/redis/globalConfig 都还不存在」）。而 account 的 services 是在 `services: (ctx)=>S` **运行时回调**里创建的（design.md:313-314）。顶层 `check` 闭包**抓不到** services；若改成在 `check` 内部现建 services，则与框架的 `services` 生命周期/单例冲突（重复建、dispose 归属混乱）。**该工厂（`createProviderAuthMiddleware({ check })`）已从设计中删除（§10-15）**；现行做法是在 `assemble` 里 `ctx.app.register(authPlugin, { client })`，client 即唯一的校验注入点（`AuthClient`）——插件体执行时即可拿到框架注入的 `ctx`，需要运行时数据的单元在注册期从 `ctx` 读取，上述闭包/时序冲突随之消解。

**结论**：`check` 入参**不能**直接承载 account 全部逻辑。需要二者之一：
- `MiddlewareContext` 增加 `services`（或 `check` 收到 `InitServicesContext` 形状），**或**
- 明确「account 自己用 `services` 钩子建 gateway，`check` 通过闭包共享同一实例」并规定工厂/服务的构造次序。

> 裁定（现行口径）：上述工厂及其 `check` 入参**已从设计中删除（§10-15）**，上面两种补法均**不采纳**。account 改用注入 `AuthClient`（作为 `services.auth` 产出，框架预设交给内置 `auth` 插件，`../design.md` §5.2.2 / §10-38）；本节的坑点清单仅用于说明「为何不另立骨架」。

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
| 7 | account `check` 需 8 services + cache | `plugins/auth/auth.ts:19-29`、`app.ts:250-254` | 见 Q3：`ctx` 无 services，存在次序冲突 |

> 附：**expense 无 `!routeOptions.url` 跳过**（对比 notice:240、account:179）→ 未匹配路由会因 `expectOperationIdFromRequest` 抛错，可能把 404 变 500（notice 的 `auth.test.ts:30-37` 正是为此修的回归）。这是**现状 bug**，内置化时应统一为「跳过未匹配」。

---

## 6. 『无证据 / 未能确认』清单

1. **`VerifyInput` / `VerifyResult` / `AuthResult` 的定义**：design.md 全文未给出结构（仅 §5.9 引用），v1 文档与代码均未在本次范围内检索到定义文件。**未能确认**其字段。
2. **hey-api 包装返回的确切泛型**：从用法（`verifyResult.response.status`、`verifyResult.data.data.user`、`verifyResult.error.status`）可推断为 `{response, data, error}`，但**未逐字核对** `sdk.gen.ts` 的 `GatewayVerifyResponses` 映射细节。
3. **observai `createAuth` 的装配点**：本次未核对其 core 应用的注册代码（是否走 `mode`/`skipAuth` 全局）——**未确认**。
4. **account 的 `account` 自身配置键名**：account 作为提供方没有 `globalConfig.account`（`config/global-config.ts` 无该键），其 cookieNames 取自 `globalConfig.server.cookieNames ?? ['token']`（`config/global-config.ts:265`）——已确认，但**design §5.9 说默认读 `globalConfig.server.cookieNames`**：与 account 一致，与四家下游「硬编码读 `cookie.token`」（无 cookieNames 支持）**不一致**，下游需补。
5. **`docPath` 自动带 `NoLoginRequired`**：design §5.9 承诺，但**五家现状都没有 docPath 处理**（只有 `/reference` 的 `routeAccessControlsPatch`）。属**新增行为**，无现状证据。

---

## 7. 5 条以内 verdict 摘要（给主会话）

1. **端点同、传输与映射不同**：四家下游都打 `POST /gateway/verify` + `POST /permission/operation/register`，请求体与响应信封一致；但 expense/notice/release 用生成客户端、observai 用手写 fetch，且**配置字段名（4 种）与错误码映射（4 套）各不相同** → 内置 `auth` 插件只能内置「传输 + 信封」，**配置读取与错误映射必须参数化**。
2. **`verify` 签名不够用**：`VerifyInput`/`VerifyResult` 在 design 中未定义；调用点漏 `token/apiKey`、返回漏 `id`，且无法区分「系统错误 vs 用户错误」——需补判别联合。
3. **`check` 前提错误**：GitHub OAuth / LDAP 不在 auth 中间件里（是 `NoLoginRequired` 普通路由），不该塞进 `check`；且 `MiddlewareContext` 不含 `services`，account 的 gateway 需要 8 services + cache，存在**闭包/时序冲突**。
4. **默认化边界**：可分内置的 = cookie 解析 + token/apikey 抽取 + `OPTIONS`/未匹配/`NoLoginRequired`/`docPath` skip + 权限注册骨架 + 统一错误码表；**必须外置**的 = release 的 skip 与缺失分支、notice 的 `SYSTEM_NOT_INITIALIZED`、account 多域名 cookie、observai 网关协议场景。
5. **§11-2 倾向可成立但需限定**：「内置 HTTP 实现作为默认值」**可以**，但前提是先把①配置形状②错误码映射③provider 侧 services 注入三点在 design 里定死；否则内置默认值会与 `release/observai` 现状冲突。
