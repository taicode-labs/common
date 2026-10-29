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
import { createFastify, registerCore } from './core/index.js'
import { disposeServices, initServiceUnits, MIDDLEWARES_LOG_STAGE, middlewareUnitName } from './lifecycle.js'
import { runShutdown } from './shutdown.js'
import { attachSignalHandlers } from './signal.js'

import type { ErrorClassifier } from './core/response.js'
import type { ConfigEnv } from './env.js'
import type { AppInstance, ResourcesView, Server, ShutdownContext } from './types.js'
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/**
 * 资源包里的数据层错误分类器。
 *
 * 约定：`resources(ctx)` 返回的资源包里**任一**提供 `classifyError` 函数的值都会被用上
 * （框架不提供数据层 helper；由服务仓在资源包里自行提供一个带 `classifyError` 的值）。
 * 都没有 → 返回 `undefined`，响应层落 `UNKNOWN_ERROR` 兜底。
 */
export function resolveErrorClassifier(resources: Record<string, unknown>): ErrorClassifier | undefined {
  for (const value of Object.values(resources)) {
    if (isRecord(value) && typeof value.classifyError === 'function') {
      return (error: unknown) => (value.classifyError as ErrorClassifier)(error)
    }
  }
  return undefined
}

/**
 * 装配一个服务（`startServer` / `generateOpenApi` 共用）。
 *
 * 步序（N1 §5）：
 * ```
 * 1. 加载 env（框架固定，调用方已做）        → env
 * 2. resources(ctx={env,log})                → R（只构造，不建连）
 * 3. config(ctx={env,log,resources})         → C（仅 start 路径；出 spec 路径不跑）
 * 4. services(ctx={log,disposer,resources,config}) → S，随后按声明序 init()（仅 start 路径）
 * 5. middlewares(ctx={app,log,services,config})    → 按数组序 register(app)
 * 6. routers(ctx={app,log,services})               → 注册路由
 * 7. ready / listen
 * ```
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
  const disposer = new Disposer()
  const holder = createConfigHolder<C>()

  // ② resources：只构造，不建连（出 spec 路径同样执行）
  const resources = (await server.resources(createResourcesContext({ env, log }))) as R
  const resourcesView = liveResources(resources as object) as ResourcesView<R>

  // ③ core 装配（schema → cookie → response → openapi → 路由注册表）
  await registerCore(app, {
    identity: server.app,
    env,
    classifyError: resolveErrorClassifier(resourcesView as Record<string, unknown>),
    readConfig: (key: string): unknown => readConfigKey(requireConfig(holder), key),
  })

  // ── compose ──────────────────────────────────────────────────────────────
  // ① config（仅 start 路径；出 spec 路径不跑 → `ctx.config` 读到即抛 CONFIG_UNAVAILABLE）
  if (isStart) {
    holder.current = (await server.config(createConfigContext({ env, log, resources: resourcesView }))) as Awaited<C>
  }

  // ② services（两个入口都执行；ctx 无 env、无 services）
  const services = server.services(
    createServiceContext({
      log,
      disposer,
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
    createMiddlewareContext({ app: instance, log, services, holder }),
  )
  for (const [index, unit] of middlewares.entries()) {
    await unit.register(instance)
    log.debug(
      { service, unit: middlewareUnitName(service, unit, index), stage: MIDDLEWARES_LOG_STAGE },
      '[middleware] registered',
    )
  }

  // ⑤ routers（两个入口都执行）
  await server.routers(createRouterContext({ app: instance, log, services }))

  // ── activate ─────────────────────────────────────────────────────────────
  const runShutdownFlow = async (): Promise<void> => {
    if (input.shutdown) {
      await input.shutdown(
        createShutdownContext({
          app: instance,
          log,
          disposer,
          resources: resourcesView,
          holder,
          services,
        }),
      )
      return
    }

    await runShutdown(
      {
        stopProducers: () => disposer.dispose(),
        disposeServices: () => disposeServices({ service, log, services: services as Record<string, unknown> }),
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
