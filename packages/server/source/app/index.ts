// 服务入口 barrel（`@taicode/common-server/app`）：**业务仓唯一需要 import 的路径**。
//
// 这里只有两样东西：**入口 API**（定义 / 启动 / 出文档 / 测试）与**可替换的能力工厂**
// （中间件、Redis）。框架自己决定得了一律不进这里——core 装配、`request.ctx`、系统路由、
// 响应信封全部在内部固定完成。
//
// ─────────────────────────────────────────────────────────────
// ## 三十秒上手：一个服务写两个文件（出 spec 是构建期的第三个）
// ─────────────────────────────────────────────────────────────
//
// ```ts
// // source/server.ts —— **只定义，不启动**：不建连、不 listen、不读库
// import { defineServer } from '@taicode/common-server/app'
//
// export const server = defineServer({
//   app: { service: 'release', title: 'Release Service', version: packageJson.version },
//
//   // 我们拥有的基础设施：**只读 env**，构造时不建连。
//   // 要扩展 env 类型？两种写法：① 手写首位泛型 `defineServer<{ FOO?: string }>({...})`（简单，但
//   // 其余泛型会退化为 object）；② 给工厂 ctx 标注 `ResourcesContext<{ FOO?: string }>`（其余泛型照常推导）。
//   // 加载都走内置逻辑，框架不提供自定义加载。
//   resources: ({ env, disposer }) => ({ database: createDatabase(env.DATABASE_URL) }),
//
//   // 配置：可以读库。**工厂会被重复执行**——首份在装配期，之后按框架内部节拍（60s）
//   // 自动重跑，或 app 侧调 refreshConfig(app) 立刻重跑；成功即原子替换。
//   config: ({ resources }) => loadConfig(resources),
//
//   // 可选：我们调用的外部服务（地址 / 凭证来自 config，故排在 config 之后）；没有就省略。
//   // 注意：这里解构出来的是**构造时那一份**——客户端属「连接参数」，本就不该中途变；
//   // 要能变的开关放 service / middleware 在请求期现读 `ctx.config`。
//   clients: ({ config }) => ({ webhook: createWebhookClient(config.webhook) }),
//
//   // 业务单元：**服务之间禁止互依**，要共享的东西放 clients
//   services: ({ resources, config, clients }) => ({ user: createUserService({ resources, config, clients }) }),
//
//   // 中间件：**有序数组，数组位置即注册序**；标准工厂返回具名单元，直接按序摆进去
//   middlewares: (ctx) => [createCorsMiddleware(ctx), createAuthMiddleware(ctx, { client })],
//
//   // 业务路由：**只能拿 app / services / clients**（绕不过 service 直连数据层）
//   routers: ({ app, services }) => {
//     app.register(createUserRouter(services.user))
//   },
// })
// ```
//
// ```ts
// // source/index.ts —— 启动（listen + 信号处理都在这里面）
// import { startServer } from '@taicode/common-server/app'
// import { server } from './server'
//
// await startServer(server)
// ```
//
// ```ts
// // build/openapi-gen.ts —— 出 spec（不连库、不建连、不要求配置有效）
// import { generateOpenApi } from '@taicode/common-server/app'
// import { server } from '../source/server'
//
// await writeFile('openapi.json', JSON.stringify(await generateOpenApi(server), null, 2))
// ```
//
// ─────────────────────────────────────────────────────────────
// ## 每个槽位能拿什么（拿不到的就是**故意**拿不到）
// ─────────────────────────────────────────────────────────────
//
// | 槽位 | ctx 里有 | 刻意没有 | 为什么 |
// |---|---|---|---|
// | `resources` | `env`（可标注扩展） / `log` / `disposer` / `registerClassifyError` | `config` / `services` / `app` | 资源只依赖 env，从结构上消灭「资源依赖配置」的循环 |
// | `config` | `env`（可标注扩展） / `log` / `disposer` / `resources` | `services` / `app` | 此时服务还没构造 |
// | `clients`（可选） | `log` / `disposer` / `resources` / `config`（Proxy 活视图） | `env` / `services` / `app` | 运行期不许回头读 env；客户端地址来自 config |
// | `services` | `log` / `disposer` / `resources` / `config`（Proxy 活视图） / `clients` | `env` / `services` / `app` | 服务层属运行期；禁 service 互依 |
// | `middlewares` | `app` / `log` / `disposer` / `services` / `config`（Proxy 活视图） / `clients` | `resources` / `env` | 中间件碰数据必须穿过 service |
// | `routers` | `app` / `log` / `disposer` / `services` / `clients` | `resources` / `env` / `config` | 路由只能穿过 service |
//
// 唯一的**可选**槽位是 `clients`（省略即空客户端包）；其余槽位恒定，没有业务路由也要写
// `routers: () => {}`。应用扩展 env **不是槽位**，而是 `defineServer` 的**第一个泛型**：可手写
// `defineServer<{ FOO?: string }>({...})`（简单，但其余泛型退化为 object），或给 `resources` /
// `config` 的 `ctx` 标注 `ResourcesContext<Env>`（其余泛型照常推导）。加载仍走内置逻辑，框架不提供自定义加载。
//
// 资源释放**在创建处登记**：`ctx.disposer.add(() => closeXxx())`，关闭时框架按阶段逆序 flush，
// 调用方不需要在任何地方再写一遍 close 逻辑。
//
// ─────────────────────────────────────────────────────────────
// ## 配置怎么消费（`config` 会自动更新，所以你**必须**现读）
// ─────────────────────────────────────────────────────────────
//
// `config` 工厂会被**重复执行**：首份在装配期，之后由框架按内部固定节拍（60s）自动重跑，
// `refreshConfig(app)` 可再手动触发一次。**节拍不可配置**——它是框架的内部事务，应用既不需要
// 也不该关心；你只需要接受「配置随时会变」这个事实。每次成功重跑都原子替换整个配置值。
//
// > **`ctx.config` 是深层活视图，解构也不会失效；要「冻结一份快照」才必须自己拷贝。**
//
// 代理只记路径、每次读都回槽位解析，所以下面两种写法**都**跟随更新：
//
// ```ts
// // ✅ 解构：`features` 是按路径解析的代理，配置换了它读到新值
// services: ({ config }) => ({ flags: createFlagsService(config.features) }),
//
// // ✅ 传取值函数：语义更直白，也便于单测里塞假数据
// services: ({ config }) => ({ flags: createFlagsService(() => config.features) }),
//
// // ✅ 框架内置单元的做法：只在用到的那一刻读
// middlewares: (ctx) => [createCorsMiddleware(ctx)],   // 内部：readConfigKey(ctx.config, 'cors')，每次请求现读
// ```
//
// 代理的唯一「意外」是**非容器值按值返回**（原始值 / `Date` / `Map` / 类实例）：它们是终值，
// 本来就不存在「会被整体替换的嵌套」。真要显式快照就自己拷贝（`{ ...ctx.config.cors }`；
// `structuredClone` 对代理会抛 `DataCloneError`，请先展开）。
//
// 各槽位的最佳姿势：
//
// - **`services` / `middlewares`**：拿到的 `ctx.config` 是**稳定的深层 Proxy 活视图**，
//   任意深度的一次读都回到槽位取当前值；解构、传给别的对象存起来都照样跟随。
//   框架内置单元（`cors` / `auth` / `cookie` / 系统路由）都是这个写法。
// - **`clients`**：同样拿到活视图，但客户端通常在构造期就要定地址 / 凭证。这类值本就属于
//   「连接参数」，不会中途变；要能变的开关（灰度、限流阈值）放 service / middleware 现读。
// - **没有「必须现取」的写法约束**：`const { cors } = ctx.config` 也用得。唯一要注意的是
//   把它当**快照**用（例如塞进只在构造期读一次的第三方 SDK）时，那处本来就冻结了——
//   这类场景请显式拷贝，并在需要时重新初始化。
// - **`routers`**：**完全拿不到 `config`**（只能穿过 service）。需要配置的路由参数由 service
//   暴露成方法（内部现读），不要试图在路由层读配置。
// - **`resources` / 进程启动前的逻辑**：拿不到 `config`。用 `env`。
//
// ## `config` 与「配置管理服务」不是一回事
//
// `config` 工厂里的数据源由谁维护（写库、缓存、管理端接口、失效通知）是**业务自己的事**，
// 框架不参与。account 的 `systemConfigService` 就是这样一层：它是 `loadConfig` 的**数据源管理**
// （事务写入 + 进程内缓存 + 管理端 API），与框架的「按内部节拍重跑 `config` / Proxy 现读」是两条
// 正交的线——前者决定「库里的值是什么」，后者决定「进程什么时候看到它」。两边配合的典型链路是：
//
// ```ts
// // 管理端写完配置 → 立刻让当前实例看到（而不是等下一个自动节拍）
// await systemConfigService.setupSystem(input)   // 业务：写库 + 自己的缓存
// await refreshConfig(app)                       // 框架：重跑 config 工厂，原子替换
// ```
//
// 内部自动节拍负责「别的实例最终也会看到」；`refreshConfig` 负责「本实例立刻看到，且失败要报错」。
// 只想靠节拍也行（把上面那行 `refreshConfig` 去掉）：代价是本实例最多晚 60s 才生效。
//
// ─────────────────────────────────────────────────────────────
// ## 路由怎么写（`operationId` 必须有）
// ─────────────────────────────────────────────────────────────
//
// 每个路由都要给 schema，`operationId` / `summary` / `description` / `tags` 缺一即报错。
// `operationId` 不是文档装饰：**权限目录就是从它采集的**（启动时 `auth` 上报给 account），
// 没有它这个接口在权限系统里就是「未知操作」。
//
// ```ts
// app.post('/user', {
//   schema: routerSchema({
//     operationId: 'createUser',
//     summary: '创建用户',
//     description: '管理员创建用户，返回创建后的实体',
//     tags: ['user'],
//     body: z.object({ username: z.string() }),
//     response: { 200: userSchema },
//   }),
//   config: {
//     accessControls: ['IgnorePermission'],        // 免登录写 'NoLoginRequired'
//     rateLimit: { limit: 100, window: 60 },       // 可选：需装 rateLimit 中间件
//   },
// }, handler)
// ```
//
// 返回体会被框架包成 `{ status, message, data }`，你只管返回业务数据；错误就
// `throw new UserError(...)` / `throw new SystemError(...)`（从 `@taicode/common-base` 引，
// 不是从本包）——状态码映射与信封由框架统一处理，**不要在路由里手拼响应体**。
//
// ─────────────────────────────────────────────────────────────
// ## 目录布局（见 `common/product/designs/create-server/design.md` §7.1）
// ─────────────────────────────────────────────────────────────
// ```
// source/
// ├── core/            核心设计（锁定：不可替换、不可修改，**不对外导出装配**）
// │   └── test-support/  测试支持（`createTestServer` / `loadRuntimeEnvironment`）
// ├── app/             服务入口 barrel（本文件，不含实现）
// ├── auth/            可选：鉴权中间件
// ├── cors/            可选：CORS 中间件
// ├── rate-limit/      可选：限流中间件 + 限流实现
// ├── redis/           请求期 Redis / 缓存 helper
// └── redis-queue/     可选：Redis 队列（含自己的 `test` 辅助）
// ```
//
// 测试工具**与正式工具同一个导出面**（不多开 `test-support` subpath）：入口的测试同构体
// 就是入口，分两个出口只会让调用方多记一个路径。归属按「谁提供功能，谁提供配套测试工具」：
// 队列的测试辅助在 `redis-queue` 里，服务装配的测试入口在 `core/test-support/` 里。
import '../core/type-augment.js'

