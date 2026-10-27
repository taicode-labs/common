import { describe, expect, expectTypeOf, it } from 'vitest'

import { defineServer, startServer } from './entries.js'

import type { Live } from './types.js'

/**
 * `setup` 统一引导块（取代 `database` / `clients`）。
 *
 * 覆盖三件必须成立的事（外加一条扩展能力）：
 *
 * 1. **资源包贴到 ctx**：`setup` 返回的 `database` / `cache` 在 `loadConfig` 与 `services` 里
 *    都是**精确类型**（`expectTypeOf` 作类型自证，`tsc --noEmit` 会一起校验）。
 * 2. **`false` = 编译期静态开关**：`Live<Setup>` 剔除该键 —— 访问报编译错误（`@ts-expect-error`），
 *    运行时 `ctx` 上也没有该键；装配照常。
 * 3. **缺省资源 = 显式可选**：类型是 `T | undefined`，运行时为 `undefined`（键仍在）。
 * 4. **`setup` 允许异步**（返回 `Promise<资源包>`），便于数据库 / 客户端构造。
 */

interface QueryDatabase {
  query(sql: string): string
}

interface ResourceCache {
  read(key: string): string | undefined
}

interface Queue {
  push(job: string): void
}

interface SetupResources {
  database: QueryDatabase
  cache: ResourceCache
  /** 编译期静态关闭：`Live<Setup>` 里不存在这个键 */
  telemetry: false
  /** 缺省资源：显式可选 → `Queue | undefined` */
  queue: Queue | undefined
}

/** 资源包实现（显式标注返回类型：否则资源实现的回调参数会吃隐式 `any`） */
function createResources(): SetupResources {
  return {
    database: { query: (sql) => `rows:${sql}` },
    cache: { read: (key) => `${key}:cached` },
    telemetry: false,
    queue: undefined,
  }
}

// ── 类型自证：`false` 键在 `Live<Setup>` 中被剔除 ─────────────────
const assertLiveKeysRemovesFalse = (): void => {
  // 若 `telemetry` 没被剔除，下面的 `toEqualTypeOf` 会在 `tsc --noEmit` 时失败
  expectTypeOf<keyof Live<SetupResources>>().toEqualTypeOf<'database' | 'cache' | 'queue'>()
}
void assertLiveKeysRemovesFalse

