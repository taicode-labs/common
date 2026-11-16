# 调研 F：config / globalConfig 现状

> 目标：裁定设计稿 §3.1 `preset.systemConfig()` 与 `defineConfig` 声明式方案是否成立。
> 依据：`common/product/designs/create-server-v2/design.md` §3.1 / §5.8 / §11-1。
> 方法：只读通读五家 `config/` 全部文件 + 各自 `modules/system/config/schema.ts` + 全部调用点（`app.ts`、`clients/`、`plugins/`、`prisma.config.ts`、`vitest.config.ts`、`scripts/`、`test/`）。
> 红线遵守：**未修改任何仓库、未写入仓内文件、未 push**。本文件仅落在 workspace `state/`。

**仓与路径基准**

| 仓 | config 目录 |
|---|---|
| account | `account/packages/server/source/config/` |
| expense | `expense/packages/server/source/config/` |
| notice | `notice/packages/server/source/config/` |
| release | `release/packages/server/source/config/` |
| observai | **`observai/packages/core/source/config/`**（不在 `packages/server/`，目录布局与其他四家不同） |

**文件清单（实测）**

| 仓 | config.ts | global-config.ts | load-env.ts | index.ts | mock/test |
|---|---|---|---|---|---|
| account | ✅ 149 行 | ✅ 294 行 | ✅ 8 行（薄转发 common） | ✅ | `config.mock.ts`、`global-config.test.ts`（4 用例） |
| expense | ✅ 129 行 | ✅ 195 行 | ❌ **缺失**（D-E1 成立） | ✅ | `config.mock.ts`（转发真实 global-config） |
| notice | ✅ 125 行 | ✅ 198 行 | ✅ 39 行（本地实现） | ✅ | `config.mock.ts`（含 mock account 注入） |
| release | ✅ 130 行 | ✅ 149 行 | ✅ 39 行（与 notice md5 相同） | ✅ | `config.mock.ts`、`global-config.mock.ts`（1908B，独立假实现） |
| observai | ✅ 252 行 | ✅ 125 行 | ❌ 缺失 | ✅ | `config.mock.ts` |

---

## 1. env 变量清单（逐仓）

> 判定口径：只统计 `source/` 下真实被业务读取、且不属于构建工具噪声（`PATH` / `HOST` / `CI` / `ESLINT_*` / `NODE_UNIQUE_ID` / `NODE_COMPILE_CACHE` / `BOOK_LANG` / `I18NEXT_*` / `TSS_INLINE_CSS_ENABLED` / `GIT_COMMIT` / `BUILD_TIME` / `TIMING` / `TEST`）的变量。
> 全仓 grep 确认 **`NODE_ENV` / `DEBUG` / `NODE_DEBUG` 在五家 `source/` 中零消费**（只出现在 `vitest.config.ts` 的 `test.env` 注入里，`account/vitest.config.ts:42`、`observai/vitest.config.ts:48`）。expense 的 `.env` 里写着 `PORT=3000` / `DEBUG=true` / `SERVER_URL=""`，**三个都是死变量**（无人读取）。

### 1.1 account

| 变量 | 默认值 | 必填 | 解析规则 | file:line |
|---|---|---|---|---|
| `API_PORT` | `8427` | 否 | `parseInt`；仅当 `>0` 才采用，`NaN`/`0`/负数一律回落默认；**绝不读 `PORT`** | `config/config.ts:24-33`（`DEFAULT_INTERNAL_PORT` 见 `:17`） |
| `ENV` | 无 | 否 | `process.env.ENV === 'development'` → 派生 `debug` | `config/config.ts:47` |
| `DATABASE_URL` | `postgresql://postgres:***@localhost:5432/taicode-labs?schema=account` | 否（占位串） | 原样使用；schema 从 query 取，缺省 `'account'` | `config/config.ts:12-13, 74-76`；schema 解析 `:54-57` |
| `TEST_DATABASE_URL` | 派生 | 否 | 显式优先；否则取 app schema，非 `_test` 结尾则拼 `_test`（幂等） | `config/config.ts:105-115` |
| `REDIS_URL` | `undefined` | 否 | **刻意无默认**，`\|\|undefined`（退化为进程内缓存） | `config/config.ts:85-87`（注释理由 `:78-84`） |
| `REDIS_KEY_PREFIX` | `'account'` | 否 | 原样 | `config/config.ts:95-97` |
| `GLOBAL_CONFIG_REFRESH_MS` | `60000` | 否 | `Number(...)`，**无合法性校验** | `config/global-config.ts:47` |

> ⚠️ **发现（未在设计中记录）**：`GLOBAL_CONFIG_REFRESH_MS` 若被设成非数字（如 `60s`），`Number()` 得 `NaN`，`setInterval(fn, NaN)` 会被 Node 当作 `1ms` → **每毫秒查一次库**。`preset.port()`/number 类 schema 会顺手修掉它，但这是行为变更，需在迁移说明里写明。
>
> 注：`GLOBAL_CONFIG_REFRESH_MS` 这个 env 没有被采纳——刷新节拍改为**框架内部固定值**（`DEFAULT_CONFIG_REFRESH_INTERVAL_MS = 60_000`，应用侧没有开关），业务无需也不该自己声明间隔；因此上面「非数字 → `NaN` → 1ms 轮询」的坑在本设计中结构性不存在（见 `../design.md` §10-13）。

### 1.2 expense

| 变量 | 默认值 | 必填 | 解析规则 | file:line |
|---|---|---|---|---|
| `API_PORT` | `8428` | 否 | 与 account 同构 | `config/config.ts:24-33` |
| `ENV` | 无 | 否 | `=== 'development'` | `config/config.ts:47` |
| `REDIS_URL` | **`'redis://localhost:6379'`** | 否 | **有默认值**，且 `Config.redisUrl` 是 `string`（**非 optional**） | `config/config.ts:9, 48` |
| `DATABASE_URL` | `...?schema=expense` | 否 | 同构 | `config/config.ts:12-13, 75-77` |
| `TEST_DATABASE_URL` | 派生 | 否 | 同构 | `config/config.ts:85-95` |

> ⚠️ **expense 的 `REDIS_URL` 语义与 account 相反**：account `resolveRedisUrl()` 返回 `undefined`；expense 给默认 `localhost:6379` 并在 `app.ts:385` 无条件 `createClient({ url: config.redisUrl })`。`preset.optionalUrl()` 一个构造器无法同时表达两者 —— 需 `preset.optionalUrl()`（account/release/notice/observai 不需要）与 `preset.url('redis://localhost:6379')`（expense 专用）两种声明。

### 1.3 notice

| 变量 | 默认值 | 必填 | 解析规则 | file:line |
|---|---|---|---|---|
| `API_PORT` | `8428` | 否 | 同构 | `config/config.ts:24-33` |
| `ENV` | 无 | 否 | `=== 'development'` | `config/config.ts:44` |
| `DATABASE_URL` | `...?schema=notice` | 否 | 同构 | `config/config.ts:12-13, 71-73` |
| `TEST_DATABASE_URL` | 派生 | 否 | 同构 | `config/config.ts:81-91` |

