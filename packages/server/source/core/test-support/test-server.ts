import { cleanServerUnits, initServiceUnits } from '../boot/lifecycle.js'
import { refreshConfig } from '../entries.js'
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
  resolveAppEnv,
  runReadyTasks,
  runResetTasks,
  setupResources,
} from '../boot/steps.js'
import { assertCleanableEnvironment } from '../env.js'
import { maskDatabaseUrl } from './database.js'
import { prepareTestDatabase } from './environment.js'
import { discoverTestDataModules, loadTestData } from './testdata.js'

import type { AppEnv, ClientsView, LoggerLike, ResourcesView, Server } from '../types.js'
import type { TestDataContext } from './testdata.js'
import type { FastifyInstance } from 'fastify'

/**
 * `createTestServer()` ——**测试对象的唯一构造方式**。
 *
 * ## 它是唯一的一个，不是「又一个」入口
 *
 * 这里有一个硬性约束：**测试必须跑在生产的同一套装配上**。请求链、响应信封、错误码映射、
 * `request.ctx`、关闭流程，只要测试里另有一套实现，它就会在生产之外漂移，而漂移只在线暴露。
 *
 * 因此测试对象的构造只有一个入口，它**不接受任何槽位覆盖**：没有 `resources` 参数、没有
 * `services` 参数、没有 `overrideXxx`。覆盖面一开，测试就能绕开生产接线，这个入口随即失去
 * 全部证明力——那还不如直接写个假 app。
 *
 * 需要「只测一个模块」时，**组合定义**，而不是覆盖槽位：
 *
 * ```ts
 * const moduleServer = defineServer({
 *   ...server,
 *   routers: ({ app }) => app.register(createUserRouter(stub)),
 * })
 * const testServer = await createTestServer(moduleServer)
 * ```
 *
 * 组合用的是同一个 `defineServer` 产物、同一套装配，只是把另一个模块的接线换掉。
 *
 * ## 与 `startServer` 的唯一差别
 *
 * `startServer` 会 listen 并装信号处理器；测试用 `app.inject()`，且 vitest worker 收不到
 * SIGTERM。除此之外（env 分层 → resources → config → clients → services → `init()` →
 * middlewares → 系统路由 → routers、八步关闭）**逐行相同**。
 *
 * ## 参数就是那个 `Server`，没有第二个参数
 *
 * 连接串结算、闸门、改写 `DATABASE_URL` 全部固定（见 `prepareTestDatabase()`）。
 * 没有「用哪个连接串」这类开关：测试对象的身份就是测试，让它可以被配置成「有点像测试」
 * 是把安全前提变成调用方的责任。
 *
 * ## 返回值：`TestServer` 就是测试要的一切
 *
 * 测试要断言的对象往往不是 HTTP 响应，而是**装配出来的东西本身**：`resources.database` 连的
 * 是不是 `*_test`、某个 service 有没有被 `dispose`、`config` 里那个开关有没有生效。
 * 因此返回装配期**已经构造完成**的各槽位产物，而不是让调用方重新跑一遍工厂——重新构造就等于
 * 测试里又拼了一份，与生产接线脱钩。
 *
 * **不包同义方法**：没有 `close()`、没有 `getDatabase()`。`app` 就是原生 `FastifyInstance`，
 * 关闭就是 `await app.close()`，走同一套八步流程；连接串就是 `env.DATABASE_URL`。多包一层
 * `close()` 只是在已有接口上再加一个同义名，反而让「用哪个」变成需要记的事。
 *
 * **测试期专有的两个原子操作**（生产入口没有对应物，因为「用例之间」只有测试知道）：
 *
 * - `reset()`：**状态复位，实例不变**——clean → 中间件复位 → setup → ready 基线 → testdata → refreshConfig；
 * - `reprovision()`：**换环境，返回新实例**——clean → close → 重新装配。
 *
 * 二者都是「一次调用完成一次原子转换」。**不提供 `setup()` / `init()` / `start()` 这类可编排的
 * 阶段原语**：在已装配实例上重复执行会破坏状态，让测试自己编排阶段又会把装配顺序变成测试契约。
 * 生命周期效果应当通过 ready 实例、`reset()` 与 `app.close()` 观察，而不是手动驱动。
 */
