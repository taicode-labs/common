import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { auth } from '../../../builtin/auth/index.js'
import { rateLimit } from '../../../builtin/rate-limit/index.js'
import { defineRouter } from '../../router.js'
import { defineServer } from '../define.js'
import { createTestServer } from '../../../test-support/test-server.js'
import { defineService, defineStore } from '../../unit/define.js'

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

interface AuthOverridePayload {
  token?: string
  apiKey?: string
}

/** 用 `override: auth` 接管能力：`create` 的返回类型由能力契约推出 */
function createAuthOverride() {
  return defineService({
    name: 'accountAuth',
    override: auth,
    create: () => ({
      async verify(payload: AuthOverridePayload) {
        return { user: { id: `user-${payload.token ?? payload.apiKey}` } }
      },
      async registerPermissionOperations(): Promise<void> {},
    }),
  })
}

describe('能力的 uses 视图', () => {
  it('uses: [auth] / [rateLimit] 读到的都是接管实现（能力键不变）', async () => {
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
      services: [createAuthOverride(), authProbe, limitProbe],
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
    const server = defineServer({ app: identity, stores: [], configs: [], services: [createAuthOverride()], routes: [] })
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
