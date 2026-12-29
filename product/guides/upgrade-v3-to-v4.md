# Common 3.x 升级到 4.x 指南

> 状态：正式升级指南。
>
> 适用范围：`@taicode/common-*` 3.8.0 升级到当前 4.x beta。`common-base`、`common-server`、`common-web` 的开发版本可能不同步，具体版本以各包 `package.json` 为准。
>
> 本文回答三个问题：4.x 为什么这样设计、3.x 的代码应该迁到哪里、迁移完成后如何验收。实现细节以 `packages/base`、`packages/server`、`packages/web` 的源码为准；本文与源码冲突时以源码为准，并同步修正本文。

## 0. 先看结论

4.x 不是一次普通的 API 重命名，而是一次架构换代。

3.x 把很多“怎么组装应用”的决定留给了业务仓：

- server 由业务仓创建 Fastify、安排模块、拼装生命周期，再注册路由；
- web 由业务仓挂 `ServiceProvider`，用 MobX 观察 service，再自行组织权限 Provider 和路由；
- 权限、登录态、主题、i18n、Toast 等横切能力容易在多个地方各存一份；
- package 的 wildcard `exports` 让内部目录意外变成公共 API。

4.x 把这些问题收回到 common：

- 用纯声明描述应用：server 用 `defineServer`，web 用 `defineApp`；
- 由框架执行装配、依赖校验、生命周期、释放和标准能力挂载；
- 单元只通过 `uses` 获取依赖，`ctx` 上只出现声明过的东西；
- auth 与权限只有一个事实来源；
- web/server 的公共导出逐条显式列出，未列出的路径不是 API。

一句话概括：

> 业务仓定义“有哪些能力和页面”，common 负责“谁先构造、谁拿得到谁、谁负责释放、渲染到哪里”。

4.x 不提供 3.x 的兼容导出。迁移应在应用侧完成，不要依赖 `@taicode/common-web/source/*`、`@taicode/common-server/source/*` 或 wildcard 子路径兜底。

## 1. 4.x 的设计思路

### 1.1 定义与执行分离

`defineServer` 和 `defineApp` 的产物都是不可变、无运行状态的定义。

它们只回答“应用由什么组成”，不连接数据库、不读配置、不启动进程、不创建 React 根。

真正的执行入口各自独立：

| 定义 | 执行入口 | 用途 |
| --- | --- | --- |
| `defineServer(...)` | `startServer(server)` | 生产 / 开发进程 |
| `defineServer(...)` | `createTestServer(server)` | 测试装配，不监听端口 |
| `defineServer(...)` | `generateOpenApi(server)` | 构建期生成文档，不构造运行期单元 |
| `defineApp(...)` | `mountApp(app, platform, options)` | 浏览器挂载 |
| `defineApp(...)` | `startApp(app, platform, options)` | SSR / 测试 / 自定义宿主装配 |
| `defineApp(...)` | `renderApp(app, platform, options)` | SSR 首屏 HTML |

这样做之后，生产、测试、OpenAPI 生成消费的是同一份定义。测试与生产不会因为“各写一套 app 初始化”而逐渐分叉。

### 1.2 组合根就是模块图

4.x 不再提供隐藏的全局容器。

server 的组合根是 `defineServer` 的 `manifest`（identity / roles）与 `modules`（auth / stores / configs / clients / services / plugins / routes）。

web 的组合根是 `defineApp` 的 `modules`（auth / stores / clients / services / routes / guards）与 `runtime`（i18n / error）。auth 直接以普通配置对象声明 `uses` / `create`，内核只在内部编译成隐藏 service；全局布局写成根布局路由，不再有独立的 shell 配置。

模块通过 `uses` 声明依赖：

```ts
const http = defineClient({ name: 'http', create: () => createHttpClient() })

const user = defineService({
  name: 'user',
  uses: [http] as const,
  create: ({ clients }) => new UserService(clients.http),
})
```

`uses` 同时承担三个作用：

1. 运行期依赖声明；
2. 类型层的 `ctx` 投影；
3. 装配期依赖校验。

没有被 `uses` 声明的单元，不会出现在 `ctx` 上。没有被组合根及其依赖闭包收集到的模块，也不会被构造。

### 1.3 固定分层，统一生命周期

server 固定四层：

```text
stores -> configs -> clients -> services
```

| 层 | 可以依赖 | 典型职责 |
| --- | --- | --- |
| store | 无 | Prisma、Redis、内存表、持久化资源 |
| config | store | 可刷新的运行期配置 |
| client | store、config | 外部服务、HTTP SDK、队列客户端 |
| service | store、config、client、更早声明的 service | 业务逻辑和错误翻译边界 |

web 固定三层，再加路由树：

```text
stores -> clients -> services -> routes / layout
```

统一生命周期是：

```text
create -> init -> ready -> dispose
```

不同层的细节由框架决定，但原则相同：

- 构造顺序由依赖图决定；
- 同层依赖只能引用声明更早的单元；
- 启动失败时按逆序释放已经构造的资源；
- 业务只实现自己的 `create / init / ready / dispose`，不要另写一套启动器。

