# defineServer 应用开发与迁移指南

> 状态：**随 notice-service 迁移同步维护中**。每一节都来自已落地的代码；新增/修改约定时请同步改本文与 [`server-framework.md`](../specs/server-framework.md)。
>
> 与 [`server-framework.md`](../specs/server-framework.md) 的关系：规范文档回答为什么这样设计、边界在哪，本文是操作手册，回答怎么写、怎么迁、坑在哪。两者冲突时以规范为准，并回来修正本文。

## 0. 适用对象

- 新建应用：直接按 §1–§4 写，不读迁移章节。
- 存量应用迁移：先读 §12 的迁移顺序，再按 §5–§11 逐项替换。
- 已完成迁移的参考实现：`packages/server/demo/`（最小样例）、notice-service（真实规模：17 个服务、100+ 路由、DB 配置、能力接管、后台任务）。

---

## 1. 五分钟骨架

```
packages/server/
  server.ts        # export const server = defineServer({ ... })
  config/auth.ts   # 普通 AuthConfig 配置项
  config/identity.ts
  config/roles.ts
  index.ts         # startServer(server)
  build/openapi-gen.ts  # generateOpenApi(server) → openapi.json
```

```ts
// server.ts —— 只 import 与接线：不连接、不 listen、不读库
import { defineServer } from '@taicode/common-server'

import { auth } from './config/auth.js'
import { appIdentity } from './config/identity.js'
import { roles } from './config/roles.js'
import { profileClient } from './profile/client.js'
import { settings } from './settings/config.js'
import { memoryStore } from './todo/store.js'
import { todoService } from './todo/service.js'
import { requestTimingPlugin } from './request-timing/plugin.js'
import { healthRoute, listTodosRoute, createTodoRoute } from './todo/routes.js'

export const server = defineServer({
  layers: {
    stores: [memoryStore],
    configs: [settings],
    clients: [profileClient],
    services: [todoService],
    plugins: [requestTimingPlugin],
    routes: [healthRoute, listTodosRoute, createTodoRoute],
  },
  config: {
    app: appIdentity,
    roles,
    auth,
  },
})
```

每个单元和每个 `config` 配置项都由各自职责文件独立导出，再由组合根逐项 import 后填入
`layers` / `config`。不要另建导出整份 `layers` 或 `config` 的聚合模块。

```ts
// index.ts —— 进程入口只有一行
import { startServer } from '@taicode/common-server'
import { server } from './server.js'

await startServer(server)
```

四个入口各管一件事，**不要互相替代**：

| 入口 | 启动 Fastify | 读 env / 连库 | listen | 用途 |
| --- | --- | --- | --- | --- |
| `startServer(server)` | ✓ | ✓ | ✓ | 生产/开发进程 |
| `createTestServer(server)` | ✓ | ✓（测试库） | ✗ | 测试装配 |
| `generateOpenApi(server)` | ✗ | ✗ | ✗ | 构建期生成文档 |
| `loadRuntimeEnvironment()` | ✗ | ✗ | ✗ | 运行期工具进程（`prisma.config.ts`、`scripts/dev|start.js`、seed 脚本）读 env |
| `loadEnvironment({ mode: 'test' })` | ✗ | ✗ | ✗ | 测试工具进程（`scripts/test.js`、测试库准备）：加载测试层，**内置**环境闸门 + schema 闸门 |

---

## 2. 单元速查

| 层 | `ctx` 能拿到 | 允许的 `uses` | 典型职责 |
| --- | --- | --- | --- |
| store | `log`、`env` | 无 | 连接与资源（Prisma、redis、内存表）；`init`/`dispose`、`seeds`（含数据清理） |
| config | `log`、`env`、`stores` | store | 运行期配置，**每 60s 重跑**，通过深层 Proxy 现读 |
| client | `log`、`stores`、`configs` | store、config | 外部服务/队列的封装 |
| service | `log`、`stores`、`configs`、`clients`、`services` | store、config、client、**声明更早**的 service | 业务逻辑；错误翻译的边界 |
| 路由 | `log`、`configs`、`clients`、`services`（仅 `uses` 里声明的） | config、client、service | HTTP 映射：校验 → 调 service → 返回数据 |
| plugin | `log`、`configs`、`clients`、`services` | 同 service | 钩子、装饰、后台任务 |

三条硬规则：

1. **路由拿不到 `stores` / `env`**：要数据就穿过 service。
2. **同层 `service` 只能引用数组中更早声明的**：声明顺序是装配顺序。
3. **`defineServer` 的 `config.app: { service, title, version }` 三项必填**；
   `layers.stores` / `layers.configs` / `layers.services` / `layers.routes` 必须给数组（可为 `[]`）。

名字即契约：`ctx.services.todo` 来自 `defineService({ name: 'todo' })`；改名字等于改所有调用点，定稿后不要动。

---

## 3. 路由写法

```ts
export const createTodoRoute = defineRouter({
  method: 'POST',
  path: '/todo/create',
  operationId: 'createTodo',
  summary: '创建待办',
  tags: ['todo'],
  access: { roles: ['todo-demo/user'] },
  uses: [todoService] as const,
  request: { body: z.object({ title: z.string().min(1) }) },
  response: todoSchema,          // 只声明 data；信封由框架套
  status: 201,                   // 运行期响应码与 OpenAPI 文档共用这一处
  handler: async (request, ctx) => ctx.services.todo.add(request.body.title),
})
```

- `response` 是**数据本身**的 schema，不是 `createResponseSchema(...)` 包裹；框架统一产出 `{status:'SUCCESS',message:'ok',data}`。
- `status` 是成功状态码的唯一来源（默认 200）：声明 `status: 201` 后，运行期响应码与 OpenAPI 文档同时按 201 生成，handler 直接返回业务数据。
- `withRawResponse(reply => …)` 跳过信封（文件下载、SSE、原样 JSON）。
- `access` 映射：

| `access` | `accessControls` | OpenAPI `x-roles` |
| --- | --- | --- |
| `'public'` | `['NoLoginRequired']` | `[]` |
| `'authenticated'` | `[]` | `[]` |
| `{ roles: [...] }` | `[]` | 角色 key |
| `{ securityCode: true }` | `['RequiredSecurityCode']` | — |
| `{ ignorePermission: true }` | `['IgnorePermission']` | — |

