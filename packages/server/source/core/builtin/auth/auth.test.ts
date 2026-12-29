import { UserError } from '@taicode/common-base'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { defineRouter } from '../../design/router.js'
import { defineServer } from '../../design/server/define.js'
import { createTestServer } from '../../test-support/test-server.js'

import type { AuthConfig } from '../../design/server/auth.js'
import type { AuthVerifyPayload, AuthVerifyResult, RegisterOpenApiPayload } from './index.js'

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

interface AuthState {
  readonly calls: AuthVerifyPayload[]
  readonly registrations: RegisterOpenApiPayload[]
}

/** auth 实现只作为 config 数据传入，不声明成业务 service。 */
function createAuthConfig(state: AuthState) {
  return {
    create: () => ({
      async verify(payload: AuthVerifyPayload): Promise<AuthVerifyResult> {
        state.calls.push(payload)
        const subject = payload.token ?? payload.apiKey
        if (subject === 'bad') {
          throw new UserError('INVALID_TOKEN', undefined, '凭证无效')
        }
        if (subject === 'denied') {
          throw new UserError('AUTH_FAILED', undefined, '权限不足')
        }
        return { user: { id: `user-${subject}` }, token: `rotated-${subject}` }
      },
      async registerOpenApi(payload: RegisterOpenApiPayload): Promise<void> {
        state.registrations.push(payload)
      },
    }),
  } satisfies AuthConfig
}

function createState(): AuthState {
  return { calls: [], registrations: [] }
}

function meRoute() {
  return defineRouter({
    method: 'GET',
    path: '/user/profile/get',
    operationId: 'getSelfUserProfile',
    summary: '当前用户',
    access: 'authenticated',
    response: z.object({ user: z.unknown(), token: z.unknown() }),
    handler: (_request, ctx) => ({ user: ctx.user ?? null, token: ctx.token ?? null }),
  })
}

function userDetailRoute() {
  return defineRouter({
    method: 'GET',
    path: '/user/profile/get/:userId',
    operationId: 'getAnyUserProfile',
    summary: '用户详情',
    access: 'authenticated',
    request: { params: z.object({ userId: z.string() }) },
    response: z.object({ ok: z.boolean() }),
    handler: () => ({ ok: true }),
  })
}

function publicHelloRoute() {
  return defineRouter({
    method: 'GET',
    path: '/hello/get',
    operationId: 'getHello',
    summary: '公开问候',
    access: 'public',
    response: z.object({ user: z.unknown() }),
    handler: (_request, ctx) => ({ user: ctx.user ?? null }),
  })
}

function invalidLegacyRoute() {
  return defineRouter({
    method: 'GET',
    path: '/legacy-user',
    operationId: 'getCurrentUser',
    summary: '非法旧命名',
    access: 'authenticated',
    response: z.object({ ok: z.boolean() }),
    handler: () => ({ ok: true }),
  })
}

function duplicateOperationRoute(path: string) {
  return defineRouter({
    method: 'GET',
    path,
    operationId: 'getSelfUserProfile',
    summary: '重复 operationId',
    access: 'authenticated',
    response: z.object({ ok: z.boolean() }),
    handler: () => ({ ok: true }),
  })
}