export interface TestServer<Resources, Config, Clients, Services, Env> {
  /** 原生 Fastify 实例（已 `ready()`，用 `inject` 发请求；关闭用 `app.close()`） */
  readonly app: FastifyInstance
  /**
   * 装配后的 env 快照（框架固定约定 + 应用声明的扩展字段 `Env`，`AppEnv<Env>`）。
   *
   * **测试断言「连的是哪个库」就看这里**：`env.DATABASE_URL` 在装配前已结算成 `*_test`
   * 目标，它就是本次实际连的连接串。不额外给一个 `databaseUrl` 字段——同一份事实出现两次，
   * 迟早会有人读到另一个。应用扩展的 env（如 `REDIS_KEY_PREFIX`）也在这里、且有类型。
   */
  readonly env: AppEnv<Env>
  /** `resources` 槽位产物（`false` 键已按 `Live<Value>` 剔除） */
  readonly resources: ResourcesView<Resources>
  /**
   * `config` 槽位产物（`Awaited<>` 归一）。
   *
   * **是稳定的 Proxy 活视图，不是快照**：框架内部按固定节拍自动重跑 `config` 工厂，
   * 每次成功后这里读到的都是新值——需要「刷新前后」对比的用例不必重建实例。
   * 注意代理只有一层：`server.config.x` 是活读，但把 `server.config.x.y` 取出来长期持有仍是旧对象。
   *
   * 要**立刻**重跑一次，那是生产入口的事：`await refreshConfig(testServer.app)`。
   * 测试对象不提供同名方法——两处各有一个「立即刷新」会让「用哪个」变成需要记的事。
   */
  readonly config: Awaited<Config>
  /** `clients` 槽位产物 */
  readonly clients: ClientsView<Clients>
  /** `services` 槽位产物（已 `init()` 过；测试直接拿它调方法，不 mock） */
  readonly services: Awaited<Services>
  /** 日志器（与 `app.log` 同一个；关闭阶段仍可用） */
  readonly log: LoggerLike
  /**
   * **复位状态，实例不变**：清数据 → 中间件状态复位 → 资源 `setup()` → 重放启动期基线
   * → 重放 `testdata/` → 刷新 `config`。
   *
   * 这是用例间的**默认**复位方式：
   *
   * ```ts
   * beforeEach(async () => {
   *   await testServer.reset()
   * })
   * ```
   *
   * ## 七个步骤（顺序不可换）
   *
   * 1. **闸门**：`ENV` 必须可清理（`development` / `test`），否则直接抛错；
   * 2. **`cleanServerUnits()`**：资源声明序 → 服务声明序，清掉库行 / 缓存 / 写入缓冲；
   * 3. **`runResetTasks()`**：复位中间件持有的进程内状态（如限流计数）——资源 / 服务的
   *    `clean()` 覆盖不到它；
   * 4. **`setupResources()`**：重新执行资源 `setup()`，恢复权限角色目录这类基线；
   * 5. **`runReadyTasks()`**：重放中间件登记的启动期基线（如权限操作目录自注册）——
   *    它们写在会被 `TRUNCATE` 的表里，不重放就等于复位后所有操作都没注册（一律 Deny）；
   * 6. **`loadTestData()`**：重放 `testdata/`；
   * 7. **`refreshConfig(app)`**：配置是从数据派生的，数据复位后必须跟着刷新；失败冒泡。
   *
   * **不关闭 app、不重新装配、不重跑 `init()`、不重注册路由。** 因此 `app` / `resources` /
   * `services` 的引用保持不变，suite 级 spy、局部引用、stub 都能跨用例存活。
   *
   * ## 前提：`clean()` 必须是可复用的
   *
   * 每个 `clean()` 调用后，单元必须在测试意义上等价于 `init()` 刚结束：数据清空、缓存失效、
   * 缓冲丢弃，但句柄仍可用。把单元置于终态的清理（例如 `BatchingBuffer.destroy()`）只能用于
   * 生产关闭；测试期复位用 `BatchingBuffer.reset()`。
   *
   * 启动期设施（监听器、连接池、路由表）不属于状态，`reset()` 不碰它们。如果某个 suite
   * 确实需要换掉它们，那是环境变化，用 `reprovision()`。例外是中间件登记的 `ctx.onReady`
   * 基线任务：它们写的正是会被清掉的数据，`reset()` 必须重放；这要求任务本身幂等。
   */
  reset(): Promise<void>
  /**
   * **重新装配一个新的实例**：清掉旧实例的数据 → 关掉旧实例 → 按同一份 `env` 快照重跑一遍装配。
   *
   * 返回的是一份**新对象**，不是原地重启：
   *
   * ```ts
   * let testServer = await createTestServer(server)
   * // 只有「装配产物本身必须换掉」时才这样写
   * testServer = await testServer.reprovision()
   * ```
   *
   * **默认用例间复位用 `reset()`**。`reprovision()` 是例外，只在变化会改变**装配产物的身份**时
   * 使用：env、资源实例、客户端、服务实例、路由表、中间件链。数据库行、缓存、写入缓冲都是状态，
   * 由 `reset()` 复位，不需要重建世界。
   *
   * 旧对象上的一切（`app` / `resources` / `services`）**已经失效**：连接已断、`app` 已 `close()`。
   * 还在引用旧实例的 `describe` 报错时不要奇怪——它的名字就叫“旧装配”。
   *
   * ## 四个步骤（顺序不可换）
   *
   * 1. **闸门**：`ENV` 必须可清理（`development` / `test`），否则直接抛错；
   * 2. **`clean()`**：由 boot 层的 `cleanServerUnits()` 编排——资源声明序逐项清（数据库那个
   *    必须在最前，它持有 `TRUNCATE`），再服务声明序逐项清；**必须在 `app.close()` 之前**——
   *    关完之后连接就没了；
   *
   *    ⚠️ **服务里的写入缓冲区必须在 `clean()` 里丢弃，不能留给 `dispose()` 去 flush**：
   *    本步已经 TRUNCATE 过，`dispose()` 的 flush 会发生在**之后**，等于把上一条用例攒下的
   *    待写行写进「刚清好的干净库」。测试期用 `BatchingBuffer.reset()`（停定时器 + 丢数据，
   *    实例仍可用）；`destroy()` 是终态，只属于生产关闭；`flush()` 只属于生产关闭语义；
   * 3. **`app.close()`**：走完整八步关闭（逐单元 `dispose()` 会在这里顺带把**残留**缓冲落盘，
   *    上一步已丢弃待写项的单元这里是 no-op）；
   * 4. **重新装配**：复用同一份 `env` 快照（**不重跑** `prepareTestDatabase()`），重建
   *    `resources` → `config` → `clients` → `services` → `init()` → 路由 → `ready()` → `loadTestData()`。
   *
   * ## 失败语义
   *
   * - `clean()` 失败**冒泡**：没清干净就去装配，后面全是伪绿；
   * - `app.close()` 失败**不阻断**（八步关闭本来就是逐步骤聚合、失败只 `log.error`）：
   *   旧实例释放不完美不应该阻止下一条用例。
   *
   * ## 耗时
   *
   * 一次完整装配 = 一次 `setup()` + 一次 `init()`。这是**故意的约束**：`setup()` 必须保持在
   * 几十毫秒量级（只做连接 / 预执 / 极小的结构检查），跑 `prisma migrate` 这类事归 npm script。
   * `reprovision()` 只用于结构场景；逐用例跑的是 `reset()`，它的成本是「清库 + 重放 testdata」，
   * 不包含重新装配。
   */
  reprovision(): Promise<TestServer<Resources, Config, Clients, Services, Env>>
  /** `await using` 协议入口：等价于 `await app.close()`（八步关闭），不另包同义 `close()` */
  [Symbol.asyncDispose](): Promise<void>
}

