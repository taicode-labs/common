# 调研 B：cors / cookie / schema / auth / rate-limit

范围：`account`、`expense`、`notice`、`release` 四个服务仓的 `packages/server/source/plugins/`。
目标：为抽 `@taicode/common-server/app` 的 `defineServer()` 定基准。

> 行号均来自当前工作区文件（`cat -n` 实测）。所有四个仓均为**只读**，本次未改动任何服务仓文件。

---

## 1. 汇总：最佳实现是哪家

| 维度 | 最佳实现 | 一句话理由 |
|---|---|---|
| cors | **notice** | 唯一一个消费 `cors.enabled/origins` 配置的（`notice/plugins/cors.ts:9-19`）；另外三家手里有同样的配置函数却永远 `origin:true` |
| cookie | **account**（独占） | 只有 account 会签发认证 cookie（多级域名 + 多 cookie 名）；另外三家只读 `request.cookies.token` |
| schema | **account**（结构最优） | 只有它把 zod compiler 抽成可测试插件；另外三家在 `app.ts` 内联同样两行，**语义等价** |
| rate-limit | **account**（独占，但需去重） | 唯一有路由级限流插件；另外三家**完全无限流**。account 的 `rate-limiter.ts/memory-store.ts/types.ts` 与 `@taicode/common-server` 已发布版本重复 |
| auth（鉴权中心侧） | **account** | 它是 provider：本地 gateway、支持 API Key、权限/安全码/缓存全在此 |
| auth（下游业务侧） | **notice** | 下游里唯一同时有 OPTIONS 跳过、未匹配路由守卫、未初始化语义、最完整错误码映射 |

**差多少**：account 约领先一整个版本；notice 紧随其后（只差 apiKey 那一条）；expense 中等（缺未匹配路由守卫、无限流）；**release 明显最落后**（auth 无任何守卫、缺 `SECURITY_CODE_REQUIRED` 映射、无 `response==null` 判空、无限流）。

---

## 2. 文件矩阵

| 文件 | account | expense | notice | release |
|---|---|---|---|---|
| `cors.ts` | ✅ `plugins/cors.ts` | ✅ | ✅ | ✅ |
| `cookie.ts` | ✅ `plugins/cookie.ts` | ❌ | ❌ | ❌ |
| `schema.ts` | ✅ `plugins/schema.ts` | ❌（内联 `app.ts:389-390`） | ❌（内联 `app.ts:163-164`） | ❌（内联 `app.ts:60-61`） |
| `rate-limit/`（7 文件） | ✅ `plugins/rate-limit/` | ❌ | ❌ | ❌ |
| `auth` | ✅ **目录** `plugins/auth/{index.ts,auth.ts,auth.test.ts}` | ✅ 单文件 `auth.ts`（+`auth.test.ts`） | ✅ 单文件 `auth.ts`（+`auth.test.ts`） | ✅ 单文件 `auth.ts`（+`auth.test.ts`） |
| `openapi.ts` | ✅ | ✅ | ✅ | ✅（本次不在范围） |

补充事实（非 plugins 目录但强相关）：

- **cors 配置函数四家都有**：`account/.../config/global-config.ts:285,292`、`expense:186,193`、`notice:171,175`、`release:132,139`；实现完全一致（`cors?.origins ?? []` / `cors?.enabled ?? false`）。
- **cookie 读取**（下游三家）：都在 auth 里 `app.register(fastifyCookie, { hook: 'onRequest' })`——`expense/plugins/auth.ts:223`、`notice:231`、`release:159`。
- **`getCookieNames()`**：`account/.../config/global-config.ts:264-265`（默认 `['token']`）。
- **限流错误码**：`expense`/`notice` 的 `errors.ts` **没有** `TOO_MANY_REQUESTS`；`release/errors.ts:52` 有定义但**从未使用**。
- **common 已有**：`@taicode/common-server` 已发布 3.7.x，含 `rate-limiter/{rate-limiter,memory-store,redis-store,types}`；account 用的 `RedisRateLimitStore` 来自它（`account/.../app.ts:8`）。本地 `common` 仓 source 停留在 `3.1.0`，**尚无 `app/` 与 `redis-store.ts`**（待确认：本地仓是否落后于已发布版）。

