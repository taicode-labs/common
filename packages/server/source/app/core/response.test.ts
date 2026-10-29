import Fastify from 'fastify'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { SystemError, UserError } from '../errors.js'
import { registerResponse } from './response.js'
import { registerSchema } from './schema.js'

import type { FastifyInstance } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'

/**
 * 响应信封与错误契约（设计 §5.1 / §8，错误契约 D7）。
 *
 * - 成功：`{ status: 'SUCCESS', message: 'ok', data }`（`preSerialization` 统一包裹）；
 * - 错误：`{ status: <错误码字符串>, message, data: null }`；
 * - 固定分支：`UserError`→400 / `SystemError`→500 / zod→400 / 序列化→500 / 资源分类器→500 / 未知→500；
 * - 404 → `NOT_IMPLEMENTED`；
 * - 文案不归框架（`error.message` 为空时才兜底）。
 */

interface Envelope {
  status: string
  message: string
  data: unknown
}

function createApp(classifyResourceError?: (error: unknown) => SystemError | null): FastifyInstance {
  const app = Fastify()
  registerSchema(app)
  registerResponse(app, { classifyResourceError })
  return app
}

async function get(app: FastifyInstance, url = '/'): Promise<{ code: number; body: Envelope }> {
  const response = await app.inject({ method: 'GET', url })
  return { code: response.statusCode, body: response.json() as Envelope }
}

describe('成功信封', () => {
  it('普通载荷被包裹为 { status, message, data }', async () => {
    const app = createApp()
    app.get('/plain', () => ({ id: 1 }))

    const { code, body } = await get(app, '/plain')

    expect(code).toBe(200)
    expect(body).toEqual({ status: 'SUCCESS', message: 'ok', data: { id: 1 } })
  })

  it('数组载荷同样包裹（不只是对象）', async () => {
    const app = createApp()
    app.get('/list', () => [1, 2])

    expect((await get(app, '/list')).body).toEqual({ status: 'SUCCESS', message: 'ok', data: [1, 2] })
  })

  it('裸字符串载荷：Fastify 以 text/plain 原样回吐，不进信封（现状，见报告判断点）', async () => {
    const app = createApp()
    app.get('/text', () => 'hello')

    const response = await app.inject({ method: 'GET', url: '/text' })

    expect(response.headers['content-type']).toContain('text/plain')
    expect(response.body).toBe('hello')
  })

  it('已是信封的载荷不再二次包裹', async () => {
    const app = createApp()
    app.get('/envelope', () => ({ status: 'CUSTOM', message: 'done', data: 1 }))

    expect((await get(app, '/envelope')).body).toEqual({ status: 'CUSTOM', message: 'done', data: 1 })
  })
})

describe('404', () => {
  it('未匹配路由 → 404 + NOT_IMPLEMENTED（带方法 / 路径）', async () => {
    const app = createApp()

    const { code, body } = await get(app, '/missing')

    expect(code).toBe(404)
    expect(body.status).toBe('NOT_IMPLEMENTED')
    expect(body.data).toBeNull()
    expect(body.message).toContain('/missing')
  })
})

describe('错误分支', () => {
  it('UserError → 400，status = error.type，message = error.message', async () => {
    const app = createApp()
    app.get('/user-error', () => {
      throw new UserError('USER_NOT_FOUND', undefined, '用户不存在')
    })

    const { code, body } = await get(app, '/user-error')

    expect(code).toBe(400)
    expect(body).toEqual({ status: 'USER_NOT_FOUND', message: '用户不存在', data: null })
  })

  it('SystemError → 500，status = error.type', async () => {
    const app = createApp()
    app.get('/system-error', () => {
      throw new SystemError('DATABASE_DOWN', undefined, '数据库不可用')
    })

    const { code, body } = await get(app, '/system-error')

    expect(code).toBe(500)
    expect(body).toEqual({ status: 'DATABASE_DOWN', message: '数据库不可用', data: null })
  })

  it('错误 message 为空 → 兜底文案（不把空串透给前端）', async () => {
    const app = createApp()
    app.get('/empty', () => {
      throw new SystemError('EMPTY')
    })

    const { body } = await get(app, '/empty')

    expect(body.message).toBe('系统错误')
  })

  it('zod 校验失败 → 400 + INVALID_INPUT', async () => {
    const app = createApp().withTypeProvider<ZodTypeProvider>()
    app.post(
      '/validated',
      { schema: { body: z.object({ name: z.string() }) } },
      (request) => request.body,
    )

    const response = await app.inject({ method: 'POST', url: '/validated', payload: { name: 1 } })
    const body = response.json() as Envelope

    expect(response.statusCode).toBe(400)
    expect(body.status).toBe('INVALID_INPUT')
    expect(body.data).toBeNull()
  })

  it('资源分类器认领 → 500，status = 分类器给出的 type', async () => {
    const app = createApp((error) =>
      (error as { kind?: string }).kind === 'resource' ? new SystemError('RESOURCE_BROKEN', undefined, '资源坏了') : null,
    )
    app.get('/resource', () => {
      throw Object.assign(new Error('boom'), { kind: 'resource' })
    })

    const { code, body } = await get(app, '/resource')

    expect(code).toBe(500)
    expect(body).toEqual({ status: 'RESOURCE_BROKEN', message: '资源坏了', data: null })
  })

  it('没有分类器 / 分类器不认领 → 500 + UNKNOWN_ERROR', async () => {
    const app = createApp(() => null)
    app.get('/unknown', () => {
      throw new Error('unexpected')
    })

    const { code, body } = await get(app, '/unknown')

    expect(code).toBe(500)
    expect(body).toEqual({ status: 'UNKNOWN_ERROR', message: 'unexpected', data: null })
  })

  it('未知错误 message 为空 → 500 + UNKNOWN_ERROR + 兜底文案', async () => {
    const app = createApp()
    app.get('/blank', () => {
      throw new Error('')
    })

    const { code, body } = await get(app, '/blank')

    expect(code).toBe(500)
    expect(body).toEqual({ status: 'UNKNOWN_ERROR', message: '系统错误', data: null })
  })

  it('响应序列化失败 → 500 + RESPONSE_SERIALIZATION_ERROR', async () => {
    const app = createApp().withTypeProvider<ZodTypeProvider>()
    app.get('/bad-response', { schema: { response: { 200: z.object({ id: z.string() }) } } }, () => {
      return { id: 123 } as never
    })

    const { code, body } = await get(app, '/bad-response')

    expect(code).toBe(500)
    expect(body.status).toBe('RESPONSE_SERIALIZATION_ERROR')
    expect(body.data).toBeNull()
  })
})
