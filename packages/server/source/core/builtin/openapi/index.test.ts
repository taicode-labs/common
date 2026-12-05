import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { defineRouter } from '../../design/router.js'
import { attachOpenApiSource, buildOpenApi, readOpenApiDocument } from './index.js'

const identity = { service: 'demo', title: 'Demo', version: '2.3.4' }

const listRouter = defineRouter({
  method: 'GET',
  path: '/users/:id/posts',
  operationId: 'listUserPost',
  summary: '列出用户的文章',
  description: '按用户 id 分页列出文章',
  tags: ['users'],
  access: { roles: ['demo/basic'] },
  request: {
    params: z.object({ id: z.string().describe('用户 id') }),
    query: z.object({ page: z.number().min(1).default(1), keyword: z.string() }),
  },
  response: z.object({ items: z.array(z.object({ title: z.string() })) }),
  handler: () => ({ items: [] }),
})

const createRouter = defineRouter({
  method: 'POST',
  path: '/users',
  operationId: 'createUser',
  summary: '创建用户',
  access: 'public',
  request: { body: z.object({ name: z.string().describe('显示名') }) },
  status: 201,
  response: z.object({ id: z.string() }),
  handler: () => ({ id: 'u_1' }),
})

const regexRouter = defineRouter({
  method: 'GET',
  path: '/reports/:id(\\d+)',
  operationId: 'getReport',
  summary: '取报表',
  access: 'authenticated',
  request: { params: z.object({ id: z.string() }) },
  response: z.object({ id: z.string() }),
  handler: () => ({ id: '1' }),
})

function build() {
  return buildOpenApi({ app: identity, routes: [listRouter, createRouter, regexRouter] })
}

type Paths = Record<string, Record<string, Record<string, unknown>>>

describe('buildOpenApi', () => {
  it('只由身份块与路由声明构成，不需要 Fastify / env / config', () => {
    const document = build()

    expect(document).toMatchObject({
      openapi: '3.0.3',
      info: { title: 'Demo', version: '2.3.4' },
      'x-service': 'demo',
      servers: [{ url: '/' }],
      components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } } },
      security: [{ bearerAuth: [] }],
    })
  })

  it('Fastify 的 `:id` 投影为 `{id}`，路径参数来自 params schema', () => {
    const operation = (build().paths as Paths)['/users/{id}/posts']!.get!
    const path = (operation.parameters as Record<string, unknown>[]).filter((item) => item['in'] === 'path')

    expect(path).toEqual([{ name: 'id', in: 'path', required: true, description: '用户 id', schema: { type: 'string', description: '用户 id' } }])
  })

  it('query 按字段展开：有默认值即非必填，无默认值且非 optional 即必填', () => {
    const operation = (build().paths as Paths)['/users/{id}/posts']!.get!
    const query = (operation.parameters as Record<string, unknown>[]).filter((item) => item['in'] === 'query')

    expect(query).toEqual([
      { name: 'page', in: 'query', schema: { type: 'number', minimum: 1, default: 1 } },
      { name: 'keyword', in: 'query', required: true, schema: { type: 'string' } },
    ])
  })

  it('requestBody 取 body 的输入侧 schema', () => {
    const operation = (build().paths as Paths)['/users']!.post!

    expect(operation.requestBody).toEqual({
      required: true,
      content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string', description: '显示名' } }, required: ['name'] } } },
    })
  })

  it('响应按声明的 status 生成信封，错误固定 400 / 500', () => {
    const operation = (build().paths as Paths)['/users']!.post!
    const responses = operation.responses as Record<string, Record<string, unknown>>

    expect(Object.keys(responses).sort()).toEqual(['201', '400', '500'])
    expect(responses['201']!.description).toBe('Created')
    expect(responses['400']!.description).toBe('Bad Request')
    expect((responses['201']!.content as Record<string, unknown>)['application/json']).toBeDefined()
  })

  it('权限声明进 `x-roles`，字符串策略为空数组', () => {
    const paths = build().paths as Paths

    expect(paths['/users/{id}/posts']!.get!['x-roles']).toEqual(['demo/basic'])
    expect(paths['/users']!.post!['x-roles']).toEqual([])
  })

  it('免登录路由显式覆盖全局 security，其余继承', () => {
    const paths = build().paths as Paths

    expect(paths['/users']!.post!['security']).toEqual([])
    expect(paths['/users/{id}/posts']!.get!['security']).toBeUndefined()
    expect(paths['/health']!.get!['security']).toEqual([])
    expect(paths['/system/health']!.post!['security']).toBeUndefined()
  })

  it('Fastify 路径里的正则约束被剥掉', () => {
    const paths = build().paths as Paths

    expect(paths['/reports/{id}']).toBeDefined()
    expect(paths['/reports/:id(\\d+)']).toBeUndefined()
  })

  it('`z.null()` 不退化成 string（3.0 没有 null 类型，只留 nullable）', () => {
    const operation = (build().paths as Paths)['/users']!.post!
    const responses = operation.responses as Record<string, { content: Record<string, { schema: { properties: Record<string, unknown> } }> }>

    expect(responses['400']!.content['application/json']!.schema.properties['data']).toEqual({ nullable: true })
  })

  it('系统路由与业务路由读同一份投影', () => {
    const paths = build().paths as Paths

    expect(paths['/']!.get!['operationId']).toBe('getRoot')
    expect(paths['/health']!.get!['operationId']).toBe('checkHealth')
    expect(paths['/system/openapi']!.get!['operationId']).toBe('getOpenApiDocument')
    expect(paths['/system/health']!.post!['operationId']).toBe('checkSystemHealth')
    expect(paths['/system/info']!.post!['operationId']).toBe('getSystemInfo')
  })
})

describe('挂载与读取', () => {
  it('首次读取时构建并缓存同一份文档', () => {
    const app: Record<symbol, unknown> = {}

    expect(readOpenApiDocument(app)).toBeUndefined()

    attachOpenApiSource(app, { app: identity, routes: [listRouter] })
    const first = readOpenApiDocument(app)
    expect(first).toBeDefined()
    expect(readOpenApiDocument(app)).toBe(first)
  })
})
