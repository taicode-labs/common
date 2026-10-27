import { Disposer } from '@taicode/common-base'

import { ConfigStore, createConfigContext, createServiceContext, createShutdownContext } from './context.js'
import { createFastify, registerCore } from './core/index.js'
import { DEFAULT_VERSION } from './core/openapi.js'
import { readAdapter } from './middleware/internal.js'
import { defaultMiddlewares } from './middleware/default.js'
import { buildDisposeOrder, initLifecycleUnits, MIDDLEWARES_STAGE, middlewareUnitName, validateLifecycleDependencies } from './lifecycle.js'
import { createRedisBootstrap } from './redis.js'
import { runShutdown } from './shutdown.js'
import { attachSignalHandlers } from './signal.js'

import type { ConfigEnv } from './env.js'
import type { LifecycleValidation } from './lifecycle.js'
import type {
  BaseContext,
  DisposerFunction,
  MiddlewareUnit,
  NextFunction,
  ReadyContext,
  ReplyView,
  RequestView,
  RouterContext,
  Server,
  ServiceContext,
  ShutdownContext,
  WorkerContext,
} from './types.js'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'

/**
 * 内部步序（设计 §7.1）：`startServer` / `generateOpenApi` 共用。
 *
 * ```text
 * prepare:  createFastify(+ 内置 logger/requestId) → core 装配(schema→cookie→response→openapi)
 *           → database.createClient → createRedis
 * compose:  initConfig(await) → clients → createServices → registerMiddleware
 *           → validateLifecycleDependencies → initLifecycleUnits(services 拓扑序 → middlewares 数组序)
 *           → workers → routers
 * activate: onClose → ready → onReady → listen(+ signal)
 * ```
 */

export const BOOT_PHASE_START = 'start'
export const BOOT_PHASE_OPENAPI = 'openapi'

/** 两个入口的内部步序跳过集（设计 §3.2 表） */
export type BootPhase = typeof BOOT_PHASE_START | typeof BOOT_PHASE_OPENAPI

/** 框架固定默认：配置刷新周期（`defineServer` 不提供覆盖面，设计 §10-2） */
export const CONFIG_REFRESH_INTERVAL_MS = 60_000
/** 框架固定默认：启动加载重试次数 */
export const CONFIG_LOAD_RETRY_COUNT = 3
/** 框架固定默认：启动加载重试间隔 */
export const CONFIG_LOAD_RETRY_DELAY_MS = 500
/** 默认监听地址 */
export const DEFAULT_HOST = '0.0.0.0'
/** cache 失效通道后缀（前缀由 `service` 提供，设计 §10-1 说明） */
export const CONFIG_INVALIDATION_CHANNEL_SUFFIX = 'config:invalidate'

export interface BootInput<Database, Services, Config> {
  server: Server<Database, Services, Config>
  env: ConfigEnv
  phase: BootPhase
  /** 是否 `listen` + 装信号 */
  listen: boolean
  /** 是否启动 `workers` */
  runWorkers: boolean
  /** 整体覆盖关闭流程 */
  shutdown?: (ctx: ShutdownContext) => Promise<void>
}

export interface BootedServer<Database, Config> {
  app: FastifyInstance
  ctx: ServiceContext<Database, Config>
  /** 手动触发关闭流程（`app.close()` 也会触发） */
  dispose: () => Promise<void>
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/** 启动加载 + 固定 3×500ms 重试（设计 §3.1 ②） */
async function loadConfigWithRetry<Database, Services, Config>(server: Server<Database, Services, Config>, ctx: Parameters<Server<Database, Services, Config>['loadConfig']>[0], log: ServiceContext<Database, Config>['log']): Promise<Config> {
  let lastError: unknown
  for (let attempt = 1; attempt <= CONFIG_LOAD_RETRY_COUNT; attempt += 1) {
    try {
      return await server.loadConfig(ctx)
    } catch (error) {
      lastError = error
      log.warn({ error, attempt }, '[config] loadConfig failed; retrying')
      if (attempt < CONFIG_LOAD_RETRY_COUNT) {
        await delay(CONFIG_LOAD_RETRY_DELAY_MS)
      }
    }
  }
  throw lastError
}

/** 标准单元（无框架适配器）→ `preValidation` 钩子（设计 §4.2 适配） */
function createStandardUnitHook<Database, Config>(unit: MiddlewareUnit<Database, Config>, ctx: ServiceContext<Database, Config>) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<unknown> => {
    let nextCalled = false
    let releaseNext: (() => void) | undefined
    const gate = new Promise<void>((resolve) => {
      releaseNext = resolve
    })

    const next: NextFunction = () => {
      nextCalled = true
      releaseNext?.()
      return Promise.resolve()
    }

    const input = {
      request: createRequestView(request),
      reply: createReplyView(reply),
      ctx: ctx as unknown as ReturnType<typeof createServiceContext> & never,
    }

    await unit.handle(input as never, next)

    if (nextCalled) {
      await gate
      return undefined
    }
    // handle 返回而不调用 next → 终止链（由框架收尾响应）
    return reply
  }
}

function createRequestView(request: FastifyRequest): RequestView {
  return {
    method: request.method,
    url: request.url,
    headers: request.headers,
    requestId: request.id,
    get user() {
      return request.user
    },
    set user(value: unknown) {
      request.user = value
    },
    get token() {
      return request.token
    },
    set token(value: unknown) {
      request.token = value
    },
  }
}

