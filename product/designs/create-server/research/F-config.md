# 调研 F：config / globalConfig 现状

> ⚠️ **历史证据，不是规格。** 本文写于单元模型定案前，其中的预设方案与问题清单已随设计改稿被否决或改写，**不得照此实现**；现行规格见 [`../design.md`](../design.md)。下文只保留仓内实测事实与其支撑的结论。

> 目标：裁定当时的 config 设计（`preset.systemConfig()` 与声明式方案）是否成立。
> 依据：当时的 `design.md`（`create-server-v2` 目录，现为 [`../design.md`](../design.md)）。文中 `§x.y` 指向旧稿，编号已随改稿作废；现行对应见 `../design.md` §3.2 / §4.4 / §10.1。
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
> 2. `channelPrefix` 默认值写死 `'account'`（`account/config/global-config.ts:144`）。若多个服务复用同一条失效通道，会**互相触发无谓重载** —— 这也是现行设计放弃「Redis 失效订阅」改成「框架按节拍重跑 + `refreshConfig`」的原因之一（§10-13），通道命名问题随之消失。
> 3. 只有 account 的 `dispose` 会退订/quit Redis 连接；其余仓无 Redis，无此问题；但 expense/notice 的 `dispose` 会把配置**重置为空**，account/release/observai 保留旧值。现行口径：config 单元没有 `dispose`，自动重跑失败时保留上一份（`../design.md` §4.4），不存在「重置为空」的路径。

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
## 7. 结论（verdict）

| 判定项 | 结论 |
|---|---|
| 旧稿的 `preset.systemConfig({...})` 预设集 | **不成立**：只有 `server` + `cors` 可以共用；`account` key 有三种互不兼容的形状，无法预设，只能由各仓自定义 |
| 旧稿「用 `defineConfig` 声明 env」 | **可覆盖约七成**。4 个怪 case 超出表达力：跨字段 all-or-nothing（`ACCOUNT_*`）、判别式联合（`STORAGE_*`）、派生默认（`TEST_DATABASE_URL`）、反义布尔（`FORCE_PATH_STYLE`）；`ENV` 枚举化是 breaking |
| 旧稿「自动 `loadEnvFiles()`」 | 方向对。当时缺的额外 env 层在现行设计里由固定的分层阶梯覆盖（runtime 三层、test 再叠 `.env.test` / `.env.test.local`，外部注入最高，`../design.md` §3.2） |
| 旧稿 `globalConfig` 的 8 项并集 | **不成立**。`getConfig(key)` 越层（属 account `SystemConfigService`）；6 个服务专属 getter 被业务直接消费却不在并集；`refreshGlobalConfig` 存在 throw/no-op 语义冲突；`subscribe` 只有 2/5 且签名/回调时机未定义 |
| 「校验延后到消费点」 | **基本成立，但漏 5 处**，其中 2 处 🔴：vitest 的 `ENV` 闸门（构建工具进程，非 `startServer` 消费点）、`.env.test.local` 额外层无入口。另有 account `refresh` 必须 throw 的契约需单列 |
| 旧稿的「删除文件清单」 | **不完整**：五家的 `prisma.config.ts`、`vitest.config.ts`、`test/global-setup.ts`、`test/prisma.ts`、`scripts/seed-*.ts` 都直接 import `source/config/*`，必须一并改造；`account/scripts/check-test-database-isolation.ts` 的源码文本断言需同步更新 |

> 上述 `preset.*` / `globalConfig` 形态已被单元模型取代，只作历史；现行口径是 config 单元声明 + `ctx.configs` 活视图（`../design.md` §4.4），env 分层与校验见 §3.2，迁移口径见 §9。

---

## 8. 仓内疑点（仅迁移时需要确认）

| # | 疑点 | 为什么重要 |
|---|---|---|
| U1 | release 的 `account` key 是否允许**数据迁移**（扁平 → 嵌套） | 不迁移就无法统一配置形状，各仓只能各写一份 |
| U2 | `ENV` 是否要枚举化 | 会 break 任何 `ENV=staging` 的部署（当前合法） |
| U5 | observai 的 `getPostgresSchema` 缺省 `'public'` 是不是 bug | 若 `DATABASE_URL` 无 `schema=`，app 与 test 会打到不同 schema |
| U6 | observai 的 `STORAGE_*`（10 个变量 + 3 分支）如何声明 | driver 决定必填项，逐变量声明会丢失这层语义，需要逃生口 |
