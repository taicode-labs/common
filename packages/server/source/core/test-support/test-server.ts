import { createFastify, registerCore } from '../assemble.js'
import {
  attachRegistry,
  buildClients,
  buildConfigs,
  buildServices,
  buildStores,
  createUnitRegistry,
  registerBuiltinMiddlewares,
  registerRoutersOn,
  registerSurfacesOn,
  registerSystemRoutesOn,
  resolveAppEnv,
  runReadyTasks,
} from '../boot/modules.js'
import { assertCleanableEnvironment } from '../env.js'
import { maskDatabaseUrl } from './database.js'
import { prepareTestDatabase } from './environment.js'
import { discoverTestDataModules, loadTestData } from './testdata.js'

import type { RouteInfo } from '../boot/modules.js'
import type { Server } from '../server.js'
import type { AppEnv, AppInstance, LoggerLike } from '../types.js'
import type { ClientUnit, ConfigUnit, ServiceUnit, StoreUnit, ViewOf } from '../units.js'
import type { TestDataContext, TestDataUnit } from './testdata.js'

/**
 * `createTestServer()` ——**测试对象的唯一构造方式**（设计 §8.1）。
 *
 * ## 唯一的一个，不是「又一个」入口
 *
 * 测试必须跑在生产的**同一套装配**上：请求链、响应信封、错误码映射、关闭序，只要测试里
 * 另有一套实现，它就会在生产之外漂移，而漂移只在线暴露。所以这里与 `startServer` 逐行共用
 * `boot/modules` 的每一步，差别只有两处：
 *
 * 1. 装配前强制结算测试环境（env 分层 / 环境闸门 / schema 闸门，见 `prepareTestDatabase()`）；
 * 2. 不 `listen`、不装信号处理器（用 `app.inject()`）。
 *
 * ## 没有覆盖参数
 *
 * 需要替换某个叶子时，**组合定义**，而不是覆盖槽位：
 *
 * ```ts
 * const stubNotice = defineService({ name: 'notice', create: () => createNoticeService({ … }) })
 * const serverWithStub = defineServer(
 *   { ...definition, services: [accountService, billingService, stubNotice] },
 *   surfaces,
 * )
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
   * **用例之间的默认复位**：实例不变、连接不断。
   *
   * ```
   * 闸门 → clean()（stores → clients → services，各按声明序）
   *   → 重放 onReady 基线任务 → 重放 testdata/ → 重跑 configs
   * ```
   *
   * 不重跑 `init()`：限流桶、进程内缓存这类**内存态**拨不回去，要清它们请用 `reprovision()`
   * ——重新装配一次，`init()` 重跑，内存态天然是初始值。
   */
  reset(): Promise<void>
  /**
   * **重新装配一个新实例**（换一份干净的内存态）：清数据 → 关旧实例 → 按同一份 env 快照重跑装配。
   *
   * 返回的是**新对象**；旧对象上的 `app` / `stores` / `services` 已失效。
   */
  reprovision(): Promise<TestServer<Env, Stores, Configs, Clients, Services>>
}

export async function createTestServer<Env, Stores extends readonly StoreUnit[], Configs extends readonly ConfigUnit[], Clients extends readonly ClientUnit[], Services extends readonly ServiceUnit[]>(
  server: Server<Env, Stores, Configs, Clients, Services>,
): Promise<TestServer<Env, Stores, Configs, Clients, Services>> {
  // 闸门 + 结算测试连接串全在框架内部：测试目标只注入本次装配的 env 快照，不改写全局 process.env
  const env = resolveAppEnv<Env>(prepareTestDatabase())

  return assemble(server, env)
}

/** 一次完整装配（`createTestServer` 与 `reprovision()` 共用**同一条**路径） */
async function assemble<Env, Stores extends readonly StoreUnit[], Configs extends readonly ConfigUnit[], Clients extends readonly ClientUnit[], Services extends readonly ServiceUnit[]>(server: Server<Env, Stores, Configs, Clients, Services>, env: AppEnv<Env>): Promise<TestServer<Env, Stores, Configs, Clients, Services>> {
  const app = createFastify(env)
  const log = app.log as unknown as LoggerLike
  const registry = createUnitRegistry(server, env, log)
  attachRegistry(app, registry)

  await buildStores(registry)
  await registerCore(app, {
    identity: server.definition.app,
    permissions: { roles: server.definition.roles ?? [] },
    env,
    classifyResourceError: registry.classifyError,
    readConfig: (key: string) => (registry.configAccess.view as Record<string, unknown>)[key],
  })
  await buildConfigs(registry)
  await buildClients(registry)
  await buildServices(registry)

  registerSystemRoutesOn(app, registry)
  await registerBuiltinMiddlewares(app, registry)
  await registerSurfacesOn(app, server.surfaces, registry)
  registerRoutersOn(app, server.surfaces.routes, registry)

  app.addHook('onClose', async () => {
    await registry.close()
  })

  await app.ready()
  await runReadyTasks(registry)

  log.info({ service: registry.service, database: maskDatabaseUrl(env.DATABASE_URL), env: env.ENV }, '[test-server] ready（测试实例不会监听端口）')

  const testDataContext: TestDataContext = {
    env,
    stores: registry.stores,
    configs: registry.configs,
    clients: registry.clients,
    services: registry.services,
    log,
  }

  const loadData = async (): Promise<void> => {
    const units: TestDataUnit[] = await discoverTestDataModules()
    if (units.length > 0) {
      await loadTestData({ ctx: testDataContext, units, service: registry.service })
    }
  }

  await loadData()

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
      // 闸门先于一切：非可清理环境下连 clean() 都不该跑
      assertCleanableEnvironment(env.ENV)
      await registry.clean()
      // 基线任务写的是「服务能正常判定的前提」，重放必须幂等
      await runReadyTasks(registry)
      await loadData()
    },
    async reprovision(): Promise<TestServer<Env, Stores, Configs, Clients, Services>> {
      assertCleanableEnvironment(env.ENV)
      // 清数据必须在 close() 之前：连接一断就清不了了
      await registry.clean()
      await app.close()
      return assemble(server, env)
    },
  }
}
