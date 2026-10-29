import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { defineServer, generateOpenApi, startServer } from '../entries.js'
import { SystemError, UserError } from '../errors.js'
import { defaultMiddlewares } from '../middleware/index.js'
import { createCache, createRedis } from '../helpers/redis.js'

import type { RedisCache } from '../../redis-cache/index.js'
import type { RedisHandle } from '../types.js'
import type { FastifySchema } from 'fastify'

/**
 * 端到端冒烟：**真实装配路径**，不依赖任何外部服务。
 *
 * 只走公开入口 `defineServer` / `startServer` / `generateOpenApi`，用一个「像真项目」的最小
 * 服务器验证：
 *
 * 1. `services` 的 `init` 顺序 = 对象**声明序**，`dispose` = **逆序**；
 * 2. 配置经 `config(ctx)` 从资源（假库）读，消费点经 `ctx.config`（services）/ 穿过 services（routers）；
 * 3. HTTP 契约：信封、`UserError`→400、`SystemError`→500、未匹配路由→404、`x-request-id` 回吐；
 * 4. 同一份 `Server` 定义再喂给 `generateOpenApi`：**不跑 config**、不重跑 init、能出 spec。
 */

interface SmokeConfiguration {
  siteName: string
  currency: string
}

interface SmokeDatabaseClient {
  readSystemConfiguration(): Promise<SmokeConfiguration>
}

interface SmokeResources {
  database: SmokeDatabaseClient
  redis: RedisHandle | undefined
  cache: RedisCache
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
    const counters = { readConfiguration: 0, disposeDatabase: 0 }

    const database: SmokeDatabaseClient = {
      readSystemConfiguration: async () => {
        counters.readConfiguration += 1
        return { siteName: 'taicode-smoke', currency: 'CNY' }
      },
    }

    try {
      const server = defineServer({
        app: { service: 'smoke', title: 'Smoke Service', version: '1.4.0' },
        resources: (ctx): SmokeResources => {
          const redis = createRedis(ctx.env, ctx.log)
          return {
            // 构造但不建连；出 spec 路径也会构造
            database,
            redis,
            cache: createCache({ env: ctx.env, prefix: 'smoke', redis, log: ctx.log }),
          }
        },
        config: async ({ resources }) => {
          const configuration = await resources.database.readSystemConfiguration()
          return { siteName: configuration.siteName, currency: configuration.currency }
        },
        // 声明序即启动序（services 之间不得相互依赖）
        services: (ctx) => {
          return {
            // routers 拿不到 resources / config，只能穿过 service
            // 配置一律在**调用期**现读：构造期不得读配置（出 spec 路径不跑 config 槽位）
            configuration: {
              readSiteName: () => ctx.config.siteName,
              readCurrency: () => ctx.config.currency,
            },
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
            databaseLifecycle: {
              dispose: () => {
                counters.disposeDatabase += 1
              },
            },
          }
        },
        // 默认预设 [cors, context, auth]
        middlewares: (ctx) => defaultMiddlewares(ctx),
        routers: (ctx) => {
          ctx.app.get('/ledger/summary', { schema: summarySchema }, () => ({
            siteName: ctx.services.configuration.readSiteName(),
            currency: ctx.services.configuration.readCurrency(),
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

      // ── 装配期：声明序 init ────────────────────────────────────────────
      expect(lifecycleEvents).toEqual(['init:ledger', 'init:repository', 'init:mailer'])
      expect(counters.readConfiguration).toBe(1)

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
        expect(notFoundResponse.headers['x-request-id']).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
        )
        expect(notFoundResponse.json()).not.toHaveProperty('requestId')
      } finally {
        await app.close()
      }

      // ── 关闭：services 逆序 dispose ─────────────────────────────────────
      expect(lifecycleEvents).toEqual([
        'init:ledger',
        'init:repository',
        'init:mailer',
        'dispose:mailer',
        'dispose:repository',
        'dispose:ledger',
      ])
      expect(counters.disposeDatabase).toBe(1)

      // ── 同一份定义 → generateOpenApi：不跑 config、不重跑 init ──────────
      const spec = (await generateOpenApi(server)) as unknown as {
        openapi?: string
        info?: { title?: string; version?: string }
        paths?: Record<string, unknown>
      }

      expect(counters.readConfiguration).toBe(1)
      expect(lifecycleEvents).toHaveLength(6)
      expect(spec.openapi).toBe('3.0.3')
      expect(spec.info).toMatchObject({ title: 'Smoke Service', version: '1.4.0' })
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
    const smokeDecoratorPlugin = async (app: import('fastify').FastifyInstance): Promise<void> => {
      app.decorate('smokeDecorator', (): string => 'smoke-decorated')
      app.get('/plugin/decorated', () => ({
        value: (app as unknown as { smokeDecorator: () => string }).smokeDecorator(),
      }))
    }

    const server = defineServer({
      app: { service: 'smoke-plugin', title: 'Smoke Plugin', version: '1.0.0' },
      resources: () => ({}),
      config: () => ({}),
      services: () => ({}),
      middlewares: () => [],
      routers: (ctx) => {
        void ctx.app.register(smokeDecoratorPlugin)
      },
    })

    const app = await startServer(server, { listen: false })

    try {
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