> **notice 完全不用 Redis**（全仓 `grep -i redis` 于 `source/` 零命中）。设计 §3.1 示例把 `REDIS_URL` / `REDIS_KEY_PREFIX` 写进每个服务的 `env`，对 notice 是**声明了不存在的依赖**。

> ⚠️ **notice 的 globalConfig key 有「双份定义」**：zod 侧在 `modules/system/config.schema.ts`（**不在 `config/` 目录**），`config/global-config.ts:5-42` 另有一份 TS 手写类型，可空性不同（zod 有 `default()`，TS 版全 `?`）。迁移时以 zod 版为准；这也是 notice 与其他四家最大的结构差异（其余四家的 schema 在 `modules/system/config/schema.ts`）。

### 1.4 release

| 变量 | 默认值 | 必填 | 解析规则 | file:line |
|---|---|---|---|---|
| `API_PORT` | `8428` | 否 | 同构 | `config/config.ts:25-34` |
| `ENV` | 无 | 否 | `=== 'development'` | `config/config.ts:48` |
| `SERVICE_VERSION` | `'3.0.0-beta.10'` | 否 | 原样，喂 `config.version` → OpenAPI `info.version` | `config/config.ts:49`；`plugins/openapi.ts:19` |
| `DATABASE_URL` | `...?schema=release` | 否 | 同构 | `config/config.ts:13-14, 76-78` |
| `TEST_DATABASE_URL` | 派生 | 否 | 同构 | `config/config.ts:86-96` |
| `SERVER_URL` | `'http://localhost:3000'` | 否 | **绕过 config 模块，插件里直读** | `plugins/openapi.ts:13` |

> ⚠️ `SERVER_URL` 是「shadow 环境变量」：不在 `Config` 类型里、不在 `loadConfig()` 里，`plugins/openapi.ts:13` 直接从 `process.env` 读。若 `defineConfig` 的 `env` 声明被视为「全部环境变量的唯一真相」，**此处必须一并搬进来**，否则声明是不完整的。

### 1.5 observai

| 变量 | 默认值 | 必填 | 解析规则 | file:line |
|---|---|---|---|---|
| `API_PORT` | `8427` | 否 | 同构 | `config/config.ts:162-171` |
| `ENV` | 无 | 否 | `=== 'development'` | `config/config.ts:185` |
| `DATABASE_URL` | `...?schema=observai` | 否 | 原样 | `config/config.ts:192-197` |
| `TEST_DATABASE_URL` | 派生 | 否 | 同构 | `config/config.ts:222-232` |
| `ACCOUNT_SERVICE_URL` | 无 | **三缺一 → 整体 `null`** | 三者必须同时非空，否则 `return null`（不报错） | `config/config.ts:23-31` |
| `ACCOUNT_ACCESS_KEY` | 无 | 同上 | | 同上 |
| `ACCOUNT_SECRET_KEY` | 无 | 同上 | | 同上 |
| `STORAGE_DRIVER` | `'s3'` | 否 | `as StorageDriver` **裸断言，无校验**（非法值会静默走 s3 分支） | `config/config.ts:99` |
| `STORAGE_PREFIX` | `'observai'` | 否 | 原样 | `config/config.ts:98` |
| `STORAGE_LOCAL_DIRECTORY` | 无 | `local-file` / `hybrid` 必填 | 缺失 → **返回 `null`，不抛错** | `config/config.ts:102-103, 108, 115` |
| `STORAGE_SYNCED_INDEX_PATH` | `${localDirectory}/.synced-index` | 否 | 拼接默认 | `config/config.ts:120` |
| `STORAGE_S3_ENDPOINT` | 无 | s3/hybrid 必填 | 缺失 → `null` | `config/config.ts:110, 134, 139` |
| `STORAGE_S3_BUCKET` | 无 | 同上 | 缺失 → `null` | 同上 |
| `STORAGE_S3_ACCESS_KEY` | 无 | 同上 | 缺失 → `null` | 同上 |
| `STORAGE_S3_SECRET_KEY` | 无 | 同上 | 缺失 → `null` | 同上 |
| `STORAGE_S3_REGION` | `'us-east-1'` | 否 | 原样 | `config/config.ts:126, 147` |
| `STORAGE_S3_FORCE_PATH_STYLE` | `true` | 否 | **反直觉**：`!== 'false'` 即 true（`'0'`/`'no'`/`'FALSE'` 全为 true） | `config/config.ts:128, 149` |
| `OBSERVAI_CREDENTIAL_KEY` | 无 | **是（消费点）** | 首次加/解密时抛 `CONFIGURATION_ERROR` | `helpers/crypto.ts:16-20` |

### 1.6 横向差异（env 层）

| 维度 | account | expense | notice | release | observai |
|---|---|---|---|---|---|
| env 分层（`.env.dev` < `.env` < `.env.local`） | ✅ 薄转发 common | ❌ 仅 `dotenv config()`（单 `.env`） | ✅ 本地实现 | ✅ 本地实现 | ❌ 仅 `dotenv config()` |
| `.env.dev` 已提交 | ✅ | ❌ **无此文件** | ✅ | ✅ | ❌ **无此文件**（`.env` 由 `scripts/start-local.sh` 生成，未跟踪） |
| Redis | 可选（无默认） | 必填（有默认） | 无 | 无 | 无 |
| 监听端口默认 | 8427 | **8428** | 8428 | 8428 | 8427 |
| 额外业务 env | — | — | — | `SERVICE_VERSION`、`SERVER_URL` | `ACCOUNT_*`(3)、`STORAGE_*`(10)、`OBSERVAI_CREDENTIAL_KEY` |

> **D-E1 修正**：expense 的问题不只是「缺 `load-env.ts`」，还**缺 `.env.dev`**。因此 expense 现在连「克隆后开箱即用」都不成立，且 `.env` 未被 git 跟踪（`git ls-files packages/server/.env` 为空）。observai 同样缺 `.env.dev`。这加强了「`defineConfig` 自动 `loadEnvFiles()`」的必要性，但也意味着**迁移必须给 expense/observai 补 `.env.dev`**，否则分层加载在它们身上是空转。

---

## 2. `globalConfig` 使用的 key 与**每个 key 的值形状**

### 2.1 逐仓 key 集合

| 仓 | globalConfig 缓存的 key | file:line |
|---|---|---|
| account | `server` / `cors` / `admin` / `ldap` / `email` / `githubOAuth` | `config/global-config.ts:12-19`（加载 `:74-81`） |
| expense | `cors` / `server` / `account` / `notice` | `config/global-config.ts:10-15`（加载 `:76-81`，`where key in [...]`） |
| notice | `cors` / `server` / `account` / `emailProviderFailover` | `config/global-config.ts:37-42`（加载 `:101-106`） |
| release | `server` / `cors` / `account` / `storage` | `config/global-config.ts:9-14`（加载 `:42-47`） |
| observai | `server` / `cors` | `config/global-config.ts:9-12`（加载 `:36-39`，**无 where，全表 findMany**） |

