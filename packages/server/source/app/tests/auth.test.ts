import { afterEach, describe, expect, it, vi } from 'vitest'

import { defineServer, startServer } from '../entries.js'
import { createAuthMiddleware } from '../middleware/auth.js'
import { createContextMiddleware } from '../middleware/context.js'

import type { AuthMiddlewareOptions, AuthVerifyInput } from '../middleware/auth.js'
import type { FastifyInstance, FastifySchema } from 'fastify'

/**
 * `auth` 中间件契约。
 *
 * 用自定义 `verify` 捕获实际入参：不联网、不依赖 account，直接断言中间件填入的字段。
 */

interface AuthTestConfiguration {
  account?: { enabled?: boolean; serviceUrl?: string }
}

/** 中间件补齐 `service` 后传给 `verify` 的入参 */
type VerifyCapture = AuthVerifyInput & { service: string }

const listWidgetSchema = { operationId: 'listWidget' } as unknown as FastifySchema
const widgetDetailSchema = { operationId: 'getWidgetDetail' } as unknown as FastifySchema

type AuthOptions = AuthMiddlewareOptions<AuthTestConfiguration, Record<string, never>>
type AuthVerify = AuthOptions['verify']

function captureVerify(capture: VerifyCapture[]): AuthVerify {
  return async (input) => {
    capture.push(input)
    return { user: { id: 'user-1' }, token: input.token }
  }
}

function createServer(configuration: AuthTestConfiguration, authOptions: AuthOptions = {}) {
  return defineServer({
    app: { service: 'auth', title: 'Auth', version: '1.0.0' },
    resources: () => ({}),
    config: () => configuration,
    services: () => ({}),
    middlewares: (ctx) => [
      createContextMiddleware(),
      createAuthMiddleware(ctx, { registerPermissions: false, ...authOptions }),
    ],
    routers: (ctx) => {
      ctx.app.get('/widget/with-operation', { schema: listWidgetSchema }, () => ({ ok: true }))
      ctx.app.get('/widget/no-operation', () => ({ ok: true }))
      ctx.app.get('/widget/:id/detail', { schema: widgetDetailSchema }, () => ({ ok: true }))
    },
  })
}

const bearerToken = ['Bearer', 'token-1'].join(' ')

async function request(app: FastifyInstance, url: string, headers: Record<string, string> = {}): Promise<void> {
  const response = await app.inject({
    method: 'GET',
    url,
    headers: { authorization: bearerToken, ...headers },
  })
  expect(response.statusCode).toBe(200)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('auth verify 入参', () => {
  it('operation 优先取路由 schema.operationId，未声明时回落 url；service 取身份块', async () => {
    const capture: VerifyCapture[] = []
    const app = await startServer(
      createServer(
        { account: { enabled: true, serviceUrl: 'http://account.local' } },
        { verify: captureVerify(capture) },
      ),
      { listen: false },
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

describe('resource / metadata', () => {
  it('resource 取路由参数、metadata 填请求元信息', async () => {
    const capture: VerifyCapture[] = []
    const app = await startServer(
      createServer(
        { account: { enabled: true, serviceUrl: 'http://account.local' } },
        { verify: captureVerify(capture) },
      ),
      { listen: false },
    )

    try {
      await request(app, '/widget/w-9/detail', { 'user-agent': 'auth-test-agent' })

      const input = capture[0]
      expect(input.resource).toEqual({ id: 'w-9' })
      expect(input.metadata).toMatchObject({
        method: 'GET',
        url: '/widget/w-9/detail',
        userAgent: 'auth-test-agent',
      })
      expect(typeof input.metadata?.requestId).toBe('string')
      expect(typeof input.metadata?.ip).toBe('string')
    } finally {
      await app.close()
    }
  })

  it('内置 verify 的 POST body 一并带上 resource 与 metadata', async () => {
    interface VerifyRequestBody {
      operation?: string
      resource?: Record<string, unknown>
      metadata?: Record<string, unknown>
    }

    const requests: Array<{ url: string; body?: VerifyRequestBody }> = []
    const fetchStub = vi.fn(async (input: string | URL, init?: RequestInit) => {
      requests.push({
        url: typeof input === 'string' ? input : input.toString(),
        body: init?.body ? (JSON.parse(String(init.body)) as VerifyRequestBody) : undefined,
      })
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: 'SUCCESS', data: { user: { id: 'u' }, token: 'token-1' } }),
      }
    })
    vi.stubGlobal('fetch', fetchStub)

    const app = await startServer(
      createServer({ account: { enabled: true, serviceUrl: 'http://account.local' } }),
      { listen: false },
    )

    try {
      await request(app, '/widget/w-9/detail', { 'user-agent': 'auth-test-agent' })

      expect(requests).toHaveLength(1)
      expect(requests[0].url).toBe('http://account.local/gateway/verify')
      expect(requests[0].body?.operation).toBe('getWidgetDetail')
      expect(requests[0].body?.resource).toEqual({ id: 'w-9' })
      expect(requests[0].body?.metadata).toMatchObject({
        method: 'GET',
        url: '/widget/w-9/detail',
        userAgent: 'auth-test-agent',
      })
    } finally {
      await app.close()
    }
  })
})

describe('account serviceUrl 门槛仅作用于内置 verify', () => {
  it('自定义 verify + account 无 serviceUrl 时仍然校验', async () => {
    const capture: VerifyCapture[] = []
    const app = await startServer(
      createServer({ account: { enabled: false } }, { verify: captureVerify(capture) }),
      { listen: false },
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

    const app = await startServer(createServer({ account: { enabled: false } }), { listen: false })

    try {
      // 无凭证也 200：无 serviceUrl 时内置 verify 直接放行
      await request(app, '/widget/with-operation', { authorization: '' })

      expect(fetchStub).not.toHaveBeenCalled()
    } finally {
      await app.close()
    }
  })

  it('跳过 docPath / OPTIONS / NoLoginRequired（默认 skip）', async () => {
    const capture: VerifyCapture[] = []
    const app = await startServer(
      createServer(
        { account: { enabled: true, serviceUrl: 'http://account.local' } },
        { verify: captureVerify(capture) },
      ),
      { listen: false },
    )

    try {
      const optionsResponse = await app.inject({ method: 'OPTIONS', url: '/widget/with-operation' })
      expect(optionsResponse.statusCode).not.toBe(500)
      expect(capture).toHaveLength(0)
    } finally {
      await app.close()
    }
  })
})
