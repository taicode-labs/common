import { Disposer } from '@taicode/common-base'

import { loadConfigWithRetry, startConfigMaintenance } from './config-maintenance.js'
import { ConfigStore, createConfigContext, createServiceContext, createShutdownContext } from './context.js'
import { createFastify, registerCore } from './core/index.js'
import {
  assertNoUnitDependencies,
  disposeLifecycleUnits,
  initLifecycleUnits,
  MIDDLEWARES_STAGE,
  middlewareUnitName,
  SERVICES_STAGE,
  serviceUnitName,
} from './lifecycle.js'
import { registerMiddlewares } from './middleware-adapter.js'
import { defaultMiddlewares } from './middleware/index.js'
import { createRedisBootstrap } from './redis.js'
import { runShutdown } from './shutdown.js'
import { attachSignalHandlers } from './signal.js'

import type { ConfigEnv } from './env.js'
import type {
  BaseContext,
  DisposerFunction,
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

export interface BootInput<Database, Services, Config> {
  server: Server<Database, Services, Config>
  env: ConfigEnv
  phase: BootPhase
  listen: boolean
  runWorkers: boolean
  shutdown?: (ctx: ShutdownContext) => Promise<void>
}

export interface BootedServer<Database, Config> {
  app: FastifyInstance
  ctx: ServiceContext<Database, Config>
  dispose: () => Promise<void>
}

function resolvePort<Database, Services, Config>(server: Server<Database, Services, Config>, env: ConfigEnv): number {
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

export async function bootServer<Database, Services, Config>(input: BootInput<Database, Services, Config>): Promise<BootedServer<Database, Config>> {
  const { server, env, phase } = input
  const isStart = phase === BOOT_PHASE_START

  // ── prepare ──────────────────────────────────────────────────────────────
  // ① createFastify（+ 内置 logger / requestId）
  const app = createFastify(env)
  const log = app.log
  const disposer = new Disposer()
  const configStore = new ConfigStore<Config>(log)

  // ② core 装配（schema → cookie → response → openapi）
  const databaseModule = server.database === false ? undefined : server.database
  registerCore(app, {
    env,
    title: server.title,
    description: server.description,
    version: server.version,
    database: databaseModule,
    readConfig: (key: string): unknown => configStore.read(key as never),
  })

  // ③ database.createClient（构造但不建连）
  const database = databaseModule ? await databaseModule.createClient({ log, env }) : undefined

  // ④ createRedis（惰性包装，规则 A：构造不建连）
  const redisBootstrap = createRedisBootstrap({ env, service: server.service, log })

  // ── ctx ──────────────────────────────────────────────────────────────────
  const servicesRef: { current: unknown } = { current: undefined }
  const ctx = createServiceContext<Database, Config>({
    app,
    log,
    service: server.service,
    database,
    redis: redisBootstrap.redis,
    cache: redisBootstrap.cache,
    disposer,
    version: server.version,
    configStore,
    servicesRef,
  })
  const configContext = createConfigContext<Database>({
    log,
    env,
    service: server.service,
    database: database as Database,
    redis: redisBootstrap.redis,
    cache: redisBootstrap.cache,
    disposer,
  })

  // ── compose ──────────────────────────────────────────────────────────────
  // ① initConfig（await；仅 startServer，设计 §3.2 规则 B）
  if (isStart) {
    configStore.init(await loadConfigWithRetry(server, configContext, log))
  }

  // ② clients（仅 startServer）
  let clientsDisposer: DisposerFunction | undefined
  if (isStart && server.clients) {
    const result = await server.clients(ctx)
    if (typeof result === 'function') {
      clientsDisposer = result
    }
  }

  // ③ createServices（两个入口都执行）
  servicesRef.current = server.services(ctx)

  // ④ registerMiddleware
  const middlewares = (server.middlewares ?? defaultMiddlewares)(ctx)
  await registerMiddlewares(app, middlewares, ctx)

  // ⑤ 装配期守卫（registerMiddleware 之后、第一个 init() 之前，设计 §5.3）
  const serviceUnits = servicesRef.current as Record<string, unknown>
  assertNoUnitDependencies({
    service: server.service,
    stage: SERVICES_STAGE,
    units: Object.entries(serviceUnits).map(([key, value]) => ({ name: serviceUnitName(value, key), unit: value })),
  })
  assertNoUnitDependencies({
    service: server.service,
    stage: MIDDLEWARES_STAGE,
    units: middlewares.map((unit, index) => ({ name: middlewareUnitName(server.service, unit, index), unit })),
  })

  // ⑥ initLifecycleUnits + workers（仅 startServer）
  if (isStart) {
    await initLifecycleUnits({
      service: server.service,
      log,
      services: serviceUnits,
      middlewares,
    })
    if (input.runWorkers) {
      await server.workers?.(ctx as unknown as ServicesContext<Database, Services, Config>)
    }
  }

  // ⑦ routers（两个入口都执行）
  await server.routers(ctx as unknown as ServicesContext<Database, Services, Config>)

  // 配置维护（Redis 失效通道；仅 startServer）
  const stopConfigMaintenance = startConfigMaintenance<Database, Services, Config>({
    enabled: isStart,
    server,
    configStore,
    configContext,
    log,
    redisClient: redisBootstrap.redis?.client,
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
        disposeLifecycleUnits: () =>
          disposeLifecycleUnits(serviceUnits, middlewares, log, server.service),
        disposeClients: () => clientsDisposer?.(),
        disposeRedis: async () => {
          await redisBootstrap.redis?.dispose()
          await redisBootstrap.cache.dispose()
        },
        disposeDatabase: async () => {
          if (databaseModule && database !== undefined) {
            await databaseModule.dispose?.(database as Database)
          }
        },
      },
      log,
    )
  }

  app.addHook('onClose', () => runShutdownFlow())

  // ⑧ ready（两个入口都执行）
  await app.ready()

  // ⑨ onReady / listen / signal（仅 startServer）
  if (isStart) {
    await server.onReady?.(ctx as unknown as ServicesContext<Database, Services, Config>)
    if (input.listen) {
      const port = resolvePort(server, env)
      const host = server.host ?? DEFAULT_HOST
      await app.listen({ port, host })
      attachSignalHandlers(app, log)
    }
  }

  return { app, ctx, dispose: runShutdownFlow }
}
