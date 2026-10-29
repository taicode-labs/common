import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { defineServer, startServer } from './entries.js'
import { SystemError, UserError } from './errors.js'

import type { FastifySchema } from 'fastify'

/**
 * 错误契约——**强制、不可配置**。
 *
 * 响应信封 `{ status, message, data }`（错误时 `data: null`，`status` 放错误码字符串）；
 * 映射固定：`UserError`→400（`error.status` 字面量）/ `SystemError`→500 / zod→400 / 未知→500 /
 * 未匹配路由→404。错误只给稳定**码**，文案不归框架。
 */

/** zod validator 由 core 的 `schema` 统一装配，运行时按 zod 校验（类型上仍是 FastifySchema） */
const validatedQuerySchema = {
  querystring: z.object({ count: z.coerce.number().int().min(1) }),
} as unknown as FastifySchema

function createErrorContractServer() {
  return defineServer({
    app: { service: 'error-contract', title: 'Error Contract', version: '1.0.0' },
    resources: () => ({}),
    config: () => ({}),
    services: () => ({}),
    middlewares: () => [],
    routers: (ctx) => {
      ctx.app.get('/ok', () => ({ hello: 'world' }))
      ctx.app.get('/envelope', () => ({ status: 'CUSTOM', message: 'm', data: 1 }))
      ctx.app.get('/user-error', () => {
        throw new UserError('INVALID_TOKEN', undefined, 'token 无效')
      })
      ctx.app.get('/system-error', () => {
        throw new SystemError('DATABASE_UNAVAILABLE', undefined, '数据库不可用')
      })
      ctx.app.get('/unknown-error', () => {
        throw new Error('boom')
      })
      ctx.app.get('/validated', { schema: validatedQuerySchema }, (request) => ({
        count: (request.query as { count: number }).count,
      }))
    },
  })
}

