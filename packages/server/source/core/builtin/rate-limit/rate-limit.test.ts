import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { defineRouter } from '../../design/router.js'
import { defineServer } from '../../design/server/define.js'
import { createTestServer } from '../../test-support/test-server.js'
import { defineStore } from '../../design/unit/define.js'
import { rateLimit } from './index.js'

const ORIGINAL_ENV = { ...process.env }

beforeEach(() => {
  process.env.DATABASE_URL = 'postgres://user:pass@localhost:5432/app?schema=app_test'
  process.env.ENV = 'test'
  process.env.LOG_LEVEL = 'silent'
  process.env.API_PORT = '0'
})

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

const identity = { service: 'demo', title: 'Demo', version: '1.0.0' }

function limitedRoute() {
  return defineRouter({
    method: 'GET',
    path: '/limited/get',
    operationId: 'getLimited',
    summary: '限流接口',
    access: 'public',
    rateLimit: { limit: 2, window: 60, keys: ['ip'] },
    response: z.object({ ok: z.boolean() }),
    handler: () => ({ ok: true }),
  })
}

describe('rateLimit 能力', () => {
  it('默认实现：窗口内超过 limit → TOO_MANY_REQUESTS', async () => {
    const server = defineServer({
      modules: {
        stores: [],
        configs: [],
        services: [],
        routes: [limitedRoute()],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      expect((await ts.app.inject({ method: 'GET', url: '/limited/get' })).statusCode).toBe(200)
      expect((await ts.app.inject({ method: 'GET', url: '/limited/get' })).statusCode).toBe(200)

      const over = await ts.app.inject({ method: 'GET', url: '/limited/get' })
      expect(over.statusCode).toBe(400)
      expect(over.json()).toMatchObject({ status: 'TOO_MANY_REQUESTS', message: '请求过于频繁' })
    } finally {
      await ts.app.close()
    }
  })

  it('override 接管存储：插件只做取键 / hit / 判定，键带服务前缀', async () => {
    const hits: string[] = []
    const customStore = defineStore({
      name: 'redisRateLimit',
      override: rateLimit,
      create: () => ({
        async hit(key: string, windowMs: number) {
          hits.push(key)
          return { count: 1, resetAt: Date.now() + windowMs }
        },
      }),
    })
    const server = defineServer({
      modules: {
        stores: [customStore],
        configs: [],
        services: [],
        routes: [limitedRoute()],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      await ts.app.inject({ method: 'GET', url: '/limited/get' })
      await ts.app.inject({ method: 'GET', url: '/limited/get' })

      expect(hits).toHaveLength(2)
      expect(hits[0]).toMatch(/^demo:ip:/)
    } finally {
      await ts.app.close()
    }
  })
})
