import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { defineServer } from './define-server.js'
import { SystemError, UserError } from './errors.js'
import { startServer } from './start-server.js'

import type { FastifySchema } from 'fastify'

/**
 * 错误契约（设计 §5.1 / §8，D7）——**强制、不可配置**。
 *
 * 响应信封 `{ status, message, data }`（错误时 `data: null`，`status` 放错误码字符串）；
 * 映射固定：`UserError`→400 / `SystemError`→500 / zod→400 / 未知→500 / 未匹配路由→404。
 * 文案表 `messages` 仅做码→文案映射，不改信封与状态码。
 */

/** zod validator 由 core 的 `schema` 统一装配，运行时按 zod 校验（类型上仍是 FastifySchema） */
const validatedQuerySchema = {
  querystring: z.object({ count: z.coerce.number().int().min(1) }),
} as unknown as FastifySchema

function createErrorContractServer() {
  return defineServer({
    service: 'error-contract',
    title: 'Error Contract',
    description: 'error contract',
    version: '1.0.0',
    database: false,
    messages: { DATABASE_UNAVAILABLE: '库不可用' },
    loadConfig: () => ({}),
    services: () => ({}),
    routers: (ctx) => {
      ctx.app.get('/ok', () => ({ hello: 'world' }))
      ctx.app.get('/envelope', () => ({ status: 'CUSTOM', message: 'm', data: 1 }))
      ctx.app.get('/user-error', () => {
        throw new UserError('INVALID_TOKEN', undefined, 'token 无效')
      })
      ctx.app.get('/system-error', () => {
        throw new SystemError('DATABASE_UNAVAILABLE', undefined, '数据库不可用')
      })
      ctx.app.get('/system-message-table', () => {
        throw new SystemError('DATABASE_UNAVAILABLE')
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

describe('错误契约（设计 §5.1 / §8）', () => {
  it('成功信封：{ status: SUCCESS, message: ok, data }', async () => {
    const app = await startServer(createErrorContractServer(), { listen: false, runWorkers: false })

    const response = await app.inject({ method: 'GET', url: '/ok' })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ status: 'SUCCESS', message: 'ok', data: { hello: 'world' } })

    await app.close()
  })

  it('已是信封的载荷不被二次包裹', async () => {
    const app = await startServer(createErrorContractServer(), { listen: false, runWorkers: false })

    const response = await app.inject({ method: 'GET', url: '/envelope' })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ status: 'CUSTOM', message: 'm', data: 1 })

    await app.close()
  })

  it('UserError → 400，status 放错误码、data 为 null', async () => {
    const app = await startServer(createErrorContractServer(), { listen: false, runWorkers: false })

    const response = await app.inject({ method: 'GET', url: '/user-error' })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ status: 'INVALID_TOKEN', message: 'token 无效', data: null })

    await app.close()
  })

  it('SystemError → 500', async () => {
    const app = await startServer(createErrorContractServer(), { listen: false, runWorkers: false })

    const response = await app.inject({ method: 'GET', url: '/system-error' })

    expect(response.statusCode).toBe(500)
    expect(response.json()).toEqual({ status: 'DATABASE_UNAVAILABLE', message: '数据库不可用', data: null })

    await app.close()
  })

  it('message 为空时回落到 messages 文案表（不改状态码）', async () => {
    const app = await startServer(createErrorContractServer(), { listen: false, runWorkers: false })

    const response = await app.inject({ method: 'GET', url: '/system-message-table' })

    expect(response.statusCode).toBe(500)
    expect(response.json()).toEqual({ status: 'DATABASE_UNAVAILABLE', message: '库不可用', data: null })

    await app.close()
  })

  it('未知错误 → 500 + UNKNOWN_ERROR', async () => {
    const app = await startServer(createErrorContractServer(), { listen: false, runWorkers: false })

    const response = await app.inject({ method: 'GET', url: '/unknown-error' })

    expect(response.statusCode).toBe(500)
    expect(response.json()).toEqual({ status: 'UNKNOWN_ERROR', message: 'boom', data: null })

    await app.close()
  })

  it('zod 校验失败 → 400（INVALID_INPUT）；通过校验 → 200', async () => {
    const app = await startServer(createErrorContractServer(), { listen: false, runWorkers: false })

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
    const app = await startServer(createErrorContractServer(), { listen: false, runWorkers: false })

    const response = await app.inject({ method: 'GET', url: '/missing' })

    expect(response.statusCode).toBe(404)
    const body = response.json() as { status: string; message: string; data: unknown }
    expect(body.status).toBe('NOT_IMPLEMENTED')
    expect(body.data).toBeNull()
    expect(body.message).toContain('GET /missing')

    await app.close()
  })
})
