import { afterEach, describe, expect, it, vi } from 'vitest'

import { getApiConfigRefresh } from '../api/steps.js'
import { setConfigRefreshIntervalForTesting } from '../runtime/steps.js'
import { defineServer } from '../entries.js'
import { routerSchema } from '../modules/schema/router-schema.js'
import { defineStore } from '../unit.js'
import { createTestServer } from './test-server.js'

import type { Assemble, ServerDefinition } from '../types.js'

const IDENTITY = { service: 'probe', title: 'Probe', version: '0.0.0' }

const ROUTE_SCHEMA = routerSchema({
  operationId: 'probeGet',
  summary: '探测',
  description: '探测路由',
  tags: ['探测'],
  permissions: [],
})

const APP_URL = 'postgresql://postgres:secret@db.internal:5432/taicode-labs?schema=probe'
const TEST_URL = 'postgresql://postgres:secret@db.internal:5432/taicode-labs?schema=probe_test'

const ORIGINAL_ENV = { ...process.env }

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

/** 记录 stores 槽位拿到的连接串（验证「数据层被强制改写」） */
type SeenDatabaseUrl = { databaseUrl?: string; env?: string }

/** 一条业务路由：几乎所有用例都只需要它来证明「装配链路是同一套」 */
const probeRoutes: Assemble<object, object, object> = (ctx) => {
  ctx.app.get('/probe', { schema: ROUTE_SCHEMA }, async () => ({ ok: true }))
}

/**
 * 基础定义（**数据**部分）：单独返回，便于用例 `{ ...baseDefinition(), services: … }` 覆盖单个槽位。
 *
 * 覆盖的是「定义」而不是一个已经品牌化的 `Server`：`assemble` 是第二个入参，不属于定义数据。
 */
function baseDefinition(seen: SeenDatabaseUrl = {}): ServerDefinition<object, object, object, object, object> {
  return {
    app: IDENTITY,
    stores: (ctx) => {
      seen.databaseUrl = ctx.env.DATABASE_URL
      seen.env = ctx.env.ENV
      return {}
    },
    config: () => ({ server: { cookieNames: ['token'] } }),
    clients: () => ({}),
    services: () => ({}),
  }
}

function buildServer(seen: SeenDatabaseUrl = {}) {
  return defineServer(baseDefinition(seen), probeRoutes)
}

/** 把 vitest 自己设的环境变量清干净，让每个用例只看到自己注入的值 */
function useEnv(overrides: Record<string, string | undefined>) {
  process.env.ENV = 'development'
  // 注意：给 process.env 赋 undefined 会变成字符串 "undefined"，所以必须先 delete
  delete process.env.DATABASE_URL
  delete process.env.TEST_DATABASE_URL
  process.env.LOG_LEVEL = 'silent'
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = value
    }
  }
}

