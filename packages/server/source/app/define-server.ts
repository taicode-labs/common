import { Disposer } from '@taicode/common-base'
import Fastify, { type FastifyPluginAsync } from 'fastify'

import { assembleModules } from './assemble.js'
import { attachSignalHandlers } from './signal.js'
import { SHUTDOWN_ORDER } from './shutdown.js'
import { SKIP_BY_MODE, STEP_ORDER } from './steps.js'

import type { ResolvedModules } from './assemble.js'
import type {
  DefineServerOptions,
  LoggerLike,
  RuntimeState,
  ServerHooks,
  ServerInstance,
  StepContext,
  StepImplementations,
  ShutdownImplementations,
} from './types.js'

const NOOP_LOGGER: LoggerLike = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
}

function requireApp(state: RuntimeState): ServerInstance {
  if (!state.app) {
    throw new Error('Fastify instance has not been created yet')
  }
  return state.app
}

function resolveLog(options: DefineServerOptions, state: RuntimeState): LoggerLike {
  if (options.log) {
    return options.log
  }
  if (state.app) {
    return state.app.log
  }
  return NOOP_LOGGER
}

function collectHooks(resolved: ResolvedModules): ServerHooks {
  const hooks: ServerHooks = {}
  for (const name of resolved.order) {
    const module = resolved.byName[name]
    if (module?.hooks) {
      Object.assign(hooks, module.hooks)
    }
  }
  return hooks
}

function collectPlugins(resolved: ResolvedModules, options: DefineServerOptions): FastifyPluginAsync[] {
  const plugins: FastifyPluginAsync[] = []
  for (const name of resolved.order) {
    const module = resolved.byName[name]
    if (module?.plugins) {
      plugins.push(...module.plugins)
    }
  }
  if (options.extraPlugins) {
    plugins.push(...options.extraPlugins)
  }
  return plugins
}

function buildStepImplementations(resolved: ResolvedModules, options: DefineServerOptions, moduleHooks: ServerHooks): Partial<StepImplementations> {
  const implementations: Partial<StepImplementations> = {}

  // 1) 固定骨架步骤的内置实现（模块可覆盖既定槽位，但无法新增 / 重排步骤）
  implementations.createFastify = (ctx) => {
    ctx.state.app = Fastify({ logger: ctx.options.config.loadConfig().debug, trustProxy: true })
  }
  implementations.registerCorePlugins = async (ctx) => {
    const app = requireApp(ctx.state)
    for (const plugin of collectPlugins(resolved, ctx.options)) {
      await app.register(plugin)
    }
  }
  implementations.onClose = (ctx) => {
    const shutdownImplementations = buildShutdownImplementations(resolved, moduleHooks)
    requireApp(ctx.state).addHook('onClose', () => runShutdown(ctx, shutdownImplementations, moduleHooks))
  }
  implementations.ready = async (ctx) => {
    await requireApp(ctx.state).ready()
  }
  implementations.listen = async (ctx) => {
    const app = requireApp(ctx.state)
    const host = ctx.options.serverOptions?.host ?? '0.0.0.0'
    const port = ctx.options.serverOptions?.port ?? ctx.options.config.loadConfig().port
    await app.listen({ port, host })
    if (ctx.options.signal !== false) {
      attachSignalHandlers(app, ctx.log)
    }
  }

  // 2) 数据层端口 → 第 3 步（database 模块的整体覆盖也在此生效）
  const database = resolved.database
  if (database) {
    implementations['database.createClient'] = async (ctx) => {
      const loadPostgresConfig = ctx.options.config.loadPostgresConfig
      const postgresConfig = loadPostgresConfig ? await loadPostgresConfig() : undefined
      ctx.state.db = await database.createClient({ config: ctx.options.config, postgresConfig })
    }
  }

  // 3) 模块贡献的步骤实现（注册顺序 = MODULE_NAMES 顺序）
  for (const name of resolved.order) {
    const module = resolved.byName[name]
    if (module?.steps) {
      Object.assign(implementations, module.steps)
    }
  }

  // 4) 调用方槽位（调用方优先级最高）
  if (options.setupCompilers) {
    implementations.setupCompilers = (ctx) => {
      ctx.options.setupCompilers?.(requireApp(ctx.state))
    }
  }
  if (options.initGlobalConfig) {
    implementations.initGlobalConfig = (ctx) => {
      const globalConfigOptions = {
        redisUrl: ctx.options.config.resolveRedisUrl?.(),
        channelPrefix: ctx.options.config.resolveCachePrefix?.(),
      }
      const dispose = ctx.options.initGlobalConfig?.(ctx.state.db, globalConfigOptions)
      if (typeof dispose === 'function') {
        ctx.state.disposeConfig = dispose
      }
    }
  }
  if (options.initClients) {
    implementations.initClients = async (ctx) => {
      const unsubscribe = await ctx.options.initClients?.({
        db: ctx.state.db,
        redis: ctx.state.redis?.client,
        globalConfig: ctx.state.globalConfig,
      })
      if (typeof unsubscribe === 'function') {
        ctx.state.unsubscribe = unsubscribe
      }
    }
  }
  implementations.createServices = (ctx) => {
    ctx.state.services = ctx.options.createServices({
      db: ctx.state.db,
      redis: ctx.state.redis?.client,
      globalConfig: ctx.state.globalConfig,
    })
  }
  if (options.initServices || options.afterInit) {
    implementations.initServices = async (ctx) => {
      if (ctx.options.initServices) {
        await ctx.options.initServices({ services: ctx.state.services })
      }
      if (ctx.options.afterInit) {
        const disposer = await ctx.options.afterInit({
          db: ctx.state.db,
          redis: ctx.state.redis?.client,
          globalConfig: ctx.state.globalConfig,
          services: ctx.state.services,
        })
        if (typeof disposer === 'function') {
          ctx.state.disposer.addDisposer(disposer)
        }
      }
    }
  }
  if (options.backgroundWorkers) {
    implementations.backgroundWorkers = async (ctx) => {
      await ctx.options.backgroundWorkers?.({
        db: ctx.state.db,
        redis: ctx.state.redis?.client,
        globalConfig: ctx.state.globalConfig,
        services: ctx.state.services,
        disposer: ctx.state.disposer,
      })
    }
  }
  implementations.registerRouters = async (ctx) => {
    await ctx.options.registerRouters(requireApp(ctx.state), { services: ctx.state.services })
  }
  if (options.afterReady) {
    implementations.afterReady = async (ctx) => {
      await ctx.options.afterReady?.({ app: requireApp(ctx.state), services: ctx.state.services })
    }
  }

  return implementations
}