### 1.4 路由是声明，不是手工注册

server 的 `defineRouter` 同时描述：

- HTTP method / path；
- `operationId`、summary、tags；
- `access` 权限策略；
- request / response schema；
- handler 需要哪些单元；
- 成功状态码和限流规则。

同一份路由声明同时供运行期和 OpenAPI 使用，不再出现“Fastify 路由注册一份、Swagger 文档再维护一份”的漂移。

web 的路由是树：

```ts
defineRoute({
  path: '/users',
  title: '用户',
  access: 'account:queryAnyUser',
  component: UsersPage,
})
```

页面不是模块。页面通过路由节点 props 获得自己的 `params / search / data`，通过 `useCore()` 获得应用级 core。

布局不是另一套概念。带 `children` 的页面节点就是布局，页面组件自己决定把子路由元素放在哪里。

### 1.5 auth 与权限只有一个事实来源

3.x 常见的分叉是：

- 登录态在 auth service；
- 按钮权限在 `AccessControl`；
- 路由守卫再判断一次；
- 管理入口自己计算一次。

4.x 把这些统一到内核 auth service（应用通过 `defineAuth({ uses?, provider })` 提供最小协议）：

- `user / authenticated / ready / loading` 是登录态；
- `allows(access)` 做同步权限判断；
- `authorize(access)` 统一处理登录态与权限；
- `hasManagePermission` 决定管理入口；
- `signin` 持有可选的登录流程。

路由的 `access`、`PermissionGuard`、菜单和公共用户组件都消费同一个 auth service。

服务端的 `operationId` 仍是权限键的一部分。web 的权限表达式使用 `service:operationId`，与服务端权限目录保持一致。

### 1.6 公共能力由框架挂载一次

4.x 的 web 内核自动处理标准应用能力：

- 错误边界与 Suspense；
- Toaster；
- 主题；
- i18n；
- 日志与错误日志下载；
- auth context；
- 路由运行时。

业务壳层不再重复挂 `Toaster`、`ThemeProvider`、`I18nProvider`、`AccessControlProvider`。

server 也自动接管：

- env 分层；
- CORS、cookie、request id；
- 响应信封；
- auth 与 rate limit；
- 系统路由；
- OpenAPI；
- 信号处理与关闭顺序。

### 1.7 公共 API 显式化

4.x 的 `@taicode/common-web` 与 `@taicode/common-server` 都在 `package.json` 中逐条声明 `exports`。

这意味着：

- 没有 `./components/*` 这类 wildcard；
- 没有 root barrel 把内部实现全部倒出来；
- 未列出的子路径不是公共 API；
- 从 `source/` 深层导入不属于支持范围。

升级时应把“碰巧能 import”改成“明确属于公共契约的 import”。

## 2. 3.x 与 4.x 的总体对照

| 领域 | 3.x | 4.x | 迁移动作 |
| --- | --- | --- | --- |
| server 入口 | `defineServer` 位于 `@taicode/common-server/app` | root `@taicode/common-server` | 改入口，拆成定义与 `startServer` |
| server 组装 | 业务仓传 `modules / createServices / registerRouters` | `defineServer` 声明单元和路由 | 删除手工装配 |
| server 路由 | Fastify `registerRouters` | `defineRouter` | 每条路由改成标准声明 |
| server 响应 | 业务自行处理信封 | 声明 data schema，框架套信封 | 删除重复信封 |
| server OpenAPI | `openapi-build` 模式 + Fastify 文档 | `generateOpenApi(server)` | 构建脚本改为纯投影 |
| server 测试 | 业务自行建 app + inject | `createTestServer(server)` | 使用生产同源装配 |
| web 状态 | `ServiceProvider` + MobX | `defineApp` + `StatefulService` / `useServiceState` | 移除 Provider 和 MobX |
| web 模块 | 类注册表 / `useService` | `defineStore / defineClient / defineService` | 按层拆模块 |
| web 路由 | 业务自行声明路由 | `defineRoute` 路由树 | 改成节点声明 |
| web 权限 | `AccessControl` + `Can` | core auth + `PermissionGuard` | 统一到 auth service |
| web UI | UI 原语和业务组件都在 `components` | `ui` / `components` / `features` / `layout` 分层 | 修正 import 路径 |
| 公共导出 | wildcard | 显式 `exports` | 删除通配依赖 |

## 3. 升级前准备

### 3.1 对齐运行时

- `@taicode/common-server` 要求 Node.js >= 20；
- web 仍以 React >= 18 为基础；
- 使用 pnpm 12.x 与仓库的 `packageManager` 保持一致；
- 安装 4.x beta 时显式使用 `@beta`：

```bash
pnpm add @taicode/common-web@beta @taicode/common-server@beta @taicode/common-base@beta
```

### 3.2 清理不再需要的依赖

4.x 把装配和 UI 实现收进 common，应用只保留自己直接 import 的包。迁移完成后应删除：