/**
 * 由**一个** `Server` 类型推出测试对象类型（`type TestServer = TestServerOf<typeof server>`）。
 *
 * 专门用来**给别名赋值**，不要在别处引用它：
 *
 * ```ts
 * import type { server } from '../../server.js'
 * import { createTestServer, type TestServerOf } from '@taicode/common-server'
 *
 * type TestServer = TestServerOf<typeof server>
 * ```
 *
 * 为什么需要它：`TestServer` 的五个槽位泛型要一个个手写，实际写法还得套
 * `Awaited<ReturnType<typeof createTestServer<…>>>`——一段没人愿意看的类型。每个用例文件都抄
 * 一遍，抄错一个位置不会报错，只会静默退化成 `object`。给 `server` 就没这个问题。
 * 与 `TestDataScriptOf<S>` 同一套用法。
 *
 * 非 `Server` 类型退化为 `never`——不兜底成 `TestServer<object, …>`：那样会静默放行，
 * 而这里唯一的错误形态就是「传错了东西」，应该当场报错。
 */
export type TestServerOf<S> = S extends Server<infer Resources, infer Config, infer Clients, infer Services, infer Env>
  ? TestServer<Resources, Config, Clients, Services, Env>
  : never

/**
 * 构造测试对象。
 *
 * 固定顺序（安全闸门全部在装配之前，`resources` 一行代码都还没跑）：
 * ```
 * prepareTestDatabase()：
 *   加载 env（强制叠加 .env.test / .env.test.local，ENV 未给时兜底 test）
 *     → 环境闸门（ENV 必须可清理）
 *     → 结算测试连接串（显式 TEST_DATABASE_URL 优先，否则派生 +_test，幂等）
 *     → schema 闸门（必须以 _test 结尾）
 *     → 回写 process.env.DATABASE_URL
 * → resources → core → config → clients → services → init() → middlewares
 *   → 系统路由 → routers → 关闭钩子 → ready()
 *   → 装载 testdata/ 脚本并整体 load(ctx)
 * ```
 *
 * `testdata/` 的 `load()` 排在 `ready()` 之后：脚本拿到的是装配好的 `ctx`（`env` + `resources` +
 * `log`），所以它写数据用的就是被测服务读数据的那份连接——两套连接写/读同一张表而看不到对方
 * 写入（缓存 / 连接级状态）这类问题从结构上不会发生。排在最后也让失败语义最干净：装载失败时
 * 装配已完成、可正常 `app.close()` 释放。
 *
 * 不会再拿应用目标跟测试目标比对：本进程读到的 `DATABASE_URL` 此时已经是测试目标，比对恒等于
 * 「自比自」。真正拦住「测试清空应用库」的是派生 + schema 闸门——派生只会给 schema 追加
 * `_test`，schema 闸门只放行 `*_test`，所以测试目标结构上不可能是应用目标。
 */