// ── 入口 API（定义 / 启动 / 出文档 / 测试）─────────────────────────
export { defineServer, startServer, generateOpenApi, refreshConfig } from '../core/entries.js'
// 测试对象的**唯一**构造方式：同一份 `defineServer` 定义、同一套装配，不给槽位覆盖入口。
//
// env 加载、测试库结算、闸门、`process.env.DATABASE_URL` 改写都是它的**内部步骤**，
// 不单独导出。导出那一步就等于把「什么时候该跑闸门」交给调用方——顺序本身就是安全前提，
// 历史上有仓把环境闸门排在 env 加载之前（判的是空的 `ENV`），守卫于是变成装饰。
//
// ── 测试怎么写 ──────────────────────────────────────────────
//
// ```ts
// import { createTestServer } from '@taicode/common-server/app'
// import { server } from '../server'
//
// describe('UserRouter', () => {
//   let testServer: Awaited<ReturnType<typeof createTestServer>>
//   let db: PrismaClient
//
//   beforeAll(async () => {
//     testServer = await createTestServer(server)   // 唯一构造方式
//     db = testServer.resources.database            // 生产用的那个客户端，不是新建的
//   })
//
//   afterAll(async () => {
//     await testServer.app.close()                  // 八步关闭，与生产同一条路径
//   })
//
//   beforeEach(async () => {
//     await db.user.deleteMany()                    // 真实数据库，不 mock
//   })
//
//   it('创建用户', async () => {
//     const res = await testServer.app.inject({
//       method: 'POST',
//       url: '/user',
//       payload: { username: 'alice' },
//     })
//
//     expect(res.statusCode).toBe(200)
//     expect(await db.user.count()).toBe(1)         // 断言落库，不只断言响应
//   })
//
//   it('service 行为', async () => {
//     // 也可以完全不走 HTTP：直接调装配好的业务单元
//     await testServer.services.user.create({ username: 'bob' })
//   })
// })
// ```
//
// **三条规矩**：
// 1. **不要 mock 数据库 / Redis / 外部依赖**。它们由 `resources` / `clients` 真实构造，
//    测试连的是 `*_test` schema 上的真库。要替换某个外部服务，改组合（见下），不改装配。
// 2. **不要另造构造器**（`createTestApp` / `createTestDb` / `new PrismaClient()`）。
//    另造一份就等于测试里有第二套接线，绿了也不能说明生产是对的。
// 3. **只测一个模块**时组合定义，不要覆盖槽位：
//    ```ts
//    const onlyUser = defineServer({
//      ...server,
//      routers: ({ app, services }) => app.register(createUserRouter(services.user)),
//    })
//    const testServer = await createTestServer(onlyUser)
//    ```
//
// 返回值 `TestServer` 就是测试需要的一切：`app`（原生 Fastify，用 `inject()`）/
// `env`（`env.DATABASE_URL` 就是本次实际连的测试连接串）/ `resources` / `config` /
// `clients` / `services` / `log`。没有 `close()` 之类同义包装——关闭就是 `app.close()`。
export { createTestServer } from '../core/test-support/test-server.js'