> **account 的 SystemConfig 表实际还有 3 个 key 不进缓存**：`ldapServer`（`app.ts:235` 现场 `getConfig<LdapServerConfig>('ldapServer')`）、`rateLimit`（`config/router.ts:182` 写入）、`invitation`（`config/router.ts:198` 写入）。它们走 `SystemConfigService.getConfig()` 的**另一套 LRU + DB 直读**，与 globalConfig 无关。设计 §5.8 的 `getConfig(key)` 指的就是这一层，不是 `config/global-config.ts`（详见 §3）。

### 2.2 逐 key 值形状（含 schema 与真实样例）

#### `server` —— 五家都有，形状**不一致**

| 仓 | 形状 | 依据 |
|---|---|---|
| account | `{ serverUrl: string(url), cookieNames: string[] }` **都必填** | `modules/system/config/schema.ts:72-75` |
| expense | 同上 | `.../schema.ts:54-57` |
| observai | 同上 | `.../schema.ts:8-11` |
| notice | `{ enabled?: boolean; serverUrl?: string; cookieNames?: string[] }` **全可选**（TS 手写，非 zod） | `config/global-config.ts:10-14` |
| release | `{ serverUrl: string(url), cookieNames: string[].min(1).default(['token']) }` **cookieNames 有默认+非空约束** | `.../schema.ts:34-41` |

真实取值样例（`release/global-config.mock.ts:11-14`）：`{ serverUrl: 'http://localhost:3000', cookieNames: ['session'] }`

#### `cors` —— 五家都有，形状**接近一致**（notice 全可选）

| 仓 | 形状 | 依据 |
|---|---|---|
| account / expense / release / observai | `{ enabled: boolean, origins: string[] }` 必填 | `schema.ts:82-85` / `:64-67` / `:48-51` / `:18-21` |
| notice | `{ enabled?: boolean; origins?: string[] }`，zod 侧 `enabled.default(false)`、`origins: z.array(z.url()).default([])` | `config/global-config.ts:5-8`；`modules/system/config.schema.ts:30-33` |

> notice 的 `origins` 在 zod 里是 `z.array(z.url())`（**元素必须是合法 URL**），其余四家是 `z.array(z.string())`。差异虽小，但若统一 schema 用 `z.string()` 会放过 notice 原本拒绝的值，用 `z.url()` 会让其他四家历史脏数据在启动期首次报错 —— 这是「校验后使用」在 §5.8 落地时的真实风险点。

#### `admin` —— **account 独有**

- 形状：`{ usernames: string[] }`（`account/schema.ts:92-94`）
- 真实样例：`{ usernames: ['bootstrap-admin'] }`（`account/global-config.test.ts:12`）
- 语义：仅 `/system/setup` 写入一次，之后不可改（`config/router.ts:172-176`）；`sanitize.ts:8` 明确**绝不通过公开配置外泄**

#### `ldap` —— **account 独有**

```ts
{ enabled: boolean,
  public:  { url: string },
  private: { bindDN: string; bindPassword: string; baseDN: string; searchFilter: string } }
```
依据 `account/schema.ts:8-25`。

#### `email` —— **account 独有**（注意是与 notice 关联的嵌套结构）

```ts
{ enabled: boolean,
  public:  { notice: { serviceUrl: string } },
  private: { notice: { accessKey: string; secretKey: string } } }
```
依据 `account/schema.ts:40-59`。消费点 `account/clients/index.ts:30-49`（`readNoticeServiceConfig`：`enabled` 为 false 或任一字段空 → `null`）。

#### `githubOAuth` —— **account 独有**

```ts
{ enabled: boolean, public: {}, private: { clientId: string; clientSecret: string } }
```
依据 `account/schema.ts:110-123`。消费点 `modules/auth/oauth2/router.ts:34`（**走 `SystemConfigService.getConfig`，不经 globalConfig 缓存**）。

#### `account` —— **3 家有，且有两种互不兼容的形状**（最关键的漂移）

**形状 A（嵌套，expense / notice）**

```ts
{ enabled: boolean,
  public:  { serviceUrl: string },
  private: { secretKey: string; secretValue: string } }
```
- expense：`expense/schema.ts:8-23`；消费 `expense/clients/index.ts:26-44`（`config.private.secretKey` / `.secretValue` → `auth.signToken`）
- notice：`notice/modules/system/config.schema.ts:13-22`（**`.strict()`**）、`notice/config/global-config.ts:16-25`（TS 版全可选）；消费 `notice/plugins/auth.ts:223-226`（`account?.public?.serviceUrl`）

**形状 B（扁平，release）**

```ts
{ serviceUrl: string(url), accessKey: string(min1), secretKey: string(min1) }
```
- 依据 `release/schema.ts:8-12`；真实样例 `release/global-config.mock.ts:19-23`
- 消费 `release/clients/index.ts:13-31`：`auth.signToken({ secretKey: accountConfig.accessKey, secretValue: accountConfig.secretKey })` —— **release 把 `accessKey`/`secretKey` 映射成 `secretKey`/`secretValue`，命名与 A 形状正好错位**

> ⛔ **这是 `preset.systemConfig()` 的硬阻断点**：`account` key 在五家里有 **2 种结构性不兼容的 schema**，且语义映射是「交叉命名」。任何单一 `preset.accountService()` 都会写错一半的仓。

#### `notice` —— **expense 独有**

```ts
{ enabled: boolean, public: { serviceUrl: string }, private: { accessKey?: string; secretKey?: string } }
```
依据 `expense/schema.ts:26-41`。消费 `expense/clients/index.ts:47-70`（`private.accessKey && private.secretKey` 都存在才挂 interceptor）。

#### `storage` —— **release 独有**

```ts
{ secretId: string, secretKey: string, bucket: string,
  region: string.default('auto'), accessUrl: string(url),
  endpoint: string(url), uploadPrefix: string.default('') }
```
依据 `release/schema.ts:19-27`；真实样例 `release/global-config.mock.ts:24-32`。消费：`helpers/config-loader.ts:20-28`、`modules/release/archive/service.ts:42,676`。

#### `emailProviderFailover` —— **notice 独有**

```ts
{ retryCount?: number.int(0..10).default(2),
  retryDelayMs?: number.int(0..300000).default(1000),
  freezeThreshold?: number.int(1..100).default(3),
  recoverDelayMs?: number.int(1000..86400000).default(1800000) }
```
依据 `notice/modules/system/config.schema.ts:35-40`；默认值消费 `notice/config/global-config.ts:179-198`（`getEmailProviderFailoverConfig()` 逐字段 `?? default`）。

---

## 3. `globalConfig` 对外 API 并集（逐家核对）