- `access: 'public'` 只是「不强制登录」；带了凭证仍会解析身份（可选登录），失败按匿名处理。
- **先看全局角色，再声明服务角色**：`super-admin` / `public` / `service` / `banned` / `frozen`
  由 common 定义、跨服务通用，`access.roles` 的类型默认就包含它们；能用内置角色表达的职责
  不要再造一个服务角色。服务角色（`<service>/<role>`）才在 `defineServer({ config: { roles } })` 声明一次，
  路由只写 key。
- **角色 key 的命名是强制的**：平台内置 `super-admin` / `public` / `service` / `banned` / `frozen` 可直接使用；
  服务私有角色必须是 `<service>/<role>`（`<service>` 与 `app.service` 一致，如 `todo-demo/user`）。
  `defineServer` 会校验 `roles` 与全部路由的 `access.roles`，不合规的 key 在导入时就抛错。
- **`operationId` 命名是强制的**：固定格式为 `<ActionFamily><SelectScope?><OwnerType?><ResourceSingular><Qualifier?>`；
  `SelectScope` 只能是 `Self` / `Any` / `Shared` / `Inherited`，资源名使用单数。
  完整规则见 [`operation-id.md`](../specs/operation-id.md)；权限目录注册前会机械校验，不合规或重复直接阻断启动。
- **标准动作是推荐词表，不是封闭白名单**：标准动作语义准确时优先使用；`import`、`refresh`、`run`、`cancel` 等更准确的领域动作可以保留，但动作词必须与 path 最后一个静态段一致。不要为了套用标准词而把业务命令改成语义更宽的名字。
- **path 的最后一个静态段必须是 action**：`createTodo` 写 `/todo/create`，不写 `/todo`；参数只能连续跟在 action 后面。集合响应和领域动作的完整边界见 [`api-contract.md`](../specs/api-contract.md)。
- `installRouteSchemaGuard` 会在 `onRoute` 校验 `operationId / summary / description / tags / x-roles`，手写 Fastify 路由逃不过。

---

## 4. 内置能力（不要自己再实现）

`registerCore` 在业务路由之前注册：schema 契约与校验、OpenAPI 源、cookie、CORS、响应信封/错误映射、request id，以及内置 auth / rateLimit 插件与系统路由。