---

## 3. 逐文件差异表（带分类）

分类定义：**有意**＝业务确实需要；**滞后**＝别的仓改进了它没同步；**等价**＝只是写法不同、无语义差别。

### 3.1 `cors.ts`

| 仓 | 关键实现 | 分类 |
|---|---|---|
| account | `origin: true, credentials: true`（`cors.ts:6-8`） | **滞后**（有配置函数不用） |
| expense | 同上，多 `await` + `{ name: 'expense-cors' }`（`cors.ts:6-8`） | **滞后**（同上）；与 account 之间是**等价** |
| notice | `origin(origin, cb)`：`!isCorsEnabled() \|\| !origin` → 放行；否则只放行 `getCorsOrigins()` 内的源（`cors.ts:9-19`） | **有意改进（基准）** |
| release | `origin: true, credentials: true`（`cors.ts:6-8`） | **滞后** |

关键代码（notice，唯一消费配置的）：
```ts
// notice/packages/server/source/plugins/cors.ts:10-17
origin(origin, callback) {
  if (!isCorsEnabled() || !origin) { callback(null, true); return }
  callback(null, getCorsOrigins().includes(origin))
},
```
注意事项：`isCorsEnabled()` 默认 `false`（`notice/global-config.ts:175-177`），因此**notice 默认也是全放行**——它领先的是「配置生效」，不是「默认收紧」。用 `credentials: true` + 反射任意源，本身就是需要收敛的点，抽到 common 时应做成显式选项。

### 3.2 `cookie.ts`（仅 account）

| 点 | 证据 | 分类 |
|---|---|---|
| 注册 `fastifyCookie` `{hook:'onRequest'}` | `cookie.ts:42` | 有意（account 签发，下游只读） |
| `setAuthCookie` 装饰 reply | `cookie.ts:8,44` | 有意 |
| 默认 `httpOnly=true`、`path='/'` | `cookie.ts:50-57` | 有意 |
| 从 hostname 推导所有父级域名并逐层写 cookie（`.taicode.app` → `.service.taicode.app`） | `cookie.ts:16-38,64-75` | 有意（跨子域登录） |
| cookie 名来自 `getCookieNames()`（默认 `['token']`） | `cookie.ts:47` + `global-config.ts:264-265` | 有意 |
| 下游三家从不写 cookie，仅在 auth 内注册 `fastifyCookie` 读 `request.cookies.token` | `expense/auth.ts:223`、`notice:231`、`release:159`；全仓 grep `setCookie` 仅命中 account | **有意差异**，非欠债 |

**发现的真实缺口（account 自身）**：`setAuthCookie` 未设 `sameSite` / `secure` 默认值，而所有调用点也只传 `expires`：

```
account/.../modules/auth/basic/router.ts:86-88   reply.setAuthCookie(token, { expires: ... })
account/.../modules/auth/basic/router.ts:198-200 reply.setAuthCookie('', { expires: new Date() })   // 登出
account/.../modules/auth/email/router.ts:193     reply.setAuthCookie(token, { expires: ... })
account/.../modules/auth/cross/router.ts:115     reply.setAuthCookie(token, { expires: ... })
```
→ 抽 common 时应补 `sameSite`/`secure` 策略（可配置）。

### 3.3 `schema.ts`

| 仓 | 实现 | 分类 |
|---|---|---|
| account | `createSchemaHandler()`：`setValidatorCompiler/serializerCompiler`（`schema.ts:5-10`） | **基准（结构）** |
| expense | 内联同样两行（`app.ts:389-390`） | **等价/漂移** |
| notice | 内联（`app.ts:163-164`） | **等价/漂移** |
| release | 内联（`app.ts:60-61`） | **等价/漂移** |

四家都用 `fastify-type-provider-zod` 的同一对 compiler，**无功能差异**，只是抽没抽出来。

### 3.4 `rate-limit`（仅 account）

组成：`plugin.ts`（preHandler 钩子 + `config.rateLimit` 路由契约 + `buildKey`）、`service.ts`（`RateLimitService`，含 `getConfig/checkSignInLimit/checkSignUpLimit` 旧 API）、`rate-limiter.ts` + `memory-store.ts` + `types.ts`、`plugin.test.ts`。

