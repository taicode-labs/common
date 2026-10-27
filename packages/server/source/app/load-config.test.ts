import { describe, expect, it } from 'vitest'

import { defineServer, generateOpenApi, startServer } from './entries.js'
import { createCache, createRedis } from './redis.js'

import type { RedisCache } from '../redis-cache/index.js'
import type { ConfigContext, RedisHandle, SetupContext } from './types.js'

/**
 * `loadConfig(ctx)` 入参契约（设计 §3.1 ② / §6 / D9）。
 *
 * `ConfigContext` 是**配置尚未就绪时的可见视图**：`SetupContext`（`log` / `env` / `service` /
 * `disposer`）+ `setup(ctx)` 返回的资源包（`Live<Setup>`）。**不含** `config`（正在加载）/
 * `services`（尚未构造）/ `app`；资源由 `setup` 在配置前构造，故 `ctx.database` 已可用，
 * 业务配置**可从库中读**。
 */

interface FakeDatabase {
  get(key: string): Promise<string | undefined>
}

interface LoadConfigSetup {
  database: FakeDatabase
  redis: RedisHandle | undefined
  cache: RedisCache
}

const rows: Record<string, string> = { 'server.domain': 'example.com' }

const fakeDatabase: FakeDatabase = {
  get: (key) => Promise.resolve(rows[key]),
}

/** 资源包：数据库 + 惰性 Redis/cache（`REDIS_URL` 缺失时 `redis` 为 `undefined`） */
function createSetup(ctx: SetupContext): LoadConfigSetup {
  const redis = createRedis(ctx)
  return { database: fakeDatabase, redis, cache: createCache(ctx, redis) }
}

describe('loadConfig 的 ConfigContext（设计 §3.1 ② / §6 / D9）', () => {
  it('入参含 log/env/service/database/cache/disposer，且不含 config/services/app', async () => {
    delete process.env.REDIS_URL
    const captured: ConfigContext<LoadConfigSetup>[] = []

    const server = defineServer({
      service: 'load-config-test',
      title: 'Load Config Test',
      description: 'load config contract',
      version: '1.0.0',
      setup: createSetup,
      loadConfig: (ctx) => {
        captured.push(ctx)
        return { domain: 'example.com' }
      },
      services: () => ({}),
      routers: () => undefined,
    })

    const app = await startServer(server, { listen: false, runWorkers: false })

    expect(captured).toHaveLength(1)
    const ctx = captured[0]

    expect('config' in ctx).toBe(false)
    expect('services' in ctx).toBe(false)
    expect('app' in ctx).toBe(false)

    expect(ctx.service).toBe('load-config-test')
    expect(ctx.database).toBe(fakeDatabase)
    expect(typeof ctx.log.info).toBe('function')
    expect(Object.keys(ctx.env).sort()).toEqual(['API_PORT', 'ENV', 'LOG_LEVEL'])
    expect(typeof ctx.cache.dispose).toBe('function')
    expect(ctx.redis).toBeUndefined()
    expect(typeof ctx.disposer.dispose).toBe('function')

    await app.close()
  })

  it('可从「库」读值：loadConfig 返回值经 `readConfig(key)` 现读（经路由可读）', async () => {
    const server = defineServer({
      service: 'load-config-db',
      title: 'Load Config DB',
      description: 'load config from database',
      version: '1.0.0',
      setup: createSetup,
      loadConfig: async (ctx) => ({ domain: await ctx.database.get('server.domain') }),
      services: () => ({}),
      routers: (ctx) => {
        ctx.app.get('/config-domain', () => ({ domain: ctx.readConfig('domain') }))
      },
    })

    const app = await startServer(server, { listen: false, runWorkers: false })

    const response = await app.inject({ method: 'GET', url: '/config-domain' })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ status: 'SUCCESS', message: 'ok', data: { domain: 'example.com' } })

    await app.close()
  })

  it('同一份定义：startServer 会调 loadConfig，generateOpenApi 不会（红线）', async () => {
    let calls = 0
    const server = defineServer({
      service: 'load-config-redline',
      title: 'Load Config Red Line',
      description: 'generateOpenApi must not call loadConfig',
      version: '1.0.0',
      setup: createSetup,
      loadConfig: () => {
        calls += 1
        return {}
      },
      services: () => ({}),
      routers: () => undefined,
    })

    await generateOpenApi(server)
    expect(calls).toBe(0)

    const app = await startServer(server, { listen: false, runWorkers: false })
    expect(calls).toBe(1)
    await app.close()
  })
})