- 旧状态层：`mobx`、`mobx-react-lite`、`@needle-di/core`；
- common-web 的内部实现依赖：`radix-ui` 及各个 `@radix-ui/*`、`class-variance-authority`、`clsx`、`tailwind-merge`、`sonner`、`cmdk`、`vaul`、`react-day-picker`、`embla-carousel-react`、`input-otp`、`react-resizable-panels`、`@tanstack/react-table`、`@base-ui/react`、`next-themes`、`shadcn`、`web-vitals`；
- 共享包内部工具的孤立类型包，例如 `@types/jsoneditor`。

应用源码确实直接 import 的包（`recharts`、`lucide-react`、`react-hook-form`、`zod`、`dayjs` 等）仍要保留。`tailwindcss`、`vite-plugin-svgr` 这类只参与构建的包放到 `devDependencies`。

server 迁移完成后通常可以删除业务仓里仅为旧装配服务的：

- 旧 `app.ts` / `server.ts` 启动骨架；
- 手工 CORS / cookie / request id / response envelope 插件；
- 手工 OpenAPI 生成脚本；
- 旧的模块组装类型和兼容文件。

删除依赖前先完成 import 清点，避免把业务自己仍在使用的包误删。
完整规则、归属表和验收标准见[应用依赖治理](./app-dependencies.md)。

### 3.3 建立迁移基线

升级前至少记录：

- 当前 lint / typecheck / test 结果；
- 现有接口的 OpenAPI 快照；
- 登录、登出、权限拒绝、管理入口的核心路径；
- 列表分页、筛选、详情、表单提交的冒烟用例；
- 进程启动、配置刷新、后台任务、关闭流程。

4.x 是结构性升级，没有这份基线，很难判断问题来自迁移还是原有缺陷。

## 4. Server 迁移

详细写法见 [`defineServer 应用开发指南`](./server-development.md)，设计规范见 [`Server 框架设计`](../specs/server-framework.md)。本节给出完整迁移路径和关键判断。

### 4.1 心智模型

3.x 的核心形态是：

```ts
const app = await defineServer({
  serviceName,
  title,
  errors,
  modules,
  config,
  createServices,
  registerRouters,
  // ...生命周期回调
})
```

它返回原生 `FastifyInstance`。业务仓负责大部分装配。

4.x 拆成两个文件：

```ts
// server.ts
export const server = defineServer({
  manifest: {
    identity: { service, title, version },
  },
  modules: {
    stores,
    configs,
    clients,
    services,
    plugins,
    routes,
  },
})

// index.ts
await startServer(server)
```

`defineServer` 是纯定义，`startServer` 才创建 Fastify、加载 env、构造单元、注册路由和监听端口。

### 4.2 迁移顺序

建议按下面顺序迁移，每一步都能单独验证：

1. 改 import 入口和进程入口；
2. 把 env 与配置改成 `defineConfig`；
3. 把数据库、Redis、内存资源改成 `defineStore`；
4. 把 HTTP SDK、外部服务客户端改成 `defineClient`；
5. 把 `createServices` 中的业务对象改成 `defineService`；
6. 把 Fastify 路由改成 `defineRouter`；
7. 把自定义插件改成 `definePlugin`；
8. 把 seed 改成 `defineStoreSeed`；
9. 把测试改成 `createTestServer`；
10. 把 OpenAPI 构建改成 `generateOpenApi`；
11. 删除旧 `modules` 装配、手工关闭顺序和兼容文件。

不要一边保留旧的 `registerRouters`，一边又新增一份 `defineRouter`。两套入口同时存在会让“实际运行的路由”和“OpenAPI 里的路由”再次分叉。

### 4.3 env 与配置

3.x 通常在业务仓调用：

```ts
loadEnvFiles()
defineServer({
  config: {
    loadConfig: () => ({ ... }),
    loadPostgresConfig: () => ({ ... }),
  },
})
```

4.x 的 env 由框架入口加载。配置改成 config 单元：

```ts
export const settings = defineConfig.from({
  name: 'settings',
  loader: ({ env }) => ({
    pageSize: Number(process.env.PAGE_SIZE ?? 20),
    debug: env.ENV === 'development',
  }),
})
```

规则：

- 不要在业务仓再写 `process.env.ENV` 或自行选择 env 层；
- `ConfigEnv` 只包含框架约定的 `ENV / API_PORT / LOG_LEVEL / DATABASE_URL / REDIS_URL`；业务自定义 env 从 `process.env` 读取并自行校验，不要扩宽 `ConfigEnv`；
- 配置需要默认值、校验和兜底时，在 `loader` 内完成；
- config 是活视图，框架会按周期重跑；
- 需要立即刷新时调用 `refreshConfig(app)`；
- 数据层连接串通过 store 的 `ctx.env` 读取，不要从路由或 service 直接读 env。

### 4.4 数据层改成 store

3.x 使用 `createPrismaDatabaseModule` 和 `modules.database`。

4.x 由业务仓声明 store：

```ts
import { defineStore } from '@taicode/common-server'
import { PrismaClient } from './generated/prisma/client.js'

export const database = defineStore({
  name: 'database',
  create: ({ env }) => new PrismaClient({ datasourceUrl: env.DATABASE_URL }),
  async dispose(db) {
    await db.$disconnect()
  },
})
```