| 点 | 证据 |
|---|---|
| 钩子时机/契约 | `plugin.ts:61-105`（`preHandler`；`request.routeOptions?.config?.rateLimit`；键 `ip/userId/username`） |
| 超限抛 `UserError('TOO_MANY_REQUESTS')` | `plugin.ts:95-102`、`service.ts:52-61` |
| 存储后端可注入；Redis 优先 | `app.ts:165-168`（`RedisRateLimitStore` ← `@taicode/common-server`，无 Redis 退化为内存） |
| 路由级启用点 | `modules/auth/basic/router.ts:37`、`modules/auth/email/router.ts:37,...`、`modules/security-code/router.ts:23,46`、`modules/security-binding/router.ts:34,...` |
| **与 common 重复** | `diff common/packages/server/source/rate-limiter/types.ts account/.../rate-limit/types.ts` 仅多出 `RateLimitKeyType`/`RateLimitRule`（account `types.ts:38-50`）；`rate-limiter.ts`、`memory-store.ts` 逐行同源 |
| 下游三家 | **完全无限流**（全仓 grep：无 `createRateLimitPlugin`、无 `config.rateLimit`） |

分类：
- account = **基准**（但 `rate-limiter.ts`/`memory-store.ts`/`types.ts` 是**漂移/重复**，应删掉改 import common）；
- expense/notice/release = **滞后（欠债）**：零限流。`release/errors.ts:52` 甚至已经预留 `TOO_MANY_REQUESTS` 错误码却没用上；
- `types.ts:32-42` 有一段注释重复粘贴（写了两遍「路由级限流规则」）——顺手可清。

### 3.5 `auth`

这是差异最集中的地方。先给横向对照表，再逐条给证据与分类。

| 维度 | account | expense | notice | release |
|---|---|---|---|---|
| 形态 | 目录（`index.ts` 重导出） | 单文件 | 单文件 | 单文件 |
| 钩子时机 | `onRequest`（`auth.ts:172`） | `preValidation`（`:224`） | `preValidation`（`:232`） | `onRequest`（`:160`） |
| 跳过 OPTIONS | ✅ `:174` | ✅ `:226` | ✅ `:233` | ❌ |
| 未匹配路由守卫 | ✅ `:179` | ❌ | ✅ `:240-243` | ❌ |
| 取 token | header + **cookie** + **apiKey 判别**（`:51-73`） | header + cookie（`:41-56`） | header + cookie（`:37-50`） | header + cookie（`:54-69`） |
| 是否下发 apiKey 给网关 | ✅ `:120` | ❌ | ❌ | ❌ |
| 注入 | `user`/`token` | `user`/`token` + `request.id`（`:310`） | `user`/`token` + `request.id`（`:312`） | `user`/`token` + `request.id`（`:233`） |
| 未初始化语义 | — | ❌ | ✅ `SYSTEM_NOT_INITIALIZED`（`:250-256`） | ❌ |
| 上游为空的判空 | —（本地调用） | ✅ `response == null`（`:238`） | ✅ `:261` | ❌（直接 `.status`，`:172`） |
| 错误码映射 | 直接抛 `UserError`（`:110` `CONFIGURATION_ERROR`） | INVALID_TOKEN/AUTH_FAILED/SECURITY_CODE_REQUIRED/PROHIBITED + 其余包成 `EXTERNAL_SERVICE_ERROR`（`:253-298`, `:198-217`） | 最全：UNKNOWN_ERROR/NOT_IMPLEMENTED（`:272-282`）+ 四个用户错误（`:287-302`）+ 兜底 SystemError（`:304`） | UNKNOWN_ERROR/NOT_IMPLEMENTED（`:174-192`）+ INVALID_TOKEN/AUTH_FAILED/PROHIBITED（`:198-222`）；**缺 SECURITY_CODE_REQUIRED**；未知状态**兜底成 UserError AUTH_FAILED**（`:224-228`） |
| 权限点自注册 | ✅ `:190-205`（`permissionService`，service `'account'`） | ✅ `:315-344`（`registerPermissionOperation`，`'expense'`） | ✅ `:318-347`（`'notice'`） | ✅ `:239-268`（`'release'`） |
| `accessControls` 类型 | optional（`:41-43`） | required（`:29-33`） | required（`:30-34`） | required（`:44-46`） |

