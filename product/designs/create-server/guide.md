# defineServer 应用开发与迁移指南

> 状态：**随 notice-service 迁移同步维护中**。每一节都来自已落地的代码；新增/修改约定时请同步改本文与 `design.md`。
>
> 与 `design.md` 的关系：`design.md` 是**规范**（为什么这样设计、边界在哪），本文是**操作手册**（怎么写、怎么迁、坑在哪）。两者冲突时以 `design.md` 为准，并回来修正本文。

## 0. 适用对象

- 新建应用：直接按 §1–§4 写，不读迁移章节。
- 存量应用迁移：先读 §12 的迁移顺序，再按 §5–§11 逐项替换。
- 已完成迁移的参考实现：`packages/server/demo/`（最小样例）、notice-service（真实规模：17 个服务、100+ 路由、DB 配置、能力接管、后台任务）。

---

## 1. 五分钟骨架

```
packages/server/
  server.ts        # export const server = defineServer({ ... })
  index.ts         # startServer(server)
  build/openapi-gen.ts  # generateOpenApi(server) → openapi.json
```

```ts
// server.ts —— 只做声明，不连接、不 listen、不读库
import { defineServer } from '@taicode/common-server'

export const server = defineServer({
  app: { service: 'todo-demo', title: 'Todo Demo', version: '0.1.0' },
  roles: [{ key: 'demo.user', name: '演示用户', description: '…', global: false }],
  stores: [memoryStore],
  configs: [settings],
  clients: [profileClient],
  services: [todoService, demoAuthService],
  plugins: [requestTimingPlugin],
  routes: [healthRoute, listTodosRoute, createTodoRoute],
})
```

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
| `loadRuntimeEnvironment()` | ✗ | ✗ | ✗ | 工具进程（`prisma.config.ts`、globalSetup、seed 脚本）读 env |

---

## 2. 单元速查

| 层 | `ctx` 能拿到 | 允许的 `uses` | 典型职责 |
| --- | --- | --- | --- |
| store | `log`、`env` | 无 | 连接与资源（Prisma、redis、内存表）；`init`/`dispose`/`clean`、`seeds` |
| config | `log`、`env`、`stores` | store | 运行期配置，**每 60s 重跑**，通过深层 Proxy 现读 |
| client | `log`、`stores`、`configs` | store、config | 外部服务/队列的封装 |
| service | `log`、`stores`、`configs`、`clients`、`services` | store、config、client、**声明更早**的 service | 业务逻辑；错误翻译的边界 |
| 路由 | `log`、`configs`、`clients`、`services`（仅 `uses` 里声明的） | config、client、service | HTTP 映射：校验 → 调 service → 返回数据 |
| plugin | `log`、`configs`、`clients`、`services` | 同 service | 钩子、装饰、后台任务 |

三条硬规则：

1. **路由拿不到 `stores` / `env`**：要数据就穿过 service。
2. **同层 `service` 只能引用数组中更早声明的**：声明顺序是装配顺序。
3. **`defineServer` 的 `app: { service, title, version }` 三项必填**；`stores`/`configs`/`services`/`routes` 必须给数组（可为 `[]`）。

名字即契约：`ctx.services.todo` 来自 `defineService({ name: 'todo' })`；改名字等于改所有调用点，定稿后不要动。

---

## 3. 路由写法

```ts
export const createTodoRoute = defineRouter({
  method: 'POST',
  path: '/todo',
  operationId: 'createTodo',
  summary: '创建待办',
  tags: ['todo'],
  access: { roles: ['demo.user'] },
  uses: [todoService] as const,
  request: { body: z.object({ title: z.string().min(1) }) },
  response: todoSchema,          // 只声明 data；信封由框架套
  status: 201,                   // 返回 created(...) 时必须写
  handler: async (request, ctx) => created(await ctx.services.todo.add(request.body.title)),
})
```

- `response` 是**数据本身**的 schema，不是 `responseSchema(...)` 包裹；框架统一产出 `{status:'SUCCESS',message:'ok',data}`。
- `created(data)` 运行期固定 201；**文档状态码取 `status` 字段**，所以 `created` 必须配 `status: 201`，否则 OpenAPI 写 200。
- `raw(reply => …)` 跳过信封（文件下载、SSE、原样 JSON）。
- `access` 映射：

