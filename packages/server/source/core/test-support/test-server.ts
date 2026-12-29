import { createFastify, registerCore } from '../design/server/assemble.js'
import {
  attachRegistry,
  buildClients,
  buildConfigs,
  buildServices,
  buildStores,
  cleanStores,
  createUnitRegistry,
  describeCapabilities,
  registerRoutersOn,
  registerSurfacesOn,
  resolveAppEnv,
  runReadyTasks,
  runSetupLifecycles,
} from '../design/server/boot/modules.js'
import { cleanSeeds, runSeeds } from '../design/server/boot/seeds.js'
import { runBootStage } from '../builtin/logging/stage.js'
import { assertCleanableEnvironment, loadEnvironment } from '../design/env/index.js'
import { registerSystemRoutes } from '../builtin/system-routes/index.js'

import type { RouteInfo } from '../design/server/boot/modules.js'
import type { Server } from '../design/server/define.js'
import type { AppEnv, AppInstance, LoggerLike } from '../design/unit/types.js'
import type { ClientUnit, ConfigUnit, ServiceUnit, StoreUnit, ViewOf } from '../design/unit/define.js'

/**
 * `createTestServer()` ——**测试对象的唯一构造方式**（设计 §8.1）。
 *
 * ## 唯一的一个，不是「又一个」入口
 *
 * 测试必须跑在生产的**同一套装配**上：请求链、响应信封、错误码映射、关闭序，只要测试里
 * 另有一套实现，它就会在生产之外漂移，而漂移只在线暴露。所以这里与 `startServer` 逐行共用
 * `boot/modules` 的每一步，差别只有两处：
 *
 * 1. 装配前强制结算测试环境（env 分层 / 环境闸门 / schema 闸门都内置在
 *    `loadEnvironment({ mode: 'test' })` 里）；
 * 2. 不 `listen`、不装信号处理器（用 `app.inject()`）。
 *
 * ## 没有覆盖参数
 *
 * 需要替换某个叶子时，**组合定义**，而不是覆盖槽位：
 *
 * ```ts
 * const stubNotice = defineService({ name: 'notice', create: () => createNoticeService({ … }) })
 * const serverWithStub = defineServer({
 *   config: baseServer.config,
 *   layers: {
 *     ...baseServer.layers,
 *     services: [accountService, billingService, stubNotice],
 *   },
 * })
 * await createTestServer(serverWithStub)
 * ```
 *
 * 覆盖参数一开，测试就能绕开生产接线，这个入口随即失去全部证明力——那还不如直接写个假 app。
 *
 * ## 返回值
 *
 * `app` 就是原生 `FastifyInstance`（关闭就是 `await app.close()`，走同一套四阶段释放）；
 * `stores` / `configs` / `clients` / `services` 是**装配期已构造完成**的视图——测试断言的就是
 * 生产里跑的那份实例，不是重新跑一遍工厂的结果。
 *
 * `configs` 是**稳定 Proxy 活视图**：框架按固定节拍自动重跑 config 单元，读到的总是当前那份。
 * 要**立刻**重跑一次，那是生产入口的事：`await refreshConfig(testServer.app)`。
 */