| API | account | expense | notice | release | observai | 备注 |
|---|---|---|---|---|---|---|
| `initGlobalConfig` | ✅ `(db, options)` | ✅ `(db)` | ✅ `(db)` | ✅ `(db)` | ✅ `(db)` | 只有 account 收 options |
| `getGlobalConfig` | ✅ | ✅ | ✅ | ✅ | ✅ | 5/5 |
| `refreshGlobalConfig` | ✅ **未初始化时抛** `CONFIGURATION_ERROR`，成功后**广播失效** | ✅ 未初始化时静默 no-op | ✅ 同上 | ✅ 同上 | ✅ 同上 | 语义 1 家 vs 4 家 |
| `disposeGlobalConfig` | ✅ 停 timer + 退订 + quit Redis；**保留旧值** | ✅ 停 timer + **重置为空** | ✅ 停 timer + **重置为空** | ✅ 停 timer，**保留旧值**（`:84-90` 只 `dbInstance=null`） | ✅ 停 timer，保留旧值 | 3 种 dispose 语义 |
| `subscribeGlobalConfig` | ❌ | ✅ 返回 `() => void` | ✅ 返回 `() => void` | ❌ | ❌ | **2/5** |
| `getServerUrl` | ❌ | ✅ | ✅ | ✅ | ❌ | 3/5 |
| `getCookieNames` | ✅ `['token']` 兜底 | ✅ | ✅ | ✅ | ✅ | **5/5** |
| `getCorsOrigins` | ✅ `[]` 兜底 | ✅ | ✅ | ✅ | ✅ | **5/5** |
| `isCorsEnabled` | ✅ `false` 兜底 | ✅ | ✅ | ✅ | ✅ | **5/5** |
| `getAccountServiceConfig` | ❌ | ✅ | ✅ | ✅ | ❌ | 3/5 |
| `getNoticeServiceConfig` | ❌（同名函数在 `clients/index.ts:44`，**不读 globalConfig.notice**，读 `email`） | ✅ | ❌ | ❌ | ❌ | **同名异义**，不可并入公共 API |
| `getStorageConfig` | ❌ | ❌ | ❌ | ✅ | ❌ | 1/5 |
| `getServerConfig` | ❌ | ❌ | ❌ | ✅ | ❌ | 1/5 |
| `getAdminUsernames` / `isAdmin` | ✅ | ❌ | ❌ | ❌ | ❌ | account 独有；`helpers/admin.ts:10` 是薄转发 |
| `getEmailProviderFailoverConfig` | ❌ | ❌ | ✅ | ❌ | ❌ | 带默认值合并逻辑 |
| **`getConfig(key)`** | ⚠️ **不在 `config/global-config.ts`**；在 `SystemConfigService.getConfig`（`modules/system/config/service.ts:40-70`，自带 LRU + `findUnique`） | ❌ | ❌ | ❌ | ❌ | 设计 §5.8 的「并集」把**两层 API 混为一谈** |

### 3.1 设计 §5.8 描述 vs 实测

| 设计 §5.8 原文 | 实测 | 裁定 |
|---|---|---|
| 「接口取五家并集：`getGlobalConfig` / `getConfig(key)` / `subscribe(cb)` / `refreshGlobalConfig` / `getServerUrl` / `getCookieNames` / `getCorsOrigins` / `isCorsEnabled`」 | `getConfig(key)` **五家 global-config 都没有**；`subscribe` 只有 **2/5**（且叫 `subscribeGlobalConfig`，返回 unsubscribe 函数） | 并集**不成立**：一项越层、一项半覆盖 |
| 「account 的实现（唯一有重试 + 失效广播的）」 | ✅ 成立（`config/global-config.ts:50-51, 92-107, 143-173`） | 成立 |
| 「修 D-R14（release 无 subscribe）」 | ✅ 成立，但**observai 与 account 同样无 subscribe**，设计只点了 release | 描述不完整 |
| 「修 D-R15（无重试）」 | ✅ expense/notice/release/observai 启动无重试 | 成立 |
| 「修 D-A2（cookie 无 sameSite/secure）」 | 属 cookie 中间件范畴，不在本调研范围 | 未核 |
| 「`subscribe(cb)`」 | 实际 `subscribeGlobalConfig(subscriber): () => void` | 命名/签名需在 §5.8 上修正 |

### 3.2 未被并入并集、但**已被业务消费**的 getter（迁移成本）

| 消费点 | 依赖 | 若不提供 |
|---|---|---|
| `release/modules/release/archive/service.ts:42,676` | `ConfigLoader.getStorageConfig()` → `getStorageConfig()` | 编译失败 |
| `release/modules/system/router.ts:91` | `getServerConfig()` | 编译失败 |
| `release/clients/index.ts:13`、`release/plugins/auth.ts:164` | `getAccountServiceConfig()` | 编译失败 |
| `expense/app.ts:393-397`、`notice/app.ts:167-171` | `subscribeGlobalConfig` + `getAccountServiceConfig`/`getNoticeServiceConfig` | 热切换下游客户端失效 |
| `account/modules/**`（5 处） | `isAdmin()` | 鉴权失效 |
| `notice/modules/email/**` | `getEmailProviderFailoverConfig()` | 退避策略丢失 |

> 结论：**8 项并集覆盖不了真实消费面**。要么框架给「泛型类型化访问器」（`getGlobalConfig().storage` 带声明 schema 推导），要么保留各家自己的便捷 getter 作为业务代码 —— 后者意味着 `global-config.ts` 无法删除（设计 §4.1 声称「全部删除」）。

---

## 4. 刷新策略矩阵

| 维度 | account | expense | notice | release | observai |
|---|---|---|---|---|---|
| 刷新间隔 | `GLOBAL_CONFIG_REFRESH_MS ?? 60000`（可配） | 硬编码 `60_000` | 硬编码 `60_000` | 硬编码 `60_000` | 硬编码 `60_000` |
| 依据 | `global-config.ts:47` | `:60` | `:82` | `:29` | `:25` |
| 启动重试 | **3 次 × 500ms**，仍失败 **throw** | 无重试 | 无重试 | 无重试 | 无重试 |
| 启动失败语义 | **抛** `SystemError('DATABASE_ERROR')` | **静默吞掉**（`if (!isError) {...}` 无 else，`:73-91`） | **抛**（`:92-95`） | **抛**（`findMany` 未包 catchIt，`:36`） | **静默吞掉**（`:33` 无 else） |
| 定时刷新失败 | `console.error`（`:183-186`） | `logger.error`（`:117-119`） | `logger.error`（`:133-135`） | `logger.error`（`:64-66`） | **完全静默**（`:59-71` 里注释掉日志，`void errorMessage`） |
| `findMany` 范围 | **全表**（`:62`） | `where key in [4]` | `where key in [4]` | `where key in [4]` | **全表**（`:31`） |
| 变更检测（避免无谓通知） | ❌ 无（每次都整体替换） | ✅ `JSON.stringify` 逐 key 比较（`:32-38`） | ✅ 同构（`:59-64`） | ❌ 无 | ❌ 无 |
| 订阅者通知 | ❌ 无 subscribe | ✅ `await` 串行、单个失败 `logger.error` 不中断（`:40-49`） | ✅ 同构（`:66-75`） | ❌ | ❌ |
| Redis 跨副本失效 | ✅ 独立 pub/sub 连接；通道 `${prefix}:global-config:invalidate`；发布失败仅 warn；连接失败降级 | ❌ | ❌ | ❌ | ❌ |
| 通道前缀来源 | `options.channelPrefix ?? 'account'`（`:144`，**注意默认硬编码 `'account'`**） | — | — | — | — |
| 未配 Redis 时 | `console.warn` + 纯定时（`:146-151`） | — | — | — | — |