Redis 同理：

```ts
import { defineStore } from '@taicode/common-server'
import { createRedisClient } from '@taicode/common-server/redis'

export const redis = defineStore({
  name: 'redis',
  create: ({ env }) => createRedisClient(env.REDIS_URL),
  async dispose(client) {
    await client.quit()
  },
})
```

迁移判断：

- 连接、连接池、表结构、Redis 客户端、内存基线数据属于 store；
- 能刷新、能替换、被多个下游读取的配置属于 config；
- 外部 HTTP SDK 属于 client；
- 业务规则属于 service；
- 路由不直接拿 store。

### 4.5 服务改成独立 service 单元

3.x 常见写法：

```ts
createServices: ({ db, redis, globalConfig }) => ({
  user: new UserService(db, redis, globalConfig),
  notice: new NoticeService(db),
})
```

4.x 每个 service 自己声明依赖：

```ts
export const user = defineService({
  name: 'user',
  uses: [database] as const,
  create: ({ stores }) => new UserService(stores.database),
})

export const notice = defineService({
  name: 'notice',
  uses: [database, user] as const,
  create: ({ stores, services }) => new NoticeService(stores.database, services.user),
})
```

注意：

- service 名就是 `ctx.services` 上的键，定稿后等同于公共契约；
- 同层 service 只能引用数组里更早声明的 service；
- `init` 失败直接抛错并中断启动，不要返回 `false` 模拟失败；
- 每个 service 负责把自己的数据库、Redis、下游 HTTP 错误翻译成 `UserError` / `SystemError`。

### 4.6 客户端改成 client

3.x 经常在 service 的 import 处直接创建 SDK 单例。4.x 把请求出口和配置注入放到 client：

```ts
export const accountClient = defineClient({
  name: 'account',
  uses: [settings] as const,
  create: ({ configs }) => createAccountSdk({
    baseUrl: configs.settings.accountUrl,
  }),
})
```

client 模块只代表本次装配的实例。不要再使用模块级单例 SDK，否则测试、SSR 和多实例装配会互相污染。

### 4.7 路由改成 defineRouter

3.x：

```ts
registerRouters: async (app, { services }) => {
  app.get('/users/:id', async (request, reply) => {
    return reply.send({ status: 'SUCCESS', data: await services.user.get(request.params.id) })
  })
}
```

4.x：

```ts
export const getUser = defineRouter({
  method: 'GET',
  path: '/users/:id',
  operationId: 'getUser',
  summary: '读取用户',
  tags: ['user'],
  access: { roles: ['account/readUser'] },
  uses: [user] as const,
  request: {
    params: z.object({ id: z.string().uuid() }),
  },
  response: userSchema,
  async handler(request, ctx) {
    return ctx.services.user.get(request.params.id)
  },
})
```

必须同时迁移的约定：

- `response` 只声明 data，不写 `{ status, message, data }` 信封；
- 返回 201 时只声明 `status: 201`，handler 直接返回数据；运行期响应码与 OpenAPI 文档共用这一处；
- 需要直接控制 reply 时使用 `withRawResponse(...)`；
- `access` 必填；
- `operationId` 必填，并作为权限目录的一部分；
- 系统路由已经由框架注册，应用不要重复声明 `GET /`、`/health`、`/system/*`；
- 一条路由只通过 `uses` 获取 config / client / service，不直接拿 store 或 env。

### 4.8 插件改成 definePlugin

3.x 的 `extraPlugins` 或模块 `plugins` 通常直接拿 Fastify 插件。

4.x 使用 `definePlugin`：

```ts
export const requestTiming = definePlugin({
  name: 'request-timing',
  uses: [settings] as const,
  setup(app, ctx) {
    app.addHook('onResponse', async (request, reply) => {
      ctx.log.info({ path: request.url, elapsedMs: reply.elapsedTime })
    })
  },
})
```

插件只做跨路由的 Fastify 扩展：

- hook；
- decorator；
- `onReady` 基线任务。

插件不注册业务路由，也不承担业务服务初始化。插件的 `ctx` 同样只包含 `uses` 声明过的单元。

### 4.9 auth 与 rate limit

3.x 的 auth / rate-limit 是闭环模块集合中的模块名。

4.x 中 auth 是应用级配置，rateLimit 仍是可覆盖能力：

```ts
export const auth = defineAuth({
  uses: [accountClient],
  provider: {
    loadSession: ({ clients }) => clients.account.loadSession(),
    revokeSession: ({ clients }) => clients.account.revokeSession(),
  },
})

export const redisRateLimit = defineStore({
  name: 'redisRateLimit',
  override: rateLimit,
  uses: [redis] as const,
  create: ({ stores }) => createRedisRateLimitStore(stores.redis),
})
```

路由限流不再单独配置 Fastify 插件，而是写在路由上：

```ts
defineRouter({
  // ...
  rateLimit: {
    window: 60,
    limit: 30,
    keys: ['ip'],
  },
})
```

### 4.10 seed

3.x 的初始化脚本容易在启动流程之外单独维护。4.x 把 seed 声明成 store 的一部分：

