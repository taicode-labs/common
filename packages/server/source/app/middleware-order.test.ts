import { describe, expect, expectTypeOf, it } from 'vitest'

import { defineServer } from './define-server.js'
import { defaultMiddlewares } from './middleware/index.js'
import { startServer } from './start-server.js'

import type { MiddlewareContext, MiddlewareUnit, ServiceContext } from './types.js'

/**
 * 中间件数组序（设计 §4.2 / §5.2）。
 *
 * `middlewares` 返回**有序数组**，框架**严格按数组序**注册（无键、无枚举、无内置相对顺序魔法）；
 * 省略时用默认预设 `defaultMiddlewares(ctx)` = `[cors, context, auth]`；`rateLimit` **不在**预设内。
 */

const fakeServiceContext = {} as unknown as ServiceContext<unknown, unknown>

describe('默认预设（设计 §5.2）', () => {
  it('defaultMiddlewares 为 [cors, context, auth]，且不含 rateLimit', () => {
    const units = defaultMiddlewares(fakeServiceContext)

    expect(units.map((unit) => unit.name)).toEqual(['cors', 'context', 'auth'])
    expect(units.map((unit) => unit.name)).not.toContain('rateLimit')
  })
})

describe('数组序即注册序（设计 §4.2）', () => {
  it('严格按数组序执行每一项的 handle', async () => {
    const calls: string[] = []
    const makeUnit = (name: string): MiddlewareUnit => ({
      name,
      handle: (_input, next) => {
        calls.push(name)
        return next()
      },
    })

    const server = defineServer({
      service: 'middleware-order',
      title: 'Middleware Order',
      description: 'middleware order',
      version: '1.0.0',
      database: false,
      loadConfig: () => ({}),
      services: () => ({}),
      middlewares: () => [makeUnit('third'), makeUnit('first'), makeUnit('second')],
      routers: (ctx) => {
        ctx.app.get('/ping', () => ({ pong: true }))
      },
    })

    const app = await startServer(server, { listen: false, runWorkers: false })
    const response = await app.inject({ method: 'GET', url: '/ping' })

    expect(response.statusCode).toBe(200)
    expect(calls).toEqual(['third', 'first', 'second'])

    await app.close()
  })

  it('handle 收到标准请求 / 响应视图，并与 services 共用同一 ctx 实例（D2 / D6）', async () => {
    const seen: Record<string, unknown> = {}
    let servicesCtx: unknown
    const server = defineServer({
      service: 'middleware-view',
      title: 'Middleware View',
      description: 'middleware view',
      version: '1.0.0',
      database: false,
      loadConfig: () => ({}),
      services: (ctx) => {
        servicesCtx = ctx
        return {}
      },
      middlewares: () => [
        {
          name: 'probe',
          handle: (input, next) => {
            seen.method = input.request.method
            seen.url = input.request.url
            seen.requestId = input.request.requestId
            seen.ctxSharedWithServices = (input.ctx as unknown) === servicesCtx
            seen.replyHeader = typeof input.reply.header
            return next()
          },
        },
      ],
      routers: (ctx) => {
        ctx.app.get('/ping', () => ({ pong: true }))
      },
    })

    const app = await startServer(server, { listen: false, runWorkers: false })
    await app.inject({ method: 'GET', url: '/ping', headers: { 'x-request-id': 'mid-1' } })

    expect(seen.method).toBe('GET')
    expect(seen.url).toBe('/ping')
    expect(seen.requestId).toBe('mid-1')
    expect(seen.ctxSharedWithServices).toBe(true)
    expect(seen.replyHeader).toBe('function')
    // 类型层投影：中间件 ctx 不含 `app`（设计 §6 `MiddlewareContext = Omit<ServiceContext, 'app'>`）
    expectTypeOf<MiddlewareContext<unknown, unknown>>().not.toHaveProperty('app')

    await app.close()
  })

  it('handle 返回而不调用 next → 终止链（后续单元不执行）', async () => {
    const calls: string[] = []
    const server = defineServer({
      service: 'middleware-terminate',
      title: 'Middleware Terminate',
      description: 'middleware terminate',
      version: '1.0.0',
      database: false,
      loadConfig: () => ({}),
      services: () => ({}),
      middlewares: () => [
        {
          name: 'short',
          handle: (input) => {
            calls.push('short')
            input.reply.status(418).send({ stopped: true })
          },
        },
        {
          name: 'after',
          handle: (_input, next) => {
            calls.push('after')
            return next()
          },
        },
      ],
      routers: (ctx) => {
        ctx.app.get('/ping', () => ({ pong: true }))
      },
    })

    const app = await startServer(server, { listen: false, runWorkers: false })
    const response = await app.inject({ method: 'GET', url: '/ping' })

    expect(response.statusCode).toBe(418)
    expect(response.json()).toEqual({ status: 'SUCCESS', message: 'ok', data: { stopped: true } })
    expect(calls).toEqual(['short'])

    await app.close()
  })
})