> **发现（设计未记录）**：
> 1. **expense / observai 静默吞掉启动加载失败** —— 这正是 design §5.8 「⑥ 定时刷新失败必须打日志（不可静默）」想修的问题，但设计只提了定时刷新，**没提启动期静默**（比定时刷新更严重：启动就带着空配置对外服务）。
> 2. `channelPrefix` 默认值写死 `'account'`（`account/config/global-config.ts:144`）。若多个服务复用同一条失效通道，会**互相触发无谓重载** —— 这也是现行设计放弃「Redis 失效订阅」、改成「框架按内部节拍重跑 `config` 工厂」的原因之一（§10-13；业务侧没有任何手动刷新入口），通道命名问题随之消失。
> 3. 只有 account 的 `dispose` 会退订/quit Redis 连接；其余仓无 Redis，无此问题；但 expense/notice 的 `dispose` 会把配置**重置为空**，account/release/observai 保留旧值 → 统一实现必须选定一种（建议「保留旧值」，与 account 一致，避免关闭序中业务读到 `null` 崩）。

---

## 5. postgres 连接串解析：函数与调用点

### 5.1 函数清单（五家几乎逐字复制）

| 函数 | account | expense | notice | release | observai | 差异 |
|---|---|---|---|---|---|---|
| `getPostgresSchema(cs)` | ✅ 缺省 `'account'` | ✅ 缺省 `'expense'` | ✅ 缺省 `'notice'` | ✅ 缺省 `'release'` | ✅ 缺省 **`'public'`** | observai 缺省值与其他不同 |
| `setPostgresSchema(cs, s)` | ✅ | ✅ | ✅ | ✅ | ✅ | 一致 |
| `resolveDatabaseUrl()` | ✅ 占位串 | ✅ | ✅ | ✅ | ✅ | 一致 |
| `resolveTestDatabaseUrl()` | ✅ 派生 `_test` | ✅ | ✅ | ✅ | ✅ | 一致 |
| `loadPostgresConfigFromConnectionString(cs)` | ✅ | ✅ | ✅ | ✅ | ❌ **无此函数** | observai 内联在 `loadPostgresConfig` |
| `loadPostgresConfig()` | ✅ | ✅ | ✅ | ✅ | ✅ **内联实现** | observai 不走 `resolveDatabaseUrl()` 的 schema 解析，**自己再取一次 schema 且缺省 `'observai'`**（`config.ts:241`） |

> ⚠️ **observai 的 schema 缺省值三处不一致**：`resolveDatabaseUrl` 的占位串写 `schema=observai`、`getPostgresSchema` 缺省 `'public'`（`:204`）、`loadPostgresConfig` 缺省 `'observai'`（`:241`）。若 `DATABASE_URL` 不带 `?schema=`，则 **app 用 `observai`、test 派生用 `public_test`** → 测试与应用打到不同 schema。这是 `preset.postgres()` 必须固化的「默认 schema 单一来源」。

### 5.2 调用点（被谁用）

| 调用点 | account | expense | notice | release | observai |
|---|---|---|---|---|---|
| `source/app.ts`（运行时建 Prisma） | ✅ `:108`（经 config 端口）+ `:66` 类型 | ✅ `:380` | ✅ `:155` | ✅ `:46` | ✅ `:72` |
| `prisma.config.ts` | ✅ 用 Prisma 原生 `env('DATABASE_URL')` + `loadEnvFiles()`（`:1-20`） | ✅ `import 'dotenv/config'`（`:1`）+ `env('DATABASE_URL')` | ✅ 同 account | ✅ 同 account | ✅ `import 'dotenv/config'`（`:1`） |
| `vitest.config.ts` | ✅ `getPostgresSchema` + `resolveDatabaseUrl` + `resolveTestDatabaseUrl`（`:4,10-11`）+ `loadEnvFiles(['.env.test.local'])`（`:8`） | ✅ 同构（`:5,10-11`），env 用 `dotenv config({path:['.env.test.local','.env']})`（`:8`） | ✅ 同构 | ✅ 同构 | ✅ 同构（`:7-8,22-23`），env 用 `dotenv`（`:12`） |
| `test/prisma.ts` | ✅ `loadTestPostgresConfig()`（`:9`） | ✅ 同（`:138`） | ✅ 同（`:9`） | ✅ 同（`:9`） | ✅ **用 `loadPostgresConfig()`**（`:9`，非 Test 版，注释「确保环境变量被加载」） |
| `test/global-setup.ts` | ✅ `getPostgresSchema` + `resolveTestDatabaseUrl`（`:3,12`） | ✅ 同（`:3,12`） | ✅ 同 | ✅ 同 | ✅ `resolveTestDatabaseUrl`（`:3,14`） |
| `scripts/*` | ✅ `seed-permission-baseline.ts:41,138`、`seed-random.ts:3,6,8` | ❌ 无 | ❌ 无 | ✅ `seed-test-data.ts:4,73` | ✅ `seed-random.ts:5` |
| `common` 骨架（v1 薄壳） | ✅ `define-server.ts:104-105` 调 `options.config.loadPostgresConfig()` | — | — | — | — |

> **迁移时必改但设计未列的文件**：五家的 `prisma.config.ts` 与 `vitest.config.ts`、`test/global-setup.ts`、`test/prisma.ts`、`scripts/seed-*.ts` 都直接 import `source/config/config`。设计 §4.1 的删除清单里只有 `config/config.ts` / `load-env.ts` / `global-config.ts`，**没有把这 5 类调用点纳入改造范围**。其中 `prisma.config.ts` 尤为关键：它由 Prisma CLI 在**独立进程**加载，不能依赖 `defineConfig` 的模块副作用顺序。

---

## 6. 四个必答问题

### Q1：哪些 `globalConfig` key 是五家通用的？能否给 `preset.systemConfig({...})`？

**答案：通用 key 只有 2 个 —— `server` 与 `cors`。`preset.systemConfig()` 只能预设这 2 个，且这两个也需要参数化。**

| key | 覆盖仓数 | 是否可做预设 | 阻断原因 |
|---|---|---|---|
| `server` | **5/5** | ⚠️ 部分 | notice 全可选（含 `enabled`）、release `cookieNames.min(1).default(['token'])`、其余三家两者必填。**可用参数化 schema：`preset.serverConfig({ optional: boolean, cookieDefaults: boolean })`**，但单一默认形态会改变某家行为 |
| `cors` | **5/5** | ⚠️ 部分 | notice `origins: z.array(z.url())` 且全可选；其余四家 `z.array(z.string())` 且必填 |
| `account` | 3/5（expense/notice/release） | ❌ **不可** | 两种结构不兼容（嵌套 vs 扁平）+ 字段交叉命名（见 §2.2） |
| `admin` | 1/5（account） | ❌ | 单家 |
| `ldap` | 1/5（account） | ❌ | 单家 |
| `email` | 1/5（account） | ❌ | 单家 |
| `githubOAuth` | 1/5（account） | ❌ | 单家 |
| `notice` | 1/5（expense） | ❌ | 单家 |
| `storage` | 1/5（release） | ❌ | 单家 |
| `emailProviderFailover` | 1/5（notice） | ❌ | 单家 |