export async function createTestServer<Resources, Config, Clients, Services, Env>(server: Server<Resources, Config, Clients, Services, Env>): Promise<TestServer<Resources, Config, Clients, Services, Env>> {
  // 闸门 + 结算测试连接串全在框架内部，顺序不由调用方决定；**不改写全局 process.env**（见
  // `prepareTestDatabase`）——测试目标只注入到本次装配的 `env` 快照里，`resources` 从
  // `ctx.env.DATABASE_URL` 读取，同进程并行多个实例互不污染。
  const env = resolveAppEnv<Env>(prepareTestDatabase())

  return assemble(server, env)
}

/**
 * 一次完整装配（`createTestServer` 与 `reprovision()` 共用）。
 *
 * 共用是刻意的：`reprovision()` 走的是**同一条**装配路径，不是「简化版重启」。两条路径一旦
 * 分叉，测试里跑的就和第一次装配不再是同一件事，`reprovision()` 之后的用例就失去了证明力。
 *
 * 入参 `env` 是**已结算好**的快照：`reprovision()` 复用它、不重跑 `prepareTestDatabase()`——
 * 连接串 / ENV 在一次测试生命周期里不该变，重算只会引入「第二次结算结果不同」的怪异失败。
 *
 * 返回的**只有** `TestServer`：装配期单元（`ResourceSetupUnit[]` 之类）是 boot 层的产物，
 * 只在本函数的闭包里给 `reset()` / `reprovision()` 用，不往测试入口的外面漏。
 */