// ── 单元级测试的 `services` 入参 ─────────────────────────────────
//
// `createTestServer()` 跑全量装配，适合集成用例；只想验一个 service 的判断逻辑时，
// 此前四个仓各写一份 `createServiceContext(fakeDb, {...})`，且都带同一句
// `as unknown as XxxServiceContext` —— 同一个绕过动作被抄多遍，说明缺的是框架能力。
// 于是把它收进框架：**不伪造能力，只允许缺省能力**（缺省的键被读到当场抛错并点名）。
export { createTestServiceContext } from '../core/test-support/service-context.js'
export type { TestServiceContextOptions } from '../core/test-support/service-context.js'

// ── 工具进程的 env 出口（**不在任何入口里跑**的进程）──────────────
//
// `prisma.config.ts` / `scripts/*.ts` / 被它们静态 import 的配置模块：ES 模块顶层求值早于
// 入口函数执行，所以「入口里加载 env」救不了这些文件。这个函数就是它们唯一的开口，只加载
// 运行期分层、不带任何测试闸门。
//
// **什么时候需要它**：你的文件**不是** `startServer` / `createTestServer` 启动的，
// 却要读 `process.env`（数据库连接串、Redis 地址、脚本参数）。
//
// ```ts
// // prisma.config.ts —— 必须在任何读取 env 的 import 之前调用
// import { loadRuntimeEnvironment } from '@taicode/common-server/app'
// loadRuntimeEnvironment()
//
// // scripts/seed.ts
// import { loadRuntimeEnvironment } from '@taicode/common-server/app'
// const env = loadRuntimeEnvironment()
// console.log(env.DATABASE_URL)
// ```
//
// **什么时候不要用它**：`source/server.ts` / `source/index.ts` / 测试文件。前者由
// `startServer` 负责，后者由 `createTestServer` 负责——在那些地方再调一次只是重复读 dotenv，
// 还会让人误以为 env 需要自己加载。
export { loadRuntimeEnvironment } from '../core/test-support/environment.js'