**建议形态（可落地）**

```ts
globalConfig: {
  keys: {
    server: preset.serverConfig(),           // { serverUrl: url, cookieNames: string[]，默认 ['token'] }
    cors:   preset.corsConfig(),             // { enabled: bool=false, origins: url[]=[] }
    // 其余一律 passthrough 或按仓自定义
    admin: preset.passthrough(),
    ...
  },
}
```

即 **§11-1 的「倾向提供 `preset.systemConfig({...})`」应缩小为「提供 `preset.serverConfig()` + `preset.corsConfig()` 两个原子预设」**。一个覆盖 6 个 key 的 `systemConfig()` 会诱导各仓声明它们并不存在的 key，并迫使 `account` key 走 `passthrough()`（等于没预设）。

**另有一条独立建议**：`account` key 的两种形状应在迁移中**统一为嵌套形态**（expense/notice 的形态），release 侧做一次数据迁移 + 代码映射（`accessKey→private.secretKey`、`secretKey→private.secretValue`）。否则这个漂移会永远留在 SystemConfig 表里。

### Q2：`defineConfig` 的 `env` 声明能否表达全部现有变量（含 expense 缺失 `load-env` 的补偿）？有没有 expr 无法表达的怪变量？

**答案：能表达约 12/18 类；剩下 6 类需要 `expr` 之外的新能力，其中 4 个是明确的「怪变量」，另 2 个是校验语义/文件层问题。**

**可表达（✅）**

| 变量 | 声明 |
|---|---|
| `API_PORT` | `preset.port(8427\|8428)` |
| `ENV` | `preset.enum([...], 'production')` ⚠️ 见下 |
| `DATABASE_URL` | `preset.postgres(default)` |
| `TEST_DATABASE_URL` | `preset.optionalPostgres()`（需隐含 `_test` 派生） |
| `REDIS_URL` | account/notice/release：`preset.optionalUrl()`；**expense：`preset.url('redis://localhost:6379')`** |
| `REDIS_KEY_PREFIX` | `preset.string('account')` |
| `SERVICE_VERSION` | `preset.string('3.0.0-beta.10')` |
| `SERVER_URL` | `preset.url('http://localhost:3000')`（但需先把 `plugins/openapi.ts:13` 改为读 config） |
| `GLOBAL_CONFIG_REFRESH_MS` | `preset.number(60000)`（**顺便修掉 NaN→1ms**） |
| `STORAGE_DRIVER` / `STORAGE_PREFIX` / `STORAGE_S3_REGION` | `preset.enum` / `preset.string` |
| `OBSERVAI_CREDENTIAL_KEY` | `preset.optionalString()`（消费点在 crypto） |

**expr 无法表达（❌ 需新能力）**

| # | 怪变量 / 怪规则 | 为什么 expr 表达不了 | 需要的机制 |
|---|---|---|---|
| 1 | `ACCOUNT_SERVICE_URL` + `ACCOUNT_ACCESS_KEY` + `ACCOUNT_SECRET_KEY`（observai） | **跨字段 all-or-nothing**：三个必须同时存在，否则整体 `null`。逐变量 schema 无法表达「要么全有、要么全无」 | `preset.optionalGroup({ ... })` 或 group 级 `.refine()` |
| 2 | `STORAGE_*`（observai，10 个变量 / 3 个 driver 分支） | **判别式联合**：`driver` 决定哪些 key 必填；缺失时**返回 `null` 而非报错**（业务语义是「未配置存储 ≠ 配置错误」） | `preset.discriminatedBy('STORAGE_DRIVER', {...})` 或直接 `env: { STORAGE: { parse: () => loadStorageConfig() } }` 逃生口 |
| 3 | `STORAGE_S3_FORCE_PATH_STYLE` | **布尔反义**：`!== 'false'` 即 `true`。`z.coerce.boolean()` 会把 `'0'`/`'no'`/`'FALSE'` 都判为 `true` —— 恰好**与现状一致**，但 `'FALSE'` 现状也是 `true`，多数人以为 `false`。语义脆弱，schema 化前必须显式改名或加注释 | `preset.booleanishTrue()`（只有字面量 `'false'` 为 false） |
| 4 | `TEST_DATABASE_URL` | **派生规则**（app schema → 非 `_test` 则加 `_test`），不是默认值。expr 只能给常量默认 | `preset.optionalPostgres({ deriveTest: true })`，即 preset 内部持有「从 app 连接串派生」的逻辑 |
| 5 | `ENV` | 现状**不做枚举校验**：`ENV=staging` 今天合法（只是 `debug=false`）。改成 `preset.enum([...])` 会**新增校验并让既有部署直接启动失败** | 要么保持宽松 `preset.string('production')`，要么在迁移说明里标为 breaking |
| 6 | expense 的 `load-env` 补偿 | **不是变量问题**。expense 缺 `.env.dev`（文件不存在）且 `.env` 未跟踪 | `defineConfig` 自动 `loadEnvFiles()` **不够**：必须同时**给 expense/observai 补 `.env.dev`**，否则分层加载对它们是空转 |

**expense 补偿的正负效应（需写进迁移说明）**

- ✅ 修复：`.env.local` 分层、外部注入优先、`.env.dev` 开箱即用（补齐后）
- ⚠️ 变更：现状 `dotenv config()`（`override=false`）只读 `.env` 且**不覆盖任何已存在变量**；`loadEnvFiles` 会在 `.env` 之上叠加 `.env.local`。expense 仓库内**没有** `.env.local`，故无实际变化；但 CI 若注入 `REDIS_URL` 空串，现状 `process.env.REDIS_URL=''` → `'' || 'redis://localhost:6379'` → 默认值；迁移后若 `preset.url()` 将空串判为非法，会从「静默降级」变成「启动报错」—— **这是行为变更，需确认可接受**。

### Q3：`globalConfig` 的 API 并集是否真的能覆盖五家（特别是 release 无 subscribe、account 有重试+失效）？

**答案：8 项并集只能覆盖「读」的一半；「写/订阅/服务专属读」都不能覆盖。设计 §5.8 的并集描述有两处事实错误。**

