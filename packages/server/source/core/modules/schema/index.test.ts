import Fastify from 'fastify'
import { describe, expect, it } from 'vitest'

import { installRouteSchemaGuard, registerSchema, routerSchema } from './index.js'

const FULL_SCHEMA = {
  operationId: 'listUser',
  summary: '列表',
  description: '分页列出用户',
  tags: ['用户'],
}

function buildApp() {
  const app = Fastify()
  registerSchema(app)
  installRouteSchemaGuard(app)
  return app
}

describe('installRouteSchemaGuard', () => {
  it('声明完整 schema 的路由通过（含 Fastify 自动派生的 HEAD）', async () => {
    const app = buildApp()
    app.get('/user', { schema: FULL_SCHEMA }, async () => ({ ok: true }))

    await expect(app.ready()).resolves.toBeDefined()
    await app.close()
  })

  it('缺少 schema 时在注册处即抛错（不等启动）', async () => {
    const app = buildApp()

    expect(() => app.get('/user', async () => ({ ok: true }))).toThrow(/GET \/user 缺少 schema\.operationId/)
    await app.close()
  })

  it('缺少 summary / description / tags 时逐个列出', async () => {
    const app = buildApp()

    expect(() => app.post('/user', { schema: { operationId: 'createUser' } }, async () => ({ ok: true }))).toThrow(
      /schema\.summary \/ schema\.description \/ schema\.tags/,
    )
    await app.close()
  })

  it('OPTIONS 按方法豁免（CORS 预检不是业务操作）', async () => {
    const app = buildApp()
    app.options('/user', async () => ({}))

    await expect(app.ready()).resolves.toBeDefined()
    await app.close()
  })

  it('插件内注册的路由同样受约束（错误冒泡成启动失败）', async () => {
    const app = buildApp()
    let caught: unknown

    try {
      await app.register(async (instance) => {
        instance.get('/nested', async () => ({ ok: true }))
      })
      await app.ready()
    } catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(Error)
    expect((caught as Error).message).toMatch(/GET \/nested 缺少 schema/)
    await app.close()
  })
})

describe('routerSchema', () => {
  it('permission 角色 key 数组被映射成 OpenAPI vendor 扩展 x-permission（文档是权限目录唯一真源）', () => {
    const schema = routerSchema({
      ...FULL_SCHEMA,
      permission: ['release.basic', 'release.download'],
    })

    expect(schema['x-permission']).toEqual(['release.basic', 'release.download'])
    expect('permission' in schema).toBe(false)
    expect(schema.operationId).toBe('listUser')
  })

  it('x-permission 是普通数组，改调用方自己的数组不会影响已生成的 schema', () => {
    const permission = ['release.basic']

    const schema = routerSchema({ ...FULL_SCHEMA, permission })
    permission.push('release.admin')

    expect(schema['x-permission']).toEqual(['release.basic'])
  })

  it('空数组是「显式声明不需要任何角色」，与未声明（不产生字段）区分', () => {
    const schema = routerSchema({ ...FULL_SCHEMA, permission: [] })

    expect(schema['x-permission']).toEqual([])
  })

  it('没有权限声明时不产生 x-permission', () => {
    const schema = routerSchema({ ...FULL_SCHEMA })

    expect('x-permission' in schema).toBe(false)
  })
})