// ── 可替换的标准中间件工厂 ────────────────────────────────────────
//
// 只在**要改默认行为**时才出现；不写就是框架默认。三者都接收 `middlewares` 槽位的 `ctx`，
// 都返回**具名单元**（`MiddlewareUnit`），按顺序摆进 `middlewares` 数组即可：
//
// ```ts
// middlewares: (ctx) => [
//   createCorsMiddleware(ctx),                      // 允许的源来自 config 的 `cors` 键（请求期现读）
//   createAuthMiddleware(ctx, { client }),          // client 必填：鉴权提供方实现
//   createRateLimitMiddleware(ctx, { store }),      // store 可选，缺省进程内 memory
// ]
// ```
//
// **数组位置即注册序**（cors → auth → rateLimit）：不再用对象键序（键序由引擎决定、纯数字键
// 还会被重排）。要插入自定义中间件，返回具名单元 `{ name, register }` 或一个裸注册函数即可。
//
// `cors` / `rateLimit` 都**没有行为开关**，配置面只有输入参数：
// - `cors`：允许的源来自 `config.cors`（`{ enabled, origins }`）；未配置 → 放行任意源并 warn 一次。
// - `rateLimit`：**限流规则写在路由上**，不在中间件里：
//   ```ts
//   app.get('/user', {
//     schema: ...,
//     config: { rateLimit: { limit: 100, window: 60, keys: ['ip'] } },  // 未声明的路由不空转
//   }, handler)
//   ```
//   需要 Redis 存储时，在 `services` 里构造 `RedisRateLimitStore` 再注入 `store`
//   （中间件拿不到 `resources`，这是刻意的）。
//
// ⚠️ 限流计数属于**单元内存状态**：它不会被 `clean()` 清掉（那是库外的东西），
// 只有重新装配（`TestServer.reprovision()` 重跑 `init()`）才能得到干净基线。
// 因此 store 必须由 `services` 单元提供：在中间件里 `new MemoryRateLimitStore()` 会让
// 实例只活在那次 `register(app)` 的闭包里，测试拿不到句柄，只能靠伪造 `remoteAddress`
// 换桶——那是测试在迁就实现细节。见 `rate-limit/types.ts` 的 `RateLimitStore.clear()`。
//
// `auth` 的两件事由框架固定、**不可关闭**：① 跳过判定（`OPTIONS` / 无匹配路由；
// `NoLoginRequired` **不再跳过身份解析** —— 免登录路由改为「有凭证就解析并回填身份、
// 解析失败按匿名放行」，否则 `/permission/user/operation/list` 恒返回空清单、
// `/sign-out` 删不掉 SignIn Secret）；② 启动时从 `app.swagger()` 采集权限目录并上报。
// 你只需要实现 `AuthClient` 的 `verify` / `registerPermissionOperations` 两个方法。
export { createCorsMiddleware } from '../cors/index.js'
export { createAuthMiddleware } from '../auth/index.js'
export { createRateLimitMiddleware } from '../rate-limit/index.js'