| 能力 | 并集能否覆盖 | 说明 |
|---|---|---|
| 读 `server`/`cors`（通用） | ✅ | 5/5 都有 `getCookieNames`/`getCorsOrigins`/`isCorsEnabled`/`getGlobalConfig` |
| 读服务专属 key | ❌ | `getStorageConfig`(release)、`getAccountServiceConfig`(3 家)、`getEmailProviderFailoverConfig`(notice)、`isAdmin`(account) **全部不在并集里**，且 6 处业务代码直接依赖。必须改为泛型 `getGlobalConfig().<key>`（带声明 schema 推导）或保留业务侧 getter |
| `getServerUrl` | ⚠️ | 3/5 有；account/observai 用 `http://localhost:${config.port}` 代替（`account/plugins/openapi.ts:44`、`observai/plugins/openapi.ts:49`）。框架提供它**是纯增量**，不破坏，但会引入「两处都说 serverUrl」的歧义 |
| `subscribe` | ⚠️ | 2/5。框架给全部 5 家是**纯增量**（不订阅就无行为变化）。但**必须保留返回 `() => void` 的签名**，并保证「初始化完成后立刻回调一次」或明确「只在变更时回调」—— 现状 expense/notice 是**变更才回调**（`:83-88` / `:108-113`），初始同步靠 `app.ts` 里手动再调一次 `syncExternalClients`。设计 §5.8 没写这个语义，**这是最容易踩的不兼容点** |
| `refreshGlobalConfig` | ❌ **语义冲突** | account：未初始化 **throw** + 广播；其余 4 家：静默 no-op。account 的 `refreshGlobalConfigAndVerifyAdmin`（`modules/system/config/router.ts:32-56`，3 次全量重试 + 校验 `isAdmin`）**依赖 throw**。若统一成 no-op，`/system/setup` 会在未初始化时「假成功」 |
| `getConfig(key)` | ❌ | 五家 `config/global-config.ts` **都没有**；只有 account `SystemConfigService`（另一层，带 LRU）。设计把它写进并集是**层次混淆** |
| 重试 | ✅ | 框架统一 3×500ms 是纯增强；但要接受「原来静默失败的 expense/observai 现在会启动直接崩」（这正是设计意图，需列为 breaking） |
| Redis 失效 | ⚠️ | 只有 account 用；其余 4 家**根本没有 Redis**。这条能力**没有被采纳**：现行设计用「框架按内部节拍重跑 `config` 工厂 + `ctx.config` 现读」替代失效订阅（§10-13），其余 4 家不再需要为此补 Redis |

**裁定（已被现行设计整体取代，此处只留结论）**：本节曾主张「框架提供 `getGlobalConfig()` / `subscribe(cb)` / `refreshGlobalConfig()` / 便利方法」的统一访问器面。**现行设计不采用这一面**：

- 不再有 `getGlobalConfig()` 之类的读取函数——配置就是 `config` 工厂的返回值，经 `ctx.config` 暴露（§10-10）；
- 不再有 `subscribe(cb)` 变更回调与 Redis 失效订阅——「让消费点看到新值」由**框架按内部节拍重跑工厂 + `ctx.config`（稳定 Proxy）现读**完成；业务侧**没有**「立刻生效」的入口（`refreshConfig(app)` 已删除），需要立即生效的只有测试，那是 `reset()` 末尾的一次重跑（§10-13 / §10-37）；
- `refreshGlobalConfig()` 的 `throw-on-failure` 语义不进入公共面：自动节拍失败一律 fail-open 保留旧值并 `log.error`；管理端「写完立刻校验」的链路改为「写库 → 下一拍看到新值」的收敛语义（§10-13），不再由业务编排刷新；
- `getCookieNames()` / `getCorsOrigins()` / `isCorsEnabled()` 这类便利方法不进公共面：框架内部经 `readConfigKey` 直接读，业务的便利函数就是自己 `config` 返回值上的一行 getter。

`getConfig(key)` 与 6 个服务专属 getter 同样**不进公共 API**——类型推导来自 `config` 工厂的返回值类型本身，不需要额外的 `keys` 声明。

### Q4：「env 校验延后到消费点」会不会漏掉某个现有校验（比如启动时就要用的必填项）？

**答案：会漏 5 处。其中 2 处会静默失效（比报错更糟），3 处需要显式纳入消费点清单。**

| # | 漏掉的校验 | 现状位置 | 延后后的后果 | 严重度 |
|---|---|---|---|---|
| 1 | **测试环境闸门** `process.env.ENV !== 'development'` 在 `vitest.config.ts` **模块顶层**执行，早于任何 `config` 模块加载 | `account/vitest.config.ts:22-27`、`expense:22-27`、`notice:22-27`、`release:22-27`、`observai:15-20` | 该闸门属于**构建工具进程**，不是 `startServer()` 的消费点；`defineConfig` 的「消费点校验」完全不覆盖它。若 `loadEnvFiles` 的自动执行时机改变（见 #2），闸门可能在 env 未加载时读到 `undefined` → **直接 `process.exit(1)`，CI 全挂** | 🔴 |
| 2 | **`.env.test.local` 额外层** | `account/vitest.config.ts:8`、`notice:8`、`release:8`（`loadEnvFiles(['.env.test.local'])`）；expense/observai 用 `dotenv config({path:[...]})` | 设计说「导入 `defineConfig` 时自动执行 `loadEnvFiles()`」——**零参数**。`vitest.config.ts` 需要**追加一层**。若 `defineConfig` 在 `config/index.ts` 被 import 时就自动跑（且不可参数化），则 vitest 的测试层要么失效、要么必须仍手动再调一次（与自动执行重复）。**设计 §3.1 没有给 `defineConfig` 传 `envLayers` 的口子** | 🔴 |
| 3 | **测试库隔离结构性守卫** | `account/scripts/check-test-database-isolation.ts:57-63`：`expectContains(configSource, 'process.env.ENV', ...)` 与 `expectContains(configSource, 'getPostgresSchema', ...)` | 这是**对源码文本的断言**。`config.ts` 删除后 `getPostgresSchema` 不再出现在 `vitest.config.ts` 里 → 守卫**报失败**（好在是显式失败，不是静默）。但若有人顺手把守卫的 needle 改宽松，隔离能力就无声退化。设计 §4.1 的删除清单没提这个脚本 | 🟡 |
| 4 | **`OBSERVAI_CREDENTIAL_KEY` 的启动期可用性** | `helpers/crypto.ts:16-20`，首次加/解密时抛 | 今天也是延后到消费点，**无回归**。但它**不在 `config.ts` 里**，若 `env` 声明只覆盖 `config.ts` 的变量，这个必填项会**游离在声明之外**（既不被聚合校验，也不出现在 `env.example` 之外的地方）。设计 §3.1 的「必填/合法性校验一律发生在消费点」应显式包含「非 config.ts 来源的 env」 | 🟡 |
| 5 | **account `refreshGlobalConfigAndVerifyAdmin` 的「刷新必须抛」契约** | `modules/system/config/router.ts:32-56` | 不是 env 校验，但属于「消费点语义」。若框架把 `refreshGlobalConfig` 统一成静默 no-op（expense/notice/release/observai 现状），`/system/setup` 的「写 admin 配置 → 刷新 → 校验生效」链条**会假成功**，用户随后 60s 内全部 `PROHIBITED_BY_PERMISSION`。注释里明确写了这个历史事故（`router.ts:26-31`） | 🔴 |
| 6 | **`SERVER_URL` 被 `generateOpenApi` 路径间接需要** | `release/plugins/openapi.ts:13` | 它**有默认值**，所以不违反「generateOpenApi 不得要求 env」红线。但若迁移时把它声明成必填（因为「生产要正确的 servers.url」），`generateOpenApi` 会立刻违反红线 | 🟡 |