系统路由（应用自带同名路由会**重复注册导致启动失败**）：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/` | 根信息 |
| GET | `/health` | 健康检查；自动 fan-out 到暴露 `health()` 的 service |
| GET | `/system/openapi` | OpenAPI 文档（public，原样 JSON） |
| GET | `/system/info` | 版本 + 运行时信息 |
| GET | `/system/health` | API 版健康检查（需登录） |

**`/system/*` 是框架的命名空间**：除上表五条外，应用不要再往 `/system/*` 下挂端点——框架后续新增系统路由会撞名（重复注册直接启动失败）。应用自有端点另开顶级前缀，并继续遵守 action-last 路由，例如 release 的 `/settings/setup`、`/settings/config/list`、`/settings/public/list`、`/settings/config/update`、`/settings/config/toggle`。notice 为兼容旧客户端保留的历史路径属于迁移债，不应复制到新接口。同理，`GET /system/info` 已经提供 `{ version, runtime }`，应用的「公开配置」接口不要再重复暴露 `serverUrl` / 版本这类运行时字段——一份信息只有一个出口。

响应契约：`UserError` → 400、`SystemError` → 500、zod → 400 `INVALID_INPUT`、序列化 → 500、未知 → 500 `UNKNOWN_ERROR`；404 → `NOT_IMPLEMENTED`。**框架不做错误分类**——见 §8。

迁移时先做这张对照表，**旧实现整段删掉**，不要「搬过去改一改」：

| 旧自建实现（notice） | 4.0 公共实现 | 备注 |
| --- | --- | --- |
| `plugins/auth.ts`：解析 Bearer/cookie、`request.token`、`getAuthUser()` | 内置 auth 插件 + `ctx.user` / `ctx.token` | 应用在独立配置中声明 `create` 返回 `AuthService`，再登记到 `config.auth` |
| 手写 `request.cookies.token`、cookie 名硬编码 | 内置 cookie 插件读 `server.cookieNames` | cookie 名是 config 契约，注册 cookie 时也自动带上 |
| `reply.setAuthCookie(...)` 手写 | 内置 `reply.setAuthCookie(name, value, opts)` | `domain` 惰性读 `server.domain`，`secure` 按 `ENV` 决定 |
| `plugins/cors.ts` | 内置 CORS（读 `cors.enabled/origins`） | 配置名必须是 `cors` |
| `plugins/response.ts` + `helpers/response` | 内置信封与错误映射 | 业务不再构造成功信封，旧的 `createSuccessResponse` 写法全部删除 |
| `plugins/openapi.ts` + Scalar `/reference` | `generateOpenApi(server)` + `GET /system/openapi` | 不再需要构建期启动应用 |
| `GET /`、`GET /health` 自建 | 内置系统路由 | 应用同名路由会让 Fastify 启动失败 |
| `helpers/schema` 里的 `queryBodySchema` / `createQueryResultSchema` / `listResponseSchema` / `createPagingSchema` / `createSortSchema` | `@taicode/common-server` 的 `createQueryParamsSchema` / `createQueryResultSchema` / `createListResultSchema` / `createPagingSchema` / `createSortSchema` / `rangeQuery*` / `statisticQuery*` / `fuzzyQuery*` | 公共层**只有 zod、没有 Fastify**；用不上就自己写，不会破坏任何机制 |
| `helpers/schema.createRouterSchema` / `createResponseSchema` | `defineRouter` 的 `request` / `response` | `response` 直接给 data schema，不要再包信封 |

复用判据：**框架需要强制的机制**（schema 守卫、validator/serializer、权限目录、信封、错误映射）在 `core`，应用不得重写；**只是「大家都这么写」的形状约定**（分页/排序/列表）从 `@taicode/common-server` 的 `schema` 出口拿，拿不到再自己写。

---

## 5. 服务配置：auth

默认 auth 的 `verify` 直接抛 `AUTH_NOT_CONFIGURED`，所以「忘记配置」= 所有受保护路由打不通
（不会静默放行）。auth 不是 `defineService` 产物，而是普通 `AuthConfig` 配置对象；框架只在
内部把它编译成隐藏 service。

```ts
// config/auth.ts —— 普通配置项，不是 service 模块
import type { AuthConfig } from '@taicode/common-server'

export const accountAuth = {
  uses: [accountClient] as const,
  create(ctx) {
    return {
      async verify(payload) {
        // payload: { token?, apiKey?, service, operationId?, resource?, accessControls?, metadata? }
        // 返回 { user?, token? }；抛 UserError / SystemError 即可，框架负责信封
      },
      async registerOpenApi(payload) {
        // payload: { openapi, roles }；service/version 从 openapi 的 x-service / info.version 读取
      },
    }
  },
} satisfies AuthConfig<[typeof accountClient]>

// server.ts —— 组合根只登记配置，不在调用处实现 auth
export const server = defineServer({
  layers: {
    stores: [],
    configs: [],
    clients: [accountClient],
    services: [],
    routes: [],
  },
  config: {
    app: appIdentity,
    auth: accountAuth,
  },
})
```

要点：

- 不要自己解析 Bearer / cookie / apikey：内置插件已完成（cookie 名取 `server.cookieNames`），失败也已被规整成 `EXTERNAL_SERVICE_ERROR`。
- `metadata` 已带 `ip / ips / url / method / referrer / requestId / userAgent`，直接转发即可。
- 「未初始化」这类业务前置条件要放在 `verify` 里（抛 `UserError`），不要试图拦截请求。
- 权限契约由框架提交完整 OpenAPI 文档，先校验 `operationId` 命名与唯一性，再调用 `registerOpenApi`。
  本地命名不合规或重复直接阻断启动；外部权限中心注册失败只记日志，不阻断启动。

---

## 6. 配置：从配置源到 config 单元

绝大多数 config 单元都在做同一件事：**从某个数据源读一段值**。这种形态直接用
`defineConfig.from`，只声明值从哪来：

```ts
export const serverConfig = defineConfig.from({
  name: 'server',
  uses: [database] as const,
  loader: async (ctx) => {
    const raw = (await ctx.stores.database.systemConfig.findUnique({ where: { key: 'server' } }))?.value
    if (raw === undefined) return DEFAULT_SERVER_CONFIG   // 未配置：完整默认值
    const parsed = ServerConfigSchema.safeParse(raw)
    if (!parsed.success) {
      ctx.log.warn({ stage: 'config', key: 'server', err: parsed.error }, '[config] server 配置无法解析，回退默认值')
      return DEFAULT_SERVER_CONFIG                       // 写坏了：告警 + 默认值，服务照常运行
    }
    return parsed.data
  },
})
```

| 字段 | 何时执行 | 语义 |
|---|---|---|
| `name` | 定义期 | `ctx.configs` 的键、日志标签、装配期唯一性 |
| `uses` | 定义期 | loader 能看见哪些 store（`ctx.stores.*`） |
| `loader` | 装配期首份 + **每次刷新** | 读数据源并返回这次的完整配置值；校验、默认值、失败处理都在这里 |

`loader` 是配置的**唯一入口**：框架不读、不校验、不兜底。注意两类失败的区别：

- `loader` **抛错** = 刷新失败（首份启动失败、后续保留旧值）——这是基础设施故障，不该被吞；
- 数据**写坏了** = 在 loader 里 `safeParse` 失败后 `warn` + 返回默认值——服务照常运行，下一次刷新还会再试。

这套机制只有两条，其余全部来自框架，单元里一行都不用写：

1. **`loader` 每次刷新都重跑**，结果原子替换旧值。触发方式有三种，机制相同：
   - **首份**：装配期 `await`（失败即启动失败）；
   - **自动节拍**：框架每 60s 重跑一次；
   - **主动刷新**：`await refreshConfig(app)` 立刻重跑——写配置后要马上生效，走 §6.1 的信号。
2. **`ctx.configs.<name>` 是深层 Proxy**，业务每次读都回槽位取当前值。解构、深嵌套、把子对象存进局部变量，读到的都还是当前那份；整体替换时不会留下旧引用。
   注意代理只包容器（普通对象 / 数组）：**叶子值是读取时的快照**。`const { url } = ctx.configs.account.public` 之后刷新，`url` 不变；保留容器、用时再读才是活视图：

```ts
const account = ctx.configs.account       // 活容器
// ❌ const { url } = account.public       解构出的字符串已经定格
// ✅ account.public.serviceUrl            每次读都取当前值
console.log(account.public.serviceUrl)
```

```ts
// loader 更新后，这里立刻读到新值——不需要订阅，也不需要重新取引用
const { serviceUrl } = ctx.configs.account.public
```

需要 `init` / `dispose` 或完全自定义单元生命周期时，才用 `defineConfig({ create })` 手写；
两种写法产出同一种 `ConfigUnit`，自动刷新 / 主动刷新 / 深层活视图完全一致。

- 名字是**框架契约**：`cors` 与 `server` 会被 core 直接读（`cors.origins`、`server.cookieNames`、`server.domain`）。
- **core 读取的 config 必须返回完整对象**：`server` / `cors` 不允许 `null`，默认值在 loader 里补齐。
- `loader` 会被周期性重跑：只做「读一次 + 解析」，别做重活，也不要在这里轮询 / 订阅 / 缓存。
- 写配置后要**立刻生效**，用 §6.1 的信号模式（路由拿不到 `app`）。

### 6.1 写后立即生效：refresh 信号

```ts
// runtime/config-refresh.ts
let refresh: (() => Promise<void>) | null = null
export function setRuntimeConfigRefresher(fn: (() => Promise<void>) | null) { refresh = fn }
export async function refreshRuntimeConfig() { await refresh?.() }

export const configRefreshPlugin = definePlugin({
  name: 'config-refresh',
  setup(app) {
    setRuntimeConfigRefresher(() => refreshConfig(app))
  },
})
```

setup / update 服务在写库成功后 `await refreshRuntimeConfig()`。`createTestServer` 也会跑插件，所以测试里同一路径有效（`reset()` 也会刷新一次）。

---

## 7. 客户端：外部服务 + 活配置

```ts
export const accountClient = defineClient({
  name: 'account',
  uses: [accountConfig] as const,
  create(ctx) {
    return {
      async verifyGateway(body) {
        const config = ctx.configs.account          // Proxy：每次读都是当前值
        return verifyGateway({ body, baseUrl: config.public.serviceUrl, headers: signServiceHeaders(config) })
      },
    }
  },
})
```

- 用 per-call `baseUrl` / `headers`，不要再用模块级单例 + `setConfig` + 拦截器。
- **client 的 `create` 只跑一次**，所以配置必须每次调用时现读（经 Proxy），不能在 `create` 时解构。
- 服务间签名头（`@taicode/auth-sdk` 的 `signToken`）放在 client 里统一加；token 含 `createdTime`，必须**每次调用重签**（notice 实证：放进启动期只会过期）。
- 生成的 hey-api `Options` 类型没有声明 `headers`（运行时支持 `...options` 透传），传签名头时用一次断言收口：
  `verifyGateway({ body, ...requestOptions() } as Options<VerifyGatewayData>)`。
- **不要给文件名起 `client.ts`**：生成器同目录下有 `client/` 子目录，`client.ts` 会让生成代码里的 `import './client'` 解析到你这份文件（notice 的 `clients/account/account.client.ts` 就是为此改名）。

---

## 8. 错误翻译：留在单元边界

框架只认已经翻译好的 `UserError` / `SystemError`；没翻译的异常一律 `UNKNOWN_ERROR`，等于该模块漏了这一步。

- 每个服务在 `source/errors.ts` 用 `UserError.define` / `SystemError.define` 建立稳定错误目录。错误码使用全大写稳定标识，上下文只放定位与排障所需字段；不要在各层临时拼字符串错误码。
- service、store、client 的对外边界禁止裸抛普通 `Error`。底层库、网络、文件系统异常必须先翻译；遗漏翻译会丢失业务语义并退化成 `UNKNOWN_ERROR`。
- 数据库：在 store 里统一翻译最省事——notice 的 `database` store 用 Prisma `$extends({ query: { $allOperations } })` 把五类 Prisma 错误包成 `SystemError('DATABASE_ERROR')`。
  扩展后的客户端**不能**赋值给 `PrismaClient`（扩展类型缺 `$on` 等成员），所以不要写 `as unknown as PrismaClient` 抹平类型：
  把 store 的句柄类型定义成 `Database = ReturnType<typeof createDatabaseClient>`，service 工厂一律收 `Database`；测试里的 `testApp.db` 就是同一个工厂的产物。
  这样单测覆盖到的就是生产那条错误翻译链路，工厂签名也不再依赖 Prisma 的具体实现。
- 下游 HTTP / SDK：在 client 里翻译成 `EXTERNAL_SERVICE_ERROR`，带 `service` / `operation` / `statusCode`。
- 业务规则（找不到、无权、已存在）：在 service 里抛 `UserError`，码写进 `errors.ts`。
- 框架按错误类型映射状态码（`UserError` → 400、`SystemError` → 500），不会按每个业务错误码维护一份状态码表。

**日志**：单元里只用 `ctx.log`（`LoggerLike`），不要再 import `@taicode/common-base` 的全局 logger。签名是 `(obj, msg)`：
`log.warn({ emailId: email.id }, '发送失败')`。后台任务、长驻循环都在 `create(ctx)` 里把 `ctx.log` 注入工厂，单测传一份静默实现即可。

---

## 9. 后台任务

```ts
export const emailProcessorPlugin = definePlugin({
  name: 'email-processor',
  uses: [emailProcessorService] as const,
  setup(app, ctx) {
    ctx.onReady(async () => { ctx.services.emailProcessor.start() })
    app.addHook('onClose', async () => { await ctx.services.emailProcessor.stop() })
  },
})
```

- 启动放 `onReady`（路由已注册、配置已加载），停止放 `onClose`。
- 测试里 `createTestServer` 也会触发 `onReady`：需要「测试不启动 worker」时，用 config 或 env 在 `start()` 内部早退，不要靠模式开关。

---

## 10. Seeds：初始化数据与测试基线的唯一来源

**数据初始化写在 seeds 里；数据清除分两层。** store 的 `clean` 整体清空它拥有的数据，是 `reset()` / `reprovision()` 的**第一道**；只有没声明 `store.clean` 的 store 才退回它的 `seed.clean` 按标记精确回滚——seed 不知道库里还有哪些数据，按标记逐条删既慢又容易漏。因此删表 / 清 namespace 这类「整体清空」实现只放在 store 的 `clean` 里，store 有了它，功能 seed 一般不需要自己的 `clean`。代价：整体清空不能与同库并行测试文件同时使用（见 `fileParallelism: false`）。

seeds 是 store 的子机制，所以放在 store 目录**里面**；再按**功能**分目录：

```
source/stores/database/
  index.ts                    # defineStore({ seeds: databaseSeeds, clean: cleanDatabase })
  types.ts                    # Database 类型（seeds 引用它，避免反向依赖 index.ts）
  seeds/
    index.ts                  # 默认清单 + loadDatabaseSeeds()
    baseline.ts               # databaseBaselineSeed：load 预置数据（store 有 clean，无需 seed.clean）
    clean.ts                  # cleanDatabase()：唯一一份删表实现，由 store.clean 调用
    event/
      default-category.ts     # loadDefaultEventCategory：该功能域的初始化数据
```

功能 seed 文件同时导出两样东西：

```ts
export async function loadDefaultEventCategory(db: Database): Promise<void> {
  await db.eventCategory.upsert({ where: { id: 'default' }, update: {}, create: { /* ... */ } })
}

