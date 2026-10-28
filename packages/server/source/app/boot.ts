import { Disposer } from '@taicode/common-base'

import { loadConfigWithRetry, startConfigMaintenance } from './config-maintenance.js'
import {
  ConfigStore,
  createConfigContext,
  createServiceContext,
  createSetupContext,
  createShutdownContext,
} from './context.js'
import { createFastify, registerCore } from './core/index.js'
import {
  disposeLifecycleUnits,
  initLifecycleUnits,
} from './lifecycle.js'
import { registerMiddlewares } from './middleware-adapter.js'
import { defaultMiddlewares } from './middleware/index.js'
import { runShutdown } from './shutdown.js'
import { attachSignalHandlers } from './signal.js'

import type { ErrorClassifier } from './core/response.js'
import type { ConfigEnv } from './env.js'
import type {
  BaseContext,
  Live,
  Server,
  ServiceContext,
  ServicesContext,
  ShutdownContext,
} from './types.js'
import type { FastifyInstance } from 'fastify'

/** 内部步序（`prepare` → `compose` → `activate`，设计 §7.1）：`startServer` / `generateOpenApi` 共用。 */
export const BOOT_PHASE_START = 'start'
export const BOOT_PHASE_OPENAPI = 'openapi'
/** 两个入口的内部步序跳过集（设计 §3.2 表） */
export type BootPhase = typeof BOOT_PHASE_START | typeof BOOT_PHASE_OPENAPI
/** 默认监听地址 */
export const DEFAULT_HOST = '0.0.0.0'

export interface BootInput<Setup, Services, Config> {
  server: Server<Setup, Services, Config>
  env: ConfigEnv
  phase: BootPhase
  listen: boolean
  runWorkers: boolean
  shutdown?: (ctx: ShutdownContext) => Promise<void>
}

export interface BootedServer<Setup, Config> {
  app: FastifyInstance
  ctx: ServiceContext<Setup, Config>
  dispose: () => Promise<void>
}

function resolvePort<Setup, Services, Config>(server: Server<Setup, Services, Config>, env: ConfigEnv): number {
  if (typeof server.port === 'number') {
    return server.port
  }
  const parsed = Number(env.API_PORT)
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(
      `[server] API_PORT is required to listen (got "${env.API_PORT}"); set API_PORT or pass server.port`,
    )
  }
  return parsed
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/**
 * 资源包里的数据层错误分类器。
 *
 * 约定：`setup(ctx)` 返回的资源包里**任一**提供 `classifyError` 函数的值都会被用上
 * （典型用法是把 `createPrismaDatabaseModule(...)` 的返回值一并放进资源包）。
 * 都没有 → 返回 `undefined`，响应层落 `UNKNOWN_ERROR` 兜底（与删除 `database` 字段前
 * `database: false` 的行为一致）。
 */
export function resolveErrorClassifier(setup: Record<string, unknown>): ErrorClassifier | undefined {
  for (const value of Object.values(setup)) {
    if (isRecord(value) && typeof value.classifyError === 'function') {
      return (error: unknown) => (value.classifyError as ErrorClassifier)(error)
    }
  }
  return undefined
}

/**
 * 资源包里的 Redis 客户端（配置失效通道用）。
 *
 * 约定：资源包键 `redis`（即 `createRedis(ctx)` 的返回值）提供 `.client`。
 * 缺省 → 配置失效通道不启用（与「无 `REDIS_URL`」时行为一致）。
 */
export function resolveRedisClient(setup: Record<string, unknown>): unknown {
  const redis = setup.redis
  return isRecord(redis) ? redis.client : undefined
}