describe('auth 配置', () => {
  it('默认实现：缺凭证 → INVALID_TOKEN；有凭证 → AUTH_NOT_CONFIGURED（不允许静默放行）', async () => {
    const server = defineServer({
      modules: {
        stores: [],
        configs: [],
        services: [],
        routes: [meRoute()],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      const missing = await ts.app.inject({ method: 'GET', url: '/user/profile/get' })
      expect(missing.statusCode).toBe(400)
      expect(missing.json()).toMatchObject({ status: 'INVALID_TOKEN', message: '缺少访问凭证' })

      const configured = await ts.app.inject({ method: 'GET', url: '/user/profile/get', headers: { authorization: 'Bearer any' } })
      expect(configured.statusCode).toBe(500)
      expect(configured.json()).toMatchObject({ status: 'AUTH_NOT_CONFIGURED' })
    } finally {
      await ts.app.close()
    }
  })

  it('override 接管后：Bearer / apikey / cookie 都交给实现，身份写回请求', async () => {
    const state = createState()
    const server = defineServer({
      modules: { auth: createAuthConfig(state),
        stores: [],
        configs: [],
        services: [],
        routes: [meRoute(), userDetailRoute()],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      const bearer = await ts.app.inject({ method: 'GET', url: '/user/profile/get', headers: { authorization: 'Bearer unit-token' } })
      expect(bearer.statusCode).toBe(200)
      expect(bearer.json()).toMatchObject({ data: { user: { id: 'user-unit-token' }, token: 'rotated-unit-token' } })
      expect(state.calls[0]).toMatchObject({ token: 'unit-token', apiKey: undefined, service: 'demo', operationId: 'getSelfUserProfile' })

      const apiKey = await ts.app.inject({ method: 'GET', url: '/user/profile/get', headers: { authorization: 'apikey-key-1' } })
      expect(apiKey.json()).toMatchObject({ data: { user: { id: 'user-key-1' } } })
      expect(state.calls[1]).toMatchObject({ apiKey: 'key-1', token: undefined })

      const cookie = await ts.app.inject({ method: 'GET', url: '/user/profile/get', cookies: { taicode_auth: 'cookie-token' } })
      expect(cookie.json()).toMatchObject({ data: { user: { id: 'user-cookie-token' } } })
      expect(state.calls[2]).toMatchObject({ token: 'cookie-token' })

      // 路由参数在 onRequest 就已可读；元信息带 requestId / method / url
      const detail = await ts.app.inject({ method: 'GET', url: '/user/profile/get/42', headers: { authorization: 'Bearer detail-token' } })
      expect(detail.statusCode).toBe(200)
      expect(state.calls[3]).toMatchObject({
        operationId: 'getAnyUserProfile',
        resource: { userId: '42' },
        metadata: { method: 'GET', url: '/user/profile/get/42' },
      })
      expect(state.calls[3]?.metadata?.requestId).toBeTypeOf('string')
    } finally {
      await ts.app.close()
    }
  })

  it('同名 Cookie 有多份时：跳过无效凭证，继续尝试后面的有效值', async () => {
    const state = createState()
    const server = defineServer({
      modules: { auth: createAuthConfig(state),
        stores: [],
        configs: [],
        services: [],
        routes: [meRoute()],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      // 浏览器会同时带上 host-only / 父域等重名 Cookie；旧实现只取第一个 `bad`
      const response = await ts.app.inject({
        method: 'GET',
        url: '/user/profile/get',
        headers: { cookie: 'taicode_auth=bad; taicode_auth=good' },
      })

      expect(response.statusCode).toBe(200)
      expect(response.json()).toMatchObject({ data: { user: { id: 'user-good' }, token: 'rotated-good' } })
      expect(state.calls.map((call) => call.token)).toEqual(['bad', 'good'])
    } finally {
      await ts.app.close()
    }
  })

  it('同名 Cookie 有多份时：权限拒绝不会被后面的 Cookie 掩盖', async () => {
    const state = createState()
    const server = defineServer({
      modules: { auth: createAuthConfig(state),
        stores: [],
        configs: [],
        services: [],
        routes: [meRoute()],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      const response = await ts.app.inject({
        method: 'GET',
        url: '/user/profile/get',
        headers: { cookie: 'taicode_auth=denied; taicode_auth=good' },
      })

      expect(response.statusCode).toBe(400)
      expect(response.json()).toMatchObject({ status: 'AUTH_FAILED', message: '权限不足' })
      // 第一个凭证已经通过认证、只是没有权限：不能再拿第二个身份重试
      expect(state.calls.map((call) => call.token)).toEqual(['denied'])
    } finally {
      await ts.app.close()
    }
  })

  it('公开路由是「可选登录」：无凭证不调用实现，坏凭证按匿名放行', async () => {
    const state = createState()
    const server = defineServer({
      modules: { auth: createAuthConfig(state),
        stores: [],
        configs: [],
        services: [],
        routes: [publicHelloRoute()],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      const anonymous = await ts.app.inject({ method: 'GET', url: '/hello/get' })
      expect(anonymous.statusCode).toBe(200)
      expect(anonymous.json()).toMatchObject({ data: { user: null } })
      expect(state.calls).toHaveLength(0)

      const expired = await ts.app.inject({ method: 'GET', url: '/hello/get', headers: { authorization: 'Bearer bad' } })
      expect(expired.statusCode).toBe(200)
      expect(expired.json()).toMatchObject({ data: { user: null } })
      expect(state.calls).toHaveLength(1)
    } finally {
      await ts.app.close()
    }
  })

  it('公开路由是「可选登录」：同名 Cookie 里有有效值时仍识别身份', async () => {
    const state = createState()
    const server = defineServer({
      modules: { auth: createAuthConfig(state),
        stores: [],
        configs: [],
        services: [],
        routes: [publicHelloRoute()],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      const response = await ts.app.inject({
        method: 'GET',
        url: '/hello/get',
        headers: { cookie: 'taicode_auth=bad; taicode_auth=good' },
      })

      expect(response.statusCode).toBe(200)
      expect(response.json()).toMatchObject({ data: { user: { id: 'user-good' } } })
      expect(state.calls.map((call) => call.token)).toEqual(['bad', 'good'])
    } finally {
      await ts.app.close()
    }
  })

  it('只认固定的 taicode_auth：其它名字（如 token）不参与鉴权', async () => {
    const state = createState()
    const server = defineServer({
      modules: { auth: createAuthConfig(state),
        stores: [],
        configs: [],
        services: [],
        routes: [meRoute()],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      const response = await ts.app.inject({
        method: 'GET',
        url: '/user/profile/get',
        headers: { cookie: 'token=legacy-polluted; taicode_auth=real' },
      })

      expect(response.statusCode).toBe(200)
      expect(response.json()).toMatchObject({ data: { user: { id: 'user-real' } } })
      expect(state.calls.map((call) => call.token)).toEqual(['real'])
    } finally {
      await ts.app.close()
    }
  })

  it('onReady 上报权限目录：operationId + 角色来自声明，系统路由也在内', async () => {
    const state = createState()
    const role = { key: 'demo/basic', name: '基础用户', description: '', global: true } as const
    const server = defineServer({
      modules: { auth: createAuthConfig(state),
        stores: [],
        configs: [],
        services: [],
        routes: [
          defineRouter({
            method: 'GET',
            path: '/hello/get',
            operationId: 'getHello',
            summary: '需要基础角色',
            access: { roles: ['demo/basic'] },
            response: z.object({ ok: z.boolean() }),
            handler: () => ({ ok: true }),
          }),
        ],
      },
      manifest: {
        identity: identity,
        roles: [role, { ...role, name: '被覆盖前的名字' }],
      },
    })
    const ts = await createTestServer(server)

    try {
      expect(state.registrations).toHaveLength(1)
      const payload = state.registrations[0]!
      expect(payload.openapi).toMatchObject({
        'x-service': 'demo',
        info: { version: '1.0.0' },
      })
      // 角色按 key 去重，后者覆盖前者
      expect(payload.roles).toEqual([{ ...role, name: '被覆盖前的名字' }])

      const paths = payload.openapi.paths as Record<string, Record<string, { operationId?: string; 'x-roles'?: string[] }>>
      const operations = Object.values(paths).flatMap(pathItem =>
        Object.values(pathItem).filter((operation): operation is { operationId: string; 'x-roles'?: string[] } => operation?.operationId !== undefined),
      )
      const operationIds = operations.map((operation) => operation.operationId)
      expect(operationIds).toContain('getHello')
      expect(operationIds).toContain('checkHealth')
      expect(operations.find((operation) => operation.operationId === 'getHello')?.['x-roles']).toEqual(['demo/basic'])
    } finally {
      await ts.app.close()
    }
  })

  it('非法 operationId 阻断启动，且不会提交权限目录', async () => {
    const state = createState()
    const server = defineServer({
      modules: { auth: createAuthConfig(state),
        stores: [],
        configs: [],
        services: [],
        routes: [meRoute(), invalidLegacyRoute()],
      },
      manifest: {
        identity: identity,
      },
    })

    await expect(createTestServer(server)).rejects.toThrow(/OpenAPI 权限契约校验失败[\s\S]*CurrentUser/)
    expect(state.registrations).toHaveLength(0)
  })

  it('重复 operationId 阻断启动，且不会提交权限目录', async () => {
    const state = createState()
    const server = defineServer({
      modules: { auth: createAuthConfig(state),
        stores: [],
        configs: [],
        services: [],
        routes: [duplicateOperationRoute('/user/duplicate-a/get'), duplicateOperationRoute('/user/duplicate-b/get')],
      },
      manifest: {
        identity: identity,
      },
    })

    await expect(createTestServer(server)).rejects.toThrow(/operationId 重复 2 次/)
    expect(state.registrations).toHaveLength(0)
  })

  it('service credential 从认证结果写入路由上下文，不能由请求 body 伪造', async () => {
    const server = defineServer({
      modules: { auth: {
          create: () => ({
            async verify(): Promise<AuthVerifyResult> {
              return {
                user: { id: 'service-user' },
                context: { credential: { kind: 'service', serviceName: 'demo' } },
              }
            },
            async registerOpenApi(): Promise<void> {},
          }),
        } satisfies AuthConfig,
        stores: [],
        configs: [],
        services: [],
        routes: [
          defineRouter({
            method: 'POST',
            path: '/auth/context/get',
            operationId: 'getAuthContext',
            summary: '读取认证上下文',
            access: 'authenticated',
            response: z.object({ credential: z.unknown() }),
            handler: (_request, ctx) => ({ credential: ctx.authContext.credential ?? null }),
          }),
        ],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      const response = await ts.app.inject({
        method: 'POST',
        url: '/auth/context/get',
        headers: { authorization: 'Bearer service-token' },
      })
      expect(response.statusCode).toBe(200)
      expect(response.json()).toMatchObject({
        data: { credential: { kind: 'service', serviceName: 'demo' } },
      })
    } finally {
      await ts.app.close()
    }
  })
})
