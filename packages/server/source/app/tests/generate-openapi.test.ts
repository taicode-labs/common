import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { defineServer, generateOpenApi, startServer } from '../entries.js'
import { createRedis } from '../helpers/redis.js'

import type { FastifySchema } from 'fastify'

/**
 * `generateOpenApi()` 红线。
 *
 * 全程**不得要求配置有效**：不跑 `config` 槽位、不要求 `DATABASE_URL` / `REDIS_URL` 有效、不建连；
 * `resources`（只构造不建连）/ `services` / 中间件注册 / 路由注册照常执行。
 * 跳过集：`config` / `initLifecycleUnits` / `listen`。
 */

const routeSchema = {
  querystring: z.object({ name: z.string().optional() }),
} as unknown as FastifySchema

interface OpenApiSpecShape {
  openapi?: string
  info?: { title?: string; description?: string; version?: string }
  servers?: Array<{ url?: string }>
  paths?: Record<string, unknown>
  components?: { securitySchemes?: Record<string, unknown> }
}

describe('generateOpenApi 红线', () => {
  it('不跑 config、不要求 DATABASE_URL / REDIS_URL，能出 spec', async () => {
    delete process.env.DATABASE_URL
    delete process.env.REDIS_URL
    let configCalls = 0

    const server = defineServer({
      app: { service: 'openapi-test', title: 'OpenAPI Test', version: '1.2.3' },
      resources: () => ({ database: { connected: false } }),
      config: () => {
        configCalls += 1
        return {}
      },
      services: () => ({}),
      middlewares: () => [],
      routers: (ctx) => {
        ctx.app.get('/widgets', { schema: routeSchema }, () => [])
      },
    })

    const spec = (await generateOpenApi(server)) as unknown as OpenApiSpecShape

    expect(configCalls).toBe(0)
    expect(spec.openapi).toBe('3.0.3')
    expect(spec.info).toMatchObject({ title: 'OpenAPI Test', version: '1.2.3' })
    // 身份块只有 service / title / version：`info.description` 不再由框架填
    expect(spec.info?.description).toBeUndefined()
    expect(spec.servers).toEqual([{ url: '/' }])
    expect(Object.keys(spec.paths ?? {})).toContain('/widgets')
    expect(Object.keys(spec.components?.securitySchemes ?? {})).toContain('bearerAuth')
  })

  it('跳过集：不跑 config / initLifecycleUnits（但跑 resources / services / 中间件注册 / routers）', async () => {
    const calls: string[] = []
    const server = defineServer({
      app: { service: 'openapi-skip-set', title: 'OpenAPI Skip Set', version: '1.0.0' },
      resources: () => {
        calls.push('resources')
        return {}
      },
      config: () => {
        calls.push('config')
        return {}
      },
      services: () => {
        calls.push('services')
        return {
          a: {
            init: () => {
              calls.push('init:a')
            },
          },
        }
      },
      middlewares: () => [
        {
          name: 'probe',
          register: () => {
            calls.push('register:probe')
          },
        },
      ],
      routers: () => {
        calls.push('routers')
      },
    })

    await generateOpenApi(server)

    expect(calls).toEqual(['resources', 'services', 'register:probe', 'routers'])
  })

  it('REDIS_URL 存在时仍不建连（惰性包装）', async () => {
    process.env.REDIS_URL = 'redis://127.0.0.1:1/0'
    try {
      const server = defineServer({
        app: { service: 'openapi-redis-lazy', title: 'Redis Lazy', version: '1.0.0' },
        // resources 里照常构造 Redis 句柄（惰性包装：不建连、不 ping）
        resources: (ctx): { redis: ReturnType<typeof createRedis> } => ({ redis: createRedis(ctx.env, ctx.log) }),
        config: () => ({}),
        services: () => ({}),
        middlewares: () => [],
        routers: () => undefined,
      })

      const spec = (await generateOpenApi(server)) as unknown as OpenApiSpecShape

      expect(spec.openapi).toBe('3.0.3')
    } finally {
      delete process.env.REDIS_URL
    }
  })
})

describe('startServer 与 generateOpenApi 共用同一份定义', () => {
  it('startServer(server, { listen: false }) 返回原生实例、可 inject，且会跑 config', async () => {
    let configCalls = 0
    const server = defineServer({
      app: { service: 'openapi-shared-definition', title: 'Shared Definition', version: '1.0.0' },
      resources: () => ({}),
      config: () => {
        configCalls += 1
        return {}
      },
      services: () => ({}),
      middlewares: () => [],
      routers: (ctx) => {
        ctx.app.get('/ping', () => ({ pong: true }))
      },
    })

    const app = await startServer(server, { listen: false })

    expect(typeof app.inject).toBe('function')
    const response = await app.inject({ method: 'GET', url: '/ping' })
    expect(response.statusCode).toBe(200)
    expect(configCalls).toBe(1)

    await app.close()
  })
})