| `access` | `accessControls` | OpenAPI `x-roles` |
| --- | --- | --- |
| `'public'` | `['NoLoginRequired']` | `[]` |
| `'authenticated'` | `[]` | `[]` |
| `{ roles: [...] }` | `[]` | 角色 key |
| `{ securityCode: true }` | `['RequiredSecurityCode']` | — |
| `{ ignorePermission: true }` | `['IgnorePermission']` | — |

- `access: 'public'` 只是「不强制登录」；带了凭证仍会解析身份（可选登录），失败按匿名处理。
- 角色 key 只在 `defineServer({ roles })` 声明一次，路由只写 key。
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
| POST | `/system/info` | 版本 + 运行时信息 |
| POST | `/system/health` | API 版健康检查（需登录） |

响应契约：`UserError` → 400、`SystemError` → 500、zod → 400 `INVALID_INPUT`、序列化 → 500、未知 → 500 `UNKNOWN_ERROR`；404 → `NOT_IMPLEMENTED`。**框架不做错误分类**——见 §8。

---

## 5. 能力接管：auth

默认 `auth` 的 `verify` 直接抛 `AUTH_NOT_CONFIGURED`，所以「忘记接管」= 所有受保护路由打不通（不会静默放行）。

```ts
export const accountAuth = defineService({
  name: 'accountAuth',
  override: auth,
  uses: [accountClient] as const,
  create(ctx) {
    return {
      async verify(payload) {
        // payload: { token?, apiKey?, service, operation?, resource?, accessControls?, metadata? }
        // 返回 { user?, token? }；抛 UserError / SystemError 即可，框架负责信封
      },
      async registerPermissionOperations(payload) {
        // payload.operations 每条含 { operation, summary, description, tags, permissions }
        // 上报给外部权限中心时按对方契约挑选字段（account 不接受 permissions）
      },
    }
  },
})
```

要点：

- 不要自己解析 Bearer / cookie / apikey：内置插件已完成（cookie 名取 `server.cookieNames`），失败也已被规整成 `EXTERNAL_SERVICE_ERROR`。
- `metadata` 已带 `ip / ips / url / method / referrer / requestId / userAgent`，直接转发即可。
- 「未初始化」这类业务前置条件要放在 `verify` 里（抛 `UserError`），不要试图拦截请求。
- 权限目录由框架从 OpenAPI 文档提取、按 operationId 去重排序后调用 `registerPermissionOperations`，失败只记日志。

---

## 6. 配置：从配置源到 config 单元

```ts
export const serverConfig = defineConfig<'server', ServerRuntime, [typeof database]>({
  name: 'server',
  uses: [database] as const,
  async create(ctx) {
    const row = await ctx.stores.database.systemConfig.findUnique({ where: { key: 'server' } })
    return ServerConfigSchema.parse(row?.value ?? DEFAULTS.server)  // 永远返回完整对象
  },
})
```