```ts
export const defaultRoles = defineStoreSeed({
  name: 'default-roles',
  environments: ['development', 'production', 'test'],
  async load(store) {
    await store.role.upsert(/* ... */)
  },
})

export const database = defineStore({
  name: 'database',
  seeds: [defaultRoles],
  create: () => createDatabase(),
})
```

规则：

- 每个 seed 只处理一类数据；
- `environments` 必须显式声明，生产基础数据也要写 `production`；
- seed 的加载顺序由数组位置和 `deps` 决定；
- 测试复位使用 `createTestServer(...).reset()`，不要在 seed 内写环境分支清理。

### 4.11 测试与 OpenAPI

3.x 测试可能自行创建 Fastify 并调用 `inject`。4.x 使用：

```ts
const testServer = await createTestServer(server)
const response = await testServer.app.inject({ method: 'GET', url: '/users' })
```

需要替换某个叶子时，组合一份测试定义：

```ts
const testDefinition = defineServer({
  manifest: serverDefinition.manifest,
  modules: {
    ...serverDefinition.modules,
    services: [realUser, stubNotice],
  },
})
```

不要给 `createTestServer` 增加覆盖参数，也不要让测试绕开生产接线。

OpenAPI 生成改成：

```ts
const document = await generateOpenApi(server)
```

它不创建 Fastify、不读 env、不建数据库、不构造任何单元。旧 `mode: 'openapi-build'` 和 `app.swagger()` 流程应删除。

### 4.12 server 包入口对照

| 3.x import | 4.x import | 说明 |
| --- | --- | --- |
| `@taicode/common-server/app` 的 `defineServer` | `@taicode/common-server` 的 `defineServer` + `startServer` | 定义与执行分离 |
| `loadEnvFiles` | `loadEnvironment` / `loadRuntimeEnvironment` | 由框架按入口选择 env |
| `createEnvModule` / `createRedisModule` | `defineConfig` / `defineStore` | 模块装配改成能力单元 |
| `createPrismaDatabaseModule` | 业务 `defineStore` | common 不直接依赖具体 Prisma client |
| `assembleModules` / `MODULE_NAMES` / `STEP_ORDER` | 删除 | 这些是旧装配实现 |
| `registerRouters` | `defineRouter` | 路由成为声明 |
| `extraPlugins` | `definePlugin` + `plugins` | 插件有名字和 `uses` |
| `@taicode/common-server/redis-cache` | `@taicode/common-server/redis` | Redis 能力统一出口 |
| `@taicode/common-server/redis-queue` | 同路径 + `defineRedisQueue*` | 类继续可用，另提供单元工厂 |
| `@taicode/common-server/rate-limiter` | 路由 `rateLimit` + `override: rateLimit` | 限流成为能力单元 |
| `@taicode/common-server/context` | 删除 | 路由上下文由框架提供 |
| `mode: 'openapi-build'` | `generateOpenApi(server)` | 文档成为纯投影 |

## 5. Web 迁移

详细契约和设计理由见 [`Web Module Kernel`](../specs/web-module-kernel.md)。本节给出从 3.x Provider 模式到 4.x 模块内核的完整路径。

### 5.1 心智模型

3.x：

```text
业务 main.tsx
  -> ServiceProvider
  -> AccessControlProvider
  -> Theme / I18n / Toaster Provider
  -> Router
  -> Page
       -> useService(UserService)
```

4.x：

```text
defineApp
  -> stores / clients / services
  -> routes（根布局也是普通布局路由）/ guards / auth
  -> mountApp
       -> 内核自动挂载 Provider、Toast、主题、i18n、错误边界
       -> Page 通过 props 和 useCore 获取数据
```

页面不再是 service 容器，service 也不再依赖 MobX 观察。

### 5.2 安装与入口

4.x 的 web 只从显式子路径导入：

```ts
import {
  browserPlatform,
  defineRoute,
  defineService,
  defineApp,
  mountApp,
} from '@taicode/common-web/core'
```

在 `main.tsx` 中：

```tsx
import { browserPlatform, mountApp } from '@taicode/common-web/core'
import { app } from './app.js'

const container = document.getElementById('root')
if (container === null) throw new Error('缺少 #root 容器')

void mountApp(app, browserPlatform, { container, env: {} })
```

不要再手工创建 React root、手写 Router、挂多个 Provider。

### 5.3 模块改成 define*

3.x 的 service 通常是带装饰器的类：

```ts
class UserService extends InitializableService {
  @observable list: User[] = []

  @action
  async load() {
    this.list = await api.listUsers()
  }
}

<ServiceProvider services={[UserService]}>
  <UsersPage />
</ServiceProvider>

const list = useService(UserService, service => service.list)
```

4.x 先声明 service：

