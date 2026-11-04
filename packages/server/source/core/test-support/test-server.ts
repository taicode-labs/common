import { disposeServices, initServiceUnits, resetServiceUnits } from '../boot/lifecycle.js'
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
  setupResources,
} from '../boot/steps.js'
import { maskDatabaseUrl } from './database.js'
import { prepareTestDatabase } from './environment.js'
import { discoverTestDataModules, loadTestData, resetTestData } from './testdata.js'

import type { AppEnv, ClientsView, LoggerLike, ResourcesView, Server } from '../types.js'
import type { TestDataContext, TestDataUnit } from './testdata.js'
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
 * **唯一的例外是 `resetTestData()`**：它不是现有接口的同义名，生产入口没有对应物。测试数据的
 * 装载 / 清理只能在测试里被驱动，而只有测试入口知道「什么时候要一份干净基线」。所以这里提供
 * 一个方法把 `testdata/` 下那批脚本串起来——调用方仍然不需要知道有哪些脚本、怎么清。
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
  /** `config` 槽位产物（`Awaited<>` 归一） */
  readonly config: Awaited<Config>
  /** `clients` 槽位产物 */
  readonly clients: ClientsView<Clients>
  /** `services` 槽位产物（已 `init()` 过；测试直接拿它调方法，不 mock） */
  readonly services: Awaited<Services>
  /** 日志器（与 `app.log` 同一个；关闭阶段仍可用） */
  readonly log: LoggerLike
  /**
   * `testdata/` 目录下已装载的脚本（**执行序**：`dependsOn` 拓扑序，同层按文件名升序；
   * 目录不存在则为空数组）。
   *
   * 装配时已经自动 `load()` 过一次。需要单独的细粒度控制时用这里列的脚本自跑
   * `loadTestData({ ctx, units })`（`ctx` 见 `TestDataContext`）；绝大多数用例只需 `resetTestData()`。
   */
  readonly testData: readonly TestDataUnit<Resources, Env, Config, Clients, Services>[]
  /**
   * 把服务缓冲里的写入**刷干净**（逐单元逆序 `dispose()`），但**不关闭**任何资源。
   *
   * ## 为什么这是框架的事，而不是每个测试自己写一遍
   *
   * 有些服务不是「写一次就落库」：它们把写入堆在内存缓冲里批量刷（`permissionService`
   * 的验证历史就是这样）。这种缓冲对 `resetTestData()` 是**隐形污染**：`cleanup` 只按脚本
   * 删数据，删不掉内存里那一批；轮到下一次落库时，那批记录撞上空掉的用户表 → `P2003`
   * 外键约束失败 —— 错误信息指向外键，真因是「没 flush」。
   *
   * 而修复手段（把每个 service 的 `dispose()` 挨个调一遍）是纯机械动作、与被测业务无关，
   * 正是应该由装配层提供的测试便利性：**同一个接口打开的东西，由同一个接口收尾**。
   * 各仓各写一份的后果是「漏写 → 只在偶发时序下失败」，本仓曾有 5 份手写副本。
   *
   * ## `resetTestData()` 已经自带这一步
   *
   * 绝大多数用例不需要单独调它：`resetTestData()` 会先 `flushServices()` 再走
   * `cleanup` + `load`。只有在「不重置数据、只想把缓冲落盘」时才单独调用。
   *
   * ## 与 `app.close()` 的关系
   *
   * 它**不替代** `app.close()`：只跑 services 阶段的逐单元 `dispose()`，不碰
   * `routers` / `middlewares` / `clients` / `resources`。要关掉整个实例用
   * `await app.close()`（那里是完整的八步关闭）。
   *
   * 可重复调用：`dispose()` 的语义是「把待写内容落完」，刷过一次之后再刷是空操作。
   *
   * ## ⚠️ 隐含契约：`services.*.dispose()` 必须幂等且可在中途执行
   *
   * 本方法就是「逐单元 `dispose()`」，而 `resetTestData()`（惯例写在 `beforeEach`）
   * 每次都会先调它 —— 也就是说**每条用例前每个 service 的 `dispose()` 都会被执行一次**。
   * 因此任何 service 的 `dispose()` 都不得「标记实例死亡」，只应落盘 / 清理缓冲。
   * 这条约束目前靠各仓自觉遵守（account 的 `rateLimitStore.dispose()` 注释里写明了）。
   *
   * 已知不足：`disposeServices()` 会 `try/catch` 掉单元级失败（只 `log.error`），所以
   * 落盘失败**不会**让 `resetTestData()` 失败——那正是 `P2003` 类偶发红最难查的形态。
   * 后续应给服务单元拆出独立的 `flush?()` 相位（落盘失败冒泡），`dispose()` 只留终态语义。
   */
  flushServices(): Promise<void>
  /**
   * 重置测试数据：先 `flushServices()`，再整体 `cleanup`（文件名**逆序**），再整体 `load`
   * （**正序**），最后把 `services` 的 **内存状态**逐单元 `reset()`。
   *
   * 惯例是在 `beforeEach` 调：用例前重置，上一条中途失败也不会污染下一条。
   * 没写 `testdata/` 的服务调它没有任何副作用（空脚本集）。
   *
   * ## 两半：库里的数据，和内存里的状态
   *
   * - **库**：`testdata/` 的 `cleanup` + `load`；
   * - **内存**：单元的 `reset?.()`（限流计数、进程内缓存、写入缓冲区）。
   *
   * 两者缺一不可，而且前者撤不掉后者——删库删不掉限流桶。以前这一步要求每个调用方
   * 自己记得清，于是限流计数成了“每换一条用例就要换一个假 IP”，而缓存的残留则
   * 变成“只在特定顺序下红”的偶发失败。`reset()` 让单元自己声明怎么回到初始态。
   *
   * **顺序**：`reset()` 在 `load` **之后**——基线脚本里可能有加载期就发请求的
   * 动作，那会写计数；放在最后才能保证“用例开始那一刻”是干净的。
   *
   * **开头必须先 `flushServices()`**：缓冲里的记录属于**上一条用例**，必须在 `cleanup`
   * 删表**之前**落库；否则它们会在 `cleanup` 之后才落，撞上空表。详见 `flushServices()`。
   *
   * **环境闸门**：本实例装配时的 `ENV` 必须 ∈ `CLEANABLE_ENVS`（`development` / `test`），
   * 否则**直接抛错**、一个脚本都不跑（不是静默跳过）。判据是装配快照，事后改
   * `process.env.ENV` 不会改变结论——闸门守的是「这个实例实际是在什么环境里装起来的」。
   *
   * 失败会**直接抛出**（数据没清干净时静默继续只会制造伪绿）。
   */
  resetTestData(): Promise<void>
}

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
    config: ctx.configAccess.read(),
    clients,
    services,
    log: ctx.log,
  }
  const testData = await discoverTestDataModules<Resources, Env, Config, Clients, Services>()
  await loadTestData({ ctx: testDataCtx, units: testData, service: ctx.service })

  const app = ctx.app

  const flushServices = () =>
    disposeServices({
      service: ctx.service,
      log: ctx.log,
      services: services as Record<string, unknown>,
    })

  return {
    app,
    env,
    resources,
    config: ctx.configAccess.read(),
    clients,
    services,
    log: ctx.log,
    testData,
    flushServices,
    resetTestData: async () => {
      // 顺序不能反：缓冲里那批属于上一条用例，必须在 cleanup 删表之前落库（否则
      // 它们会在 cleanup 之后才落，撞上空表 → `P2003`，而错误指向外键、真因是没 flush）
      await flushServices()
      await resetTestData({ ctx: testDataCtx, units: testData, service: ctx.service })
      // 库基线之后再复位内存：基线脚本可能发出过请求（写了限流计数），必须在最后清。
      await resetServiceUnits({
        services: services as Record<string, unknown>,
        service: ctx.service,
        log: ctx.log,
      })
    },
  }
}
