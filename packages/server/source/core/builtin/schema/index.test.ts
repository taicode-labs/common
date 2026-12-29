import Fastify from 'fastify'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { installRouteSchemaGuard, registerSchemaCompilers, createRouterSchema } from './index.js'

import type { RouterSchema } from './index.js'

const meta = {
  operationId: 'listUser',
  summary: '列出用户',
  description: '分页列出用户',
  tags: ['users'],
  roles: [],
  response: {},
}

describe('createRouterSchema', () => {
  it('roles 改名为 x-roles 并拷贝成普通数组', () => {
    const roles = ['demo/basic'] as const
    const schema = createRouterSchema({ ...meta, roles })

    expect(schema['x-roles']).toEqual(['demo/basic'])
    expect(schema['x-roles']).not.toBe(roles)
    expect('roles' in schema).toBe(false)
  })

  it('缺少 operationId 即抛错', () => {
    expect(() => createRouterSchema({ ...meta, operationId: '' })).toThrow('createRouterSchema requires operationId')
  })
})

describe('installRouteSchemaGuard', () => {
  it('缺元信息的路由在注册处就抛错', () => {
    const app = Fastify({ logger: false })
    installRouteSchemaGuard(app)

    expect(() => app.get('/users', async () => 'ok')).toThrow(/缺少 schema\.operationId \/ schema\.summary/)
  })

  it('x-roles 不是数组也抛错', () => {
    const app = Fastify({ logger: false })
    installRouteSchemaGuard(app)
    const schema = { ...meta, 'x-roles': 'demo/basic' } as unknown as RouterSchema

    expect(() => app.get('/users', { schema }, async () => 'ok')).toThrow('schema.x-roles 不是数组')
  })

  it('空数组视为缺少 tags', () => {
    const app = Fastify({ logger: false })
    installRouteSchemaGuard(app)

    expect(() => app.get('/users', { schema: createRouterSchema({ ...meta, tags: [] }) }, async () => 'ok')).toThrow(/缺少 schema\.tags/)
  })

  it('HEAD / OPTIONS 是结构方法，跳过守卫', () => {
    const app = Fastify({ logger: false })
    installRouteSchemaGuard(app)

    expect(() => app.head('/users', async () => 'ok')).not.toThrow()
    expect(() => app.options('/users', async () => 'ok')).not.toThrow()
  })

  it('createRouterSchema 产出的路由通过守卫', () => {
    const app = Fastify({ logger: false })
    installRouteSchemaGuard(app)

    expect(() => app.get('/users', { schema: createRouterSchema(meta) }, async () => 'ok')).not.toThrow()
    expect(app.hasRoute({ method: 'GET', url: '/users' })).toBe(true)
  })
})

describe('registerSchemaCompilers', () => {
  it('按 zod schema 校验请求', async () => {
    const app = Fastify({ logger: false })
    registerSchemaCompilers(app)
    app.get('/users', { schema: { querystring: z.object({ page: z.coerce.number().int().min(1) }) } }, async (request) => request.query)

    const ok = await app.inject({ url: '/users?page=2' })
    const bad = await app.inject({ url: '/users?page=abc' })

    expect(ok.statusCode).toBe(200)
    expect(ok.json()).toEqual({ page: 2 })
    expect(bad.statusCode).toBe(400)
  })
})
