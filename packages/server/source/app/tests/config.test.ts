import { describe, expect, expectTypeOf, it } from 'vitest'

import { defineServer, generateOpenApi, startServer } from '../entries.js'
import { SystemError, UserError } from '../errors.js'

import type { ConfigContext } from '../types.js'

/**
 * `config(ctx)` 槽位（N1 §2 ② / N2 §2.4）。
 *
 * 覆盖：
 * 1. **入参 = `env` + `log` + `resources`**（不含 `config` / `services` / `app`）；
 * 2. 配置**可从资源（如数据库）读**；
 * 3. `ctx.config` 在 `services` / `middlewares` 可见（`routers` 刻意不可见）；
 * 4. **出 spec 路径不跑 `config`**：读到 `ctx.config` 抛 `SystemError('CONFIG_UNAVAILABLE')`
 *    （构造期不得读配置的护栏）。
 */

interface FakeDatabase {
  get(key: string): Promise<string | undefined>
}

interface ConfigResources {
  database: FakeDatabase
}

const rows: Record<string, string> = { 'server.domain': 'example.com' }

const fakeDatabase: FakeDatabase = {
  get: (key) => Promise.resolve(rows[key]),
}

describe('config 槽位（N1 §2 / N2 §2.4）', () => {
  it('① 入参含 env/log/resources，且不含 config/services/app', async () => {
    const captured: ConfigContext<ConfigResources>[] = []

    const server = defineServer({
      app: { service: 'config-test', title: 'Config Test', version: '1.0.0' },
      resources: (): ConfigResources => ({ database: fakeDatabase }),
      config: (ctx) => {
        captured.push(ctx)
        return { domain: 'example.com' }
      },
      services: () => ({}),
      middlewares: () => [],
      routers: () => undefined,
    })

    const app = await startServer(server, { listen: false })

    try {
      expect(captured).toHaveLength(1)
      const ctx = captured[0]

      expect('config' in ctx).toBe(false)
      expect('services' in ctx).toBe(false)
      expect('app' in ctx).toBe(false)

      expect(ctx.resources.database).toBe(fakeDatabase)
      expect(typeof ctx.log.info).toBe('function')
      expect(Object.keys(ctx.env).sort()).toEqual([
        'API_PORT',
        'DATABASE_URL',
        'ENV',
        'LOG_LEVEL',
        'REDIS_URL',
      ])
    } finally {
      await app.close()
    }
  })

  it('② 可从「库」读配置：`services` / `middlewares` 经 `ctx.config` 拿到值', async () => {
    let domainInServices: string | undefined
    let domainInMiddlewares: string | undefined

    const server = defineServer({
      app: { service: 'config-from-database', title: 'Config From Database', version: '1.0.0' },
      resources: (): ConfigResources => ({ database: fakeDatabase }),
      config: async (ctx) => ({ domain: (await ctx.resources.database.get('server.domain')) ?? '' }),
      services: (ctx) => {
        domainInServices = ctx.config.domain
        return {}
      },
      middlewares: (ctx) => {
        domainInMiddlewares = ctx.config.domain
        return []
      },
      routers: (ctx) => {
        ctx.app.get('/domain', () => ({ domain: ctx.services === null ? '' : 'ok' }))
      },
    })

    const app = await startServer(server, { listen: false })

    try {
      expect(domainInServices).toBe('example.com')
      expect(domainInMiddlewares).toBe('example.com')
    } finally {
      await app.close()
    }
  })

  it('③ 同一份定义：startServer 跑 config，generateOpenApi 不跑（红线）', async () => {
    let calls = 0
    const server = defineServer({
      app: { service: 'config-redline', title: 'Config Red Line', version: '1.0.0' },
      resources: (): ConfigResources => ({ database: fakeDatabase }),
      config: () => {
        calls += 1
        return {}
      },
      services: () => ({}),
      middlewares: () => [],
      routers: () => undefined,
    })

    await generateOpenApi(server)
    expect(calls).toBe(0)

    const app = await startServer(server, { listen: false })
    expect(calls).toBe(1)
    await app.close()
  })

  it('④ 出 spec 路径：services 读 ctx.config 抛 CONFIG_UNAVAILABLE（构造期不得读配置）', async () => {
    const server = defineServer({
      app: { service: 'config-openapi', title: 'Config OpenApi', version: '1.0.0' },
      resources: () => ({}),
      config: () => ({ domain: 'spec' }),
      services: (ctx) => {
        // 构造期不得读配置；出 spec 路径上读到即抛
        void ctx.config
        return {}
      },
      middlewares: () => [],
      routers: () => undefined,
    })

    let caught: unknown
    try {
      await generateOpenApi(server)
    } catch (error) {
      caught = error
    }

    expect(SystemError.is(caught)).toBe(true)
    expect((caught as SystemError).type).toBe('CONFIG_UNAVAILABLE')
  })

  it('⑤ `UserError` / `SystemError` 的 `status` 是字面量、`is()` 走品牌（N2 §2.12）', () => {
    const user = new UserError('INVALID_TOKEN', undefined, 'boom')
    const system = new SystemError('DATABASE_ERROR', undefined, 'boom')

    // `status` 是字面量类型（改错直接编译失败）
    expectTypeOf(user.status).toEqualTypeOf<400>()
    expectTypeOf(system.status).toEqualTypeOf<500>()

    expect(user.type).toBe('INVALID_TOKEN')
    expect(user.status).toBe(400)
    expect(system.status).toBe(500)

    // `is()` 走 `Symbol.for` 品牌：**不用 `instanceof`**，原型链丢失也能识别
    const plainUserError = Object.assign(Object.create(null) as object, {
      type: 'INVALID_TOKEN',
      message: 'boom',
    })
    Object.defineProperty(plainUserError, Symbol.for('@taicode/common/UserError'), { value: true })
    expect(UserError.is(plainUserError)).toBe(true)
    expect(SystemError.is(plainUserError)).toBe(false)
    expect(UserError.is(new Error('boom'))).toBe(false)
  })
})