export const defaultEventCategorySeed = defineStoreSeed<Database>({
  name: 'event-default-category',
  environments: ['development', 'production', 'test'],
  load: loadDefaultEventCategory,
})
```

测试与应用装配走**同一条**装载路径：

| 使用场景 | 用哪个 |
| --- | --- |
| 应用装配 / `createTestServer.reset()` | `databaseSeeds`（框架 `runSeeds` 执行） |

不要把 seeds 再暴露成「手动重放」的第二个入口：那会让测试出现与装配期不一致的基线。

- 默认清单里只放「应用本身需要的数据」；生产基础数据、开发演示数据、测试夹具必须拆成独立 seed 模块，分别声明 `production` / `development` / `test`，禁止在同一个模块里按 env 混装。用例专属数据留在用例里直接写库，不要为了统一塞进 seeds。
- 装载条件与顺序：启动时只执行 `environments` 包含当前 `ENV` 的 seed；顺序 = store 里 seeds 数组顺序，`deps` 可跨 seed 提优先级。
- **幂等是硬要求**：dev 重启与每次 `reset()` 都会重放，用 `upsert` 或「先查后建」。
- **清理分两层写**：`store.clean` 按 store 声明序整体清空，是 `reset()` / `reprovision()` 的第一道；notice 的 `database` store 在这里调用唯一的 `cleanDatabase(db)`。所属 store 已声明 `clean` 时，它的 seed `clean` 不再执行；只有 store 无法整体清理时，才写 `seed.clean` 按标记逆序精确回滚。
- **生产初始化数据也走 seed**：生产启动会执行声明了 `production` 的基础 seed。部署链路不再维护第二份迁移脚本；`clean` 仍只由测试入口在可清理环境调用，生产启动绝不执行清理。
- **setup 事务、懒创建默认数据不属于 seed**（它们是业务写入），保持 service 调用。

**不要用「再造一个 store」的办法注入额外 seeds**：框架的 `uses` 校验按单元身份比对，configs / services 声明的是 `databaseStore` 这个对象，另建一个带额外 seeds 的工厂产物无法满足它们（装配期报「引用的 store 不在本次定义里」）。默认清单放在 `stores/<store>/seeds/index.ts`；测试专属数据直接写库。

---

## 11. 测试

分层原则：**只有一个装配入口，没有第二种取库方式**。

| 测什么 | 怎么测 |
| --- | --- |
| 路由 / 装配 / 能力接管 / 配置活视图 | `createTestApp({ routes })`，用 harness 包装的 `inject` 发请求 |
| 单模块业务逻辑 | 同一份 `createTestApp({ routes: [] })`，从 `testServer.services.<name>` 取实例 |

`createTestServer` 没有 mock/override 参数——要替换实现就在另一份组合定义里换成测试版 auth 配置或替代单元。harness 的做法是**组合生产定义**，因此库连接、config、seeds、`reset()` 与生产完全同源：

```ts
// source/test/app.ts
export async function createTestApp(options: CreateTestAppOptions = {}) {
  const definition = server.definition

  const testServer = await createTestServer(
    defineServer({
      config: definition.config,
      layers: {
        ...definition.layers,
        // 能力接管：测试里不连 account 网关
        services: [
          ...definition.layers.services.filter((unit) => String(unit.name) !== 'accountAuth'),
          createTestAuthService(options.user),
        ],
        // 后台 worker 不随测试启动
        plugins: options.plugins ?? [configRefreshPlugin],
        // service 单测传 []：少注册路由，其余装配一步不少
        routes: options.routes ?? definition.layers.routes,
      },
    }),
  )

  const inject: TestInject = (request) =>
    testServer.app.inject({
      ...request,
      headers: withAuth
        ? { authorization: `Bearer ${TEST_TOKEN}`, ...(request.headers ?? {}) }
        : request.headers,
    })

  return { app: testServer.app, inject, testServer, db: testServer.stores.database, reset: () => testServer.reset(), close: () => testServer.app.close() }
}
```

service 单测的形状与路由测试完全一样：

```ts
beforeAll(async () => { testApp = await createTestApp({ routes: [] }) })
beforeEach(async () => {
  await testApp.reset()
  service = testApp.testServer.services.globalVariable   // 生产里跑的那份实例
  db = testApp.db
})
afterAll(async () => { await testApp.close() })
```

`TestInject` 直接复用 common 导出的类型，测试仓因此不需要依赖 `light-my-request`：

```ts
import type { InjectOptions, LightMyRequestResponse } from '@taicode/common-server'

