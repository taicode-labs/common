import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { defineServer, generateOpenApi, startServer } from './entries.js'
import { SystemError, UserError } from './errors.js'
import { createCache, createRedis } from './redis.js'
import { createFakeDatabaseModule } from './test-support.js'

import type { RedisCache } from '../redis-cache/index.js'
import type { LifecycleUnit, RedisHandle } from './types.js'
import type { FastifyInstance, FastifyPluginAsync, FastifySchema } from 'fastify'

/**
 * 自带的小插件：一个装饰器 + 一条用它的路由（非预置挂载单元的最小形态）。
 *
 * 用于证明「`configure` 删除后，非预置原生插件仍可在 `routers(ctx)` 里经
 * `ctx.app.register(...)` 注册并生效」（design §3.3 / §10-9）。
 */
const smokeDecoratorPlugin: FastifyPluginAsync = async (app) => {
  app.decorate('smokeDecorator', (): string => 'smoke-decorated')
  app.get('/plugin/decorated', () => ({
    value: (app as FastifyInstance & { smokeDecorator: () => string }).smokeDecorator(),
  }))
}

/**
 * 端到端冒烟（设计 §3.2 / §6 / §7）：**真实装配路径**，不依赖任何外部服务。
 *
 * 只走公开入口 `defineServer` / `startServer` / `generateOpenApi`，用一个「像真项目」的最小
 * 服务器验证四件事：
 *
 * 1. `services` 的 `init` 顺序 = 对象**声明序**，`dispose` = **逆序**（设计 §4.1 / §7.3）。
 * 2. `loadConfig(ctx)` 可经 `ctx.database` 读库，结果经 `ctx.readConfig(key)` 现读（设计 §3.1 ② / §6 / D9）。
 * 3. HTTP 契约：信封、`UserError`→400、`SystemError`→500、未匹配路由→404、`x-request-id` 回吐（§5.1 / §8）。
 * 4. 同一份 `Server` 定义再喂给 `generateOpenApi`：**不调 `loadConfig`**、不重跑 `init`、能出 spec（§3.2）。
 *
 * 外部依赖：
 * - 数据层 = 假 `DatabaseModule`（`createFakeDatabaseModule`，构造不建连）；
 * - Redis = **未配置**（`REDIS_URL` 不存在 → `ctx.redis` 为 `undefined`，cache 退化为进程内一级缓存）。
 *   下面的断言顺带充当守卫：若进程环境里带着真实 `REDIS_URL`，本用例会显式失败而不是偷偷连库。
 */

interface SmokeConfiguration {
  siteName: string
  currency: string
}

interface SmokeDatabaseClient {
  readSystemConfiguration(): Promise<SmokeConfiguration>
}

/** `setup(ctx)` 返回的资源包（显式标注，避免资源实现的回调参数吃隐式 any） */
interface SmokeSetup {
  database: SmokeDatabaseClient
  redis: RedisHandle | undefined
  cache: RedisCache
  /** 数据层释放：资源包里实现 `LifecycleUnit` 的项随统一生命周期逆序 dispose */
  databaseLifecycle: LifecycleUnit
}

interface SmokeState {
  loadConfigCalls: number
  redisHandle: unknown
  configurationInLoadConfig: SmokeConfiguration | undefined
  readConfigurationInServices: ((key: keyof SmokeConfiguration) => string) | undefined
  readConfigurationInRouters: ((key: keyof SmokeConfiguration) => string) | undefined
}

/** 经消费点现读一对配置值（每个键都走 `readConfig`，不得缓存） */
function readConfiguration(
  read: ((key: keyof SmokeConfiguration) => string) | undefined,
): SmokeConfiguration | undefined {
  return read ? { siteName: read('siteName'), currency: read('currency') } : undefined
}

const summarySchema = {
  querystring: z.object({ currency: z.string().optional() }),
  response: {
    200: z.object({
      status: z.string(),
      message: z.string(),
      data: z.object({ siteName: z.string(), currency: z.string() }),
    }),
  },
} as unknown as FastifySchema

