import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { defineServer } from './define-server.js'
import { generateOpenApi } from './generate-openapi.js'
import { startServer } from './start-server.js'
import { createFakeDatabaseModule } from './test-support.js'

import type { FastifySchema } from 'fastify'

/**
 * `generateOpenApi()`（设计 §3.2 / §8 红线）。
 *
 * 全程**不得要求配置有效**：不 `await loadConfig()`、不要求 `DATABASE_URL` / `REDIS_URL` 有效、
 * 不建连；`database.createClient` 与 `createRedis` 照常执行（规则 A：惰性、构造不建连）。
 * 跳过集：`initConfig` / `clients` / `initLifecycleUnits` / `workers` / `onReady` / `listen`。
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

describe('generateOpenApi（设计 §3.2 红线）', () => {
  it('不调 loadConfig、不要求 DATABASE_URL / REDIS_URL，能出 spec', async () => {
    delete process.env.DATABASE_URL
    delete process.env.REDIS_URL
    let loadConfigCalls = 0
    const fakeDatabase = createFakeDatabaseModule({ connected: false })

    const server = defineServer({
      service: 'openapi-test',
      title: 'OpenAPI Test',
      description: 'openapi description',
      version: '1.2.3',
      database: fakeDatabase,
      loadConfig: () => {
        loadConfigCalls += 1
        return {}
      },
      services: () => ({}),
      routers: (ctx) => {
        ctx.app.get('/widgets', { schema: routeSchema }, () => [])
      },
    })

    const spec = (await generateOpenApi(server)) as unknown as OpenApiSpecShape

    expect(spec.info?.version).toBe('1.2.3')
    expect(loadConfigCalls).toBe(0)
    expect(fakeDatabase.calls.createClient).toBe(1)
    expect(spec.openapi).toBe('3.0.3')
    expect(spec.info).toMatchObject({ title: 'OpenAPI Test', description: 'openapi description', version: '1.2.3' })
    expect(spec.servers).toEqual([{ url: '/' }])
    expect(Object.keys(spec.paths ?? {})).toContain('/widgets')
    expect(Object.keys(spec.components?.securitySchemes ?? {})).toContain('bearerAuth')
  })

  it('跳过集：不跑 clients / initLifecycleUnits / workers / onReady（但跑 services 与 routers）', async () => {
    const calls: string[] = []
    const server = defineServer({
      service: 'openapi-skip-set',
      title: 'OpenAPI Skip Set',
      description: 'skip set',
      version: '1.0.0',
      database: false,
      loadConfig: () => ({}),
      clients: () => {
        calls.push('clients')
        return () => {
          calls.push('clients-dispose')
        }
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
      workers: () => {
        calls.push('workers')
      },
      routers: () => {
        calls.push('routers')
      },
      onReady: () => {
        calls.push('onReady')
      },
    })

    await generateOpenApi(server)

    expect(calls).toEqual(['services', 'routers'])
  })

  it('version 原样进入 spec（必填，无默认值）', async () => {
    const server = defineServer({
      service: 'openapi-default-version',
      title: 'Default Version',
      description: 'default version',
      version: '2.3.4',
      database: false,
      loadConfig: () => ({}),
      services: () => ({}),
      routers: () => undefined,
    })

    const spec = (await generateOpenApi(server)) as unknown as OpenApiSpecShape

    expect(spec.info?.version).toBe('2.3.4')
  })

  it('REDIS_URL 存在时仍不建连（惰性包装，规则 A）', async () => {
    process.env.REDIS_URL = 'redis://127.0.0.1:1/0'
    try {
      const server = defineServer({
        service: 'openapi-redis-lazy',
        title: 'Redis Lazy',
        description: 'redis lazy',
        version: '1.0.0',
        database: false,
        loadConfig: () => ({}),
        services: () => ({}),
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
  it('startServer(server, { listen: false }) 返回原生实例、可 inject，且会调 loadConfig', async () => {
    let loadConfigCalls = 0
    const server = defineServer({
      service: 'openapi-shared-definition',
      title: 'Shared Definition',
      description: 'shared definition',
      version: '1.0.0',
      database: false,
      loadConfig: () => {
        loadConfigCalls += 1
        return {}
      },
      services: () => ({}),
      routers: (ctx) => {
        ctx.app.get('/ping', () => ({ pong: true }))
      },
    })

    const app = await startServer(server, { listen: false, runWorkers: false })

    expect(typeof app.inject).toBe('function')
    const response = await app.inject({ method: 'GET', url: '/ping' })
    expect(response.statusCode).toBe(200)
    expect(loadConfigCalls).toBe(1)

    await app.close()
  })
})