export interface TestServer<Env, Stores extends readonly StoreUnit[], Configs extends readonly ConfigUnit[], Clients extends readonly ClientUnit[], Services extends readonly ServiceUnit[]> {
  /** 原生 Fastify 实例（已 `ready()`，用 `inject` 发请求；关闭用 `app.close()`） */
  readonly app: AppInstance
  /** 本次装配的 env 快照（框架固定约定 + 应用扩展字段）；测试断言「连的是哪个库」就看这里 */
  readonly env: AppEnv<Env>
  readonly stores: ViewOf<Stores, 'store'>
  readonly configs: ViewOf<Configs, 'config'>
  readonly clients: ViewOf<Clients, 'client'>
  readonly services: ViewOf<Services, 'service'>
  /** 日志器（与 `app.log` 同一个；关闭阶段仍可用） */
  readonly log: LoggerLike
  /** 已注册的业务路由（`method` / `path` / `operationId` / `access`） */
  readonly routes: readonly RouteInfo[]
  /**
   * **回到装配后的基线**：数据归零、实例不变、连接不断。
   *
   * ```
   * 闸门 → cleanStores()（store 声明序，清空声明了 clean 的 store）
   *   → cleanSeeds()（跳过已被清空的 store 的 seed，其余按标记精确回滚）
   *   → 重放 store seeds → 重放 onReady 基线任务 → 重跑 configs（一次）
   * ```
   *
   * 它没有选项：**唯一职责是「回到装配后的基线」**，回到的是基线（含 store 预置数据），
   * 不是空服务。清理依据按 store 能力自动分层，调用方不需要、也不应该选：
   *
   * | store 是否声明 `clean` | 怎么清 |
   * | --- | --- |
   * | 声明了 | 整体清空它拥有的全部数据（表 / key 前缀 / 内存），该 store 下的 seed `clean` 跳过 |
   * | 没声明 | 只能靠各 seed 的 `clean` 按标记精确回滚（没写 `clean` 的 seed 会残留） |
   *
   * 因此运行期与手工写入的数据，在声明了 `clean` 的 store 里**会被清掉**；没声明 `clean`
   * 的 store 拨不回原样——那是该 store 自己缺 `clean`，不是 `reset()` 的问题。
   *
   * **同库多文件必须串行**（`vitest.config.ts` 的 `fileParallelism: false`）：整体清空会删掉
   * 别的文件正在用的数据。复位期间也不应有在途请求。
   *
   * ```ts
   * // ✓ 每个文件装配一次，需要基线时显式复位
   * beforeAll(async () => { testApp = await createTestApp() })
   * beforeEach(async () => { await testApp.reset() })
   * ```
   *
   * **它不是 `beforeEach` 里白拿的**：每一步都是真实 IO（清库、重放 seed、重跑 config），
   * 开销由各单元的实现决定。推荐**每个文件装配一次**（`beforeAll`），用例靠唯一数据隔离；
   * 只有断言基线 / 全局数据的用例才显式调用 `reset()`。
   *
   * 不重跑 `init()`：限流桶、进程内缓存这类**内存态**拨不回去，要清它们请用 `reprovision()`
   * ——重新装配一次，`init()` 重跑，内存态天然是初始值。`reprovision()` 会重建连接与实例，
   * 更不适合逐用例调用。
   */
  reset(): Promise<void>
  /**
   * **重新装配一个新实例**（换一份干净的内存态）：复位 → 关旧实例 → 按同一份 env 快照重跑装配。
   *
   * 与 `reset()` 的区别只在最后一步：这里会 `close()` 旧实例并重新 `create` / `init`，
   * 所以限流桶、进程内缓存、客户端连接这类内存态也回到初始值；数据口径与并行安全约束
   * 与 `reset()` 完全一致。
   *
   * 返回的是**新对象**；旧对象上的 `app` / `stores` / `services` 已失效。
   *
   * 会重建连接与实例，成本远高于 `reset()`：**只用于确实需要重置内存态的用例**，
   * 不要放进文件级的 `beforeEach`，更不要与同库并行测试文件同时使用。
   */
  reprovision(): Promise<TestServer<Env, Stores, Configs, Clients, Services>>
}

export async function createTestServer<Env, Stores extends readonly StoreUnit[], Configs extends readonly ConfigUnit[], Clients extends readonly ClientUnit[], Services extends readonly ServiceUnit[]>(
  server: Server<Env, Stores, Configs, Clients, Services>,
): Promise<TestServer<Env, Stores, Configs, Clients, Services>> {
  // 闸门 + 结算测试连接串全在框架内部：测试目标只注入本次装配的 env 快照，不改写全局 process.env
  const envStartedAt = performance.now()
  const env = resolveAppEnv<Env>(loadEnvironment({ mode: 'test' }))
  const envElapsedMs = Math.round(performance.now() - envStartedAt)

  return assemble(server, env, envElapsedMs)
}