// ── 请求期 Redis / 缓存 helper（资源包里自行构造）─────────────────
//
// 框架**不替你建 Redis**；在 `resources` 里按需构造，并在创建处登记释放：
//
// ```ts
// resources: ({ env, log, disposer }) => {
//   const redis = createRedis(env, log)          // 无 REDIS_URL → undefined
//   if (redis) disposer.add(() => redis.dispose())
//   return { redis, cache: createCache({ env, prefix: 'release', redis }) }
// }
// ```
//
// 两者都是**惰性包装**：构造时不建连、不 ping，首次真正使用才连——「出 spec 不连库 / 不连
// Redis」因此是结构性的，而不是靠调用方自觉。`createCache` 不传 `redis` 也能用（自建客户端，
// 或在没有 `REDIS_URL` 时退化成纯进程内一级缓存）。
export { createRedis, createCache } from '../redis/index.js'

// ── 资源单元（槽位内的生命周期）────────────────────────────────
//
// 资源多是第三方对象（PrismaClient / Redis client），形状改不了，所以 `setup()` 挂在外壳上：
//
// ```ts
// resources: (ctx) => ({
//   database: defineResource(createPrisma(ctx.env.DATABASE_URL), {
//     async setup() { await pushSchema(ctx.env.DATABASE_URL) },   // 框架在 config 之前调
//   }),
// })
// ```
//
// 三个生命周期各管一段：
// - `setup()`     框架在 `config` 之前调（两个入口都跑）；
// - `clean()`     框架在重新装配前调（**仅测试入口**，`TestServer.reprovision()`）；
// - `dispose()`   框架在关闭流程最后一步调（两个入口都跑）。
//
// 「用例之间重置数据」（清表、清缓存、重新插入样本数据）**不在资源上**：资源只知道有哪些表 /
// 哪些 key，不知道谁往里写了什么。它由一套独立机制承担：`packages/server/testdata/*.ts|js`，
// 每个脚本自带 `load(ctx)`（+ 可选 `cleanup(ctx)`），框架在 `development` / `test` 下自动装载并执行。
// 两者串起来的唯一入口是 `createTestServer` 返回的 `reprovision()`。
export { defineResource } from '../core/resource.js'

