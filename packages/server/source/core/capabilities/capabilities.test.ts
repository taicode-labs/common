import { UserError } from '@taicode/common-base'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { defineRouter } from '../router.js'
import { defineServer } from '../server.js'
import { createTestServer } from '../test-support/test-server.js'
import { defineService, defineStore } from '../units.js'
import { auth, rateLimit } from './index.js'

import type { AuthVerifyPayload, AuthVerifyResult, RegisterPermissionOperationsPayload } from './index.js'

const ORIGINAL_ENV = { ...process.env }

beforeEach(() => {
  process.env.TEST_DATABASE_URL = 'postgres://user:pass@localhost:5432/app?schema=app_test'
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
  readonly registrations: RegisterPermissionOperationsPayload[]
}

/** 用 `override: auth` 接管能力：`create` 的返回类型由能力契约推出 */
function createAuthOverride(state: AuthState) {
  return defineService({
    name: 'accountAuth',
    override: auth,
    create: () => ({
      async verify(payload: AuthVerifyPayload): Promise<AuthVerifyResult> {
        state.calls.push(payload)
        const subject = payload.token ?? payload.apiKey
        if (subject === 'bad') {
          throw new UserError('INVALID_TOKEN', undefined, '凭证无效')
        }
        return { user: { id: `user-${subject}` }, token: `rotated-${subject}` }
      },
      async registerPermissionOperations(payload: RegisterPermissionOperationsPayload): Promise<void> {
        state.registrations.push(payload)
      },
    }),
  })
}

function createState(): AuthState {
  return { calls: [], registrations: [] }
}

function meRoute() {
  return defineRouter({
    method: 'GET',
    path: '/me',
    operationId: 'getMe',
    summary: '当前用户',
    access: 'authenticated',
    response: z.object({ user: z.unknown(), token: z.unknown() }),
    handler: (_request, ctx) => ({ user: ctx.user ?? null, token: ctx.token ?? null }),
  })
}

function userDetailRoute() {
  return defineRouter({
    method: 'GET',
    path: '/users/:id',
    operationId: 'getUser',
    summary: '用户详情',
    access: 'authenticated',
    request: { params: z.object({ id: z.string() }) },
    response: z.object({ ok: z.boolean() }),
    handler: () => ({ ok: true }),
  })
}

function publicHelloRoute() {
  return defineRouter({
    method: 'GET',
    path: '/hello',
    operationId: 'getHello',
    summary: '公开问候',
    access: 'public',
    response: z.object({ user: z.unknown() }),
    handler: (_request, ctx) => ({ user: ctx.user ?? null }),
  })
}

describe('auth 能力', () => {
  it('默认实现：缺凭证 → INVALID_TOKEN；有凭证 → AUTH_NOT_CONFIGURED（不允许静默放行）', async () => {
    const server = defineServer({ app: identity, stores: [], configs: [], services: [], routes: [meRoute()] })
    const ts = await createTestServer(server)

    try {
      const missing = await ts.app.inject({ method: 'GET', url: '/me' })
      expect(missing.statusCode).toBe(400)
      expect(missing.json()).toMatchObject({ status: 'INVALID_TOKEN', message: '缺少访问凭证' })

      const configured = await ts.app.inject({ method: 'GET', url: '/me', headers: { authorization: 'Bearer any' } })
      expect(configured.statusCode).toBe(500)
      expect(configured.json()).toMatchObject({ status: 'AUTH_NOT_CONFIGURED' })
    } finally {
      await ts.app.close()
    }
  })

  it('override 接管后：Bearer / apikey / cookie 都交给实现，身份写回请求', async () => {
    const state = createState()
    const server = defineServer({ app: identity, stores: [], configs: [], services: [createAuthOverride(state)], routes: [meRoute(), userDetailRoute()] })
    const ts = await createTestServer(server)

    try {
      const bearer = await ts.app.inject({ method: 'GET', url: '/me', headers: { authorization: 'Bearer unit-token' } })
      expect(bearer.statusCode).toBe(200)
      expect(bearer.json()).toMatchObject({ data: { user: { id: 'user-unit-token' }, token: 'rotated-unit-token' } })
      expect(state.calls[0]).toMatchObject({ token: 'unit-token', apiKey: undefined, service: 'demo', operation: 'getMe' })

      const apiKey = await ts.app.inject({ method: 'GET', url: '/me', headers: { authorization: 'apikey-key-1' } })
      expect(apiKey.json()).toMatchObject({ data: { user: { id: 'user-key-1' } } })
      expect(state.calls[1]).toMatchObject({ apiKey: 'key-1', token: undefined })

      const cookie = await ts.app.inject({ method: 'GET', url: '/me', cookies: { token: 'cookie-token' } })
      expect(cookie.json()).toMatchObject({ data: { user: { id: 'user-cookie-token' } } })
      expect(state.calls[2]).toMatchObject({ token: 'cookie-token' })

      // 路由参数在 onRequest 就已可读；元信息带 requestId / method / url
      const detail = await ts.app.inject({ method: 'GET', url: '/users/42', headers: { authorization: 'Bearer detail-token' } })
      expect(detail.statusCode).toBe(200)
      expect(state.calls[3]).toMatchObject({
        operation: 'getUser',
        resource: { id: '42' },
        metadata: { method: 'GET', url: '/users/42' },
      })
      expect(state.calls[3]?.metadata?.requestId).toBeTypeOf('string')
    } finally {
      await ts.app.close()
    }
  })

  it('公开路由是「可选登录」：无凭证不调用实现，坏凭证按匿名放行', async () => {
    const state = createState()
    const server = defineServer({ app: identity, stores: [], configs: [], services: [createAuthOverride(state)], routes: [publicHelloRoute()] })
    const ts = await createTestServer(server)

    try {
      const anonymous = await ts.app.inject({ method: 'GET', url: '/hello' })
      expect(anonymous.statusCode).toBe(200)
      expect(anonymous.json()).toMatchObject({ data: { user: null } })
      expect(state.calls).toHaveLength(0)

      const expired = await ts.app.inject({ method: 'GET', url: '/hello', headers: { authorization: 'Bearer bad' } })
      expect(expired.statusCode).toBe(200)
      expect(expired.json()).toMatchObject({ data: { user: null } })
      expect(state.calls).toHaveLength(1)
    } finally {
      await ts.app.close()
    }
  })

  it('onReady 上报权限目录：operationId + 角色来自声明，系统路由也在内', async () => {
    const state = createState()
    const role = { key: 'account.basic', name: '基础用户', description: '', global: true }
    const server = defineServer({
      app: identity,
      roles: [role, { ...role, name: '被覆盖前的名字' }],
      stores: [],
      configs: [],
      services: [createAuthOverride(state)],
      routes: [
        defineRouter({
          method: 'GET',
          path: '/hello',
          operationId: 'getHello',
          summary: '需要基础角色',
          access: { roles: ['account.basic'] },
          response: z.object({ ok: z.boolean() }),
          handler: () => ({ ok: true }),
        }),
      ],
    })
    const ts = await createTestServer(server)

    try {
      expect(state.registrations).toHaveLength(1)
      const payload = state.registrations[0]!
      expect(payload).toMatchObject({ service: 'demo', version: '1.0.0' })
      // 角色按 key 去重，后者覆盖前者
      expect(payload.roles).toEqual([{ ...role, name: '被覆盖前的名字' }])

      const operationIds = payload.operations.map((operation) => operation.operation)
      expect(operationIds).toContain('getHello')
      expect(operationIds).toContain('healthCheck')
      // 稳定排序：上报顺序不随 swagger 遍历顺序漂移
      expect(operationIds).toEqual([...operationIds].sort())
      expect(payload.operations.find((operation) => operation.operation === 'getHello')?.permissions).toEqual(['account.basic'])
    } finally {
      await ts.app.close()
    }
  })
})

describe('rateLimit 能力', () => {
  function limitedRoute() {
    return defineRouter({
      method: 'GET',
      path: '/limited',
      operationId: 'getLimited',
      summary: '限流接口',
      access: 'public',
      rateLimit: { limit: 2, window: 60, keys: ['ip'] },
      response: z.object({ ok: z.boolean() }),
      handler: () => ({ ok: true }),
    })
  }

  it('默认实现：窗口内超过 limit → TOO_MANY_REQUESTS', async () => {
    const server = defineServer({ app: identity, stores: [], configs: [], services: [], routes: [limitedRoute()] })
    const ts = await createTestServer(server)

    try {
      expect((await ts.app.inject({ method: 'GET', url: '/limited' })).statusCode).toBe(200)
      expect((await ts.app.inject({ method: 'GET', url: '/limited' })).statusCode).toBe(200)

      const over = await ts.app.inject({ method: 'GET', url: '/limited' })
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
    const server = defineServer({ app: identity, stores: [customStore], configs: [], services: [], routes: [limitedRoute()] })
    const ts = await createTestServer(server)

    try {
      await ts.app.inject({ method: 'GET', url: '/limited' })
      await ts.app.inject({ method: 'GET', url: '/limited' })

      expect(hits).toHaveLength(2)
      expect(hits[0]).toMatch(/^demo:ip:/)
    } finally {
      await ts.app.close()
    }
  })
})

describe('能力的 uses 视图', () => {
  it('uses: [auth] / [rateLimit] 读到的都是接管实现（能力键不变）', async () => {
    const state = createState()
    const customStore = defineStore({
      name: 'redisRateLimit',
      override: rateLimit,
      create: () => ({ hit: async () => ({ count: 7, resetAt: 0 }) }),
    })

    const authProbe = defineService({
      name: 'authProbe',
      uses: [auth] as const,
      create: (ctx) => ({ who: async (): Promise<unknown> => (await ctx.services.auth.verify({ token: 'via-uses', service: 'demo' })).user }),
    })
    const limitProbe = defineService({
      name: 'limitProbe',
      uses: [rateLimit] as const,
      create: (ctx) => ({ hit: async (): Promise<number> => (await ctx.stores.rateLimit.hit('probe', 1000)).count }),
    })

    const probeRoute = defineRouter({
      method: 'GET',
      path: '/probe',
      operationId: 'getProbe',
      summary: '能力视图探针',
      access: 'public',
      uses: [authProbe, limitProbe] as const,
      response: z.object({ user: z.unknown(), count: z.number() }),
      handler: async (_request, ctx) => ({ user: await ctx.services.authProbe.who(), count: await ctx.services.limitProbe.hit() }),
    })

    const server = defineServer({
      app: identity,
      stores: [customStore],
      configs: [],
      services: [createAuthOverride(state), authProbe, limitProbe],
      routes: [probeRoute],
    })
    const ts = await createTestServer(server)

    try {
      const response = await ts.app.inject({ method: 'GET', url: '/probe' })

      expect(response.statusCode).toBe(200)
      expect(response.json()).toMatchObject({ data: { user: { id: 'user-via-uses' }, count: 7 } })
    } finally {
      await ts.app.close()
    }
  })
})

describe('能力单元的装配约束', () => {
  /** 只用来验证装配期拒绝：不走完整装配，错误应在 registry 构造阶段抛出 */
  function expectRejected(stores: Parameters<typeof defineServer>[0]['stores'], services: Parameters<typeof defineServer>[0]['services'], pattern: RegExp) {
    const server = defineServer({ app: identity, stores, configs: [], services, routes: [] })
    return expect(createTestServer(server)).rejects.toThrow(pattern)
  }

  it('能力单元不能直接写进层槽位，只能用 override 接管', async () => {
    await expectRejected([rateLimit] as never, [], /不能直接声明能力单元/)
    await expectRejected([], [auth] as never, /不能直接声明能力单元/)
  })

  it('普通单元不能占用能力键', async () => {
    const impostor = defineStore({ name: 'rateLimit', create: () => ({}) })
    await expectRejected([impostor], [], /保留的能力键/)
  })

  it('同一能力只能有一个接管实现', async () => {
    const first = defineStore({ name: 'rateLimitA', override: rateLimit, create: () => ({ hit: async () => ({ count: 1, resetAt: 0 }) }) })
    const second = defineStore({ name: 'rateLimitB', override: rateLimit, create: () => ({ hit: async () => ({ count: 1, resetAt: 0 }) }) })
    await expectRejected([first, second], [], /被多个单元覆盖/)
  })

  it('覆盖单元的名字只作日志标签：视图键仍是能力名', async () => {
    const state = createState()
    const server = defineServer({ app: identity, stores: [], configs: [], services: [createAuthOverride(state)], routes: [] })
    const ts = await createTestServer(server)

    try {
      const services = ts.services as unknown as Record<string, unknown>
      expect(services.accountAuth).toBeUndefined()
      expect(services.auth).toBeDefined()
    } finally {
      await ts.app.close()
    }
  })
})