export type TestInject = (options: InjectOptions) => Promise<LightMyRequestResponse>
```

**不要给 `app.inject` 重新赋值**：Fastify 的 `inject` 有三个重载且依赖 `this.ready`，包装函数无法在不强转的情况下贴回原属性。
把默认头做在 harness 返回的 `inject` 上，路由测试统一调 `inject(...)`，`testServer.app` 保持原生实例。

- 测试 env 由框架结算：`loadEnvironment({ mode: 'test' })` 加载测试层，并**内置**环境闸门（`ENV` ∈ `development`/`test`）+ schema 闸门（`DATABASE_URL` 的 schema 必须以 `_test` 结尾）。没有包装函数——`createTestServer` 与 `scripts/test.js` 调的都是这一个入口。**测试连接串就是 `.env.test` 里的 `DATABASE_URL`**：没有 `TEST_DATABASE_URL` 之类的第二变量，也不做派生；`ctx.env.DATABASE_URL` 就是它，store 只读 `ctx.env`。
- 每个文件 `beforeAll` 装配一次（`createTestApp`），`beforeEach: await testApp.reset()`，`afterAll: await testApp.close()`。不要手写删表清单：`reset()` 先由 `store.clean` 整体清空、再让清不了整体的 store 靠 `seed.clean` 回滚。它没有选项，唯一职责就是「回到装配后的基线」；因为整体清空会删掉别的文件正在用的数据，同库多文件必须串行（`fileParallelism: false`），复位期间不应有在途请求。
- `reset()` 回到的是**基线**（默认 seeds），不是空库：断言数量时把基线算进去。
- **不要给 service 单测另造取库函数**（`createTestDb` / `resetTestDatabase` 这类「测试专用口子」）：它们只会在生产装配之外漂移。拿 `testApp.db` 写用例数据、拿 `testApp.testServer.services.*` 断言业务，`routes: []` 就是唯一差别。**清表实现只有一份**（`stores/<store>/seeds/clean.ts`，由 store 的 `clean` 调用）。
- 共享基线数据放 `stores/<store>/seeds/<feature>/`；只服务单个用例的 insert 留在用例里（用例特有数据不是 fixture，不要为了「统一」而抽出去）。
- **测试里改配置走生产路径**：服务依赖的配置（如 release 的 storage）在路由测试里写成 `SystemConfig` 记录，再调 `testApp.refresh()`——和 `POST /settings/config/update` 之后的行为完全一致。不要在 harness 里再加一个「测试配置入口」，也不要给 config 单元塞 mock。
- `source/test/` 只放**装配 harness**（`app.ts`）。env 分层、测试库结算、建表这些进程级准备属于工具进程，交给 `scripts/`，不要写 `globalSetup`：

```js
// scripts/test.js：先准备测试库，再跑 vitest
import { loadEnvironment } from '@taicode/common-server'