describe('setup 统一引导块', () => {
  it('① setup 返回 database/cache 后，loadConfig 与 services 都能用（类型精确）', async () => {
    const observed: { inLoadConfig?: string; inServices?: string } = {}

    const server = defineServer({
      service: 'setup-resources',
      title: 'Setup Resources',
      description: 'setup 返回的资源贴到 ctx',
      version: '1.0.0',
      setup: createResources,
      loadConfig: (ctx) => {
        // 类型自证：精确到资源包里的声明类型（不是 unknown / any）
        expectTypeOf(ctx.database.query).toEqualTypeOf<(sql: string) => string>()
        observed.inLoadConfig = ctx.database.query('select 1')
        return { domain: 'example.com' }
      },
      services: (ctx) => {
        expectTypeOf(ctx.cache.read).toEqualTypeOf<(key: string) => string | undefined>()
        observed.inServices = ctx.cache.read('domain')
        return {}
      },
      routers: (ctx) => {
        ctx.app.get('/resource', () => ({ domain: ctx.readConfig('domain') }))
      },
    })

    const app = await startServer(server, { listen: false, runWorkers: false })

    try {
      expect(observed.inLoadConfig).toBe('rows:select 1')
      expect(observed.inServices).toBe('domain:cached')

      const response = await app.inject({ method: 'GET', url: '/resource' })
      expect(response.statusCode).toBe(200)
      expect(response.json()).toEqual({
        status: 'SUCCESS',
        message: 'ok',
        data: { domain: 'example.com' },
      })
    } finally {
      await app.close()
    }
  })

  it('② `false` 关闭资源：装配正常，键在类型与运行时都不存在', async () => {
    let ctxInServices: unknown

    const server = defineServer({
      service: 'setup-disabled-resource',
      title: 'Setup Disabled Resource',
      description: 'false 是编译期静态开关',
      version: '1.0.0',
      setup: createResources,
      loadConfig: () => ({}),
      services: (ctx) => {
        // 编译期：`telemetry` 被 `Live<Setup>` 剔除 → 访问必须编译失败
        // @ts-expect-error `telemetry: false` 已从 ctx 类型中剔除
        void ctx.telemetry
        ctxInServices = ctx
        return {}
      },
      routers: (ctx) => {
        ctx.app.get('/alive', () => ({ ok: true }))
      },
    })

    const app = await startServer(server, { listen: false, runWorkers: false })

    try {
      // 运行时也不存在该键（与类型一致）
      expect(ctxInServices).toBeDefined()
      expect('telemetry' in (ctxInServices as Record<string, unknown>)).toBe(false)

      const response = await app.inject({ method: 'GET', url: '/alive' })
      expect(response.statusCode).toBe(200)
      expect(response.json()).toEqual({ status: 'SUCCESS', message: 'ok', data: { ok: true } })
    } finally {
      await app.close()
    }
  })

  it('③ 缺省可选资源：类型为 `T | undefined`，运行时为 undefined', async () => {
    const observed: { inLoadConfig?: unknown; inServices?: unknown } = {}

    const server = defineServer({
      service: 'setup-optional-resource',
      title: 'Setup Optional Resource',
      description: '缺省资源是显式可选',
      version: '1.0.0',
      setup: createResources,
      loadConfig: (ctx) => {
        // 类型自证：显式可选 → `Queue | undefined`（不是「键不存在」）
        expectTypeOf(ctx.queue).toEqualTypeOf<Queue | undefined>()
        observed.inLoadConfig = ctx.queue
        return {}
      },
      services: (ctx) => {
        observed.inServices = ctx.queue
        return {}
      },
      routers: () => undefined,
    })

    const app = await startServer(server, { listen: false, runWorkers: false })

    try {
      expect(observed.inLoadConfig).toBeUndefined()
      expect(observed.inServices).toBeUndefined()
    } finally {
      await app.close()
    }
  })

  it('④ setup 允许异步：返回 Promise<资源包> 时同样是精确类型', async () => {
    const server = defineServer({
      service: 'setup-async',
      title: 'Setup Async',
      description: '异步引导块',
      version: '1.0.0',
      setup: async (): Promise<{ database: QueryDatabase }> => ({
        database: { query: (sql) => `async:${sql}` },
      }),
      loadConfig: (ctx) => {
        expectTypeOf(ctx.database.query).toEqualTypeOf<(sql: string) => string>()
        return { domain: ctx.database.query('domain') }
      },
      services: () => ({}),
      routers: (ctx) => {
        ctx.app.get('/domain', () => ({ domain: ctx.readConfig('domain') }))
      },
    })

    const app = await startServer(server, { listen: false, runWorkers: false })

    try {
      const response = await app.inject({ method: 'GET', url: '/domain' })
      expect(response.statusCode).toBe(200)
      expect(response.json()).toEqual({
        status: 'SUCCESS',
        message: 'ok',
        data: { domain: 'async:domain' },
      })
    } finally {
      await app.close()
    }
  })

  it('⑤ 资源包里的 LifecycleUnit：setup 声明序 init，关闭时最后 dispose', async () => {
    const calls: string[] = []

    const server = defineServer({
      service: 'setup-lifecycle',
      title: 'Setup Lifecycle',
      description: '资源包纳入统一生命周期',
      version: '1.0.0',
      setup: (): { first: { init: () => void; dispose: () => void }; second: { init: () => void; dispose: () => void } } => ({
        first: {
          init: () => {
            calls.push('init:first')
          },
          dispose: () => {
            calls.push('dispose:first')
          },
        },
        second: {
          init: () => {
            calls.push('init:second')
          },
          dispose: () => {
            calls.push('dispose:second')
          },
        },
      }),
      loadConfig: () => ({}),
      services: () => ({
        service: {
          init: () => {
            calls.push('init:service')
          },
          dispose: () => {
            calls.push('dispose:service')
          },
        },
      }),
      routers: () => undefined,
    })

    const app = await startServer(server, { listen: false, runWorkers: false })
    expect(calls).toEqual(['init:first', 'init:second', 'init:service'])

    await app.close()
    expect(calls).toEqual([
      'init:first',
      'init:second',
      'init:service',
      'dispose:service',
      'dispose:second',
      'dispose:first',
    ])
  })
})