```ts
import { defineService, StatefulService } from '@taicode/common-web/core'

interface UserState {
  readonly list: readonly User[]
  readonly loading: boolean
}

export class UserService extends StatefulService<UserState> {
  private state: UserState = { list: [], loading: false }

  constructor(private readonly api: UsersApi) {
    super()
  }

  protected build(): UserState {
    return this.state
  }

  async load() {
    this.commit({ loading: true })
    const list = await this.api.listUsers()
    this.commit({ list, loading: false })
  }

  private commit(patch: Partial<UserState>) {
    this.state = { ...this.state, ...patch }
    this.emit()
  }
}

export const user = defineService({
  name: 'user',
  uses: [http] as const,
  create: ({ clients }) => new UserService(clients.http),
})
```

组件通过 `useCore` 取实例，通过 `useServiceState` 订阅：

```tsx
export function UsersPage() {
  const { services } = useCore<App>()
  const state = useServiceState(services.user)

  return <UserList users={state.list} loading={state.loading} />
}
```

迁移规则：

- service 的公开状态必须通过 `snapshot()` 返回稳定快照；
- 状态变化后必须通知订阅者；
- 不确定是否需要订阅时，不要用 `useService`，直接取实例并显式订阅；
- `useLocalService` 在 4.x 中被删除。页面私有状态使用 React state，不创建页面级 service；
- 业务若确实需要 MobX，只能在 service 内部使用，不能把它变成 common 的公共契约。

### 5.4 client 与 fetch 注入

3.x 的 SDK 可能是模块级单例。4.x 的 client 模块由装配期创建：

```ts
import { defineClient } from '@taicode/common-web/core'

export const http = defineClient({
  name: 'http',
  create: ({ env, fetch }) => new HttpClient({
    baseUrl: env.apiBaseUrl,
    fetch,
  }),
})
```

规则：

- 只有 client 模块 import 生成的 SDK；
- service 通过 `uses` 获取 client；
- 不在模块顶层执行 `new Sdk()`；
- 请求出口必须可替换，便于 SSR、测试和宿主适配；
- transport 只抛结构化错误，展示策略交给 `defineApp({ runtime: { error } })` 的 `policy`。

### 5.5 组合根

3.x 的应用入口通常是：

```tsx
<ServiceProvider services={services}>
  <AccessControlProvider>
    <Toaster />
    <RouterProvider router={router} />
  </AccessControlProvider>
</ServiceProvider>
```

4.x 写成一份声明：

```ts
import { defineApp } from '@taicode/common-web/core'

import { auth } from './auth.js'
import { error } from './error.js'

export const app = defineApp({
  modules: {
    auth,
    stores: [drafts],
    clients: [http],
    services: [user, notice],
    routes,
  },
  runtime: {
    i18n,
    error,
  },
})

export type App = typeof app
```

`defineApp` 的 `modules` 与 `runtime` 就是组合根。各职责文件分别导出 auth / client / service / route / guard
模块和 i18n / error 配置项，组合根逐项 import 后直接登记；不要另外生成
`modules.ts` / `runtime.ts` 这类聚合模块。只登记入口不够，被引用的模块还必须出现在本次装配的依赖闭包里。

### 5.6 路由迁移

3.x 的业务仓通常直接维护 TanStack Router 的文件路由或手写路由表。

4.x 使用 `defineRoute`：

```ts
import { defineRoute, defineSearch, searchField } from '@taicode/common-web/core'

const userSearch = defineSearch({
  keyword: searchField.string({ optional: true }),
  page: searchField.number({ default: 1 }),
})

export const usersRoute = defineRoute({
  path: '/users',
  title: '用户',
  access: 'account:queryAnyUser',
  search: userSearch,
  component: UsersPage,
})
```

路由树：

```ts
export const routes = [
  defineRoute({
    path: '/',
    title: '工作台',
    component: WorkspaceRoute,
    children: [
      usersRoute,
      defineRoute({
        path: 'users/:id',
        title: '用户详情',
        component: UserDetailPage,
      }),
    ],
  }),
]
```

关键变化：

- 顶层路径以 `/` 开头，子路由用相对路径；
- 一个节点就是一条路径，页面就是自己的 `component`；
- 带 `children` 的页面就是布局；
- 页面 props 只有本节点的 `params / search / data`，不继承父节点的 search 和 loader data；
- 跨层共享数据使用 React Context、完整路径或 service；
- 守卫是应用级的，在 `defineApp({ modules: { guards } })` 注册一次；
- 权限直接写在路由节点的 `access` 上。

### 5.7 auth 与权限迁移

3.x：

```tsx
<Can service="notice" operation="sendNotice">
  <SendButton />
</Can>
```

4.x：

```tsx
import { PermissionGuard } from '@taicode/common-web/core'

<PermissionGuard access="notice:sendNotice">
  <SendButton />
</PermissionGuard>
```

需要命令式判断时：

```tsx
const permissions = usePermissions()

if (permissions.allows('notice:sendNotice')) {
  // ...
}
```

迁移规则：

- 删除 `AccessControl`、`AccessControlProvider`、`useAccessControl`；
- 删除独立的权限 service 和 `Can` 组件；
- auth 必须写成独立导出的 `defineAuth({ uses?, provider })` 配置，由 `defineApp({ modules: { auth } })` 登记；不要写进 `modules.services`；
- 路由守卫、菜单和按钮都使用同一个 `Access` 表达式；
- 管理入口使用 `auth.hasManagePermission`，不要在业务里重新拼一套判断；
- 前端权限只负责界面可用性，服务端仍然必须拦截。