export async function bootServer<Setup, Services, Config>(input: BootInput<Setup, Services, Config>): Promise<BootedServer<Setup, Config>> {
  const { server, env, phase } = input
  const isStart = phase === BOOT_PHASE_START

  // ── prepare ──────────────────────────────────────────────────────────────
  // ① createFastify（+ 内置 logger / requestId）
  const app = createFastify(env)
  const log = app.log
  const disposer = new Disposer()
  const configStore = new ConfigStore<Config>(log)

  // ② setup：统一引导块（构造但不建连，规则 A —— 出 spec 路径同样执行）
  const setupContext = createSetupContext({ log, env, service: server.service, disposer })
  const setup = (await server.setup(setupContext)) as Live<Setup>
  const setupUnits = setup as unknown as Record<string, unknown>

  // ③ core 装配（schema → cookie → response → openapi → 路由注册表）
  await registerCore(app, {
    env,
    title: server.title,
    description: server.description,
    version: server.version,
    classifyError: resolveErrorClassifier(setupUnits),
    readConfig: (key: string): unknown => configStore.read(key as never),
  })

  // ── ctx（资源包贴到每个阶段）─────────────────────────────────────────────
  const servicesRef: { current: unknown } = { current: undefined }
  const ctx = createServiceContext<Setup, Config>({
    app,
    log,
    service: server.service,
    setup,
    disposer,
    version: server.version,
    configStore,
    servicesRef,
  })
  const configContext = createConfigContext<Setup>({
    log,
    env,
    service: server.service,
    setup,
    disposer,
  })

  // ── compose ──────────────────────────────────────────────────────────────
  // ① loadConfig（await；仅 startServer，设计 §3.2 规则 B）
  if (isStart) {
    configStore.init(await loadConfigWithRetry(server, configContext, log))
  }

  // ② createServices（两个入口都执行）
  servicesRef.current = server.services(ctx)

  // ③ registerMiddleware
  const middlewares = (server.middlewares ?? defaultMiddlewares)(ctx)
  await registerMiddlewares(app, middlewares, ctx)

  // ④ initLifecycleUnits（setup 资源包 → services → middlewares）+ workers（仅 startServer）
  const serviceUnits = servicesRef.current as Record<string, unknown>
  if (isStart) {
    await initLifecycleUnits({
      service: server.service,
      log,
      setup: setupUnits,
      services: serviceUnits,
      middlewares,
    })
    if (input.runWorkers) {
      await server.workers?.(ctx as unknown as ServicesContext<Setup, Services, Config>)
    }
  }

  // ⑤ routers（两个入口都执行）
  await server.routers(ctx as unknown as ServicesContext<Setup, Services, Config>)

  // 配置维护（Redis 失效通道；仅 startServer）
  const stopConfigMaintenance = startConfigMaintenance<Setup, Services, Config>({
    enabled: isStart,
    server,
    configStore,
    configContext,
    log,
    redisClient: resolveRedisClient(setupUnits),
  })

  // ── activate ─────────────────────────────────────────────────────────────
  const runShutdownFlow = async (): Promise<void> => {
    if (input.shutdown) {
      await input.shutdown(
        createShutdownContext({
          ctx: ctx as unknown as BaseContext<unknown, unknown>,
          services: servicesRef.current,
        }),
      )
      return
    }

    await runShutdown(
      {
        stopProducers: () => disposer.dispose(),
        unsubscribeConfig: () => stopConfigMaintenance(),
        // 中间件数组逆序 → services 逆序 → setup 资源包逆序（地基最后释放）
        disposeLifecycleUnits: () =>
          disposeLifecycleUnits({
            setup: setupUnits,
            services: serviceUnits,
            middlewares,
            log,
            service: server.service,
          }),
      },
      log,
    )
  }

  app.addHook('onClose', () => runShutdownFlow())

  // ⑥ ready（两个入口都执行）
  await app.ready()

  // ⑦ onReady / listen / signal（仅 startServer）
  if (isStart) {
    await server.onReady?.(ctx as unknown as ServicesContext<Setup, Services, Config>)
    if (input.listen) {
      const port = resolvePort(server, env)
      const host = server.host ?? DEFAULT_HOST
      await app.listen({ port, host })
      attachSignalHandlers(app, log)
    }
  }

  return { app, ctx, dispose: runShutdownFlow }
}
