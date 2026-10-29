import { describe, expect, expectTypeOf, it } from 'vitest'

import { defineServer, startServer } from '../entries.js'
import { defaultMiddlewares } from '../middleware/index.js'

import type { MiddlewareContext, MiddlewareUnit } from '../types.js'

/**
 * 中间件数组序（N1 §1 / §4）。
 *
 * `middlewares(ctx)` 返回**有序数组**，框架**严格按数组序**注册（无键、无枚举、无内置相对顺序魔法）；
 * `rateLimit` **不在**默认预设内。中间件单元是 `{ name?, register(app) }`：**不参与生命周期**。
 */

const fakeMiddlewareContext = {
  app: {},
  log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
  disposer: { add: () => {}, dispose: async () => {} },
  services: {},
  config: {},
} as unknown as MiddlewareContext<unknown, unknown>

describe('ctx 可见性（N1 §2）', () => {
  it('MiddlewareContext 有 app / log / disposer / services / config；没有 resources / env', () => {
    expectTypeOf<MiddlewareContext<unknown, unknown>>().toHaveProperty('app')
    expectTypeOf<MiddlewareContext<unknown, unknown>>().toHaveProperty('services')
    expectTypeOf<MiddlewareContext<unknown, unknown>>().toHaveProperty('config')
    // `disposer` 是所有槽位的标配（不是 services 专属）
    expectTypeOf<MiddlewareContext<unknown, unknown>>().toHaveProperty('disposer')

    // @ts-expect-error 中间件看不到 resources（禁直连数据层）
    void (0 as unknown as MiddlewareContext<unknown, unknown>).resources
    // @ts-expect-error 中间件看不到 env
    void (0 as unknown as MiddlewareContext<unknown, unknown>).env
  })
})

describe('默认预设', () => {
  it('defaultMiddlewares 为 [cors, context, auth]，且不含 rateLimit', () => {
    const units = defaultMiddlewares(fakeMiddlewareContext)

    expect(units.map((unit) => unit.name)).toEqual(['cors', 'context', 'auth'])
    expect(units.map((unit) => unit.name)).not.toContain('rateLimit')
  })
})

describe('数组序即注册序', () => {
  it('严格按数组序执行每一项注册的钩子', async () => {
    const calls: string[] = []
    const makeUnit = (name: string): MiddlewareUnit => ({
      name,
      register: (app) => {
        app.addHook('preValidation', (_request, _reply, done) => {
          calls.push(name)
          done()
        })
      },
    })

    const server = defineServer({
      app: { service: 'middleware-order', title: 'Middleware Order', version: '1.0.0' },
      resources: () => ({}),
      config: () => ({}),
      services: () => ({}),
      middlewares: () => [makeUnit('third'), makeUnit('first'), makeUnit('second')],
      routers: (ctx) => {
        ctx.app.get('/ping', () => ({ pong: true }))
      },
    })

    const app = await startServer(server, { listen: false })
    const response = await app.inject({ method: 'GET', url: '/ping' })

    expect(response.statusCode).toBe(200)
    expect(calls).toEqual(['third', 'first', 'second'])

    await app.close()
  })

  it('ctx.services 与 services 槽位产物是同一个实例（M5 强类型）', async () => {
    const servicesValue = { user: { find: (id: string): string => `user:${id}` } }
    let seen: unknown
    let seenFind: unknown

    const server = defineServer({
      app: { service: 'middleware-services', title: 'Middleware Services', version: '1.0.0' },
      resources: () => ({}),
      config: () => ({}),
      services: () => servicesValue,
      middlewares: (ctx) => {
        seen = ctx.services
        seenFind = ctx.services.user.find
        return []
      },
      routers: (ctx) => {
        ctx.app.get('/ping', () => ({ pong: true }))
      },
    })

    const app = await startServer(server, { listen: false })

    expect(seen).toBe(servicesValue)
    expect(seenFind).toBe(servicesValue.user.find)

    await app.close()
  })

  it('注册的钩子返回 reply → 终止链（后续单元不执行）', async () => {
    const calls: string[] = []
    const server = defineServer({
      app: { service: 'middleware-terminate', title: 'Middleware Terminate', version: '1.0.0' },
      resources: () => ({}),
      config: () => ({}),
      services: () => ({}),
      middlewares: () => [
        {
          name: 'short',
          register: (app) => {
            app.addHook('preValidation', (_request, reply, done) => {
              calls.push('short')
              void reply.status(418).send({ stopped: true })
              done()
            })
          },
        },
        {
          name: 'after',
          register: (app) => {
            app.addHook('preValidation', (_request, _reply, done) => {
              calls.push('after')
              done()
            })
          },
        },
      ],
      routers: (ctx) => {
        ctx.app.get('/ping', () => ({ pong: true }))
      },
    })

    const app = await startServer(server, { listen: false })
    const response = await app.inject({ method: 'GET', url: '/ping' })

    expect(response.statusCode).toBe(418)
    expect(calls).toEqual(['short'])

    await app.close()
  })

  it('出 spec 路径也注册中间件（保证 schema 一致）', async () => {
    const { generateOpenApi } = await import('../entries.js')
    const calls: string[] = []

    const server = defineServer({
      app: { service: 'middleware-openapi', title: 'Middleware OpenApi', version: '1.0.0' },
      resources: () => ({}),
      config: () => ({}),
      services: () => ({}),
      middlewares: () => [
        {
          name: 'probe',
          register: () => {
            calls.push('register:probe')
          },
        },
      ],
      routers: (ctx) => {
        ctx.app.get('/ping', () => ({ pong: true }))
      },
    })

    await generateOpenApi(server)

    expect(calls).toEqual(['register:probe'])
  })
})