const env = loadEnvironment({ mode: 'test' })
const childEnv = { ...process.env, DATABASE_URL: env.DATABASE_URL }

console.log('[test] 同步 schema → 测试库') // 不打印连接串：它含密码
run(require.resolve('prisma/build/index.js'), ['db', 'push'], childEnv)
run(resolveBin('vitest', 'vitest.mjs'), ['run', ...process.argv.slice(2)], childEnv)
```

`.env.test` **不入库**（含口令：`ENV=test` + 测试 schema 的 `DATABASE_URL`），仓库里只放 `.env.test.example` 作模板，新人复制成 `.env.test` 后按本机测试库改口令。

env 文件**只在工作目录查找**：每个包的 env 留在自己的包里（`packages/server/.env.test`、`packages/console/.env.local`）。monorepo 从仓库根发起命令时，workspace runner（`turbo` / `pnpm -C packages/xxx`）会在**包目录**里执行任务，因此各包读到的始终是自己的 env——不要把多个包的 env 合并到仓库根目录，那会让它们的变量互相覆盖。

- env 只走框架出口：运行期工具（`prisma.config.ts`、`scripts/dev|start.js`）用 `loadRuntimeEnvironment()`，测试入口（`scripts/test.js`，随后由 `createTestServer` 再结算一次）用 `loadEnvironment({ mode: 'test' })`——两道闸门就在函数内部，不要另写包装。脚本里**不要写 `process.env.ENV`、也不要出现 `.env.*` 文件名**；更不要引入 `TEST_DATABASE_URL` 这类第二变量。
- 建表用 `prisma db push` 且**只连测试 schema**（测试库不跑 migration 历史）；vitest 继承同一个 `DATABASE_URL`，测试里装配出来的 store 连的就是这个库。
- 调子进程用 `process.execPath` + 解析到的 CLI 入口（`resolveBin('vitest', 'vitest.mjs')`），不要 `spawnSync('pnpm', ...)`：Windows 下是 `.cmd`，且 `vitest/vitest.mjs` 被 `exports` 封住时要从 `package.json` 目录推路径。

### 11.1 接口契约验收

路由测试验证行为，契约测试验证“接口声明本身没有漂移”。项目应保留 `source/test/api-contract.test.ts`，直接读取 `generateOpenApi(server)` 的结果：

```ts
import { generateOpenApi } from '@taicode/common-server'
import { validatePermissionOpenApi } from '@taicode/common-server/core'

let spec
beforeAll(async () => {
  spec = await generateOpenApi(server)
})

it('满足 common OpenAPI 契约', () => {
  expect(validatePermissionOpenApi(spec)).toEqual([])
})
```

构建脚本必须再调用一次阻断式校验，确保坏契约无法产出 OpenAPI：

```ts
import { assertPermissionOpenApi } from '@taicode/common-server/core'

