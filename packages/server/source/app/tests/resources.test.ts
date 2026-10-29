import { describe, expect, expectTypeOf, it } from 'vitest'

import { defineServer, generateOpenApi, startServer } from '../entries.js'
import { createTestConfigEnv } from './test-support.js'

import type { ResourcesContext, ResourcesView, Live } from '../types.js'

/**
 * `resources(ctx)` 槽位（N1 §2 ① / N2 §2.3）。
 *
 * 覆盖五件事：
 * 1. **入参为 `env` + `log` + `disposer`**（外加槽位专属的 `registerClassifyError`；
 *    连 `config` / `services` 都没有）；
 * 2. **资源嵌套**：`ctx.resources.<key>`（不再摊平到 ctx）；
 * 3. **`false` = 编译期静态开关**（`Live<>` 剔除该键；运行时也不存在）；
 * 4. **缺省资源 = 显式可选**（`T | undefined`，运行时 `undefined`，键仍在）；
 * 5. **生命周期**：构造处 `ctx.disposer.add(...)` 注册释放；关闭时 resources 阶段**最后** flush
 *    （services 阶段之后），阶段内按**逆注册序**执行；出 spec 路径不 flush。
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

interface TestResources {
  database: QueryDatabase
  cache: ResourceCache
  /** 编译期静态关闭：`Live<>` 里不存在这个键 */
  telemetry: false
  /** 缺省资源：显式可选 → `Queue | undefined` */
  queue: Queue | undefined
}

/** 资源包实现（显式标注返回类型：否则资源实现的回调参数会吃隐式 `any`） */
function createResources(): TestResources {
  return {
    database: { query: (sql) => `rows:${sql}` },
    cache: { read: (key) => `${key}:cached` },
    telemetry: false,
    queue: undefined,
  }
}

// ── 类型自证：`false` 键在 `Live<TestResources>` 中被剔除 ─────────
const assertLiveKeysRemovesFalse = (): void => {
  expectTypeOf<keyof Live<TestResources>>().toEqualTypeOf<'database' | 'cache' | 'queue'>()
}
void assertLiveKeysRemovesFalse

