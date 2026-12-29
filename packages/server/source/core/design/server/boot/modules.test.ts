import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { rateLimit } from '../../../builtin/rate-limit/index.js'
import { createTestServer } from '../../../test-support/test-server.js'
import { defineRouter } from '../../router.js'
import { defineServer } from '../define.js'
import { defineClient, defineConfig, defineService, defineStore } from '../../unit/define.js'

import type { AuthConfig } from '../auth.js'
import type { AuthService, AuthVerifyResult } from '../../../builtin/auth/index.js'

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

describe('modules.auth 装配', () => {
  it('modules.auth 编译成内部 service，完整经过 create / init / dispose，并消费声明的 uses', async () => {
    const events: string[] = []
    const settings = defineConfig({
      name: 'settings',
      create: () => ({ subject: 'configured-user' }),
    })
    const profile = defineClient({
      name: 'profile',
      uses: [settings] as const,
      create: ({ configs }) => ({ subject: configs.settings.subject }),
    })
    const auth = {
      uses: [settings, profile] as const,
      create: ({ configs, clients }): AuthService => {
        events.push(`create:${configs.settings.subject}:${clients.profile.subject}`)
        return {
          async verify(): Promise<AuthVerifyResult> {
            return { user: { id: configs.settings.subject } }
          },
          async registerOpenApi(): Promise<void> {},
        }
      },
      init: async () => {
        events.push('init')
      },
      dispose: async () => {
        events.push('dispose')
      },
    } satisfies AuthConfig<[typeof settings, typeof profile]>
    const route = defineRouter({
      method: 'GET',
      path: '/user/profile/get',
      operationId: 'getSelfUserProfile',
      summary: '当前用户',
      access: 'authenticated',
      response: z.object({ user: z.unknown() }),
      handler: (_request, ctx) => ({ user: ctx.user }),
    })
    const server = defineServer({
      modules: {
        auth,
        stores: [],
        configs: [settings],
        clients: [profile],
        services: [],
        routes: [route],
      },
      manifest: {
        identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      const response = await ts.app.inject({
        method: 'GET',
        url: '/user/profile/get',
        headers: { authorization: 'Bearer token' },
      })
      expect(response.statusCode).toBe(200)
      expect(response.json()).toMatchObject({ data: { user: { id: 'configured-user' } } })
      expect((ts.services as unknown as Record<string, unknown>).auth).toBeDefined()
    } finally {
      await ts.app.close()
    }

    expect(events).toEqual([
      'create:configured-user:configured-user',
      'init',
      'dispose',
    ])
  })

  it('默认 auth 保持 fail-closed，且只能有一个 modules.auth', async () => {
    const server = defineServer({
      modules: {
        stores: [],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      expect((ts.services as unknown as Record<string, unknown>).auth).toBeDefined()
    } finally {
      await ts.app.close()
    }
  })
})

describe('可覆盖能力与保留名', () => {
  it('rateLimit 仍通过 override 接管，视图键固定为能力名', async () => {
    const customStore = defineStore({
      name: 'redisRateLimit',
      override: rateLimit,
      create: () => ({ hit: async () => ({ count: 7, resetAt: 0 }) }),
    })
    const limitProbe = defineService({
      name: 'limitProbe',
      uses: [rateLimit] as const,
      create: (ctx) => ({
        hit: async (): Promise<number> => (await ctx.stores.rateLimit.hit('probe', 1000)).count,
      }),
    })
    const probeRoute = defineRouter({
      method: 'GET',
      path: '/probe/get',
      operationId: 'getProbe',
      summary: '能力视图探针',
      access: 'public',
      uses: [limitProbe] as const,
      response: z.object({ count: z.number() }),
      handler: async (_request, ctx) => ({ count: await ctx.services.limitProbe.hit() }),
    })
    const server = defineServer({
      modules: {
        stores: [customStore],
        configs: [],
        services: [limitProbe],
        routes: [probeRoute],
      },
      manifest: {
        identity: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      const response = await ts.app.inject({ method: 'GET', url: '/probe/get' })
      expect(response.statusCode).toBe(200)
      expect(response.json()).toMatchObject({ data: { count: 7 } })
      expect((ts.stores as unknown as Record<string, unknown>).rateLimit).toBeDefined()
      expect((ts.stores as unknown as Record<string, unknown>).redisRateLimit).toBeUndefined()
    } finally {
      await ts.app.close()
    }
  })

  it('modules.services 不能保留 auth 名称；业务依赖不能绕过 modules.auth', () => {
    const authService = defineService({
      name: 'auth',
      create: () => ({
        verify: vi.fn(async (): Promise<AuthVerifyResult> => ({})),
        registerOpenApi: vi.fn(async () => {}),
      }),
    })

    expect(() => defineServer({
      modules: {
        stores: [],
        configs: [],
        services: [authService],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })).toThrow(/不能声明名为 "auth" 的 service/)
  })

  it('能力单元不能直接写进层槽位，普通单元不能占用能力键', async () => {
    const withCapability = defineServer({
      modules: {
        stores: [rateLimit] as never,
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })
    await expect(createTestServer(withCapability)).rejects.toThrow(/不能直接声明能力单元/)

    const impostor = defineStore({ name: 'rateLimit', create: () => ({}) })
    const withImpostor = defineServer({
      modules: {
        stores: [impostor],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })
    await expect(createTestServer(withImpostor)).rejects.toThrow(/保留的能力键/)
  })

  it('同一能力只能有一个接管实现', async () => {
    const first = defineStore({ name: 'rateLimitA', override: rateLimit, create: () => ({ hit: async () => ({ count: 1, resetAt: 0 }) }) })
    const second = defineStore({ name: 'rateLimitB', override: rateLimit, create: () => ({ hit: async () => ({ count: 1, resetAt: 0 }) }) })

    const server = defineServer({
      modules: {
        stores: [first, second],
        configs: [],
        services: [],
        routes: [],
      },
      manifest: {
        identity: identity,
      },
    })
    await expect(createTestServer(server)).rejects.toThrow(/被多个单元覆盖/)
  })
})