逐条分类：

1. **account 用目录 / 支持 apiKey / 本地 gateway 验证** —— **有意差异**。account 是鉴权中心，必须支持 API Key 与安全码链路（`helpers/gateway/gateway.ts:184-208` `parseApiKey`，`:324-409` `verify`）。这证明「account 领先」成立，应该是 provider 侧的基准。
2. **下游三家不往下传 apiKey** —— **滞后 / 待确认**。account 的 `GatewayVerifyRequestSchema` 明确有 `apiKey` 字段（`helpers/gateway/gateway.ts:44-58`），但 expense/notice/release 的 `getGatewayVerifyRequest` 只塞 `token`（`expense:145-159`、`notice:137-151`、`release:114-128`）。→ 下游目前**无法用 API Key 认证**。是否「业务上不需要」需确认，倾向判定为滞后。
3. **未匹配路由守卫**：account `auth.ts:179`（并有测试 `auth.test.ts:216`「未匹配路由应该交给 not-found handler」）、notice `auth.ts:240-243`（测试 `auth.test.ts:30`）都做了；**expense 没做**（`:224-236` 只在 OPTIONS 后直接走到 `getGatewayVerifyRequest`）；**release 完全没做**。后果：未匹配路径 → `expectOperationIdFromRequest` 抛错 → 500 而非 404（notice 注释明说「生产 /api/* 就踩过这个坑」）。
   → account/notice = 基准；**expense、release = 滞后**。
4. **release 的额外问题（全部滞后）**：
   - 不跳过 `OPTIONS`，且 auth 注册在 cors 之前（`release/app.ts:63` vs `:68`），auth 又是 `onRequest` —— 预检请求会先落到 auth。
   - 没有 `response == null` 判空（`:172` 直接 `verifyResult.response.status`），account 不可达时会抛 `TypeError`。
   - 未知状态兜底成 `UserError('AUTH_FAILED')`（`:224-228`），把「上游 5xx」错判成「用户 400」。
   - `NoLoginRequired` 分支写法特殊（`:162-167`：只在 account 未配置时才短路），与其余三家语义不同。
5. **notice 的 `SYSTEM_NOT_INITIALIZED` 前置检查**（`auth.ts:211-256`，测试 `auth.test.ts:50,72`）—— **有意改进**，account 侧对应 `NOT_INITIALIZED`（`account/errors.ts`）。
6. **错误码映射深度**：notice > expense > release —— notice 领先。
7. **`routeAccessControlsPatch` / `routerOperationIdPatch`**（针对 `@scalar/fastify-api-reference` 的 `'/reference'` 特判）在四家**逐字重复**：account `:75-78,93-96`、expense `:58-64,81-84`、notice `:52-57,74-76`、release `:71-74,89-92` —— **等价/漂移**，应提到 common 常量。
8. **`expectOperationIdFromRequest` 抛错类型**：account 抛类型化 `SystemError('CONFIGURATION_ERROR')`（`:110`）；其余三家抛裸 `Error`（expense `:98`、notice `:90`、release `:106`）—— **漂移**（被 response handler 兜成 500，行为接近）。
9. **`request.id = verifyResult.data.data.id`**（下游三家）—— **等价**：下游把自己的 `request.id` 作为 `requestContext.id` 发给 account，account 原样回传（`gateway.ts:326`），故这行是回声，无语义变化。
10. **hook 时机 `onRequest` vs `preValidation`** —— **等价/漂移**（都在 body 校验之前），但对「body 畸形 + 未认证」的请求，返回 401 还是 400 的顺序会不同；统一到 common 时应固定一种。

#### 权限点（permission code）的注册方式（重点）

**现状：没有共享静态注册表；每个服务扫描自己的 OpenAPI 自注册，account 侧入库。**

证据链：
1. 每个服务的 `onReady` 钩子里 `extractPermissionOperations(app.swagger())` → 取 `operationId`：
   - account `auth.ts:190-205` → `permissionService.registerPermissionOperation({ service:'account', version, operations })`
   - expense `auth.ts:315-344`、notice `:318-347`、release `:239-268` → HTTP 调 `registerPermissionOperation({ body:{ service:'expense'|'notice'|'release', version, operations } })`
   - 四家都 `if (operations.length === 0) return`，都在 `mode !== 'openapi-build'` 时才跑。
2. 权限点标识 = `service` + `operation`(= 路由 `operationId`)：
   ```
   account/.../modules/permission/service.ts:499-534   registerPermissionOperation -> db.permissionOperation.upsert({ service, operation })
   account/.../modules/permission/service.ts:444-492   listPermissionOperation    -> 目录 ∪ 验证日志兜底(registered:false)
   account/.../modules/permission/service.ts:122-133   matchEffect(roles, service, operation)  // 判定
   account/.../modules/permission/router.ts /gateway  // 消费端
   ```
3. 判定入口在 account 网关：`helpers/gateway/gateway.ts:263-279`（`verifyPermission`）、`:390-397`（`IgnorePermission` 时放行）。

**结论：拓扑上的「注册」本质是「各服务把自己的 operationId 目录推给 account 入库」，不是共享代码里的权限码常量。因此权限点必须留在各服务**——common 只能提供「扫描 swagger → 调 registerPermissionOperation + 提供 `config.accessControls` 契约」这套机制。你（发起人）的主张**被证据支持**。唯一可放 common 的是机制本身与 `/reference` 补丁常量。

### 3.6 跨服务调用认证（补充，与 auth 强相关）

- 下游 → account：用本服务自己的 secret 用 `@taicode/auth-sdk.signToken` 签一个 service token，塞 `Authorization: Bearer`：
  - `expense/.../clients/index.ts:25-44`、`notice/.../clients/index.ts:24-46`、`release/.../clients/index.ts:18-34`
- account → notice：同法（`account/.../clients/index.ts:52-75`）。
- 这些 service token 由 account 的 secret store 验证（`gateway.ts:227-251`：`getSecret(token.secretKey)` + `verifyToken`）。
- 配置字段名各家不一（expense 用 `private.accessKey/secretKey`、notice 用 `private.secretKey/secretValue`、release 用 `accountConfig.accessKey/secretKey`）—— **漂移**，抽 common 时可统一。
- `@taicode/auth-sdk` 版本：account `1.0.9`，其余 `1.0.8` —— 轻微**滞后**（待确认是否有行为差异）。

---

## 4. 落后清单

| 仓 | 落后项 | 证据 |
|---|---|---|
| **release** | ① auth 不跳过 OPTIONS；② 无未匹配路由守卫 → 404 变 500；③ 无 `response == null` 判空 → 可能 TypeError；④ 缺 `SECURITY_CODE_REQUIRED` 映射；⑤ 未知状态兜底误判为 `UserError AUTH_FAILED`（上游 5xx → 400）；⑥ 无任何限流；⑦ `TOO_MANY_REQUESTS` 错误码定义了没用 | `plugins/auth.ts:160-237`；`errors.ts:52` |
| **expense** | ① auth 无未匹配路由守卫（404→500）；② 无任何限流；③ 不传 apiKey；④ cors 忽略 `cors.enabled/origins` | `plugins/auth.ts:224-236`；`plugins/cors.ts:6-8`；`config/global-config.ts:186,193` |
| **notice** | ① 不传 apiKey；② 无任何限流；③ cors 默认仍全放行（配置默认 `enabled=false`） | `plugins/auth.ts:137-151`；`plugins/cors.ts:11` |
| **account** | ① `rate-limit/{rate-limiter,memory-store,types}.ts` 与 `@taicode/common-server` 重复；② cookie 未设 `sameSite/secure` 默认；③ `accessControls` 类型为 optional（另三家 required）；④ `types.ts` 注释重复 | `plugins/rate-limit/*`；`plugins/cookie.ts:44-77` |
| 四家共有 | `routeAccessControlsPatch`/`routerOperationIdPatch` 逐字重复；hook 时机不统一 | 见 3.5 第 7、10 条 |

---

## 5. 抽象建议

### 5.1 可直接提升到 common（`@taicode/common-server/app`）

1. **`schema`**：`account/plugins/schema.ts` 原样提升（`setValidatorCompiler/serializerCompiler`），零风险。
2. **`cors`**：以 **notice 版**为基准（`plugins/cors.ts:9-19`），把 `isCorsEnabled/getCorsOrigins` 改成注入项（`options.getCorsOrigins()`），并**收紧默认**（`credentials: true` 时不应默认放行任意源）。四家的 `config/global-config.ts` 里的同名函数可作为默认实现适配。
3. **`rate-limit`**：核心用 **common 现有 `rate-limiter/*`**（含 `RedisRateLimitStore`），把 account 的 `plugin.ts`（preHandler + `config.rateLimit` 契约 + `buildKey`）提升；`RateLimitRule`/`RateLimitKeyType` 从 account `types.ts` 并入 common 类型。**删除 account 的 `rate-limiter.ts/memory-store.ts/types.ts` 重复文件**，统一 import。存储后端保持「可选注入：memory / redis」。
4. **`auth` 下游骨架**：以 **notice 版**为基准提升，包含：`extractTokenFromRequest`、`expectAccessControlsFromRequest`（含 `/reference` 补丁，补丁常量也提到 common）、`expectOperationIdFromRequest`、`getGatewayVerifyRequest`、`preValidation/onRequest` 钩子、`decorateRequest('user'/'token')`、错误码映射、`onReady` 自注册。参数化为 `defineServer({ serviceName, verifyGateway, registerPermissionOperation, errors, accessControlsPatch, mode, ... })`。
5. **常量**：`/reference` 的 `routeAccessControlsPatch`、`routerOperationIdPatch`。

### 5.2 必须留 hook / 留各服务

| 项 | 理由 |
|---|---|
| **权限点注册的「内容」** | 各服务各自的 OpenAPI `operationId`（3.5 证据链）。common 只给机制，不给权限码清单 |
| **`service` 名 + 版本** | 注册键的一部分（`account|expense|notice|release`），各服务自带 |
| **gateway 验证实现** | account 是**本地**（`createGateway`，`helpers/gateway/gateway.ts`），下游是**HTTP 客户端**（`clients/account`）——同一契约、两种实现，必须注入 |
| **错误类型/错误码目录** | 各服务 `errors.ts` 独立演进（`account/errors.ts` 60+ 项 vs `release/errors.ts`） |
| **「account 未配置」策略** | 只有 notice 需要 `SYSTEM_NOT_INITIALIZED` 语义（`:250-256`），属于业务决策 |
| **cookie 签发策略** | 只在 account（`setAuthCookie` + 多级域名 + cookie 名），下游只读——不要为了「统一」把它塞给无关服务 |
| **`cors` 源清单来源** | 各服务配置系统的实际值 |
| **apiKey 能力开关** | 是否向网关下发 apiKey 目前只有 account 需要；建议做成 `defineServer` 选项（默认关），顺便为 expense/notice/release 补齐能力（见 3.5-2，待确认） |

### 5.3 迁移顺序建议（低风险 → 高收益）

1. `schema`（纯搬运，零行为变化）
2. `cors`（以 notice 为基准；先保持「配置未启用＝全放行」的现状语义，收紧留独立变更）
3. `rate-limit`（先让 account 用 common core 去重，再把插件下发给另外三家——**这是目前最大的安全缺口**）
4. `auth` 下游骨架（先拿 release 做试点：它落后最多，替换后可直接补齐 5 处守卫/映射缺陷）
5. 统一 `/reference` 补丁常量与 hook 时机

---

## 6. 待确认

- expense/notice/release 不向网关下发 `apiKey`：业务上确实不需要，还是只是没同步？（倾向滞后）
- 本地 `common` 仓 source 停在 `3.1.0`，而已发布 `@taicode/common-server` 为 `3.7.x`（含 `redis-store`）——本地仓是否为落后分支？
- `@taicode/auth-sdk` `1.0.8` vs account `1.0.9` 是否存在行为差异。
- release 的 `NoLoginRequired` 短路写法（`:162-167`）是刻意为之还是历史遗留。
