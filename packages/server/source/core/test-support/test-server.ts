import { initServiceUnits } from '../boot/lifecycle.js'
import {
  buildClients,
  buildConfig,
  buildResources,
  buildServices,
  createBootContext,
  installShutdownHook,
  registerCoreStep,
  registerMiddlewares,
  registerRouters,
  registerSystemRoutesStep,
} from '../boot/steps.js'
import { maskDatabaseUrl } from './database.js'
import { prepareEnvironment } from './environment.js'

import type { PrepareEnvironmentOptions } from './environment.js'
import type { ConfigEnv } from '../env.js'
import type { ClientsView, LoggerLike, ResourcesView, Server } from '../types.js'
import type { FastifyInstance } from 'fastify'

/**
 * `createTestServer()` ——**测试入口**：与 `startServer` 同一份装配、同一份步序、同一套 env
 * 加载，只在两件事上不同：**装配前多一道防生产运行的强制检查**，以及**不 listen（用 `inject`）**。
 *
 * ## 为什么它必须存在（而不是让各仓继续写 `createTestApp`）
 *
 * 此前 `account` / `expense` / `release` / `observai` 各写一份 `source/test/app.ts`，各自手搓
 * Fastify + zod compiler + cookie + 响应信封 —— 于是测试跑的是**另一套请求处理链**：信封形状、
 * 错误码映射、404 行为、`request.ctx` 都可能与生产漂移，而漂移只在线暴露。这些装配全是框架
 * 能决定的（见 `app/index.ts` 的判定标准），所以只能有一份。
 *
 * ## 与 `startServer` 的全部差别（只有两处）
 *
 * 1. **装配之前有强制检查**，目的只有一个：不让「测试」跑到生产环境上。四步顺序固化在
 *    `prepareEnvironment({ mode: 'test' })` 里（env 强制叠加测试层 → 环境闸门 → 命名闸门
 *    + 隔离闸门 → 强制改写数据层），不在本文件重排；
 * 2. **不 listen、不装信号处理器**：测试用 `app.inject()`，占端口会让并发/重跑互相踩；信号
 *    处理器在 vitest worker 里没有意义（没人给 worker 发 SIGTERM）。
 *
 * 其余（env 分层解析 → resources → config → clients → services → `init()` → middlewares →
 * 系统路由 → routers、七步关闭流程）与生产**完全一致**——这是本入口的全部意义。
 *
 * ## 返回值：装配产物一起交出来，而不是只给 `app`
 *
 * 测试要断言的往往不是 HTTP 响应，而是**装配出来的东西本身**：某个 service 被 `dispose` 了
 * 没有、`resources` 里拿到的连接串是不是 `*_test`、`config` 里那个开关值有没有生效。
 * 只返回 `FastifyInstance` 会逼调用方去 `app` 上翻、或重新跑一遍工厂——那就等于测试里又组装
 * 了一份，与生产接线脱钩。
 *
 * 因此返回 `TestServer`：`app` + 六个槽位里**已构造完成**的产物（`resources` / `config` /
 * `clients` / `services`），全部是装配期真实值，不是新建的副本。
 *
 * ## 单模块测试怎么写
 *
 * `createTestServer` 只接受 `defineServer()` 产物，**不提供槽位覆盖选项**（覆盖面一开，测试
 * 就能绕开生产接线，入口随即失去证明力）。需要只测一个 router 时，用同一份定义**组合**：
 *
 * ```ts
 * const moduleServer = defineServer({
 *   ...server,
 *   routers: ({ app }) => app.register(createUserRouter(stub)),
 * })
 * ```
 *
 * `createTestApp` 不需要存在：组合就是设计。
 *
 * ## 关闭
 *
 * 与 `startServer` 一致：在 `afterAll` / `finally` 里 `await testServer.app.close()`，走同一套
 * 七步关闭流程（routers → middlewares → services → clients → config → resources）。
 */
/** 选项与工具进程的 `prepareEnvironment()` 同源，**去掉 `mode`**：测试入口的身份就是测试 */
export type CreateTestServerOptions = Omit<PrepareEnvironmentOptions, 'mode'>

