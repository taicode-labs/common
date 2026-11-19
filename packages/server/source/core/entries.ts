import { createDocumentFastify, createFastify, registerCore, registerDocumentCore } from './assemble.js'
import { getConfigRefresh } from './boot/context.js'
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
} from './boot/modules.js'
import { attachSignalHandlers } from './boot/signal.js'
import { registerSystemRoutes } from './modules/system-routes/index.js'
import { CLEANABLE_ENVS, loadEnvironment, resolveConfigEnv } from './env.js'
import { discoverTestDataModules, loadTestData } from './test-support/testdata.js'

import type { RouteInfo, UnitRegistry } from './boot/modules.js'
import type { ClientUnit, ConfigUnit, ServiceUnit, StoreUnit } from './units.js'
import type { ConfigEnv } from './env.js'
import type { AppEnv, AppInstance, OpenApiDocument } from './types.js'
import type { Server } from './server.js'
import type { TestDataContext } from './test-support/testdata.js'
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

/**
 * `startServer()`——真正跑起来：构造单元、装 core / 内置中间件 / 插件 / 路由、`listen`、装信号。
 *
 * 步序**就写在本函数里**（设计 §7.1），`createTestServer` 逐行复用其中的每一步，只去掉
 * `listen` 与信号处理器：
 * ```
 * env → stores(create+init) → core → configs(首份 + 60s 重跑) → clients → services
 *     → systemRoutes → 内置中间件 → plugins → routes → onClose → ready → readyTasks
 *     → testdata（仅 development / test）→ listen(+ signal)
 * ```
 *
 * 返回**原生 `FastifyInstance`**：不包 `fastify-plugin`、不返回包装对象。
 * 失败时已构造的单元按关闭序释放，不会漏掉连接池；错误原样抛给调用方。
 */
export async function startServer<Env, Stores extends readonly StoreUnit[], Configs extends readonly ConfigUnit[], Clients extends readonly ClientUnit[], Services extends readonly ServiceUnit[]>(
  server: Server<Env, Stores, Configs, Clients, Services>,
): Promise<AppInstance> {
  const env = resolveAppEnv<Env>(loadEnvironment())
  const app = createFastify(env)
  const registry = createUnitRegistry(server, env, app.log)
  attachRegistry(app, registry)

  try {
    await buildStores(registry)
    await registerCore(app, {
      identity: server.definition.app,
      permissions: { roles: server.definition.roles ?? [] },
      env,
      classifyResourceError: registry.classifyError,
      readConfig: (key: string) => readConfigKey(registry.configAccess.view, key),
    })
    await buildConfigs(registry)
    await buildClients(registry)
    await buildServices(registry)

    registerSystemRoutesOn(app, registry)
    await registerBuiltinMiddlewares(app, registry)
    await registerSurfacesOn(app, server.surfaces, registry)
    registerRoutersOn(app, server.surfaces.routes, registry)
  } catch (error) {
    // 装配中途失败：还没挂 `onClose`，手动释放已经构造出来的单元
    await registry.close()
    await app.close()
    throw error
  }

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

  await app.ready()
  await runReadyTasks(registry)

  // 装配 → 基线任务 → 数据 → listen：端口一旦对外，第一条请求就必须看到完整数据
  if (CLEANABLE_ENVS.includes(env.ENV)) {
    await loadTestDataFor(registry)
  }

  try {
    await app.listen({ port: resolvePort(env), host: DEFAULT_HOST })
  } catch (error) {
    await app.close()
    throw error
  }

  detachSignalHandlers = attachSignalHandlers(app, app.log)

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
 * **文档只由「路由声明 + zod → JSON Schema 变换」决定**：最小 Fastify（无 logger / 无 requestId）
 * → schema 契约 + swagger → 系统路由 → 业务路由 → `ready()` → `swagger()` → `close()`。
 *
 * **不构造任何单元**（stores / configs / clients / services 一个都不跑），因此构建期不需要
 * 数据库、Redis、任何 env。这也意味着一条契约：路由的 `handler` 不得在**注册期**读取
 * `ctx`——它只会在请求期被调用，而这条路径一条请求都不会发。
 */
export async function generateOpenApi<Env, Stores extends readonly StoreUnit[], Configs extends readonly ConfigUnit[], Clients extends readonly ClientUnit[], Services extends readonly ServiceUnit[]>(
  server: Server<Env, Stores, Configs, Clients, Services>,
): Promise<OpenApiDocument> {
  // 不加载 .env 文件、不读配置；`resolveConfigEnv()` 只给 Fastify 一个可用的环境形状
  const env = resolveConfigEnv() as AppEnv<Env>
  void env

  const app = createDocumentFastify()

  try {
    await registerDocumentCore(app, {
      identity: server.definition.app,
      permissions: { roles: server.definition.roles ?? [] },
    })

    registerSystemRoutes(app, {
      identity: server.definition.app,
      services: {},
      readConfig: () => undefined,
    })

    registerRoutersOn(app, server.surfaces.routes, {
      configs: {},
      clients: {},
      services: {},
      routes: [] as RouteInfo[],
    })

    await app.ready()

    const swagger = (app as FastifyInstance & { swagger?: () => OpenApiDocument }).swagger
    if (typeof swagger !== 'function') {
      throw new Error('[generateOpenApi] @fastify/swagger is not registered')
    }

    return swagger.call(app) as unknown as OpenApiDocument
  } finally {
    await app.close()
  }
}

/** `readConfig('server')` 的取值口径：配置单元的 `name` 就是键 */
function readConfigKey(view: Record<string, unknown>, key: string): unknown {
  return view[key]
}

/** 装配完成后装载 `testdata/`（`startServer` 专用；测试入口在每次装配/重放时各自调用） */
export async function loadTestDataFor(registry: UnitRegistry): Promise<void> {
  const units = await discoverTestDataModules()
  if (units.length === 0) {
    return
  }

  const context: TestDataContext = {
    env: registry.env,
    stores: registry.stores,
    configs: registry.configs,
    clients: registry.clients,
    services: registry.services,
    log: registry.log,
  }
  await loadTestData({ ctx: context, units, service: registry.service })
}