> 注：本表第 5 行所述「60s 窗口」正是这条「刷新必须抛」契约要防的东西。现行设计放弃 Redis 失效通道，也**放弃了「手动刷新 + 失败抛给调用方」这层接口**（`refreshConfig(app)` 已删除）：`config` 只由框架按内部固定节拍（默认 60s）重跑，失败 fail-open 保留旧值并 `log.error`。因此 `/system/setup` 这类链路改为「写库 → 下一拍收敛」——若业务需要「写完立刻校验」，校验必须落在写入方自己的读路径（同一数据源现读），不能指望进程内 `ctx.config` 立刻更新（`../design.md` §10-13）。

**没有被漏掉的（设计是对的）**

- `DATABASE_URL`：消费点 = `database.createClient`（步骤 3）/ `initGlobalConfig`（步骤 5），`generateOpenApi` 走 §3.2 规则 A/B 跳过 → ✅ 红线可守。
- `API_PORT`：消费点 = `listen` → ✅。
- `REDIS_URL`：account 的「无默认、返回 undefined」已是延后语义 → ✅。
- `PORT` 绝不回退：现状 `getPortFromEnv` 只读 `API_PORT`，设计已固化 → ✅。

---

## 7. 结论（verdict）

| 判定项 | 结论 |
|---|---|
| §11-1 `preset.systemConfig({...})` 预设集 | **部分成立，需缩小范围**。只有 `server` + `cors` 可用；建议改为 `preset.serverConfig()` + `preset.corsConfig()` 两个原子预设。`account` key 因两种不兼容形状**不能预设**，须先统一数据形状 |
| §3.1 `defineConfig` 的 `env` 声明 | **可覆盖 ~70%**。4 个怪 case 需要新能力：跨字段 all-or-nothing（`ACCOUNT_*`）、判别式联合（`STORAGE_*`）、派生默认（`TEST_DATABASE_URL`）、反义布尔（`FORCE_PATH_STYLE`）。`ENV` 枚举化是 breaking |
| `defineConfig` 自动 `loadEnvFiles()` | **方向对，但缺两个口子**：① 必须支持 `envLayers` 额外层（否则 vitest 测试层冲突）；② 必须同时给 expense/observai 补 `.env.dev`，否则补偿是空转 |
| §5.8 `globalConfig` 的 8 项并集 | **不成立**。`getConfig(key)` 越层（属 account `SystemConfigService`）；6 个服务专属 getter 被业务直接消费却不在并集；`refreshGlobalConfig` 存在 throw/no-op 语义冲突；`subscribe` 只有 2/5 且签名/回调时机未定义 |
| 「校验延后到消费点」 | **基本成立，但漏 5 处**，其中 2 处 🔴：vitest 的 `ENV` 闸门（构建工具进程，非 `startServer` 消费点）、`.env.test.local` 额外层无入口。另有 account `refresh` 必须 throw 的契约需单列 |
| 设计 §4.1 的「删除文件清单」 | **不完整**：五家的 `prisma.config.ts`、`vitest.config.ts`、`test/global-setup.ts`、`test/prisma.ts`、`scripts/seed-*.ts` 都直接 import `source/config/*`，必须一并改造；`account/scripts/check-test-database-isolation.ts` 的源码文本断言需同步更新 |

**最低可落地修订建议（按优先级）**

1. `preset.systemConfig()` → `preset.serverConfig()` + `preset.corsConfig()`；`account`/`storage`/`notice`/`emailProviderFailover` 保持 `passthrough()` 或业务自定义。
2. `defineConfig({ env, envLayers?, globalConfig })` 增加 `envLayers`（默认 `[]`），并明确「自动执行」发生在 `defineConfig` 调用时而非模块 import 时。
3. `globalConfig` API 定为：`getGlobalConfig()`（泛型） + `subscribe()` + `refreshGlobalConfig()`（统一 throw） + 3 个便利方法；`getConfig(key)` 与 6 个服务 getter 明确**不迁入**。
4. `refreshGlobalConfig` 统一为「未初始化 → throw」，并在 §5.8 补 `subscribe` 的回调时机（仅变更时）与返回 `() => void`。
5. 迁移清单补 `prisma.config.ts` / `vitest.config.ts` / `test/*` / `scripts/*` / `check-test-database-isolation.ts`。
6. 新增 4 个 preset 原语：`optionalGroup`、`discriminatedBy`、`booleanishTrue`、`optionalPostgres({ deriveTest })`。

---

## 8. 未确认项（需人工拍板）

| # | 未确认 | 为什么重要 | 建议动作 |
|---|---|---|---|
| U1 | review 的 `account` key 是否允许**数据迁移**（扁平 → 嵌套） | 不迁移，则 `preset.accountService()` 永远不可能存在，`account` 永远 `passthrough` | 找 release 维护者确认 SystemConfig 表可否一次性迁移 |
| U2 | `ENV` 是否要枚举化 | 会 break 任何 `ENV=staging` 的部署（当前合法） | 查 helm / deploy 模板里的 `ENV` 取值 |
| U3 | `subscribe` 的回调时机（仅变更 vs 含初始） | 决定 expense/notice 的 `syncExternalClients` 是否需要保留手动初始调用；写错会导致「配置为空 → 客户端无 baseUrl → 永远报未配置」（`account/clients/index.ts:105-122` 记录过同类事故） | 设计 §5.8 明确一种，并在迁移指南给出对应改法 |
| U4 | `GLOBAL_CONFIG_REFRESH_MS` 是否保留为可配 | 现状有 `NaN → 1ms` 隐患；若保留必须加 schema | 产品层决定 |
| U5 | observai 的 `getPostgresSchema` 缺省 `'public'` 是不是 bug | 若 `DATABASE_URL` 无 `schema=`，app 与 test 会打到不同 schema | 找 observai 维护者确认；`preset.postgres()` 应强制「schema 单一来源」 |
| U6 | observai 的 `STORAGE_*` 是否纳入 `env` 声明 | 10 个变量 + 3 分支，若强行逐变量声明会丢失「driver 决定必填」语义 | 倾向 `env: { STORAGE: { parse: loadStorageConfig } }` 逃生口，需设计层认可 |
| U7 | `admin`/`ldap`/`email`/`githubOAuth` 这些 account 独有 key 是否在 v2 仍由 account 自管 | 若框架 `keys` 只声明 `server`/`cors`，account 的 4 个 key 会「不在框架视野内」，§5.8 的「启动期 warn 到具体 key + 原因」就覆盖不到它们 | 确认是「框架只管声明的 key」还是「框架校验全表」 |
| U8 | 设计 §5.8 提到的 D-A2（cookie 无 `sameSite`/`secure`） | `cookieNames` 只是名字列表，`sameSite`/`secure` 是 cookie 中间件行为，与 `server` key 无 schema 关联 | 转交 cookie 中间件调研线（G）核实 |