describe('端到端冒烟：defineServer → startServer → inject → generateOpenApi', () => {
  it('真实装配路径跑通最小服务器（无 Postgres / 无 Redis / 无网络）', async () => {
    const previousDatabaseUrl = process.env.DATABASE_URL
    const previousRedisUrl = process.env.REDIS_URL
    delete process.env.DATABASE_URL
    delete process.env.REDIS_URL

    const lifecycleEvents: string[] = []
    const state: SmokeState = {
      loadConfigCalls: 0,
      redisHandle: undefined,
      configurationInLoadConfig: undefined,
      readConfigurationInServices: undefined,
      readConfigurationInRouters: undefined,
    }

    const databaseClient: SmokeDatabaseClient = {
      readSystemConfiguration: async () => ({ siteName: 'taicode-smoke', currency: 'CNY' }),
    }
    const fakeDatabase = createFakeDatabaseModule<SmokeDatabaseClient>(databaseClient)

    try {
      const server = defineServer({
        service: 'smoke',
        title: 'Smoke Service',
        description: '端到端冒烟用的最小服务',
        version: '1.4.0',
        setup: (ctx): SmokeSetup => {
          const redis = createRedis(ctx)
          const database = fakeDatabase.createClient({ log: ctx.log, env: ctx.env }) as SmokeDatabaseClient
          return {
            // 构造但不建连（规则 A）；出 spec 路径也会构造
            database,
            redis,
            cache: createCache(ctx, redis),
            // 关闭时释放连接（框架按「setup → services → middlewares」的逆序统一 dispose）
            databaseLifecycle: {
              name: 'database',
              dispose: () => fakeDatabase.dispose?.(database),
            },
          }
        },
        // 省略 `middlewares` = 默认预设 [cors, context, auth]（设计 §5.2）
        loadConfig: async (ctx) => {
          state.loadConfigCalls += 1
          state.redisHandle = ctx.redis
          const configuration = await ctx.database.readSystemConfiguration()
          state.configurationInLoadConfig = configuration
          return { siteName: configuration.siteName, currency: configuration.currency }
        },
        // 声明序即启动序（`services` 之间不得相互依赖，设计 §4.1）
        services: (ctx) => {
          // 配置一律经 `ctx.readConfig(key)` 现读（构造期不取值，spec 路径才会安全）
          state.readConfigurationInServices = (key) => ctx.readConfig(key)
          return {
            ledger: {
              init: () => {
                lifecycleEvents.push('init:ledger')
              },
              dispose: () => {
                lifecycleEvents.push('dispose:ledger')
              },
            },
            repository: {
              init: () => {
                lifecycleEvents.push('init:repository')
              },
              dispose: () => {
                lifecycleEvents.push('dispose:repository')
              },
            },
            mailer: {
              init: () => {
                lifecycleEvents.push('init:mailer')
              },
              dispose: () => {
                lifecycleEvents.push('dispose:mailer')
              },
            },
          }
        },
        routers: (ctx) => {
          state.readConfigurationInRouters = (key) => ctx.readConfig(key)

          ctx.app.get('/ledger/summary', { schema: summarySchema }, () => ({
            siteName: ctx.readConfig('siteName'),
            currency: ctx.readConfig('currency'),
          }))

          ctx.app.get('/ledger/invalid-token', () => {
            throw new UserError('INVALID_TOKEN', undefined, '令牌无效或已过期')
          })

          ctx.app.get('/ledger/database-down', () => {
            throw new SystemError('DATABASE_UNAVAILABLE', undefined, '数据库暂不可用')
          })
        },
      })

      const app = await startServer(server, { listen: false })

      // ── 装配期：声明序 init + 配置来自假库 ──────────────────────────────
      expect(lifecycleEvents).toEqual(['init:ledger', 'init:repository', 'init:mailer'])
      expect(fakeDatabase.calls.createClient).toBe(1)
      expect(state.loadConfigCalls).toBe(1)
      expect(state.redisHandle).toBeUndefined()
      expect(state.configurationInLoadConfig).toEqual({ siteName: 'taicode-smoke', currency: 'CNY' })
      expect(readConfiguration(state.readConfigurationInServices)).toEqual({
        siteName: 'taicode-smoke',
        currency: 'CNY',
      })
      expect(readConfiguration(state.readConfigurationInRouters)).toEqual({
        siteName: 'taicode-smoke',
        currency: 'CNY',
      })

      try {
        // ── 业务路由：成功信封 ────────────────────────────────────────────
        const summaryResponse = await app.inject({
        method: 'GET',
        url: '/ledger/summary?currency=CNY',
          headers: { 'x-request-id': 'smoke-summary-1' },
        })
        expect(summaryResponse.statusCode).toBe(200)
        expect(summaryResponse.json()).toEqual({
          status: 'SUCCESS',
          message: 'ok',
          data: { siteName: 'taicode-smoke', currency: 'CNY' },
        })
        // 请求 ID：复用入站值（设计 §5.1 / §8）
        expect(summaryResponse.headers['x-request-id']).toBe('smoke-summary-1')

        // ── UserError → 400 ───────────────────────────────────────────────
        const userErrorResponse = await app.inject({ method: 'GET', url: '/ledger/invalid-token' })
        expect(userErrorResponse.statusCode).toBe(400)
        expect(userErrorResponse.json()).toEqual({
          status: 'INVALID_TOKEN',
          message: '令牌无效或已过期',
          data: null,
        })

        // ── SystemError → 500 ─────────────────────────────────────────────
        const systemErrorResponse = await app.inject({ method: 'GET', url: '/ledger/database-down' })
        expect(systemErrorResponse.statusCode).toBe(500)
        expect(systemErrorResponse.json()).toEqual({
          status: 'DATABASE_UNAVAILABLE',
          message: '数据库暂不可用',
          data: null,
        })

        // ── 未匹配路由 → 404 ──────────────────────────────────────────────
        const notFoundResponse = await app.inject({ method: 'GET', url: '/no-such-route' })
        expect(notFoundResponse.statusCode).toBe(404)
        expect(notFoundResponse.json()).toMatchObject({ status: 'NOT_IMPLEMENTED', data: null })
        // 无入站 header 时由框架生成（进响应 header，不进响应体，§8）
        expect(notFoundResponse.headers['x-request-id']).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
        )
        expect(notFoundResponse.json()).not.toHaveProperty('requestId')
      } finally {
        // ── 关闭：dispose 逆序 + 数据层释放 ───────────────────────────────
        await app.close()
      }

      expect(lifecycleEvents).toEqual([
        'init:ledger',
        'init:repository',
        'init:mailer',
        'dispose:mailer',
        'dispose:repository',
        'dispose:ledger',
      ])
      expect(fakeDatabase.calls.dispose).toBe(1)

      // ── 同一份定义 → generateOpenApi：不调 loadConfig、不重跑 init ──────
      const spec = (await generateOpenApi(server)) as unknown as {
        openapi?: string
        info?: { title?: string; description?: string; version?: string }
        paths?: Record<string, unknown>
      }

      expect(state.loadConfigCalls).toBe(1)
      expect(lifecycleEvents).toHaveLength(6)
      // 出 spec 也构造 client，但不建连（规则 A）
      expect(fakeDatabase.calls.createClient).toBe(2)
      expect(spec.openapi).toBe('3.0.3')
      expect(spec.info).toMatchObject({
        title: 'Smoke Service',
        description: '端到端冒烟用的最小服务',
        version: '1.4.0',
      })
      expect(Object.keys(spec.paths ?? {})).toEqual(
        expect.arrayContaining(['/ledger/summary', '/ledger/invalid-token', '/ledger/database-down']),
      )
    } finally {
      if (previousDatabaseUrl === undefined) {
        delete process.env.DATABASE_URL
      } else {
        process.env.DATABASE_URL = previousDatabaseUrl
      }
      if (previousRedisUrl === undefined) {
        delete process.env.REDIS_URL
      } else {
        process.env.REDIS_URL = previousRedisUrl
      }
    }
  })

  it('非预置原生插件可在 routers(ctx) 里经 ctx.app.register() 注册并生效', async () => {
    const server = defineServer({
      service: 'smoke-plugin',
      title: 'Smoke Plugin',
      description: '非预置原生插件注册（configure 已删除后的替代路径）',
      version: '1.0.0',
      setup: () => ({}),
      loadConfig: () => ({}),
      services: () => ({}),
      routers: (ctx) => {
        ctx.app.register(smokeDecoratorPlugin)
      },
    })

    const app = await startServer(server, { listen: false, runWorkers: false })

    try {
      // 插件内的装饰器与路由都在同一 `routers` 阶段注册，随 `ready()` 生效
      const response = await app.inject({ method: 'GET', url: '/plugin/decorated' })
      expect(response.statusCode).toBe(200)
      expect(response.json()).toEqual({
        status: 'SUCCESS',
        message: 'ok',
        data: { value: 'smoke-decorated' },
      })
    } finally {
      await app.close()
    }
  })
})
