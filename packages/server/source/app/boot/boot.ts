import { Disposer } from '@taicode/common-base'

import {
  createConfigContext,
  createConfigHolder,
  createMiddlewareContext,
  createResourcesContext,
  createRouterContext,
  createServiceContext,
  createShutdownContext,
  liveResources,
  readConfigKey,
  requireConfig,
} from './context.js'
import { createFastify, registerCore } from '../core/index.js'
import { registerSystemRoutes } from '../core/system-routes.js'
import {
  CONFIG_STAGE,
  disposeServices,
  disposeStage,
  initServiceUnits,
  MIDDLEWARES_LOG_STAGE,
  MIDDLEWARES_STAGE,
  middlewareUnitName,
  RESOURCES_STAGE,
  ROUTERS_STAGE,
  SERVICES_STAGE,
} from './lifecycle.js'
import { runShutdown } from './shutdown.js'
import { attachSignalHandlers } from './signal.js'

import type { ConfigEnv } from '../env.js'
import type { AppInstance, ErrorClassifier, ResourcesView, Server, ShutdownContext } from '../types.js'
import type { FastifyInstance } from 'fastify'

/** 内部步序（`prepare` → `compose` → `activate`）：`startServer` / `generateOpenApi` 共用。 */
export const BOOT_PHASE_START = 'start'
export const BOOT_PHASE_OPENAPI = 'openapi'
/** 两个入口的内部步序跳过集 */
export type BootPhase = typeof BOOT_PHASE_START | typeof BOOT_PHASE_OPENAPI
/** 默认监听地址 */
export const DEFAULT_HOST = '0.0.0.0'

export interface BootInput<R, C, S> {
  server: Server<R, C, S>
  env: ConfigEnv
  phase: BootPhase
  listen: boolean
  shutdown?: (ctx: ShutdownContext<R, C, S>) => Promise<void>
}

export interface BootedServer<R, S> {
  app: FastifyInstance
  resources: ResourcesView<R>
  services: Awaited<S>
  dispose: () => Promise<void>
}

function resolvePort(env: ConfigEnv): number {
  const parsed = Number(env.API_PORT)
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`[server] API_PORT is required to listen (got "${env.API_PORT}")`)
  }
  return parsed
}

/**
 * 把各资源通过 `ctx.registerClassifyError` 注册的错误分类器合成单个分类器。
 *
 * 范式：**一个资源一个分类器，各管各的错误域**（认领不了就返回 `null` 交给下一个）。
 *
 * - 零个 → `undefined`（响应层落 `UNKNOWN_ERROR` 兜底）；
 * - 一个 → 原样返回（少一层包装）；
 * - 多个 → 按**注册顺序**串成链，返回第一个非 `null` 的结果（短路）。
 */
function combineClassifiers(classifiers: ErrorClassifier[]): ErrorClassifier | undefined {
  if (classifiers.length === 0) {
    return undefined
  }
  if (classifiers.length === 1) {
    return classifiers[0]
  }
  return (error: unknown) => {
    for (const classifier of classifiers) {
      const result = classifier(error)
      if (result !== null) {
        return result
      }
    }
    return null
  }
}

/**
 * 装配一个服务（`startServer` / `generateOpenApi` 共用）。
 *
 * 步序（N1 §5）：
 * ```
 * 1. 加载 env（框架固定，调用方已做）        → env
 * 2. resources(ctx={env,log,disposer})        → R（只构造，不建连）
 * 3. config(ctx={env,log,disposer,resources}) → C（仅 start 路径；出 spec 路径不跑）
 * 4. services(ctx={log,disposer,resources,config}) → S，随后按声明序 init()（仅 start 路径）
 * 5. middlewares(ctx={app,log,disposer,services,config}) → 按数组序 register(app)
 * 6. 框架内置系统路由（`/` / `/health` / `/system/health` / `/system/info`）先就位
 * 7. routers(ctx={app,log,disposer,services})           → 注册业务路由（槽位可选）
 * 8. ready / listen
 * ```
 *
 * **每个阶段一个独立 `Disposer`**（构造处注册释放）；关闭时按阶段**逆序 flush**
 * `routers → middlewares → services → config → resources`（services 阶段内部先 flush 自己的
 * `disposer`，再逐单元逆序 `dispose`）。资源因此**最后**才断：service 关闭时若还要落库不会
 * 撞死连接。出 spec 路径不关闭，也不执行任何 flush。
 */