/**
 * 测试实例：`app` 与**装配期真实构造出来**的各槽位产物。
 *
 * 泛型沿用 `defineServer` 的口径：`R` / `C` / `CL` / `S` 就是定义里四个工厂的返回类型，
 * 因此 `services` 上写错方法名是编译错误（不是 `any`）。
 *
 * 注意 `app` 已经 `ready()`：要加路由请写进 `routers` 槽位，不要在拿到实例后再注册。
 */
export interface TestServer<R, C, CL, S> {
  /** 原生 Fastify 实例（已 `ready()`，用 `inject` 发请求） */
  readonly app: FastifyInstance
  /** 装配后的固定约定 env（`test` 模式下 `DATABASE_URL` 已指向 `*_test`） */
  readonly env: ConfigEnv
  /** `resources` 槽位产物（`false` 键已按 `Live<T>` 剔除） */
  readonly resources: ResourcesView<R>
  /** `config` 槽位产物（`Awaited<>` 归一） */
  readonly config: Awaited<C>
  /** `clients` 槽位产物 */
  readonly clients: ClientsView<CL>
  /** `services` 槽位产物（已 `init()` 过） */
  readonly services: Awaited<S>
  /** 日志器（与 `app.log` 同一个；关闭阶段仍可用） */
  readonly log: LoggerLike
}

/**
 * 启动一个**测试用**服务实例：同一份 `defineServer` 定义、同一套装配，数据层强制指向
 * `*_test`。
 *
 * 顺序（安全闸门全在装配之前，`resources` 一行代码都还没跑）：
 * ```
 * prepareEnvironment({ mode: 'test' })：
 *   加载 env（强制叠加 .env.test / .env.test.local，ENV 未给时兜底 test）
 *     → 环境闸门（ENV 必须可清理）
 *     → 结算测试连接串（显式 TEST_DATABASE_URL 优先，否则派生 +_test，幂等）
 *     → schema 闸门（必须以 _test 结尾）
 *     → 隔离闸门（调用方给出应用连接串时才比较，见 CreateTestServerOptions）
 *     → 回写 process.env.DATABASE_URL
 * → resources → core → config → clients → services → init() → middlewares
 *   → 系统路由 → routers → 关闭钩子 → ready()
 * ```
 */
export async function createTestServer<R, C, CL, S>(server: Server<R, C, CL, S>, options: CreateTestServerOptions = {}): Promise<TestServer<R, C, CL, S>> {
  // 闸门 + 结算 + 改写全在框架内部，顺序不由调用方决定
  const { env, testDatabaseUrl = '' } = prepareEnvironment({ ...options, mode: 'test' })

  // 以下步序与 `startServer` 逐行对应，只去掉 listen 与信号处理器
  const ctx = createBootContext(server, env)

  const { resources, classifyResourceError } = await buildResources(ctx)
  await registerCoreStep(ctx, classifyResourceError)
  await buildConfig(ctx, resources)
  const clients = await buildClients(ctx, resources)
  const services = await buildServices(ctx, resources, clients)
  await initServiceUnits({
    service: ctx.service,
    log: ctx.log,
    services: services as Record<string, unknown>,
  })
  await registerMiddlewares(ctx, services, clients)
  registerSystemRoutesStep(ctx, services)
  await registerRouters(ctx, services, clients)

  installShutdownHook(ctx, services)
  await ctx.app.ready()

  ctx.log.info(
    { service: ctx.service, database: maskDatabaseUrl(testDatabaseUrl), env: env.ENV },
    '[test-server] ready（测试实例不会监听端口）',
  )

  // `buildConfig` 一定跑过（本路径不跳过 config），缺了就按「没有 config」的语义
  // 如实报错（`read()` 抛 `CONFIG_UNAVAILABLE`），而不是拿 `undefined` 冒充产物。
  if (!ctx.configAccess.available) {
    throw new Error('[test-server] config 槽位没有产出：装配顺序被改坏了（应当紧跟 resources 之后）')
  }

  return {
    env,
    app: ctx.app,
    log: ctx.log,
    config: ctx.configAccess.read(),
    clients,
    services,
    resources,
  }
}