async function disposeServiceMap(services: unknown): Promise<void> {
  if (typeof services !== 'object' || services === null) {
    return
  }
  const record = services as Record<string, unknown>
  const pending = Object.values(record).map((service) => {
    const candidate = service as { dispose?: () => unknown }
    return typeof candidate.dispose === 'function' ? candidate.dispose() : undefined
  })
  await Promise.allSettled(pending)
}

function buildShutdownImplementations(resolved: ResolvedModules, moduleHooks: ServerHooks): Partial<ShutdownImplementations> {
  const implementations: Partial<ShutdownImplementations> = {
    stopProducers: async (ctx) => {
      await ctx.state.disposer.dispose()
    },
    unsubscribeConfig: async (ctx) => {
      await ctx.state.unsubscribe?.()
    },
    disposeConfig: async (ctx) => {
      await ctx.state.disposeConfig?.()
    },
    disposeServices: async (ctx) => {
      const disposeServices = ctx.options.disposeServices ?? moduleHooks.disposeServices
      if (disposeServices) {
        await disposeServices({ services: ctx.state.services })
      } else {
        await disposeServiceMap(ctx.state.services)
      }
    },
    disposeClients: async (ctx) => {
      const disposeClients = ctx.options.disposeClients ?? moduleHooks.disposeClients
      await disposeClients?.()
    },
    disposeRedis: async (ctx) => {
      await ctx.state.redis?.dispose()
    },
    disposeDb: async (ctx) => {
      await resolved.database?.dispose?.(ctx.state.db)
    },
  }

  for (const name of resolved.order) {
    const module = resolved.byName[name]
    if (module?.shutdown) {
      Object.assign(implementations, module.shutdown)
    }
  }

  return implementations
}

async function runShutdown(ctx: StepContext, implementations: Partial<ShutdownImplementations>, moduleHooks: ServerHooks): Promise<void> {
  const errors: unknown[] = []
  const options = ctx.options
  const shutdown = options.shutdown ?? moduleHooks.shutdown
  const beforeShutdown = options.beforeShutdown ?? moduleHooks.beforeShutdown

  if (shutdown) {
    try {
      await shutdown('onClose')
    } catch (error) {
      errors.push(error)
    }
  } else {
    if (beforeShutdown) {
      try {
        await beforeShutdown()
      } catch (error) {
        errors.push(error)
      }
    }
    for (const step of SHUTDOWN_ORDER) {
      const implementation = implementations[step]
      if (!implementation) {
        continue
      }
      try {
        await implementation(ctx)
      } catch (error) {
        errors.push(error)
      }
    }
  }

  if (errors.length > 0) {
    ctx.log.error({ errors, count: errors.length }, '[shutdown] completed with errors')
  }
}

/**
 * 模块化装配 + 15 步固定编排（design §3 / §4 / §5；提案 §11）。
 *
 * 返回**原生 `FastifyInstance`**（不包 `fastify-plugin`、不返回包装对象）——调用方可直接
 * `app.swagger()` / `app.inject()` / `app.decorate()`。`mode: 'openapi-build'` 时不 listen，
 * 由调用方读 `app.swagger()`。
 *
 * `Db` 由 `modules.database`（`database` 模块的 `createClient` 返回类型）推断（决策 10-2）。
 */
export async function defineServer<Db = unknown, S = unknown>(
  options: DefineServerOptions<Db, S>,
): Promise<ServerInstance> {
  const internal = options as unknown as DefineServerOptions
  const mode = internal.mode ?? 'production'
  const resolved = assembleModules(internal.modules)
  const state: RuntimeState = { disposer: new Disposer() }
  const moduleHooks = collectHooks(resolved)
  const implementations = buildStepImplementations(resolved, internal, moduleHooks)
  const skipped = new Set<string>(SKIP_BY_MODE[mode])

  for (const step of STEP_ORDER) {
    if (skipped.has(step)) {
      continue
    }
    const ctx: StepContext = { options: internal, state, log: resolveLog(internal, state) }
    ctx.log.debug({ step }, '[boot]')
    const implementation = implementations[step]
    if (implementation) {
      await implementation(ctx)
    }
  }

  return requireApp(state)
}