### 5.8 Provider 与标准能力迁移

以下能力不再由业务挂 Provider：

| 3.x | 4.x |
| --- | --- |
| `<Toaster />` | 内核自动挂载，使用 `useCore().toaster` |
| Theme Provider | 内核自动挂载，使用 `useTheme` |
| i18n Provider | `defineApp({ runtime: { i18n } })`，使用 `useI18n` / `useTranslate` |
| AccessControlProvider | `defineApp({ modules: { auth } })` + auth hooks |
| ServiceProvider | `defineApp` 组合根 |
| 手写 ErrorBoundary / Suspense | 内核路由渲染内置 |

业务组件只使用 hook 和 service，不重复创建全局 Provider。

### 5.9 UI、组件、布局路径迁移

3.x 把 UI 原语和业务组件都放在 `components`。4.x 按职责拆分：

| 3.x 路径 | 4.x 路径 | 说明 |
| --- | --- | --- |
| `@taicode/common-web/components` 中的 Button / Dialog / Table 等 | `@taicode/common-web/ui` | 无业务语义的 shadcn 原语 |
| `@taicode/common-web/components/filter-bar` | `@taicode/common-web/components/filter-bar` | 通用业务组件 |
| `@taicode/common-web/components/data-table` | `@taicode/common-web/components/data-table` | 通用业务组件 |
| `@taicode/common-web/components/can` | `@taicode/common-web/core` 的 `PermissionGuard` | 权限组件统一到 core |
| `@taicode/common-web/components/toaster` | core 自动挂载 | 不再手工渲染 |
| `@taicode/common-web/layout/app` | `@taicode/common-web/layout/workspace` | 工作台壳 |
| `@taicode/common-web/layout/dashboard` | `@taicode/common-web/layout/manage` | 管理台壳 |
| `@taicode/common-web/services/access-control` | core auth | 权限只有一个来源 |
| `@taicode/common-web/services/cache-api` | `@taicode/common-web/utils/cached-api` | 移动到 utils |
| `@taicode/common-web/services/side-cache` | `@taicode/common-web/utils/side-cache` | 移动到 utils |
| `@taicode/common-web/hooks/use-observer` | `@taicode/common-web/core` 的 `useServiceState` | 删除 MobX 观察 |
| `@taicode/common-web/services/service` | `defineApp` + `defineService` + `useCore` | 删除 Provider/注册表 |

4.x 不再支持 wildcard 子路径。`@taicode/common-web/components/button` 这类 3.x import 应改为 `@taicode/common-web/ui` 导出的 `Button`，或使用 package 中明确列出的业务组件子路径。

### 5.10 web 包入口对照

| 3.x import | 4.x import | 迁移方式 |
| --- | --- | --- |
| `components` | `ui` / `components` / `features` | 按职责拆分 |
| `components/can` | `core` 的 `PermissionGuard` | 改权限表达式 |
| `services/service` | `core` 的 `defineApp` / `defineService` | 删除 Provider 和注册表 |
| `services/access-control` | `core` 的 auth hooks | 使用 `defineAuth` 并登记到 `modules.auth` |
| `hooks/use-observer` | `core` 的 `useServiceState` | service 实现订阅契约 |
| `services/cache-api` | `utils/cached-api` | 改路径 |
| `services/side-cache` | `utils/side-cache` | 改路径 |
| `layout/app` | `layout/workspace` | 改布局组件 |
| `layout/dashboard` | `layout/manage` | 改布局组件 |
| `features/signin` 的独立 context | core auth + signin service | 删除第二份登录态 |

## 6. 迁移后的目录建议

server：

```text
source/
  server.ts
  index.ts
  stores/
    database.store.ts
    redis.store.ts
  configs/
    settings.config.ts
  clients/
    account.client.ts
  services/
    user.service.ts
  routes/
    user.route.ts
  plugins/
    request-timing.plugin.ts
```

web：

```text
source/
  app.ts
  routes.ts
  shell.tsx
  stores/
  clients/
    http.client.ts
  services/
    auth.service.ts
    user.service.ts
  pages/
  components/
```

目录不是强制约定，但必须保持边界：

- store 不引用 service；
- client 不写业务规则；
- service 不返回 React 元素；
- 页面不创建全局模块；
- route 文件只做路径、权限、loader 和组件映射。

## 7. 分阶段迁移策略

### 7.1 先迁 server

server 的输入输出最稳定，适合先做：

1. 定义新 `server.ts`；
2. 逐个迁移 store / config / client / service；
3. 逐组迁移路由；
4. 用 `generateOpenApi` 对比旧文档；
5. 用 `createTestServer` 跑关键接口；
6. 最后切换生产入口到 `startServer`。

### 7.2 再迁 web 的组合根

1. 建立 `defineApp` 和 `mountApp`；
2. 先迁路由树和根布局；
3. 再迁 service 和 client；
4. 然后逐页替换 `useService`；
5. 再统一 auth 和权限；
6. 最后清理 Provider、MobX 和 wildcard import。

