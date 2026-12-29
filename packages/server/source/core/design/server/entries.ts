import { createFastify, registerCore } from './assemble.js'
import { getConfigRefresh, readConfigKey } from '../config/index.js'
import {
  attachRegistry,
  buildClients,
  buildConfigs,
  buildServices,
  buildStores,
  createUnitRegistry,
  describeCapabilities,
  registerRoutersOn,
  registerSurfacesOn,
  resolveAppEnv,
  runReadyTasks,
  runSetupLifecycles,
} from './boot/modules.js'
import { runSeeds } from './boot/seeds.js'
import { attachSignalHandlers } from './boot/signal.js'
import { runBootStage } from '../../builtin/logging/stage.js'
import { loadEnvironment } from '../env/index.js'
import { buildOpenApi } from '../../builtin/openapi/index.js'
import { registerSystemRoutes } from '../../builtin/system-routes/index.js'

import type { ClientUnit, ConfigUnit, ServiceUnit, StoreUnit } from '../unit/define.js'
import type { ConfigEnv } from '../env/index.js'
import type { AppInstance, LoggerLike, OpenApiDocument } from '../unit/types.js'
import type { Server } from './define.js'
import type { FastifyInstance } from 'fastify'

/** 默认监听地址 */
const DEFAULT_HOST = '0.0.0.0'

function resolvePort(env: ConfigEnv): number {
  const parsed = Number(env.API_PORT)
  // `0` 是合法值：交给内核分配空闲端口（测试与多实例本地调试都靠它，而不是靠「不监听」开关）
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`[server] API_PORT is required to listen (got "${env.API_PORT}")`)
  }
  return parsed
}

/** `[boot] listen` 行里的实际地址（`API_PORT=0` 时是内核分配的端口） */
function formatAddress(app: FastifyInstance): string {
  const address = app.server.address()
  return typeof address === 'object' && address !== null ? `${address.address}:${address.port}` : String(address)
}


/**
 * `startServer()`——真正跑起来：构造单元、装 core / 内置中间件 / 插件 / 路由、`listen`、装信号。
 *
 * 步序**就写在本函数里**（设计 §7.1），`createTestServer` 逐行复用其中的每一步，只去掉
 * `listen` 与信号处理器：
 * ```
 * env → stores(create+init) → core → configs(首份 + 60s 重跑) → clients → services
 *     → plugins → routes(系统路由 + 业务路由) → app.ready()
 *     → seeds(当前环境适用的基础数据) → config refresh → readyTasks → listen(+ signal)
 * ```
 *
 * 每一步都经 `runBootStage` 打一条 `[boot] <stage>`（`info`，带 `elapsedMs` 与计数）；失败时
 * 只打**一条** `[boot] failed`（`stage` + 出错 `unit`），随后回滚并原样抛出（设计 §7.5）。
 *
 * 返回**原生 `FastifyInstance`**：不包 `fastify-plugin`、不返回包装对象。
 * 失败时已构造的单元按关闭序释放，不会漏掉连接池；错误原样抛给调用方。
 */