describe('错误契约', () => {
  it('成功信封：{ status: SUCCESS, message: ok, data }', async () => {
    const app = await startServer(createErrorContractServer(), { listen: false })

    const response = await app.inject({ method: 'GET', url: '/ok' })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ status: 'SUCCESS', message: 'ok', data: { hello: 'world' } })

    await app.close()
  })

  it('已是信封的载荷不被二次包裹', async () => {
    const app = await startServer(createErrorContractServer(), { listen: false })

    const response = await app.inject({ method: 'GET', url: '/envelope' })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ status: 'CUSTOM', message: 'm', data: 1 })

    await app.close()
  })

  it('UserError → 400（取 `error.status` 字面量），status 放错误码、data 为 null', async () => {
    const app = await startServer(createErrorContractServer(), { listen: false })

    const response = await app.inject({ method: 'GET', url: '/user-error' })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ status: 'INVALID_TOKEN', message: 'token 无效', data: null })

    await app.close()
  })

  it('SystemError → 500（取 `error.status` 字面量）', async () => {
    const app = await startServer(createErrorContractServer(), { listen: false })

    const response = await app.inject({ method: 'GET', url: '/system-error' })

    expect(response.statusCode).toBe(500)
    expect(response.json()).toEqual({ status: 'DATABASE_UNAVAILABLE', message: '数据库不可用', data: null })

    await app.close()
  })

  it('未知错误 → 500 + UNKNOWN_ERROR', async () => {
    const app = await startServer(createErrorContractServer(), { listen: false })

    const response = await app.inject({ method: 'GET', url: '/unknown-error' })

    expect(response.statusCode).toBe(500)
    expect(response.json()).toEqual({ status: 'UNKNOWN_ERROR', message: 'boom', data: null })

    await app.close()
  })

  it('zod 校验失败 → 400（INVALID_INPUT）；通过校验 → 200', async () => {
    const app = await startServer(createErrorContractServer(), { listen: false })

    const invalid = await app.inject({ method: 'GET', url: '/validated?count=0' })
    expect(invalid.statusCode).toBe(400)
    const invalidBody = invalid.json() as { status: string; message: string; data: unknown }
    expect(invalidBody.status).toBe('INVALID_INPUT')
    expect(invalidBody.data).toBeNull()
    expect(invalidBody.message).toContain('count')

    const valid = await app.inject({ method: 'GET', url: '/validated?count=3' })
    expect(valid.statusCode).toBe(200)
    expect(valid.json()).toEqual({ status: 'SUCCESS', message: 'ok', data: { count: 3 } })

    await app.close()
  })

  it('未匹配路由 → 404 + NOT_IMPLEMENTED', async () => {
    const app = await startServer(createErrorContractServer(), { listen: false })

    const response = await app.inject({ method: 'GET', url: '/missing' })

    expect(response.statusCode).toBe(404)
    const body = response.json() as { status: string; message: string; data: unknown }
    expect(body.status).toBe('NOT_IMPLEMENTED')
    expect(body.data).toBeNull()
    expect(body.message).toContain('GET /missing')

    await app.close()
  })

  it('经 `ctx.registerClassifyError` 注册的分类器生效（→500，错误码 = 分类器返回的 SystemError.type）', async () => {
    const server = defineServer({
      app: { service: 'error-contract-database', title: 'Error Contract Database', version: '1.0.0' },
      resources: (ctx) => {
        ctx.registerClassifyError((error) =>
          error instanceof Error && error.message === 'pg down'
            ? new SystemError('DATABASE_ERROR', { operation: 'query' }, 'pg down')
            : null,
        )
        return {}
      },
      config: () => ({}),
      services: () => ({}),
      middlewares: () => [],
      routers: (ctx) => {
        ctx.app.get('/database-down', () => {
          throw new Error('pg down')
        })
      },
    })

    const app = await startServer(server, { listen: false })
    const response = await app.inject({ method: 'GET', url: '/database-down' })

    expect(response.statusCode).toBe(500)
    expect(response.json()).toEqual({ status: 'DATABASE_ERROR', message: 'pg down', data: null })

    await app.close()
  })

  it('多个分类器按注册顺序求值，首个非 null 命中即短路；未命中则落到下一个', async () => {
    const calls: string[] = []
    const server = defineServer({
      app: { service: 'error-contract-multi', title: 'Error Contract Multi', version: '1.0.0' },
      resources: (ctx) => {
        ctx.registerClassifyError((error) => {
          calls.push('first')
          return error instanceof Error && error.message === 'first hit'
            ? new SystemError('FIRST_ERROR', undefined, 'first hit')
            : null
        })
        ctx.registerClassifyError((error) => {
          calls.push('second')
          return error instanceof Error && error.message === 'second hit'
            ? new SystemError('SECOND_ERROR', undefined, 'second hit')
            : null
        })
        return {}
      },
      config: () => ({}),
      services: () => ({}),
      middlewares: () => [],
      routers: (ctx) => {
        ctx.app.get('/first', () => {
          throw new Error('first hit')
        })
        ctx.app.get('/second', () => {
          throw new Error('second hit')
        })
      },
    })

    const app = await startServer(server, { listen: false })

    calls.length = 0
    const first = await app.inject({ method: 'GET', url: '/first' })
    expect(first.statusCode).toBe(500)
    expect(first.json()).toEqual({ status: 'FIRST_ERROR', message: 'first hit', data: null })
    expect(calls).toEqual(['first']) // 短路：命中首个后不再求值第二个

    calls.length = 0
    const second = await app.inject({ method: 'GET', url: '/second' })
    expect(second.statusCode).toBe(500)
    expect(second.json()).toEqual({ status: 'SECOND_ERROR', message: 'second hit', data: null })
    expect(calls).toEqual(['first', 'second']) // 首个返回 null → 落到第二个

    await app.close()
  })

  it('一个分类器都不注册 → 数据层分支不生效，落 `UNKNOWN_ERROR` 兜底', async () => {
    const server = defineServer({
      app: { service: 'error-contract-none', title: 'Error Contract None', version: '1.0.0' },
      resources: () => ({}),
      config: () => ({}),
      services: () => ({}),
      middlewares: () => [],
      routers: (ctx) => {
        ctx.app.get('/boom', () => {
          throw new Error('boom')
        })
      },
    })

    const app = await startServer(server, { listen: false })
    const response = await app.inject({ method: 'GET', url: '/boom' })

    expect(response.statusCode).toBe(500)
    expect(response.json()).toEqual({ status: 'UNKNOWN_ERROR', message: 'boom', data: null })

    await app.close()
  })

  it('注册的分类器不影响既有分支：`UserError` 仍走 400（分类器只在数据层分支求值）', async () => {
    let classified = 0
    const server = defineServer({
      app: { service: 'error-contract-user', title: 'Error Contract User', version: '1.0.0' },
      resources: (ctx) => {
        ctx.registerClassifyError((error) => {
          classified += 1
          return error instanceof Error ? new SystemError('SHOULD_NOT_HAPPEN', undefined, 'x') : null
        })
        return {}
      },
      config: () => ({}),
      services: () => ({}),
      middlewares: () => [],
      routers: (ctx) => {
        ctx.app.get('/user-error-2', () => {
          throw new UserError('INVALID_TOKEN', undefined, 'token 无效')
        })
      },
    })

    const app = await startServer(server, { listen: false })
    const response = await app.inject({ method: 'GET', url: '/user-error-2' })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ status: 'INVALID_TOKEN', message: 'token 无效', data: null })
    expect(classified).toBe(0) // `UserError` 在分支①命中，分类器根本没被求值

    await app.close()
  })
})
