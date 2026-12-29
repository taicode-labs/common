import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { compileRouter, defineRouter, deriveTags, toAccessControls, toRoleKeys, withRawResponse } from './router.js'

const helloRouter = defineRouter({
  method: 'GET',
  path: '/hello',
  operationId: 'getHello',
  summary: '打招呼',
  access: { roles: ['demo/basic'] },
  response: z.object({ greeting: z.string() }),
  handler: () => ({ greeting: 'hello' }),
})

describe('defineRouter', () => {
  it('path 必须以 "/" 开头', () => {
    expect(() => defineRouter({ method: 'GET', path: 'hello', operationId: 'x', summary: 'x', access: 'public', response: z.object({}), handler: () => ({}) })).toThrow(/path 必须以/)
  })

  it('operationId 必填', () => {
    expect(() => defineRouter({ method: 'GET', path: '/x', operationId: '', summary: 'x', access: 'public', response: z.object({}), handler: () => ({}) })).toThrow(/必须声明 operationId/)
  })

  it('产出的路由只带品牌与（擦除后的）定义', () => {
    expect(helloRouter.__brand).toBe('taicode.router')
    expect(helloRouter.definition).toMatchObject({ method: 'GET', path: '/hello', operationId: 'getHello' })
  })
})

describe('访问策略映射', () => {
  it('public → NoLoginRequired；authenticated → 无附加控制', () => {
    expect(toAccessControls('public')).toEqual(['NoLoginRequired'])
    expect(toAccessControls('authenticated')).toEqual([])
  })

  it('securityCode / ignorePermission 各有对应控制', () => {
    expect(toAccessControls({ securityCode: true, roles: ['demo/a'] })).toEqual(['RequiredSecurityCode'])
    expect(toAccessControls({ ignorePermission: true })).toEqual(['IgnorePermission'])
  })

  it('角色 key 直通 OpenAPI（字符串策略没有角色）', () => {
    expect(toRoleKeys('public')).toEqual([])
    expect(toRoleKeys({ roles: ['demo/basic', 'demo/admin'] })).toEqual(['demo/basic', 'demo/admin'])
  })
})

describe('deriveTags', () => {
  it('按路径首段派生；根路径退化为 default', () => {
    expect(deriveTags('/users/:id')).toEqual(['users'])
    expect(deriveTags('/')).toEqual(['default'])
  })
})

describe('compileRouter', () => {
  const compiled = compileRouter(helloRouter, { configs: {}, clients: {}, services: {} })

  it('Fastify 入参：method / url / handler', () => {
    expect(compiled.method).toBe('GET')
    expect(compiled.url).toBe('/hello')
    expect(typeof compiled.handler).toBe('function')
  })

  it('schema 带齐 operationId / summary / tags / x-roles', () => {
    expect(compiled.schema).toMatchObject({
      operationId: 'getHello',
      summary: '打招呼',
      description: '打招呼',
      tags: ['hello'],
      'x-roles': ['demo/basic'],
    })
  })

  it('成功响应按声明的 status 生成信封（默认 200），错误响应固定 400 / 500', () => {
    const response = compiled.schema.response as Record<string, unknown>

    expect(Object.keys(response).sort()).toEqual(['200', '400', '500'])
  })

  it('config 里的访问控制与限流规则来自声明', () => {
    expect(compiled.config).toEqual({ accessControls: [], rateLimit: undefined })
  })
})

describe('响应包装器', () => {
  it('withRawResponse() 只是带品牌的纯数据', () => {
    expect(Object.getOwnPropertySymbols(withRawResponse(() => undefined))).toHaveLength(1)
  })

  it('handler 返回 null 时由路由层构造成功信封（nullable data 不会被当成空载荷）', async () => {
    const nullableRouter = defineRouter({
      method: 'POST',
      path: '/maybe',
      operationId: 'getMaybe',
      summary: '可能为空',
      access: 'public',
      response: z.object({ id: z.string() }).nullable(),
      handler: () => null,
    })
    const compiled = compileRouter(nullableRouter, { configs: {}, clients: {}, services: {} })
    const request = {
      log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
      params: {},
      query: {},
      body: {},
      headers: {},
      method: 'POST',
      url: '/maybe',
      ip: '127.0.0.1',
      id: 'req-1',
      user: undefined,
    }
    const reply = { code: () => reply, send: () => reply, header: () => reply }

    await expect(compiled.handler(request as never, reply as never)).resolves.toEqual({
      status: 'SUCCESS',
      message: 'ok',
      data: null,
    })
  })

  it('handler 返回字符串时由路由层构造成功信封（Fastify 会跳过字符串的 preSerialization）', async () => {
    const textRouter = defineRouter({
      method: 'GET',
      path: '/text',
      operationId: 'getText',
      summary: '返回文本',
      access: 'public',
      response: z.string(),
      handler: () => 'Allow',
    })
    const compiled = compileRouter(textRouter, { configs: {}, clients: {}, services: {} })
    const request = {
      log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
      params: {},
      query: {},
      body: {},
      headers: {},
      method: 'GET',
      url: '/text',
      ip: '127.0.0.1',
      id: 'req-1',
      user: undefined,
    }
    const reply = { code: () => reply, send: () => reply, header: () => reply }

    await expect(compiled.handler(request as never, reply as never)).resolves.toEqual({
      status: 'SUCCESS',
      message: 'ok',
      data: 'Allow',
    })
  })
})