function createReplyView(reply: FastifyReply): ReplyView {
  const view: ReplyView = {
    header: (name, value) => {
      reply.header(name, value)
    },
    status: (code) => {
      reply.status(code)
      return view
    },
    send: (body) => {
      reply.send(body)
    },
  }
  return view
}

/** 注册中间件：内置单元走框架适配，自定义标准单元走 `preValidation`（设计 §4.2） */
async function registerMiddlewares<Database, Config>(app: FastifyInstance, middlewares: readonly MiddlewareUnit<Database, Config>[], ctx: ServiceContext<Database, Config>): Promise<void> {
  for (const [index, unit] of middlewares.entries()) {
    const adapter = readAdapter<Database, Config>(unit)
    if (adapter) {
      await adapter.register(app, ctx)
    } else {
      app.addHook('preValidation', createStandardUnitHook(unit, ctx))
    }
    // 逐单元注册日志（设计 §4.2 / §7.1）：字段全拼（D5）；有效名字退路 `<service>:middleware[index]`
    ctx.log.debug(
      { service: ctx.service, unit: middlewareUnitName(ctx.service, unit, index), stage: MIDDLEWARES_STAGE },
      '[middleware] registered',
    )
  }
}

/** 关闭步 `disposeLifecycleUnits`（设计 §7.3 第 3 步）：中间件数组逆序 → services 拓扑序逆序 */
async function disposeLifecycleUnits<Database, Config>(services: Record<string, unknown> | undefined, validation: LifecycleValidation, middlewares: readonly MiddlewareUnit<Database, Config>[], log: ServiceContext<Database, Config>['log'], service: string): Promise<void> {
  const steps = buildDisposeOrder({ services, serviceOrder: validation.serviceOrder, middlewares, log, service })
  for (const step of steps) {
    try {
      await step()
    } catch {
      // 单元级 `runLifecycleUnit` 已 log.error（带 service / unit / stage / phase）；此处仅保证不阻断后续
    }
  }
}

/** `startConfigMaintenance` 入参（参数签名内联对象类型已按 lint 规则外提） */
interface StartConfigMaintenanceParams<Database, Services, Config> {
  enabled: boolean
  server: Server<Database, Services, Config>
  configStore: ConfigStore<Config>
  configContext: Parameters<Server<Database, Services, Config>['loadConfig']>[0]
  log: ServiceContext<Database, Config>['log']
  redisClient?: unknown
}

/** 配置维护：周期刷新（重载）+ Redis 失效通道（设计 §3.1 ② / §7.3 第 2 步） */
function startConfigMaintenance<Database, Services, Config>(params: StartConfigMaintenanceParams<Database, Services, Config>): () => Promise<void> {
  if (!params.enabled) {
    return async () => {
      params.configStore.clear()
    }
  }

  const refresh = async (): Promise<void> => {
    try {
      const next = await params.server.loadConfig(params.configContext)
      params.configStore.refresh(next)
    } catch (error) {
      params.log.error({ error }, '[config] refresh failed')
    }
  }

  const timer = setInterval(() => {
    void refresh()
  }, CONFIG_REFRESH_INTERVAL_MS)
  timer.unref?.()

  const channel = `${params.server.service}:${CONFIG_INVALIDATION_CHANNEL_SUFFIX}`
  let stopSubscription: (() => Promise<void>) | undefined

  const client = params.redisClient as
    | {
        duplicate?: () => {
          connect?: () => Promise<void>
          subscribe?: (channel: string, listener: () => void) => Promise<unknown>
          unsubscribe?: (channel: string) => Promise<unknown>
          destroy?: () => void
        }
      }
    | undefined

  if (client && typeof client.duplicate === 'function') {
    try {
      const subscriber = client.duplicate()
      void subscriber.connect?.()
      void subscriber.subscribe?.(channel, () => {
        void refresh()
      })
      stopSubscription = async () => {
        await subscriber.unsubscribe?.(channel).catch(() => undefined)
        subscriber.destroy?.()
      }
    } catch (error) {
      params.log.warn({ error }, '[config] redis invalidation channel unavailable')
    }
  }

  return async () => {
    clearInterval(timer)
    params.configStore.clear()
    await stopSubscription?.()
  }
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
    version: server.version ?? DEFAULT_VERSION,
    messages: server.messages,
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
    version: server.version ?? DEFAULT_VERSION,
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

  // ⑤ validateLifecycleDependencies（registerMiddleware 之后、第一个 init() 之前）
  const validation = validateLifecycleDependencies({
    service: server.service,
    services: servicesRef.current as Record<string, unknown>,
    middlewares,
  })

  // ⑥ initLifecycleUnits + workers（仅 startServer）
  if (isStart) {
    await initLifecycleUnits({
      service: server.service,
      log,
      services: servicesRef.current as Record<string, unknown>,
      serviceOrder: validation.serviceOrder,
      middlewares,
    })
    if (input.runWorkers) {
      await server.workers?.(ctx as unknown as WorkerContext<Database, Services, Config>)
    }
  }

  // ⑦ routers（两个入口都执行）
  await server.routers(ctx as unknown as RouterContext<Database, Services, Config>)

  // 配置维护（周期刷新 + Redis 失效通道；仅 startServer）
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
          disposeLifecycleUnits(servicesRef.current as Record<string, unknown>, validation, middlewares, log, server.service),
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
    await server.onReady?.(ctx as unknown as ReadyContext<Database, Services, Config>)
    if (input.listen) {
      const port = resolvePort(server, env)
      const host = server.host ?? DEFAULT_HOST
      await app.listen({ port, host })
      attachSignalHandlers(app, log)
    }
  }

  return { app, ctx, dispose: runShutdownFlow }
}
