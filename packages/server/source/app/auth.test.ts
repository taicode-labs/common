import { afterEach, describe, expect, it, vi } from 'vitest'

import { defineServer, startServer } from './entries.js'
import { createAuthMiddleware } from './middleware/auth.js'
import { createContextMiddleware } from './middleware/context.js'

import type { AuthMiddlewareOptions, AuthVerifyInput } from './middleware/auth.js'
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

/** 自定义 verify：把入参收进 `capture`，回填最小 user / token */
function captureVerify(capture: VerifyCapture[]): AuthMiddlewareOptions<unknown, AuthTestConfiguration>['verify'] {
  return async (input) => {
    capture.push(input)
    return { user: { id: 'user-1' }, token: input.token }
  }
}

function createServer(
  configuration: AuthTestConfiguration,
  authOptions: AuthMiddlewareOptions<unknown, AuthTestConfiguration> = {},
) {
  return defineServer({
    service: 'auth',
    title: 'Auth',
    description: 'auth 契约测试',
    version: '1.0.0',
    setup: () => ({}),
    loadConfig: () => configuration,
    middlewares: () => [
      createContextMiddleware(),
      createAuthMiddleware({ registerPermissions: false, ...authOptions }),
    ],
    services: () => ({}),
    routers: (ctx) => {
      ctx.app.get('/widget/with-operation', { schema: listWidgetSchema }, () => ({ ok: true }))
      ctx.app.get('/widget/no-operation', () => ({ ok: true }))
    },
  })
}

async function request(app: FastifyInstance, url: string, headers: Record<string, string> = {}): Promise<void> {
  const response = await app.inject({
    method: 'GET',
    url,
    headers: { authorization: 'Bearer token-1', ...headers },
  })
  expect(response.statusCode).toBe(200)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('auth verify 入参（设计 §5.2.1）', () => {
  it('operation 优先取路由 schema.operationId，未声明时回落 url', async () => {
    const capture: VerifyCapture[] = []
    const app = await startServer(
      createServer(
        { account: { enabled: true, serviceUrl: 'http://account.local' } },
        { verify: captureVerify(capture) },
      ),
      { listen: false, runWorkers: false },
    )

    try {
      await request(app, '/widget/with-operation')
      await request(app, '/widget/no-operation')

      expect(capture.map((input) => input.operation)).toEqual(['listWidget', '/widget/no-operation'])
      expect(capture.map((input) => input.service)).toEqual(['auth', 'auth'])
    } finally {
      await app.close()
    }
  })
})

describe('account serviceUrl 门槛仅作用于内置 verify（设计 §5.2 / §10-18）', () => {
  it('自定义 verify + account 无 serviceUrl 时仍然校验', async () => {
    const capture: VerifyCapture[] = []
    const app = await startServer(
      createServer({ account: { enabled: false } }, { verify: captureVerify(capture) }),
      { listen: false, runWorkers: false },
    )

    try {
      await request(app, '/widget/with-operation')

      expect(capture.map((input) => input.operation)).toEqual(['listWidget'])
    } finally {
      await app.close()
    }
  })

  it('内置 verify + account 无 serviceUrl 时放行（不校验、不发请求）', async () => {
    const fetchStub = vi.fn(async () => {
      throw new Error('should not be called')
    })
    vi.stubGlobal('fetch', fetchStub)

    const app = await startServer(
      createServer({ account: { enabled: false } }),
      { listen: false, runWorkers: false },
    )

    try {
      // 无凭证也 200：无 serviceUrl 时内置 verify 直接放行
      await request(app, '/widget/with-operation', { authorization: '' })

      expect(fetchStub).not.toHaveBeenCalled()
    } finally {
      await app.close()
    }
  })
})