const spec = await generateOpenApi(server)
assertPermissionOpenApi(spec)
await writeOpenApi(spec)
```

除 common 已机械校验的结构、`operationId`、path 参数和 action 对应外，项目还应审计：

- 除框架五个固定 GET 端点外，仅使用 `POST`；
- `list` 没有业务请求体、筛选 query 和额外同级返回字段；分页 `query` 严格为 `{ total, list }`，游标查询严格为 `{ list, next }`；
- `query` 与 `range` / `statistic` 变体使用对应 schema 工厂，没有临时夹带其他聚合块；
- `delete` 不使用业务请求体，返回 `boolean` 或项目明确声明的结果 DTO；
- 领域动作的请求、响应和错误码使用稳定 schema，且没有与标准动作混用同义词。

完整规则和测试边界见 [`api-contract.md`](../specs/api-contract.md)。契约测试失败时修改声明，不要用白名单绕过。

---

## 12. 迁移顺序（notice 实证）

1. **先立骨架**：`server.ts`（空数组）+ `index.ts`。旧装配先留着，等新链路能跑再删。
2. **env / store / seeds**：把连接串解析搬进 store，只读 `ctx.env`；`dispose` 断连；初始化数据与清库写进 `defineStoreSeed`。
3. **配置源改 config 单元**：每个配置段一个单元，名字对齐 core（`server` / `cors`）；删除轮询与订阅。
4. **外部客户端改 client 单元**：per-call baseUrl，删除单例拦截器。
5. **auth 配置**：把旧 auth 插件翻译成独立模块导出的 `AuthConfig`，逐条对齐错误映射与文案，再由组合根登记到 `config.auth`。
6. **服务改 service 单元**：先用 `create(ctx){ return createOldFactory(ctx.stores.x) }` 包一层，行为零变化；再把跨模块编排从路由搬进 service。
7. **路由改 `defineRouter`**：按模块迁移，schema 去信封；对照 accessControls 打 `access`。
8. **删旧装配**：`app.ts`、自建插件（response/openapi/cors/auth）、全局配置、旧 router。
9. **入口收口**：`startServer`、`generateOpenApi`；构建期不再启动应用。
10. **测试基座**：`createTestServer` + harness，先改路由测试，再处理能力接管测试。
11. **验证**：`tsc` / `lint` / `build:openapi` / `vitest` / 冷启动冒烟 + 控制台客户端再生成。

---

## 13. 常见坑

1. **路径冲突**：应用自己的 `GET /`、`GET /health`、`GET /system/info`、`GET /system/health`、`GET /system/openapi` 与内置系统路由重复 → Fastify 启动即报错。迁移时先删同名路由；内置 `/system/info` 已经返回 `{ version, runtime }`，应用不要再定义一份（release 实测：旧 `/system/info` 被内置路由遮蔽，spec 里只剩框架版本）。
2. **config 返回 `null`**：core 直接读 `server.cookieNames`，`null` 会在启动后面的阶段炸。默认值必须在 config 单元里。
3. **`status: 201` 漏写**：运行期响应码和 OpenAPI 文档都会按默认 200 生成。
4. **`uses` 顺序**：service 引用同层 service 时，被引用者必须声明在数组更前面。
5. **env 白名单**：`ctx.env` 只有 `ENV / API_PORT / LOG_LEVEL / DATABASE_URL / REDIS_URL`；应用私有变量读 `process.env`，但要在 store/config 单元里读，不要散落。
6. **`openapi-build` 模式不再存在**：构建期用 `generateOpenApi(server)`，它不装配、不读 env；别再为「构建时启动应用」保留分支。
7. **响应 schema 还包着信封**：`response` 只给 data；包了就变成双层信封。
8. **`createTestServer` 不能注入 mock**：替换能力就写替代单元；测试间的共享状态用 `reset()`。
9. **`/reference` 不存在了**：文档在 `GET /system/openapi`；控制台的 openapi 产物改由 `generateOpenApi` 写出。
10. **插件拿不到 `stores` / `env`**：需要数据就经过 service，需要 env 就放到 config 单元。
11. **生成客户端的目录名撞车**：`clients/account/client/` 是生成器产物，自己再写 `clients/account/client.ts` 会让 `import './client'` 指错文件（全套生成代码报「no exported member」）。自定义包装层换个名字，如 `account.client.ts`。
12. **两份删表清单**：测试的 `cleanupTestData` 与 store 的 `clean` 各写一遍，加表时必漏一个。把唯一实现放进 `stores/<store>/seeds/clean.ts`，在 store 的 `clean` 里调用；不要在 seed 的 `clean` 里再写一遍整体清空（seed 只回滚自己的标记）。
13. **把用例数据塞进默认 seeds**：默认清单会被开发库执行，且每个用例都要为它买单。只把「应用本身需要的数据」放进默认清单；用例数据留在用例里直接写 `testApp.db`，多处复用的在测试文件里写成辅助函数。
14. **service 的 `uses` 不含间接依赖**：`ctx` 只映射**自己 `uses` 里写过**的单元。即使 client 内部声明了 `uses: [accountConfig]`，service 里想读 `ctx.configs.account` 也必须自己写 `uses: [accountConfig, accountClient]`。
15. **用 `z.any()` / `z.json()` 表达 JSON 字段**：`z.any()` 直接漏 `any`；`z.json()` 的输出是 zod 的 `JSONType`，
    对象索引签名是必选的，而 Prisma 的 `JsonObject` 是可选索引签名，两者互不 assignable，最后只能靠强转收场。
    做法：定义 `jsonSchema`（读取/输出，类型取 `Prisma.JsonValue`）与 `jsonObjectSchema`（写入侧，`Record<string, JsonValue>`），
    两者都能直接交给 Prisma；写入侧不接受顶层 `null`（顶层 null 在 Prisma 里要用 `Prisma.JsonNull` 表达）。
16. **返回 `null` 的成功响应**：handler 返回 `null`（例如「没有可用更新」）必须由路由层包成信封；`preSerialization` 只处理非空载荷，裸 `null` 会与响应 schema 冲突并变成 500。框架已在 `compileRouter` 里统一处理（`response` 声明 `.nullable()` 即可），业务路由不要再手写信封或 `withRawResponse()`。
17. **错误码未声明**：`UserError.define` / `SystemError.define` 之外的类型会在抛出的那一刻才炸。迁移旧代码时先把用到的码补进 `source/errors.ts`（release 补了 `EXTERNAL_SERVICE_ERROR`、`SECURITY_CODE_REQUIRED`、`SYSTEM_NOT_INITIALIZED`）。
18. **`SystemConfig` 没进基线 seed 的 `clean`**：`reset()` 会保留上一个用例写的配置，后续用例拿到的不是默认值。基线的 `clean` 要删 `systemConfig`，让 config 单元的 loader 重新读到「未配置」，从而回到默认值（loader 必须返回完整对象，见坑 2）。
19. **在脚本里自己实现 env**：框架在**首次 import** 时快照 `process.env` 作为「外部注入」，且这是唯一能压过 `.env.local` 的通道。脚本里写 `process.env.ENV ??= 'test'` 再「晚一点」import 框架，等于绕过分层、把顺序变成隐式约定；写静态 import 又会被 `.env.local` 的 `ENV=development` 抢先，`.env.test*` 根本不加载。正确做法只有一个：测试入口调 `loadEnvironment({ mode: 'test' })`，运行期调 `loadRuntimeEnvironment()`，`ENV` 与层名都不出现在业务代码里。

---

## 14. notice-service 迁移检查清单

- [ ] `server.ts` 定义 + `startServer` 入口
- [ ] `database` store（`ctx.env` 建连、`dispose`、Prisma 错误翻译）+ `databaseBaselineSeed`（load / clean）
- [ ] `server` / `cors` / `account` / `emailProviderFailover` 四个 config 单元（带默认值）
- [ ] `account` client（活 baseUrl + 服务签名）
- [ ] `accountAuth`（`config.auth`）：gateway 校验、错误映射、`SYSTEM_NOT_INITIALIZED`、权限目录上报
- [ ] 17 个 service 单元 + `eventDispatch`（跨模块编排从路由搬出）
- [ ] 100+ 路由全部 `defineRouter`，`access` 对齐旧 `accessControls`
- [ ] 删除 `app.ts` / `plugins/*` / `config/*` / 本地 `createRouterSchema`、`createResponseSchema`
- [ ] `email-processor` 改为 plugin（`onReady` 启动 / `onClose` 停止）
- [ ] `prisma.config.ts` 改用 `loadRuntimeEnvironment()`；`scripts/dev.js` / `test.js` / `start.js` 分走 env、测试库结算与 `prisma db push`（不再有 globalSetup）
- [ ] `source/test/` 只剩装配 harness；**不存在**测试专用的取库 / 清库函数
- [ ] 路由测试与 service 单测都走 `createTestApp`（单测传 `routes: []`），从装配后的实例取 service
- [ ] `build/openapi-gen.ts` 在写文件前调用 `assertPermissionOpenApi`
- [ ] 存在读取 `generateOpenApi(server)` 的项目级 `api-contract.test.ts`
- [ ] `generateOpenApi` 产出 `packages/console/build/openapi.json`
- [x] `http-callback/processor` 及其 send-record 服务、单测已删除（历史上从未接线，无任何消费方；表结构暂留，未做迁移）

---

## 15. release-service 迁移实录（第二个项目）

release 的形态与 notice 不同（无后台 worker、按产品/版本/归档组织、控制台消费 OpenAPI），迁移中补充了以下实证：

| 场景 | 结论 |
| --- | --- |
| 旧 `GET /`、`GET /health`、`GET /system/info` | 全部由框架内置取代，应用侧删除；控制台读取内置 `/system/info` 的 `{ version, runtime }`，不再依赖自定义 `adminUsernames` |
| 服务需要管理员配置（storage） | `defineConfig.from({ loader })` 读 `SystemConfig`，未配置/解析失败时返回完整默认值；路由测试写 `SystemConfig` 后 `refresh()`，与生产写后生效同路径 |
| `update` 路由返回 `null` | `response: BaseReleaseSchema.nullable()`；框架 `compileRouter` 负责把 `null` 包成信封（见坑 16） |
| `systemSetup` 重复初始化 | `UserError('SYSTEM_ALREADY_INITIALIZED')` → 400；不再是 500 |
| 归档文件名上限 | schema 上限 255 与数据库一致，超长直接 `INVALID_INPUT`；测试期望 400 |
| 控制台客户端 | `build:api` 显式读 `packages/server/output/openapi.json`；account 客户端仍从 account 网关拉取；两者分 target 生成 |
| 测试库 | `.env.test` 由 `.env.test.example` 生成、**不入库**（含口令，`ENV=test` + `schema=release_test`）；`scripts/test.js` 先 `prisma db push` 再跑 vitest |

验证口径：`tsc --noEmit`、`eslint`、`build:openapi`（32 个端点，含 5 个内置系统端点）、`vitest run` 14 个文件 / 180 个用例全部通过。

## 16. 交付物：镜像 / Helm / CI（release 实证）

应用跑通只是第一步；「可上线」还要求交付物与框架的约定一致。以下是 release 与 notice
统一后的标准形态，新项目直接照抄，不要维护第二套：

### 16.1 单镜像（nginx + node）

| 约定 | 原因 |
| --- | --- |
| `vendor/*.tgz` 随仓库提交，Dockerfile 先 `COPY vendor` 再 `pnpm install` | CI / Docker 只看得到本仓库，不能依赖 `file:../common` |
| 构建阶段跑 `build`（Prisma generate → Vite SSR → OpenAPI），**不跑客户端生成** | 客户端生成要联网、会改源码，是显式同步动作 |
| 构建末尾重装一次 `--prod`，并临时移出 console 的 `package.json` | 运行镜像不带前端依赖；`prisma` CLI 留在 `dependencies` 供迁移 Job 使用 |
| 运行阶段不装 pnpm，`node output/index.js` 由 supervisord 托管 | 产物是单个 ESM 文件，运行时不需要包管理器 |
| 入口**不自动迁移**；`RUN_MIGRATIONS=true` 仅用于单机调试 | 多副本滚动发布时同时迁移既慢又危险；k8s 交给 Helm Job |
| `sed -i 's/\r$//'` 兜底 entrypoint/supervisord，仓库 `.gitattributes` 统一 LF | Windows 工作区会产出 CRLF，shebang 带 `\r` 直接启动失败 |
| `HEALTHCHECK` 指向 `${API_PREFIX}/health` | 走 nginx → node，验证整条链路 |

### 16.2 Helm Chart

- 迁移：`templates/migration-job.yaml` 以 `pre-install,pre-upgrade` hook 执行
  `node /app/node_modules/prisma/build/index.js migrate deploy`，失败即中止发布；
- 探针分层：startup/readiness 用 `/api/health`（触库），liveness 用 `/`（不触库），
  数据库抖动不会放大成重启；
- 发布策略：`maxUnavailable: 0`、`terminationGracePeriodSeconds: 45`、
  `minReadySeconds`、PDB（单副本环境关闭）、`runAsNonRoot` + drop ALL；
- `DATABASE_URL` **不出现在 values 文件**，由流水线 `--set-string` 从 secrets 注入。

### 16.3 CI

| 作业 | 内容 |
| --- | --- |
| lint | `build:prisma` 后 `git diff --exit-code`（生成物漂移）、server `eslint && tsc --noEmit`、console lint |
| test | `postgres:17-alpine` 服务容器 + `psql` 建 `*_test` schema，`scripts/test.js` 自行 `db push` |
| build | 构建两端 + 只重新生成本地客户端（`build:api:release`）并检查 diff |
| image | 构建镜像（不推送）+ Helm v4 lint/render 两份 values |

部署流水线统一 `--rollback-on-failure --wait`；Helm v4 已无 `--atomic`。

### 16.4 生产依赖安装：三个实测坑

1. **不要在已有依赖树上原地 `pnpm install --prod`**。`node-linker=hoisted` 下裁剪会触发
   `ERR_PNPM_EEXIST … esbuild_tmp_N`（rename 临时目录冲突）。安装前先
   `rm -rf node_modules packages/*/node_modules`，全新目录不走裁剪路径；版本仍由 lockfile 决定
   （`--no-frozen-lockfile` 只为「console 清单被临时移走」这一次解析，装完还原原文件）。
2. **不要断言 `react` 不存在**。`prisma` CLI 依赖 `@prisma/studio-core`，会把 react / react-dom /
   radix / visx 带进运行镜像；迁移 Job 需要 prisma CLI，这份体积是必要成本。判据换成控制台独有包
   （release 用 `easymde`，notice 用 `monaco-editor`）。
3. **基础镜像用 `NODE_IMAGE` build arg 兜底**。构建机连不上 Docker Hub 时，
   `--build-arg NODE_IMAGE=<mirror>/library/node:22-alpine` 即可，Dockerfile 默认值保持不变，
   CI 仍走官方镜像。

部署前冒烟顺序：本机 `docker run` 起容器 → `/api/`、`/api/health`、`/api/system/openapi`、`/`
全部 200 → `docker save | ctr -n k8s.io images import -` → `helm upgrade --wait`（迁移 Job 先跑）。
release 在 dev 集群（revision 10、`release.taicode.dev`）按此链路实测通过。
