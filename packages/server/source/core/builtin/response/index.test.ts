import { SystemError, UserError } from '@taicode/common-base'
import Fastify from 'fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { registerSchemaCompilers } from '../schema/index.js'
import { createErrorResponse, createSuccessResponse, errorEnvelopeSchema, registerResponse, responseEnvelopeSchema, successEnvelopeSchema } from './index.js'

import type { FastifyInstance } from 'fastify'

const apps: FastifyInstance[] = []

function createApp(): FastifyInstance {
  const app = Fastify({ logger: false })
  registerSchemaCompilers(app)
  registerResponse(app)
  apps.push(app)
  return app
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()))
})

describe('信封构造', () => {
  it('成功信封固定 status / message', () => {
    expect(createSuccessResponse({ id: 'u_1' })).toEqual({ status: 'SUCCESS', message: 'ok', data: { id: 'u_1' } })
  })

  it('错误信封 data 恒为 null', () => {
    expect(createErrorResponse('INVALID_TOKEN', '凭证无效')).toEqual({ status: 'INVALID_TOKEN', message: '凭证无效', data: null })
  })

  it('成功码由声明决定，错误固定 400 / 500', () => {
    const schema = responseEnvelopeSchema(z.string(), 201)

    expect(Object.keys(schema).sort()).toEqual(['201', '400', '500'])
    expect(schema['201']!.parse({ status: 'SUCCESS', message: 'ok', data: 'x' })).toEqual({ status: 'SUCCESS', message: 'ok', data: 'x' })
    expect(() => schema['400']!.parse({ status: 'X', message: 'm', data: 'not-null' })).toThrow()
  })

  it('成功信封只接受 SUCCESS 状态', () => {
    expect(successEnvelopeSchema(z.string()).safeParse({ status: 'FAILED', message: 'm', data: 'x' }).success).toBe(false)
    expect(errorEnvelopeSchema().safeParse({ status: 'ANY', message: 'm', data: null }).success).toBe(true)
  })
})

describe('registerResponse', () => {
  it('普通载荷包成成功信封', async () => {
    const app = createApp()
    app.get('/ok', async () => ({ id: 'u_1' }))

    const response = await app.inject({ url: '/ok' })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ status: 'SUCCESS', message: 'ok', data: { id: 'u_1' } })
  })

  it('已是信封的载荷不二次包裹', async () => {
    const app = createApp()
    app.get('/envelope', async () => createSuccessResponse('x'))

    const response = await app.inject({ url: '/envelope' })

    expect(response.json()).toEqual({ status: 'SUCCESS', message: 'ok', data: 'x' })
  })

  it('UserError → 400，错误码与文案原样带出', async () => {
    const app = createApp()
    app.get('/user', async () => {
      throw new UserError('INVALID_TOKEN', undefined, '凭证无效')
    })

    const response = await app.inject({ url: '/user' })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ status: 'INVALID_TOKEN', message: '凭证无效', data: null })
  })

  it('UserError 没有文案时回落到系统默认文案', async () => {
    const app = createApp()
    app.get('/user', async () => {
      throw new UserError('INVALID_TOKEN')
    })

    const response = await app.inject({ url: '/user' })

    expect(response.json()).toEqual({ status: 'INVALID_TOKEN', message: '系统错误', data: null })
  })

  it('SystemError → 500', async () => {
    const app = createApp()
    app.get('/system', async () => {
      throw new SystemError('DATABASE_ERROR', undefined, '数据库不可用')
    })

    const response = await app.inject({ url: '/system' })

    expect(response.statusCode).toBe(500)
    expect(response.json()).toEqual({ status: 'DATABASE_ERROR', message: '数据库不可用', data: null })
  })

  it('zod 校验失败 → 400 INVALID_INPUT', async () => {
    const app = createApp()
    app.get('/validated', { schema: { querystring: z.object({ page: z.coerce.number().int().min(1) }) } }, async () => ({ ok: true }))

    const response = await app.inject({ url: '/validated?page=abc' })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ status: 'INVALID_INPUT', data: null })
  })

  it('响应序列化失败 → 500 RESPONSE_SERIALIZATION_ERROR', async () => {
    const app = createApp()
    app.get('/serialize', { schema: { response: { 200: z.object({ n: z.number() }) } } }, async () => ({ n: 'not-a-number' }) as unknown as { n: number })

    const response = await app.inject({ url: '/serialize' })

    expect(response.statusCode).toBe(500)
    expect(response.json()).toMatchObject({ status: 'RESPONSE_SERIALIZATION_ERROR', data: null })
  })

  it('未知异常 → 500 UNKNOWN_ERROR', async () => {
    const app = createApp()
    app.get('/unknown', async () => {
      throw new Error('boom')
    })

    const response = await app.inject({ url: '/unknown' })

    expect(response.statusCode).toBe(500)
    expect(response.json()).toEqual({ status: 'UNKNOWN_ERROR', message: 'boom', data: null })
  })

  it('未命中路由 → 404 NOT_IMPLEMENTED', async () => {
    const app = createApp()

    const response = await app.inject({ url: '/nope' })

    expect(response.statusCode).toBe(404)
    expect(response.json()).toEqual({ status: 'NOT_IMPLEMENTED', message: '接口不存在：GET /nope', data: null })
  })
})