async function assemble<Resources, Config, Clients, Services, Env>(server: Server<Resources, Config, Clients, Services, Env>, env: AppEnv<Env>): Promise<TestServer<Resources, Config, Clients, Services, Env>> {
  // 以下步序与 `startServer` 逐行对应，只去掉 listen 与信号处理器
  const ctx = createBootContext(server, env)

  const { resources, units: resourceUnits, classifyResourceError } = await buildResources(ctx)
  await setupResources(ctx, resourceUnits)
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

  installShutdownHook(ctx, services, resourceUnits)
  await ctx.app.ready()
  // 与 `startServer` 同序：ready 之后再建启动期基线（权限目录自注册等）
  await runReadyTasks(ctx)

  ctx.log.info(
    { service: ctx.service, database: maskDatabaseUrl(env.DATABASE_URL), env: env.ENV },
    '[test-server] ready（测试实例不会监听端口）',
  )

  // `buildConfig` 一定跑过（本路径不跳过 config），缺了就按「没有 config」的语义
  // 如实报错（`read()` 抛 `CONFIG_UNAVAILABLE`），而不是拿 `undefined` 冒充产物。
  if (!ctx.configAccess.available) {
    throw new Error('[test-server] config 槽位没有产出：装配顺序被改坏了（应当紧跟 resources 之后）')
  }

  // 装载`testdata/` 脚本并整体 `load(ctx)`：闸门（ENV 必须可清理）在 `loadTestData` 内部，
  // 这里不重复判断，也不降级成「非测试就不算」——失败直接冒泡。
  //
  // `ctx` 与 `resources` 槽位同一个口径：脚本写数据 / 清缓存用的就是被测服务的那份实例。
  const testDataCtx: TestDataContext<Resources, Env, Config, Clients, Services> = {
    env,
    resources,
    // 稳定 Proxy 活视图：脚本跑的过程中若恰好撞上一次自动刷新，读到的就是当前那份
    config: ctx.configAccess.view,
    clients,
    services,
    log: ctx.log,
  }
  // 脚本名单只在本函数的闭包里用：装配时 `load()` 一次，`reset()` 时再重放一次。
  // 不挂在返回值上——测试只需要「回基线」这个动作，不需要自己编排装载顺序。
  const testData = await discoverTestDataModules<Resources, Env, Config, Clients, Services>()
  await loadTestData({ ctx: testDataCtx, units: testData, service: ctx.service })

  return {
    app: ctx.app,
    env,
    resources,
    config: ctx.configAccess.view,
    clients,
    services,
    log: ctx.log,
    reset: async () => {
      // 1. 闸门先于一切：非可清理环境下连 `clean()` 都不该跑
      assertCleanableEnvironment(env.ENV)

      // 2. 清数据：资源在前、服务在后（顺序由 boot 层编排）
      await cleanServerUnits({ service: ctx.service, log: ctx.log, resources: resourceUnits, services: services as Record<string, unknown> })

      // 3. 复位中间件持有的进程内状态（如限流计数）：资源 / 服务的 `clean()` 碰不到它，
      //    不清就会让下一条用例继承上一条的配额（登录 5 次/分钟这类上限尤其明显）
      await runResetTasks(ctx)

      // 4. 重建资源基线（如权限角色目录）；与装配期同一条 `setupResources` 路径
      await setupResources(ctx, resourceUnits)

      // 5. 重放启动期基线任务（如权限操作目录自注册）：它们写在会被 TRUNCATE 的表里，
      //    不重放就等于复位后所有操作都没注册（一律 Deny）。与装配期同一条路径。
      await runReadyTasks(ctx)

      // 6. 重放 testdata/：实例不变，脚本写的就是被测服务读的那份连接
      await loadTestData({ ctx: testDataCtx, units: testData, service: ctx.service })

      // 7. 配置从数据派生：数据复位后必须刷新，否则下一条用例读到旧配置
      await refreshConfig(ctx.app)
    },
    reprovision: async () => {
      // 1. 闸门先于一切：非可清理环境下连 `clean()` 都不该跑
      assertCleanableEnvironment(env.ENV)

      // 2. 清数据**必须在 `close()` 之前**：连接一断就清不了了。顺序由 boot 层编排
      //    （资源在前、服务在后），本入口只说「给我一份干净基线」。失败冒泡——
      //    没清干净就重装，后面全是伪绿。
      await cleanServerUnits({ service: ctx.service, log: ctx.log, resources: resourceUnits, services: services as Record<string, unknown> })

      // 3. 关掉旧实例：八步关闭自带逐单元 `dispose()`（缓冲落盘的归属就是它），
      //    失败只 `log.error`、不阻断——旧实例释放不完美不该拦住下一条用例。
      await ctx.app.close()

      // 4. 用同一份 `env` 快照重新装配（内部照常 `loadTestData`）
      return assemble(server, env)
    },
    [Symbol.asyncDispose]: async () => {
      await ctx.app.close()
    },
  }
}
