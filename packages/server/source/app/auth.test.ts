import { describe, expect, it } from 'vitest'

import { defineServer, startServer } from './entries.js'
import { createAuthMiddleware } from './middleware/auth.js'
import { createContextMiddleware } from './middleware/context.js'

import type { AuthVerifyInput } from './middleware/auth.js'
import type { FastifyInstance, FastifySchema } from 'fastify'

/**
 * `auth` 中间件契约（设计 §5.2 / §5.2.1）。
 *
 * 用自定义 `verify` 捕获实际入参：不联网、不依赖 account，直接断言中间件填入的字段。
 */

interface AuthTestConfiguration {
  account?: { enabled?: boolean; serviceUrl?: string }
}

/** 中间件补齐 `service` 后传给 `verify` 的入参 */
type VerifyCapture = AuthVerifyInput & { service: string }

const listWidgetSchema = { operationId: 'listWidget' } as unknown as FastifySchema

function createServer(configuration: AuthTestConfiguration, capture: VerifyCapture[]) {
  return defineServer({
    service: 'auth',
    title: 'Auth',
    description: 'auth 契约测试',
    version: '1.0.0',
    setup: () => ({}),
    loadConfig: () => configuration,
    middlewares: () => [
      createContextMiddleware(),
      createAuthMiddleware({
        // 自注册在此无关；关掉以聚焦 verify 入参
        registerPermissions: false,
        verify: async (input) => {
          capture.push(input)
          return { user: { id: 'user-1' }, token: input.token }
        },
      }),
    ],
    services: () => ({}),
    routers: (ctx) => {
      ctx.app.get('/widget/with-operation', { schema: listWidgetSchema }, () => ({ ok: true }))
      ctx.app.get('/widget/no-operation', () => ({ ok: true }))
    },
  })
}

async function request(app: FastifyInstance, url: string): Promise<void> {
  const response = await app.inject({ method: 'GET', url, headers: { authorization: 'Bearer token-1' } })
  expect(response.statusCode).toBe(200)
}

describe('auth verify 入参（设计 §5.2.1）', () => {
  it('operation 优先取路由 schema.operationId，未声明时回落 url', async () => {
    const capture: VerifyCapture[] = []
    const app = await startServer(
      createServer({ account: { enabled: true, serviceUrl: 'http://account.local' } }, capture),
      { listen: false, runWorkers: false },
    )

    try {
      await request(app, '/widget/with-operation')
      await request(app, '/widget/no-operation')

      expect(capture.map((input) => input.operation)).toEqual(['listWidget', '/widget/no-operation'])
    } finally {
      await app.close()
    }
  })
})