### 7.3 最后做删除

迁移完成标准不是“新代码能跑”，而是旧路径已经删干净：

- 旧 `app.ts` / `registerRouters`；
- 旧 `ServiceProvider`；
- `useService` / `useLocalService` / `useObserver`；
- `AccessControl` / `Can`；
- 旧 wildcard import；
- 兼容 re-export；
- 只为旧入口存在的测试和 mock。

## 8. 常见问题

### 8.1 保留旧导出可以降低迁移成本吗

不建议。4.x 明确不保留旧导出。common 内的兼容层会让两套契约长期并存，最终所有人都无法判断哪一套是事实。

如果业务需要渐进迁移，兼容层应放在业务仓内部，并且有删除日期。不要在 common 增加 `export * from './legacy'`。

### 8.2 路由组件能直接拿 service 吗

可以，但通过 `useCore<App>().services`，不是通过 Provider 查找。

路由组件不是模块，不进入模块图，也没有自己的生命周期。页面需要的业务状态放在全局 service；纯 UI 状态放在 React state。

### 8.3 service 一定要继承 StatefulService 吗

不一定。任何满足下面契约的对象都能被 `useServiceState` 订阅：

```ts
interface StateSource<State> {
  subscribe(listener: () => void): () => void
  snapshot(): State
}
```

`StatefulService` 只是最常用的基类。

### 8.4 为什么 route 不继承父级 search

继承会让类型和运行时边界不一致。一个 route 只消费自己声明的 search。需要父级数据时，用 Context、完整路径或 service。

### 8.5 为什么测试不能传覆盖参数

测试必须跑生产的同一套装配。替换叶子应该组合一份新定义，而不是给测试入口开一个生产没有的覆盖开关。

### 8.6 为什么服务端响应不能再自己包信封

`defineRouter.response` 是 data schema。框架统一套 `{ status, message, data }`，同时生成 OpenAPI。业务再包一层会出现双层信封和文档不一致。

## 9. 验收清单

### 9.1 Server

- [ ] `@taicode/common-server/app` 已无引用；
- [ ] `defineServer` 只做声明，进程入口使用 `startServer`；
- [ ] `stores / configs / clients / services` 分层正确；
- [ ] 同层 service 只引用更早声明的 service；
- [ ] 路由使用 `defineRouter`，并有 `operationId` 与 `access`；
- [ ] response schema 只描述 data；
- [ ] 201 路由只声明 `status: 201`，handler 直接返回业务数据；
- [ ] 无重复的 `/system/*` 路由；
- [ ] 插件使用 `definePlugin`，不注册业务路由；
- [ ] seed 使用 `defineStoreSeed`，并声明环境；
- [ ] 测试使用 `createTestServer`；
- [ ] OpenAPI 使用 `generateOpenApi`；
- [ ] 关闭流程由框架释放，业务没有第二套 shutdown 顺序。

### 9.2 Web

- [ ] `ServiceProvider`、`useService`、`useLocalService` 已删除；
- [ ] `useObserver` 与 MobX 公共依赖已删除；
- [ ] 应用由 `defineApp` 声明，通过 `mountApp` 挂载；
- [ ] client 模块是 SDK 的唯一创建点；
- [ ] service 实现可订阅状态契约；
- [ ] 页面通过 `useCore` 和 `useServiceState` 获取数据；
- [ ] 路由使用 `defineRoute`，搜索参数使用 `defineSearch`；
- [ ] 权限统一到 `modules.auth` 与 `defineAuth({ uses?, provider })`；
- [ ] 按钮使用 `PermissionGuard` 或 `usePermissions`；
- [ ] 路由 `access` 与菜单权限使用同一表达式；
- [ ] 业务没有重复挂 Toaster、主题、i18n、AccessControl Provider；
- [ ] import 全部来自显式 package export；
- [ ] 页面私有状态使用 React state，不创建页面级 service。

### 9.3 工程检查

```bash
pnpm build
pnpm lint
pnpm typecheck
pnpm test
```

对于 server，还应额外验证：

- 生产启动；
- 配置刷新；
- seed 装载；
- 权限拒绝；
- 数据库 / Redis 释放；
- 优雅关闭；
- OpenAPI 与旧文档的 operationId、路径、状态码、权限字段一致。

对于 web，还应额外验证：

- 直接访问深层路由；
- 前进 / 后退；
- 登录、登出、权限拒绝；
- 管理入口只对有权用户显示；
- 懒加载与错误边界；
- 主题、i18n、Toast；
- mobile 与 desktop 布局。

## 10. 相关文档

- [Server 应用开发与迁移手册](./server-development.md)
- [Server 设计规范](../specs/server-framework.md)
- [Web Module Kernel 设计与 notice 迁移记录](../specs/web-module-kernel.md)
- [Web 路由架构](../specs/web-route-architecture.md)
- [包边界](../specs/package-boundaries.md)
- [operationId 规范](../specs/operation-id.md)
- [Web 设计语言](../specs/web-design-language.md)