describe('createTestServer', () => {
  it('与 startServer 装配同一套处理链：系统路由 + 业务路由 + zod 序列化 + 成功信封', async () => {
    useEnv({ DATABASE_URL: APP_URL })

    const testServer = await createTestServer(buildServer())
    const response = await testServer.app.inject({ method: 'GET', url: '/probe' })

    expect(response.statusCode).toBe(200)
    // 信封形状来自框架 core/response，而不是测试自己拼的一份
    expect(response.json()).toEqual({ status: 'SUCCESS', message: 'ok', data: { ok: true } })
    // 框架系统路由同样就位
    expect((await testServer.app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200)

    await testServer.app.close()
  })

  it('数据层被结算到 *_test（stores 从 ctx.env 拿到的就是测试目标），且不改写全局 process.env', async () => {
    useEnv({ DATABASE_URL: APP_URL })
    const seen: SeenDatabaseUrl = {}

    const testServer = await createTestServer(buildServer(seen))

    // stores 从 `ctx.env.DATABASE_URL` 读到的是结算后的测试目标
    expect(seen.databaseUrl).toContain('schema=probe_test')
    // 交出来的连接串就是「测试实际连的那个」，不是从 process.env 再推一遍
    expect(testServer.env.DATABASE_URL).toBe(seen.databaseUrl)
    // **不改写全局 process.env.DATABASE_URL**：测试目标只属于本次装配，避免同进程并行串扰
    expect(process.env.DATABASE_URL).toBe(APP_URL)

    await testServer.app.close()
  })

  it('显式 TEST_DATABASE_URL 优先于派生', async () => {
    useEnv({
      DATABASE_URL: APP_URL,
      TEST_DATABASE_URL: TEST_URL.replace('probe_test', 'explicit_test'),
    })
    const seen: SeenDatabaseUrl = {}

    const testServer = await createTestServer(buildServer(seen))

    expect(seen.databaseUrl).toContain('schema=explicit_test')

    await testServer.app.close()
  })

  it('不监听端口（测试用 inject，占端口会让重跑互相踩）', async () => {
    useEnv({ DATABASE_URL: APP_URL })

    const testServer = await createTestServer(buildServer())

    expect(testServer.app.server.listening).toBe(false)

    await testServer.app.close()
  })

  it('env 强制加载测试层：ENV 没人给时兜底成 test（不用调用方额外声明）', async () => {
    useEnv({ DATABASE_URL: APP_URL, ENV: undefined })
    const seen: SeenDatabaseUrl = {}

    const testServer = await createTestServer(buildServer(seen))

    expect(seen.env).toBe('test')

    await testServer.app.close()
  })

  it('环境闸门：非可清理环境在装配之前就失败（stores 一次都没跑）', async () => {
    useEnv({ DATABASE_URL: APP_URL, ENV: 'production' })
    const onStores = vi.fn()

    const server = defineServer({ ...baseDefinition(), stores: onStores }, probeRoutes)

    await expect(createTestServer(server)).rejects.toThrow(/ENV="production"/)
    expect(onStores).not.toHaveBeenCalled()
  })

  it('schema 闸门：目标不以 *_test 结尾时拒绝装配', async () => {
    useEnv({ DATABASE_URL: APP_URL, TEST_DATABASE_URL: APP_URL })
    const onStores = vi.fn()

    const server = defineServer({ ...baseDefinition(), stores: onStores }, probeRoutes)

    await expect(createTestServer(server)).rejects.toThrow(/必须以 _test 结尾/)
    expect(onStores).not.toHaveBeenCalled()
  })

  it('关闭时走同一套四步流程（services 的 dispose 被调用）', async () => {
    useEnv({ DATABASE_URL: APP_URL })
    const onDispose = vi.fn()

    // 裸对象上的 `dispose` 就是生命周期（services 槽位会识别，见 `splitUnits` 的 `detectBare`）
    const server = defineServer({ ...baseDefinition(), services: () => ({ unit: { dispose: onDispose } }) }, probeRoutes)

    const testServer = await createTestServer(server)
    await testServer.app.close()

    expect(onDispose).toHaveBeenCalledTimes(1)
  })

  it('业务路由缺少 schema 时注册即失败（守卫在测试入口同样生效）', async () => {
    useEnv({ DATABASE_URL: APP_URL })

    const server = defineServer(baseDefinition(), (ctx) => {
      ctx.app.get('/bad', async () => ({ ok: true }))
    })

    await expect(createTestServer(server)).rejects.toThrow(/GET \/bad 缺少 schema/)
  })

  it('返回装配产物本身：stores / config / clients / services 与槽位一一对应', async () => {
    useEnv({ DATABASE_URL: APP_URL })

    const stores = { cache: { get: () => undefined } }
    const config = { server: { cookieNames: ['token'] } }
    const clients = { account: { verify: async () => true } }
    const services = { user: { name: () => 'user' } }

    const testServer = await createTestServer(
      defineServer(
        {
          app: IDENTITY,
          stores: () => stores,
          config: () => config,
          clients: () => clients,
          services: () => services,
        },
        () => {},
      ),
    )

    // 装配产物直接交出来：测试能断言/操作它们本身，而不是再构造一份副本。
    // `stores` / `clients` / `services` 经过 `SlotView<T>` 视图（剔 `false` 键、解包单元），
    // 所以按值比较；`config` 是**稳定的 Proxy 活视图**（值相等、引用不同——这是「永远读最新一份」的代价）。
    expect(testServer.stores).toEqual(stores)
    expect(testServer.clients).toEqual(clients)
    expect(testServer.config).toEqual(config)
    expect(testServer.config).not.toBe(config)
    expect(testServer.services).toEqual(services)
    // env 是**改写后**的快照（stores 看到的就是它）
    expect(testServer.env.DATABASE_URL).toContain('schema=probe_test')

    await testServer.app.close()
  })

  it('只有定义一个参数：没有「半个生产」的配置入口', () => {
    // 签名只有一个必填参数。这条断言盯着「别再加 options」——一旦加了，测试就能绕开
    // 生产接线，本入口随即失去证明力。
    expect(createTestServer.length).toBe(1)
  })

  it('只保留两个原子操作 reset / reprovision：分步入口都已移除', async () => {
    useEnv({ DATABASE_URL: APP_URL })

    const testServer = await createTestServer(buildServer())

    expect('flushServices' in testServer).toBe(false)
    expect('resetTestData' in testServer).toBe(false)
    expect('cleanServerData' in testServer).toBe(false)
    expect('setup' in testServer).toBe(false)
    expect('init' in testServer).toBe(false)
    expect('start' in testServer).toBe(false)
    expect(typeof testServer.reset).toBe('function')
    expect(typeof testServer.reprovision).toBe('function')

    await testServer.app.close()
  })

  it('不外漏装配层产物：单元只活在闭包里', async () => {
    useEnv({ DATABASE_URL: APP_URL })

    const server = defineServer(
      {
        ...baseDefinition(),
        stores: () => ({
          database: defineStore({ marker: 'db' }, { clean: () => {} }),
        }),
      },
      probeRoutes,
    )

    const testServer = await createTestServer(server)

    // `UnitEntry[]` 是 boot 层的产物；把它挂在测试对象上等于把下层的实现细节
    // 变成公开契约，测试就能绕过 `reprovision()` 自己编排清理。
    expect('storeUnits' in testServer).toBe(false)
    // `testData`（已发现的脚本名单）同理：它是装配期的中间产物，唯一用法是「再来一遍基线」，
    // 而那件事就是 `reprovision()`。外面既没有 `loadTestData` 可以拿它做什么，也没有第二个入口
    // 需要它——挂出去只会让人以为「我该自己编排装载顺序」。
    expect('testData' in testServer).toBe(false)
    // 「手动刷新」不是公开入口：框架按内部节拍重跑，测试对象也不另留一个同义方法
    expect('refreshConfig' in testServer).toBe(false)
    expect(Object.keys(testServer).sort()).toEqual(['app', 'clients', 'config', 'env', 'log', 'reprovision', 'reset', 'services', 'stores'])

    await testServer.app.close()
  })
})

describe('TestServer 的 config 是活视图', () => {
  // 节拍是框架内部的，用例里关掉它（只留手动刷新）——不是应用配置面
  let restoreInterval: () => void = () => undefined
  afterEach(() => {
    restoreInterval()
    restoreInterval = () => undefined
  })

  it('重跑配置之后 testServer.config 立刻是新值（不是装配期快照）', async () => {
    restoreInterval = setConfigRefreshIntervalForTesting(0)
    useEnv({ DATABASE_URL: APP_URL })

    let generation = 0
    const server = defineServer(
      {
        app: IDENTITY,
        stores: () => ({}),
        config: () => {
          generation += 1
          return { generation }
        },
        clients: () => ({}),
        services: () => ({}),
      },
      () => {},
    )

    const testServer = await createTestServer(server)

    expect(testServer.config.generation).toBe(1)

    // 重跑走框架内部的刷新通道（不对业务暴露「手动刷新」入口），测试对象也不另包同名方法
    await getApiConfigRefresh(testServer.app).refresh()
    expect(generation).toBe(2)
    // Proxy 现读：同一个对象、同一次装配，读到的就是新一份
    expect(testServer.config.generation).toBe(2)

    await testServer.app.close()
  })

  it('刷新失败时既留旧值、也把错误抛给调用方', async () => {
    restoreInterval = setConfigRefreshIntervalForTesting(0)
    useEnv({ DATABASE_URL: APP_URL })

    let generation = 0
    const server = defineServer(
      {
        app: IDENTITY,
        stores: () => ({}),
        config: () => {
          generation += 1
          if (generation === 2) {
            throw new Error('第 2 次加载失败')
          }
          return { generation }
        },
        clients: () => ({}),
        services: () => ({}),
      },
      () => {},
    )

    const testServer = await createTestServer(server)

    await expect(getApiConfigRefresh(testServer.app).refresh()).rejects.toThrow('第 2 次加载失败')
    expect(testServer.config.generation).toBe(1)

    await testServer.app.close()
  })
})

describe('TestServer.reset', () => {
  it('保留实例：clean → 重放 ready 基线 → 重跑 config，不关闭 app、不重跑 init', async () => {
    useEnv({ DATABASE_URL: APP_URL })
    const order: string[] = []
    let configGeneration = 0
    let servicesBuilt = 0

    const server = defineServer(
      {
        ...baseDefinition(),
        stores: () => ({
          database: defineStore({ marker: 'db' }, {
            init: () => { order.push('init:database') },
            clean: () => { order.push('clean:database') },
          }),
        }),
        config: () => {
          configGeneration += 1
          return { server: { cookieNames: ['token'] } }
        },
        services: () => {
          servicesBuilt += 1
          return { cache: { clean: () => { order.push('clean:cache') } } }
        },
      },
      probeRoutes,
    )

    const testServer = await createTestServer(server)
    const app = testServer.app
    const stores = testServer.stores
    const services = testServer.services

    // 装配期本身就跑过一次 `init()`；这里只看 `reset()` 自己编排的那一轮
    order.length = 0

    await testServer.reset()

    // 实例不换：suite 级 spy / 局部引用跨用例存活
    expect(testServer.app).toBe(app)
    expect(testServer.stores).toBe(stores)
    expect(testServer.services).toBe(services)
    expect(servicesBuilt).toBe(1)

    // 存储声明序 → 服务声明序；`init` 不重跑（那是「重新装配」的事）
    expect(order).toEqual(['clean:database', 'clean:cache'])
    // 装配期 1 次 + reset 刷新 1 次（config 从数据派生）
    expect(configGeneration).toBe(2)
    expect(testServer.config).toEqual({ server: { cookieNames: ['token'] } })

    // app 没有被关闭
    expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200)

    await testServer.app.close()
  })

  it('复位顺序：先跑单元 clean()，再重放 ctx.onReady 登记的启动期基线', async () => {
    useEnv({ DATABASE_URL: APP_URL })
    const order: string[] = []

    const server = defineServer(
      {
        ...baseDefinition(),
        stores: () => ({
          database: defineStore({ marker: 'db' }, {
            init: () => { order.push('init') },
            clean: () => { order.push('clean') },
          }),
        }),
      },
      (ctx) => {
        // auth 权限目录自注册这类启动期基线：写入会被 `clean()` 清掉，reset 必须重放
        ctx.onReady(async () => { order.push('ready') })
        ctx.app.get('/probe', { schema: ROUTE_SCHEMA }, async () => ({ ok: true }))
      },
    )

    const testServer = await createTestServer(server)
    // 装配期：init → ready（onReady 任务不参与装配，只在 ready() 之后执行）
    expect(order).toEqual(['init', 'ready'])

    order.length = 0
    await testServer.reset()

    // 复位期：clean → 重放 ready 基线（init 不在其中——实例没换，连接还在）
    expect(order).toEqual(['clean', 'ready'])

    await testServer.app.close()
  })

  it('clean() 失败冒泡：不会继续重放基线，也不静默继续', async () => {
    useEnv({ DATABASE_URL: APP_URL })
    const onReady = vi.fn()

    const server = defineServer(
      {
        ...baseDefinition(),
        stores: () => ({
          database: defineStore({ marker: 'db' }, {
            clean: () => { throw new Error('truncate failed') },
          }),
        }),
      },
      (ctx) => {
        ctx.onReady(onReady)
        ctx.app.get('/probe', { schema: ROUTE_SCHEMA }, async () => ({ ok: true }))
      },
    )

    const testServer = await createTestServer(server)
    onReady.mockClear()

    await expect(testServer.reset()).rejects.toThrow(/truncate failed/)
    expect(onReady).not.toHaveBeenCalled()

    // 失败发生在 clean：app 还开着，调用方可以决定怎么收场
    expect((await testServer.app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200)

    await testServer.app.close()
  })

  it('环境闸门：非可清理环境下连 clean() 都不跑', async () => {
    useEnv({ DATABASE_URL: APP_URL })
    const onClean = vi.fn()

    const server = defineServer(
      {
        ...baseDefinition(),
        stores: () => ({
          database: defineStore({ marker: 'db' }, { clean: onClean }),
        }),
      },
      probeRoutes,
    )

    const testServer = await createTestServer(server)
    ;(testServer.env as { ENV: string }).ENV = 'production'

    await expect(testServer.reset()).rejects.toThrow(/ENV="production"/)
    expect(onClean).not.toHaveBeenCalled()

    await testServer.app.close()
  })

  it('await using 走 app.close()：作用域结束后实例不可用', async () => {
    useEnv({ DATABASE_URL: APP_URL })

    let injectAfterClose!: () => Promise<unknown>
    {
      await using testServer = await createTestServer(buildServer())
      const app = testServer.app
      expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200)
      injectAfterClose = () => app.inject({ method: 'GET', url: '/health' })
    }

    await expect(injectAfterClose()).rejects.toThrow()
  })
})