- 名字是**框架契约**：`cors` 与 `server` 会被 core 直接读（`cors.origins`、`server.cookieNames`、`server.domain`）。
- **不要返回 `null` / `undefined`**：core 会直接 `server.cookieNames`，缺省值在 config 单元里补齐。
- 首份在装配期 `await`；之后框架每 60s 自动重跑，原子替换 + 深层 Proxy。不要在里面轮询、订或缓存。
- `create` 会被周期性重跑：只做「读一次 + 解析」，别做重活。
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
      async gatewayVerify(body) {
        const config = ctx.configs.account          // Proxy：每次读都是当前值
        return gatewayVerify({ body, baseUrl: config.public.serviceUrl, headers: signServiceHeaders(config) })
      },
    }
  },
})
```

- 用 per-call `baseUrl` / `headers`，不要再用模块级单例 + `setConfig` + 拦截器。
- **client 的 `create` 只跑一次**，所以配置必须每次调用时现读（经 Proxy），不能在 `create` 时解构。
- 服务间签名头（`@taicode/auth-sdk` 的 `signToken`）放在 client 里统一加；token 含 `createdTime`，必须**每次调用重签**（notice 实证：放进启动期只会过期）。
- 生成的 hey-api `Options` 类型没有声明 `headers`（运行时支持 `...options` 透传），传签名头时用一次断言收口：
  `gatewayVerify({ body, ...requestOptions() } as Options<GatewayVerifyData>)`。
- **不要给文件名起 `client.ts`**：生成器同目录下有 `client/` 子目录，`client.ts` 会让生成代码里的 `import './client'` 解析到你这份文件（notice 的 `clients/account/account.client.ts` 就是为此改名）。

---

## 8. 错误翻译：留在单元边界

框架只认已经翻译好的 `UserError` / `SystemError`；没翻译的异常一律 `UNKNOWN_ERROR`，等于该模块漏了这一步。

- 数据库：在 store 里统一翻译最省事——notice 的 `database` store 用 Prisma `$extends({ query: { $allOperations } })` 把五类 Prisma 错误包成 `SystemError('DATABASE_ERROR')`。若 Prisma 类型不给扩展客户端赋值给 `PrismaClient`，退化为 `translatePrismaError()` helper，在会冒泡的调用点包一层。
- 下游 HTTP / SDK：在 client 里翻译成 `EXTERNAL_SERVICE_ERROR`，带 `service` / `operation` / `statusCode`。
- 业务规则（找不到、无权、已存在）：在 service 里抛 `UserError`，码写进 `errors.ts`。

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

## 10. Seeds

```ts
export const baselineTodosSeed = defineStoreSeed({
  name: 'baseline-todos',
  load(store, { env, log }) { /* 幂等写入 */ },
  clean(store) { /* 可选 */ },
})
```

- 只有 `ENV ∈ {development, test}` 装载；`deps` 控制跨 seed 顺序。
- **setup 事务、懒创建默认数据不属于 seed**（它们是业务写入），保持 service 调用。
- 没有预置数据的应用就不要造 seed；`reset()` 照样会清库 + 刷配置。

---

## 11. 测试

分层原则：

| 测什么 | 怎么测 |
| --- | --- |
| 路由 / 装配 / 能力接管 / 配置活视图 | `createTestServer(server)` + `app.inject` |
| 纯业务逻辑 | 直接调用服务工厂（`createXxxService(db)`），不装配 |

`createTestServer` 没有 mock/override 参数——要替换实现就写一份替代单元（例如 `override: auth` 的测试版）。推荐的最小 harness：

```ts
export async function createTestApp(options: { routes?: AnyRouter[]; user?: AuthUser } = {}) {
  const testServer = await createTestServer(
    defineServer({
      app: { service: 'notice', title: 'notice', version: '0.0.0-test' },
      stores: [databaseStore],
      configs: [serverConfig, corsConfig, accountConfig, failoverConfig],
      services: [...noticeServices, createTestAuthService(options.user)],
      routes: options.routes ?? allRoutes,
    }),
  )
  const original = testServer.app.inject.bind(testServer.app)
  testServer.app.inject = (opts) => original({ ...opts, headers: { authorization: 'Bearer test-token', ...opts.headers } })
  return testServer
}
```

- 测试库由框架结算：`ENV` 必须是 `development`/`test`，`TEST_DATABASE_URL` 优先，否则由 `DATABASE_URL` 派生 `*_test`；`ctx.env.DATABASE_URL` 就是测试连接串，store 只读 `ctx.env`。
- 每个用例 `beforeEach: await testServer.reset()`，不要手写删表清单（store 的 `clean` 负责）。
- 建表仍需在 globalSetup 里 `prisma db push`；globalSetup 不经过 `startServer`，用 `loadRuntimeEnvironment()` 读 env，并用 `process.execPath` 调 prisma CLI（Windows 下 `spawnSync('pnpm')` 会 ENOENT）。

---

## 12. 迁移顺序（notice 实证）

1. **先立骨架**：`server.ts`（空数组）+ `index.ts`。旧装配先留着，等新链路能跑再删。
2. **env / store**：把连接串解析搬进 store，只读 `ctx.env`；`dispose` 断连、`clean` 清库。
3. **配置源改 config 单元**：每个配置段一个单元，名字对齐 core（`server` / `cors`）；删除轮询与订阅。
4. **外部客户端改 client 单元**：per-call baseUrl，删除单例拦截器。
5. **能力接管**：把旧 auth 插件翻译成 `override: auth` 的 service，逐条对齐错误映射与文案。
6. **服务改 service 单元**：先用 `create(ctx){ return createOldFactory(ctx.stores.x) }` 包一层，行为零变化；再把跨模块编排从路由搬进 service。
7. **路由改 `defineRouter`**：按模块迁移，schema 去信封；对照 accessControls 打 `access`。
8. **删旧装配**：`app.ts`、自建插件（response/openapi/cors/auth）、全局配置、旧 router。
9. **入口收口**：`startServer`、`generateOpenApi`；构建期不再启动应用。
10. **测试基座**：`createTestServer` + harness，先改路由测试，再处理能力接管测试。
11. **验证**：`tsc` / `lint` / `build:openapi` / `vitest` / 冷启动冒烟 + 控制台客户端再生成。

---

## 13. 常见坑

1. **路径冲突**：应用自己的 `GET /`、`GET /health` 与内置系统路由重复 → Fastify 启动即报错。迁移时先删同名路由。
2. **config 返回 `null`**：core 直接读 `server.cookieNames`，`null` 会在启动后面的阶段炸。默认值必须在 config 单元里。
3. **`created()` 文档写 200**：忘了 `status: 201`。
4. **`uses` 顺序**：service 引用同层 service 时，被引用者必须声明在数组更前面。
5. **env 白名单**：`ctx.env` 只有 `ENV / API_PORT / LOG_LEVEL / DATABASE_URL / REDIS_URL`；应用私有变量读 `process.env`，但要在 store/config 单元里读，不要散落。
6. **`openapi-build` 模式不再存在**：构建期用 `generateOpenApi(server)`，它不装配、不读 env；别再为「构建时启动应用」保留分支。
7. **响应 schema 还包着信封**：`response` 只给 data；包了就变成双层信封。
8. **`createTestServer` 不能注入 mock**：替换能力就写替代单元；测试间的共享状态用 `reset()`。
9. **`/reference` 不存在了**：文档在 `GET /system/openapi`；控制台的 openapi 产物改由 `generateOpenApi` 写出。
10. **插件拿不到 `stores` / `env`**：需要数据就经过 service，需要 env 就放到 config 单元。
11. **生成客户端的目录名撞车**：`clients/account/client/` 是生成器产物，自己再写 `clients/account/client.ts` 会让 `import './client'` 指错文件（全套生成代码报「no exported member」）。自定义包装层换个名字，如 `account.client.ts`。
12. **service 的 `uses` 不含间接依赖**：`ctx` 只映射**自己 `uses` 里写过**的单元。即使 client 内部声明了 `uses: [accountConfig]`，service 里想读 `ctx.configs.account` 也必须自己写 `uses: [accountConfig, accountClient]`。

---

## 14. notice-service 迁移检查清单

- [ ] `server.ts` 定义 + `startServer` 入口
- [ ] `database` store（`ctx.env` 建连、`dispose`、`clean`、Prisma 错误翻译）
- [ ] `server` / `cors` / `account` / `emailProviderFailover` 四个 config 单元（带默认值）
- [ ] `account` client（活 baseUrl + 服务签名）
- [ ] `accountAuth`（`override: auth`）：gateway 校验、错误映射、`SYSTEM_NOT_INITIALIZED`、权限目录上报
- [ ] 17 个 service 单元 + `eventDispatch`（跨模块编排从路由搬出）
- [ ] 100+ 路由全部 `defineRouter`，`access` 对齐旧 `accessControls`
- [ ] 删除 `app.ts` / `plugins/*` / `config/*` / 本地 `routerSchema`、`responseSchema`
- [ ] `email-processor` 改为 plugin（`onReady` 启动 / `onClose` 停止）
- [ ] `prisma.config.ts` / globalSetup 改用 `loadRuntimeEnvironment()`
- [ ] 路由测试 `createTestServer` + harness；业务单测直连工厂
- [ ] `generateOpenApi` 产出 `packages/console/build/openapi.json`
- [ ] `http-callback/processor`：当前未接线（保持现状），待产品确认后再决定接线或删除

> 说明：最后一项是**保持现状的待定项**，迁移完成时它仍是未勾选状态，属于预期。