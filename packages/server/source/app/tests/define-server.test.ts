import { describe, expect, expectTypeOf, it } from 'vitest'

import { defineServer, isServer, SERVER_BRAND, generateOpenApi } from '../entries.js'

import type { ServerConfig } from '../types.js'

/**
 * `defineServer()`（N1 §1）——**纯定义**：产出一个 `Server` 对象，不建连、不起服务。
 *
 * 同一份定义可同时喂给「启动」与「出 spec」，这也是 `mode` 消失的原因。
 */

describe('defineServer 纯定义（N1 §1）', () => {
  it('返回带品牌字段的 Server，并原样保留六个槽位', () => {
    let resourcesCalls = 0
    const config = {
      app: { service: 'define-server-test', title: 'Define Server Test', version: '1.0.0' },
      resources: () => {
        resourcesCalls += 1
        return {}
      },
      config: () => ({ enabled: true }),
      services: () => ({}),
      middlewares: () => [],
      routers: () => undefined,
    }

    const server = defineServer(config)

    expect(server.__brand).toBe(SERVER_BRAND)
    expect(server.app).toEqual({ service: 'define-server-test', title: 'Define Server Test', version: '1.0.0' })
    expect(server.services).toBe(config.services)
    expect(server.routers).toBe(config.routers)
    // 纯定义：不跑任何工厂
    expect(resourcesCalls).toBe(0)
  })

  it('isServer 只识别 defineServer 产物', () => {
    const server = defineServer({
      app: { service: 'is-server-test', title: 'Is Server Test', version: '1.0.0' },
      resources: () => ({}),
      config: () => ({}),
      services: () => ({}),
      middlewares: () => [],
      routers: () => undefined,
    })

    expect(isServer(server)).toBe(true)
    expect(isServer({ __brand: 'other' })).toBe(false)
    expect(isServer(null)).toBe(false)
    expect(isServer('taicode.server')).toBe(false)
  })

  it('定义产物三入口共用：generateOpenApi 只读定义，不跑 config 槽位', async () => {
    let configCalls = 0
    const server = defineServer({
      app: { service: 'define-shared', title: 'Define Shared', version: '1.0.0' },
      resources: () => ({}),
      config: () => {
        configCalls += 1
        return {}
      },
      services: () => ({}),
      middlewares: () => [],
      routers: () => undefined,
    })

    await generateOpenApi(server)
    expect(configCalls).toBe(0)
  })

  it('app.version 必填：缺 version 时 TypeScript 编译失败（无默认值）', () => {
    // 纯类型约束：这里只靠 `tsc --noEmit` 校验。若 `version` 又变回可选，
    // `@ts-expect-error` 会因「未使用」而报错，测试反而变红。
    const build = (): ServerConfig<unknown, unknown, unknown> => ({
      // @ts-expect-error 缺少必填 app.version
      app: { service: 'missing-version', title: 'Missing Version' },
      resources: () => ({}),
      config: () => ({}),
      services: () => ({}),
      middlewares: () => [],
      routers: () => undefined,
    })

    expect(build).toBeTypeOf('function')
  })

  it('R / C / S 全推导：middlewares 与 routers 的 ctx.services 是强类型实体（M5）', () => {
    defineServer({
      app: { service: 'infer', title: 'Infer', version: '1.0.0' },
      resources: () => ({ database: { query: (sql: string): string => sql } }),
      config: ({ resources }) => ({ domain: resources.database.query('domain') }),
      services: ({ resources, config }) => ({
        user: {
          find: (id: string): string => `${config.domain}:${resources.database.query(id)}`,
        },
      }),
      middlewares: (ctx) => {
        // 类型自证：ctx.services 是 services 的返回类型（不是 unknown）
        expectTypeOf(ctx.services.user.find).toEqualTypeOf<(id: string) => string>()
        // 类型自证：ctx.config 是 config 的返回类型
        expectTypeOf(ctx.config.domain).toEqualTypeOf<string>()
        return []
      },
      routers: (ctx) => {
        expectTypeOf(ctx.services.user.find).toEqualTypeOf<(id: string) => string>()
        ctx.app.get('/user', () => ({ name: ctx.services.user.find('1') }))
      },
    })
  })
})
