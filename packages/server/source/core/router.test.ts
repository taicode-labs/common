import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { compileRouter, created, defineRouter, deriveTags, raw, toAccessControls, toRoleKeys } from './router.js'

// 应用侧扩展路由级声明的写法（`defineRouter({ config: { flags } })` 因此有类型）
declare module 'fastify' {
  interface FastifyContextConfig {
    flags?: readonly string[]
  }
}

const helloRouter = defineRouter({
  method: 'GET',
  path: '/hello',
  operationId: 'getHello',
  summary: '打招呼',
  access: { roles: ['account.basic'] },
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
    expect(toAccessControls({ securityCode: true, roles: ['a'] })).toEqual(['RequiredSecurityCode'])
    expect(toAccessControls({ ignorePermission: true })).toEqual(['IgnorePermission'])
  })

  it('角色 key 直通 OpenAPI（字符串策略没有角色）', () => {
    expect(toRoleKeys('public')).toEqual([])
    expect(toRoleKeys({ roles: ['account.basic', 'account.admin'] })).toEqual(['account.basic', 'account.admin'])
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

  it('schema 带齐 operationId / summary / tags / x-permissions', () => {
    expect(compiled.schema).toMatchObject({
      operationId: 'getHello',
      summary: '打招呼',
      description: '打招呼',
      tags: ['hello'],
      'x-permissions': ['account.basic'],
    })
  })

  it('成功响应按声明的 status 生成信封（默认 200），错误响应固定 400 / 500', () => {
    const response = compiled.schema.response as Record<string, unknown>

    expect(Object.keys(response).sort()).toEqual(['200', '400', '500'])
  })

  it('config 里的访问控制与限流规则来自声明', () => {
    expect(compiled.config).toEqual({ accessControls: [], rateLimit: undefined })
  })

  it('自定义 config 原样进 route.config，请求期可用 routeOptions.config 读回', async () => {
    const flagged = defineRouter({
      method: 'GET',
      path: '/beta',
      operationId: 'getBeta',
      summary: '灰度',
      access: 'public',
      config: { flags: ['beta'] },
      response: z.object({ ok: z.boolean() }),
      handler: () => ({ ok: true }),
    })

    const route = compileRouter(flagged, { configs: {}, clients: {}, services: {} })
    expect(route.config).toMatchObject({ flags: ['beta'], accessControls: ['NoLoginRequired'] })
  })
})

describe('响应包装器', () => {
  it('created() / raw() 只是带品牌的纯数据', () => {
    expect(Object.getOwnPropertySymbols(created({ id: 1 }))).toHaveLength(1)
    expect(Object.getOwnPropertySymbols(raw(() => undefined))).toHaveLength(1)
  })
})