describe('resources 槽位（N1 §2 / N2 §2.3）', () => {
  it('① 入参为 env + log + disposer + registerClassifyError，且资源嵌套在 ctx.resources 下（config / services 都能用）', async () => {
    let captured: ResourcesContext | undefined
    const observed: { inConfig?: string; inServices?: string } = {}

    const server = defineServer({
      app: { service: 'resources-basic', title: 'Resources Basic', version: '1.0.0' },
      resources: (ctx) => {
        captured = ctx
        return createResources()
      },
      config: (ctx) => {
        // 类型自证：精确到资源包里的声明类型（不是 unknown / any）
        expectTypeOf(ctx.resources.database.query).toEqualTypeOf<(sql: string) => string>()
        observed.inConfig = ctx.resources.database.query('select 1')
        return { domain: 'example.com' }
      },
      services: (ctx) => {
        expectTypeOf(ctx.resources.cache.read).toEqualTypeOf<(key: string) => string | undefined>()
        observed.inServices = ctx.resources.cache.read('domain')
        return {}
      },
      middlewares: () => [],
      routers: (ctx) => {
        ctx.app.get('/resource', () => ({ ok: true }))
      },
    })

    const app = await startServer(server, { listen: false })

    try {
      // 槽位 ctx：env + log + disposer（+ 专属的 registerClassifyError）
      expect(Object.keys(captured ?? {}).sort()).toEqual(['disposer', 'env', 'log', 'registerClassifyError'])
      expect(captured?.env.ENV).toBeTypeOf('string')
      expect(typeof captured?.log.info).toBe('function')
      expect(typeof captured?.disposer.add).toBe('function')
      // resources 槽位专属能力：每个资源注册自己的错误分类器（函数）
      expect(typeof captured?.registerClassifyError).toBe('function')
      expect(observed.inConfig).toBe('rows:select 1')
      expect(observed.inServices).toBe('domain:cached')

      const response = await app.inject({ method: 'GET', url: '/resource' })
      expect(response.statusCode).toBe(200)
    } finally {
      await app.close()
    }
  })

  it('② `false` 关闭资源：装配正常，键在类型与运行时都不存在', async () => {
    let ctxInServices: unknown

    const server = defineServer({
      app: { service: 'resources-disabled', title: 'Resources Disabled', version: '1.0.0' },
      resources: createResources,
      config: () => ({}),
      services: (ctx) => {
        // 编译期：`telemetry` 被 `Live<>` 剔除 → 访问必须编译失败
        // @ts-expect-error `telemetry: false` 已从资源视图中剔除
        void ctx.resources.telemetry
        ctxInServices = ctx
        return {}
      },
      middlewares: () => [],
      routers: (ctx) => {
        ctx.app.get('/alive', () => ({ ok: true }))
      },
    })

    const app = await startServer(server, { listen: false })

    try {
      // 运行时也不存在该键（与类型一致）
      const resources = (ctxInServices as { resources: Record<string, unknown> }).resources
      expect('telemetry' in resources).toBe(false)

      const response = await app.inject({ method: 'GET', url: '/alive' })
      expect(response.statusCode).toBe(200)
    } finally {
      await app.close()
    }
  })

  it('③ 缺省可选资源：类型为 `T | undefined`，运行时为 undefined（键仍在）', async () => {
    const observed: { inConfig?: unknown; inServices?: unknown; keys?: string[] } = {}

    const server = defineServer({
      app: { service: 'resources-optional', title: 'Resources Optional', version: '1.0.0' },
      resources: createResources,
      config: (ctx) => {
        expectTypeOf(ctx.resources.queue).toEqualTypeOf<Queue | undefined>()
        observed.inConfig = ctx.resources.queue
        return {}
      },
      services: (ctx) => {
        observed.inServices = ctx.resources.queue
        observed.keys = Object.keys(ctx.resources)
        return {}
      },
      middlewares: () => [],
      routers: () => undefined,
    })

    const app = await startServer(server, { listen: false })

    try {
      expect(observed.inConfig).toBeUndefined()
      expect(observed.inServices).toBeUndefined()
      expect(observed.keys).toContain('queue')
    } finally {
      await app.close()
    }
  })

  it('④ resources 允许异步：返回 Promise<资源包> 时同样是精确类型', async () => {
    let domain: string | undefined

    const server = defineServer({
      app: { service: 'resources-async', title: 'Resources Async', version: '1.0.0' },
      resources: async (): Promise<{ database: QueryDatabase }> => ({
        database: { query: (sql) => `async:${sql}` },
      }),
      config: (ctx) => {
        expectTypeOf(ctx.resources.database.query).toEqualTypeOf<(sql: string) => string>()
        return { domain: ctx.resources.database.query('domain') }
      },
      services: (ctx) => {
        domain = ctx.config.domain
        return {}
      },
      middlewares: () => [],
      routers: (ctx) => {
        ctx.app.get('/ping', () => ({ ok: true }))
      },
    })

    const app = await startServer(server, { listen: false })

    try {
      expect(domain).toBe('async:domain')
    } finally {
      await app.close()
    }
  })

  it('⑤ resources 的 disposer 在 services 阶段**之后**执行；阶段内按逆注册序；资源对象自带的 dispose 不被调用', async () => {
    const calls: string[] = []

    const server = defineServer({
      app: { service: 'resources-lifecycle', title: 'Resources Lifecycle', version: '1.0.0' },
      resources: (ctx) => {
        // 资源对象自带的 `dispose` 不参与生命周期：释放只认 `ctx.disposer.add(...)`
        const database = {
          dispose: () => {
            calls.push('dispose:resource-object')
          },
        }
        ctx.disposer.add(() => {
          calls.push('dispose:resource-a')
        })
        ctx.disposer.add(() => {
          calls.push('dispose:resource-b')
        })
        return { database }
      },
      config: () => ({}),
      services: (ctx) => {
        ctx.disposer.add(() => {
          calls.push('dispose:services-disposer')
        })
        return {
          databaseClient: {
            dispose: () => {
              calls.push('dispose:service-unit')
            },
          },
        }
      },
      middlewares: () => [],
      routers: () => undefined,
    })

    const app = await startServer(server, { listen: false })
    await app.close()

    expect(calls).toEqual([
      'dispose:services-disposer',
      'dispose:service-unit',
      'dispose:resource-b',
      'dispose:resource-a',
    ])
  })

  it('⑥ 出 spec 路径同样跑 resources（只构造，不建连），但不 flush 任何 disposer', async () => {
    const calls: string[] = []
    const server = defineServer({
      app: { service: 'resources-openapi', title: 'Resources OpenApi', version: '1.0.0' },
      resources: (ctx) => {
        calls.push('resources')
        ctx.disposer.add(() => {
          calls.push('dispose:resources')
        })
        return {}
      },
      config: () => ({}),
      services: () => ({}),
      middlewares: () => [],
      routers: () => undefined,
    })

    await generateOpenApi(server)

    expect(calls).toEqual(['resources'])
  })
})

/** `ResourcesView` 自证：`Awaited<>` 归一（同步 / 异步两写法等价） */
const assertResourcesViewNormalizes = (): void => {
  expectTypeOf<ResourcesView<{ database: QueryDatabase }>>().toEqualTypeOf<{ database: QueryDatabase }>()
  expectTypeOf<ResourcesView<Promise<{ database: QueryDatabase }>>>().toEqualTypeOf<{ database: QueryDatabase }>()
}
void assertResourcesViewNormalizes

/** 测试用 env 自证：固定读取约定里的五项 */
const assertTestConfigEnv = (): void => {
  expectTypeOf(createTestConfigEnv().ENV).toEqualTypeOf<string>()
}
void assertTestConfigEnv