/** 一次完整装配（`createTestServer` 与 `reprovision()` 共用**同一条**路径） */
async function assemble<Env, Stores extends readonly StoreUnit[], Configs extends readonly ConfigUnit[], Clients extends readonly ClientUnit[], Services extends readonly ServiceUnit[]>(server: Server<Env, Stores, Configs, Clients, Services>, env: AppEnv<Env>, envElapsedMs = 0): Promise<TestServer<Env, Stores, Configs, Clients, Services>> {
  const app = createFastify(env, server.definition.config.app.service)
  const log = app.log as unknown as LoggerLike

  // 与 `startServer` 同一套结构行 / 过程行：测试看到的结构必须与生产同源
  log.info({ stage: 'env', apiPort: Number(env.API_PORT), elapsedMs: envElapsedMs }, '[boot] env')

  const registry = createUnitRegistry(server, env, log)
  attachRegistry(app, registry)

  app.addHook('onClose', async () => {
    await registry.close()
  })

  try {
    await runBootStage(log, 'stores', () => buildStores(registry), () => ({ units: registry.layers.store.length }))
    await runBootStage(log, 'core', () =>
      registerCore(app, {
        identity: server.definition.config.app,
        roles: server.definition.config.roles,
        routes: server.definition.layers.routes,
        env,
        readConfig: (key: string) => (registry.configAccess.view as Record<string, unknown>)[key],
      }),
    )
    await runBootStage(log, 'configs', () => buildConfigs(registry), () => ({ units: registry.layers.config.length }))
    await runBootStage(log, 'clients', () => buildClients(registry), () => ({ units: registry.layers.client.length }))
    await runBootStage(log, 'services', () => buildServices(registry), () => ({ units: registry.layers.service.length }))
    await runBootStage(log, 'plugins', () => registerSurfacesOn(app, registry), () => ({ plugins: registry.plugins.length, ...describeCapabilities(registry) }))
    await runBootStage(
      log,
      'routes',
      async () => {
        registerSystemRoutes(app as unknown as AppInstance, {
          identity: server.definition.config.app,
          services: registry.services,
          readConfig: (key: string) => (registry.configAccess.view as Record<string, unknown>)[key],
        })
        registerRoutersOn(app, server.definition.layers.routes, registry)
      },
      () => ({ routes: registry.routes.length }),
    )

    await runBootStage(log, 'ready', () => app.ready())

    // 测试环境只执行声明了 test 的 seed；生产 / 开发模块不会被测试入口误装
    const seeds = await runBootStage(log, 'seeds', () => runSeeds(registry), (count) => ({ seeds: count }))
    if (seeds > 0) {
      // seed 可能写配置源：同一次装配内读到的必须已经是新值
      await registry.configRefresh.refresh()
    }

    // onReady 依赖 seed 写入的基础数据，必须放在 seeds 之后
    await runBootStage(log, 'tasks', () => runReadyTasks(registry), () => ({ tasks: registry.readyTasks.length }))

    // 与生产同一条路径：业务阶段在 seed / onReady 之后、监听之前
    await runBootStage(log, 'lifecycle', () => runSetupLifecycles(registry), () => ({ phases: registry.lifecycles.filter((phase) => phase.direction === 'setup').length }))
  } catch (error) {
    // `[boot] failed` 已由 `runBootStage` 打过一次：这里只负责释放已构造的单元并原样抛出
    await registry.close()
    await app.close()
    throw error
  }

  // 不打印连接串（哪怕脱敏）：日志会被原样贴进 issue / CI 输出
  log.info('[test-server] ready（测试实例不会监听端口）')

  return {
    app: app as unknown as AppInstance,
    env,
    stores: registry.stores as unknown as ViewOf<Stores, 'store'>,
    configs: registry.configs as unknown as ViewOf<Configs, 'config'>,
    clients: registry.clients as unknown as ViewOf<Clients, 'client'>,
    services: registry.services as unknown as ViewOf<Services, 'service'>,
    log,
    routes: registry.routes,
    async reset(): Promise<void> {
      // 闸门先于一切：非可清理环境下连 store / seed 的 clean 都不该跑
      assertCleanableEnvironment(env.ENV)
      // 先整体清空能清空的 store，再让清不了的靠自己的 seed.clean 回滚
      const wiped = await cleanStores(registry)
      await cleanSeeds(registry, { skipStores: wiped })
      // seeds 是基线的一部分（刚才已被清理）；`reprovision()` 经重新装配自然重放
      await runSeeds(registry)
      // 基线任务依赖 seed 写入的数据，执行顺序与装配期一致；重放必须幂等
      await runReadyTasks(registry)
      // 无论有没有 seed，reset 后都要按当前数据重跑一次 configs；整条路径只在这里刷新一次
      await registry.configRefresh.refresh()
    },
    async reprovision(): Promise<TestServer<Env, Stores, Configs, Clients, Services>> {
      assertCleanableEnvironment(env.ENV)
      // 清数据必须在 close() 之前：连接一断就清不了了
      const wiped = await cleanStores(registry)
      await cleanSeeds(registry, { skipStores: wiped })
      await app.close()
      return assemble(server, env)
    },
  }
}