export async function startServer<Env, Stores extends readonly StoreUnit[], Configs extends readonly ConfigUnit[], Clients extends readonly ClientUnit[], Services extends readonly ServiceUnit[]>(
  server: Server<Env, Stores, Configs, Clients, Services>,
): Promise<AppInstance> {
  const envStartedAt = performance.now()
  const env = resolveAppEnv<Env>(loadEnvironment())
  const envElapsedMs = Math.round(performance.now() - envStartedAt)

  const app = createFastify(env, server.definition.config.app.service)
  const log = app.log as unknown as LoggerLike

  // env 阶段还没有 logger：这一行在实例建成之后补报；加载失败只能直接抛给调用方
  log.info({ stage: 'env', apiPort: Number(env.API_PORT), elapsedMs: envElapsedMs }, '[boot] env')

  const registry = createUnitRegistry(server, env, log)
  attachRegistry(app, registry)

  // 关闭序挂在 `onClose` 上：`app.close()` 与信号处理器走的都是这一条
  app.addHook('onClose', async () => {
    await registry.close()
  })

  // 信号处理器「随 listen 装、随 close 卸」；Fastify 一旦 listening 就拒绝 `addHook`，
  // 所以 detach 必须先在 onClose 里挂上，处理器本身等 listen 成功后再装
  let detachSignalHandlers = (): void => {}
  app.addHook('onClose', () => {
    detachSignalHandlers()
  })

  try {
    await runBootStage(log, 'stores', () => buildStores(registry), () => ({ units: registry.layers.store.length }))
    await runBootStage(log, 'core', () =>
      registerCore(app, {
        identity: server.definition.config.app,
        roles: server.definition.config.roles,
        routes: server.definition.layers.routes,
        env,
        readConfig: (key: string) => readConfigKey(registry.configAccess.view, key),
      }),
    )
    await runBootStage(log, 'configs', () => buildConfigs(registry), () => ({ units: registry.layers.config.length }))
    await runBootStage(log, 'clients', () => buildClients(registry), () => ({ units: registry.layers.client.length }))
    await runBootStage(log, 'services', () => buildServices(registry), () => ({ units: registry.layers.service.length }))

    // 内置能力插件（auth → rateLimit）由 `registerSurfacesOn` 前置，业务插件按声明序执行
    await runBootStage(log, 'plugins', () => registerSurfacesOn(app, registry), () => ({
      plugins: registry.plugins.length,
      ...describeCapabilities(registry),
    }))

    // 系统路由先于业务路由（设计 §8）：两者都不进 `TestServer.routes` 之外的注册表
    await runBootStage(
      log,
      'routes',
      async () => {
        registerSystemRoutes(app as unknown as AppInstance, {
          identity: server.definition.config.app,
          services: registry.services,
          readConfig: (key: string) => readConfigKey(registry.configAccess.view, key),
        })
        registerRoutersOn(app, server.definition.layers.routes, registry)
      },
      () => ({ routes: registry.routes.length }),
    )

    await runBootStage(log, 'ready', () => app.ready())

    // 生产、开发、测试都只执行声明了当前环境的 seed；清理闸门只约束 reset，不约束初始化
    const seeds = await runBootStage(log, 'seeds', () => runSeeds(registry), (count) => ({ seeds: count }))
    if (seeds > 0) {
      // seed 可能写配置源（如 SystemConfig 表）：同一次装配内读到的必须已经是新值
      await registry.configRefresh.refresh()
    }

    // onReady 依赖 seed 写入的基础数据，必须放在 seeds 之后
    await runBootStage(log, 'tasks', () => runReadyTasks(registry), () => ({ tasks: registry.readyTasks.length }))

    // 业务阶段放在最后：单元、路由、seed 与 onReady 任务都已就绪
    await runBootStage(log, 'lifecycle', () => runSetupLifecycles(registry), () => ({ phases: registry.lifecycles.filter((phase) => phase.direction === 'setup').length }))

    await runBootStage(log, 'listen', () => app.listen({ port: resolvePort(env), host: DEFAULT_HOST }), () => ({ address: formatAddress(app) }))
  } catch (error) {
    // `[boot] failed` 已由 `runBootStage` 打过一次：这里只负责释放已构造的单元并原样抛出
    await registry.close()
    await app.close()
    throw error
  }

  detachSignalHandlers = attachSignalHandlers(app, log)

  return app as unknown as AppInstance
}

/**
 * `refreshConfig()`——**立即**重跑 config 单元并原子替换（自动更新之外的显式入口）。
 *
 * - **成功**：返回后 `ctx.configs` 已经是新值；
 * - **失败**：错误原样抛给调用方（不像自动节拍那样只 `log.error`）；
 * - 与自动节拍**共享单飞**：撞上正在跑的一次重跑时复用同一次结果。
 *
 * 传没有装配过 config 的实例时抛 `SystemError('CONFIG_UNAVAILABLE')`。
 */
export async function refreshConfig(app: FastifyInstance): Promise<void> {
  await getConfigRefresh(app).refresh()
}

/**
 * `generateOpenApi()`——只出 spec。
 *
 * 文档 = **身份块 + 路由声明**的纯投影（`buildOpenApi`）：不建 Fastify、不读 env / config、
 * 不构造任何单元，因此构建期不需要数据库、Redis 或任何运行期配置。
 * 路由的 `handler` 完全不会被执行；这里也不打任何 `[boot]` 行。
 */
export async function generateOpenApi<Env, Stores extends readonly StoreUnit[], Configs extends readonly ConfigUnit[], Clients extends readonly ClientUnit[], Services extends readonly ServiceUnit[]>(
  server: Server<Env, Stores, Configs, Clients, Services>,
): Promise<OpenApiDocument> {
  return buildOpenApi({
    app: server.definition.config.app,
    routes: server.definition.layers.routes,
  })
}