describe('TestServer.reprovision', () => {
  it('清完数据再关旧实例：clean() 一定跑在 dispose() 之前（连接还在）', async () => {
    useEnv({ DATABASE_URL: APP_URL })
    const order: string[] = []

    const server = defineServer(
      {
        ...baseDefinition(),
        stores: () => ({
          database: defineStore({ marker: 'db' }, {
            clean: () => { order.push('clean:database') },
            dispose: () => { order.push('dispose:database') },
          }),
        }),
        services: () => ({
          cache: {
            clean: () => { order.push('clean:cache') },
            dispose: () => { order.push('dispose:cache') },
          },
        }),
      },
      probeRoutes,
    )

    const first = await createTestServer(server)
    const second = await first.reprovision()

    // 存储声明序 → 服务声明序 → 四步关闭（dispose 逆序）
    expect(order).toEqual(['clean:database', 'clean:cache', 'dispose:cache', 'dispose:database'])

    // 旧 app 已关（再 inject 会失败），新 app 可用
    await expect(first.app.inject({ method: 'GET', url: '/health' })).rejects.toThrow()
    expect((await second.app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200)

    await second.app.close()
  })

  it('返回的是新实例：app / stores / services 全部换新，env 快照复用', async () => {
    useEnv({ DATABASE_URL: APP_URL })
    let built = 0

    const server = defineServer(
      {
        ...baseDefinition(),
        services: () => {
          built += 1
          return { unit: { id: built } }
        },
      },
      probeRoutes,
    )

    const first = await createTestServer(server)
    const second = await first.reprovision()

    expect(second).not.toBe(first)
    expect(second.app).not.toBe(first.app)
    expect(second.services).not.toBe(first.services)
    expect(second.services).toEqual({ unit: { id: 2 } })
    // env 是同一份快照（不重跑 prepareTestDatabase）
    expect(second.env).toBe(first.env)

    await second.app.close()
  })

  it('clean() 失败冒泡：不会去装配、也不会留下半开的世界', async () => {
    useEnv({ DATABASE_URL: APP_URL })
    let assembled = 0

    const server = defineServer(
      {
        ...baseDefinition(),
        stores: () => ({
          database: defineStore({ marker: 'db' }, {
            clean: () => { throw new Error('truncate failed') },
          }),
        }),
        services: () => {
          assembled += 1
          return {}
        },
      },
      probeRoutes,
    )

    const testServer = await createTestServer(server)
    await expect(testServer.reprovision()).rejects.toThrow(/truncate failed/)
    // 失败发生在装配之前：services 只被构造过一次
    expect(assembled).toBe(1)

    await testServer.app.close()
  })

  it('app.close() 失败不阻断：clean 已跑完，仍然会重新装配', async () => {
    useEnv({ DATABASE_URL: APP_URL })
    const order: string[] = []

    const server = defineServer(
      {
        ...baseDefinition(),
        stores: () => ({
          database: defineStore({ marker: 'db' }, {
            clean: () => { order.push('clean') },
            dispose: () => { throw new Error('dispose failed') },
          }),
        }),
      },
      probeRoutes,
    )

    const first = await createTestServer(server)
    const second = await first.reprovision()

    expect(order).toEqual(['clean'])
    expect((await second.app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200)

    await second.app.close()
  })

  it('环境闸门：非可清理环境下连 clean() 都不跑', async () => {
    useEnv({ DATABASE_URL: APP_URL })
    const onClean = vi.fn()

    const server = defineServer(
      {
        ...baseDefinition(),
        stores: () => ({
          database: defineStore({ marker: 'db' }, { clean: onClean }),
        }),
      },
      probeRoutes,
    )

    const testServer = await createTestServer(server)
    // 装配后把快照里的 ENV 改坏：闸门读的是快照，不是 process.env
    ;(testServer.env as { ENV: string }).ENV = 'production'

    await expect(testServer.reprovision()).rejects.toThrow(/ENV="production"/)
    expect(onClean).not.toHaveBeenCalled()

    await testServer.app.close()
  })
})