// ── 测试数据脚本（`testdata/`）声明 ──────
//
// `testdata/*.ts` 的**推荐写法**是默认导出一个 `defineTestData({ … })`：结构显式、缺 `load`
// 在定义期就报错（不是等到装载期才发现），`ctx` 的类型由泛型一次性带进来：
//
// ```ts
// import { defineTestData } from '@taicode/common-server/app'
// import type { server } from '../source/server' // 纯类型导入，无副作用
//
// export default defineTestData<typeof server>({
//   dependsOn: ['01-database'],
//   async load(ctx) { … },
// })
// ```
//
// `cleanup` 是**可选**的：库里的行由资源单元的 `clean()` 在重新装配前清掉，只有「资源清不掉
// 的东西」（下游 mock 预置状态 / 临时文件）才需要自己写。
//
// 命名导出 `load` / `cleanup`（+ 可选 `dependsOn`）继续支持，用于把脚本当对象传
// （如测试里手造 in-memory 脚本）。同一个文件两者都有时**默认导出优先**。
//
// `ctx` 在 `app.ready()` 之后构造，因此装配产物全都在：`env` / `resources` /
// `config` / `clients` / `services` / `log`。**唯一不给的是 `app`**——拿到它就能 `inject()`，
// 等于用业务链路（中间件 / 信封 / 错误映射）造数据，基线就不再确定。
export { defineTestData } from '../core/test-support/testdata.js'
export type {
  TestDataContext,
  TestDataDefinition,
  TestDataDefinitionOf,
  TestDataRunParams,
  TestDataScript,
  TestDataScriptOf,
  TestDataUnit,
} from '../core/test-support/testdata.js'

// ── 类型 ─────────────────────────────────────────────────────────
export type {
  AppEnv,
  AppInstance,
  ClientsContext,
  ClientsFactory,
  ClientsView,
  ConfigContext,
  LoggerLike,
  Middleware,
  MiddlewareContext,
  MiddlewareEntry,
  MiddlewareUnit,
  PermissionRoleDefinition,
  PermissionsConfig,
  ResourceUnit,
  ResourcesContext,
  ResourcesView,
  RouterContext,
  ServiceContext,
} from '../core/types.js'
// 测试入口的产物（`TestServer`）与测试数据库选项**不导出**：`createTestServer` 的返回值靠推断即可。
export type { AuthVerifyInput, AuthVerifyMetadata, AuthVerifyResult } from '../auth/index.js'
export type { AuthMiddlewareOptions } from '../auth/index.js'
export type {
  AuthClient,
  AuthVerifyPayload,
  RegisterPermissionOperationsPayload,
} from '../core/modules/auth-provider/index.js'
export type { RateLimitMiddlewareOptions } from '../rate-limit/index.js'

// ── 权限目录（OpenAPI 派生的操作 + 服务级角色声明）───────────────
//
// `extractPermissionCatalog()` / `extractPermissionOperations()` 是 `auth` 自注册的同款纯函数，
// 导出给两类调用方：
//
// - **权限中心自己**（account）：它既是提供方又是消费方，需要在不启动 HTTP 服务的场合
//   （CLI、迁移脚本、测试夹具）把同一份目录同步进自己的库——「同步」因此是可单测的
//   领域操作，而不是 Fastify `ready()` 的装配副作用；
// - **自建鉴权客户端**：`AuthClient.registerPermissionOperations` 的入参就是它的产物，
//   想自己拼 HTTP 请求/签名时直接拿这份结构化数据，不必再解析 OpenAPI 文档。
//
// 两个来源各有唯一真源：**操作**来自 OpenAPI 文档（每条操作的角色引用是路由上写的
// `permission: ['account.basic']`，即 `x-permission` 的 key 数组）；**角色元数据**来自
// `defineServer({ permissions: { roles } })` 槽位（类型 `PermissionRoleDefinition` /
// `PermissionsConfig`），不在这份文档里，因为元数据是服务级事实、不属于某条路由。
export { extractPermissionCatalog, extractPermissionOperations } from '../core/modules/permission-operations/index.js'
export type {
  PermissionCatalog,
  PermissionOperation,
} from '../core/modules/permission-operations/index.js'