export async function bootServer<R, C, S>(input: BootInput<R, C, S>): Promise<BootedServer<R, S>> {
  const { server, env, phase } = input
  const isStart = phase === BOOT_PHASE_START
  const service = server.app.service

  // ── prepare ──────────────────────────────────────────────────────────────
  // ① createFastify（+ 内置 logger / requestId）
  const app = createFastify(env)
  const instance = app as unknown as AppInstance
  const log = app.log
  // 每个阶段一个 Disposer：创建与释放同处一地，关闭时按阶段逆序 flush
  // 失败日志走应用 pino 流（`log`）+ 阶段标签，不再落进 base 全局 logger
  const disposers = {
    resources: new Disposer({ log, label: 'resources' }),
    config: new Disposer({ log, label: 'config' }),
    services: new Disposer({ log, label: 'services' }),
    middlewares: new Disposer({ log, label: 'middlewares' }),
    routers: new Disposer({ log, label: 'routers' }),
  }
  const holder = createConfigHolder<C>()

  // ② resources：只构造，不建连（出 spec 路径同样执行）
  //    资源错误分类器由各资源通过 `ctx.registerClassifyError` 各自注册：在调 `resources(ctx)` 前建局部收集器，
  //    返回后把注册结果按注册顺序合成单个分类器喂给 core。
  const classifiers: ErrorClassifier[] = []
  const resources = (await server.resources(
    createResourcesContext({
      env,
      log,
      disposer: disposers.resources,
      registerClassifyError: (classifier) => {
        classifiers.push(classifier)
      },
    }),
  )) as R
  const resourcesView = liveResources(resources as object) as ResourcesView<R>

  // ③ core 装配（schema → cookie → response → openapi → 路由注册表）
  await registerCore(app, {
    identity: server.app,
    env,
    classifyResourceError: combineClassifiers(classifiers),
    readConfig: (key: string): unknown => readConfigKey(requireConfig(holder), key),
  })

  // ── compose ──────────────────────────────────────────────────────────────
  // ① config（仅 start 路径；出 spec 路径不跑 → `ctx.config` 读到即抛 CONFIG_UNAVAILABLE）
  if (isStart) {
    holder.current = (await server.config(
      createConfigContext({ env, log, disposer: disposers.config, resources: resourcesView }),
    )) as Awaited<C>
  }

  // ② services（两个入口都执行；ctx 无 env、无 services）
  const services = server.services(
    createServiceContext({
      log,
      disposer: disposers.services,
      resources: resourcesView,
      holder,
    }),
  ) as Awaited<S>

  // ③ initLifecycleUnits（仅 start 路径）
  if (isStart) {
    await initServiceUnits({ service, log, services: services as Record<string, unknown> })
  }

  // ④ middlewares（两个入口都执行：出 spec 也照注册，保证 schema 一致）
  const middlewares = server.middlewares(
    createMiddlewareContext({ app: instance, log, disposer: disposers.middlewares, services, holder }),
  )
  for (const [index, unit] of middlewares.entries()) {
    await unit.register(instance)
    log.debug(
      { service, unit: middlewareUnitName(service, unit, index), stage: MIDDLEWARES_LOG_STAGE },
      '[middleware] registered',
    )
  }

  // ⑤ 框架内置系统路由（在业务 routers 之前先就位）：/ /health /system/health /system/info
  registerSystemRoutes(instance, {
    identity: server.app,
    services: services as Record<string, unknown>,
    readConfig: (key: string): unknown => readConfigKey(requireConfig(holder), key),
  })

  // ⑥ routers（两个入口都执行；业务路由槽位**可选**，纯系统路由应用可省略）
  if (typeof server.routers === 'function') {
    await server.routers(createRouterContext({ app: instance, log, disposer: disposers.routers, services }))
  }

  // ── activate ─────────────────────────────────────────────────────────────
  const runShutdownFlow = async (): Promise<void> => {
    if (input.shutdown) {
      // 整体覆盖：自定义 shutdown 自行负责各阶段 flush（框架不再代劳）
      await input.shutdown(
        createShutdownContext({
          app: instance,
          log,
          disposer: disposers.services,
          resources: resourcesView,
          holder,
          services,
        }),
      )
      return
    }

    await runShutdown(
      {
        flushRouters: () => disposeStage({ service, log, stage: ROUTERS_STAGE, disposer: disposers.routers }),
        flushMiddlewares: () =>
          disposeStage({ service, log, stage: MIDDLEWARES_STAGE, disposer: disposers.middlewares }),
        flushServices: () => disposeStage({ service, log, stage: SERVICES_STAGE, disposer: disposers.services }),
        disposeServices: () => disposeServices({ service, log, services: services as Record<string, unknown> }),
        flushConfig: () => disposeStage({ service, log, stage: CONFIG_STAGE, disposer: disposers.config }),
        flushResources: () => disposeStage({ service, log, stage: RESOURCES_STAGE, disposer: disposers.resources }),
      },
      log,
    )
  }

  app.addHook('onClose', () => runShutdownFlow())

  // ⑥ ready（两个入口都执行）
  await app.ready()

  // ⑦ listen / signal（仅 start 路径）
  if (isStart && input.listen) {
    await app.listen({ port: resolvePort(env), host: DEFAULT_HOST })
    attachSignalHandlers(app, log)
  }

  return { app, resources: resourcesView, services, dispose: runShutdownFlow }
}
