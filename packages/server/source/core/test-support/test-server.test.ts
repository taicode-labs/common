import { afterEach, describe, expect, it, vi } from 'vitest'

import { defineServer } from '../entries.js'
import { routerSchema } from '../modules/schema/builders.js'
import { createTestServer } from './test-server.js'

const IDENTITY = { service: 'probe', title: 'Probe', version: '0.0.0' }

const ROUTE_SCHEMA = routerSchema({
  operationId: 'probeGet',
  summary: '探测',
  description: '探测路由',
  tags: ['探测'],
})

const APP_URL = 'postgresql://postgres:secret@db.internal:5432/taicode-labs?schema=probe'
const TEST_URL = 'postgresql://postgres:secret@db.internal:5432/taicode-labs?schema=probe_test'

const ORIGINAL_ENV = { ...process.env }

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

/** 记录 resources 槽位拿到的连接串（验证「数据层被强制改写」） */
type SeenDatabaseUrl = { databaseUrl?: string; env?: string }

function buildServer(seen: SeenDatabaseUrl = {}) {
  return defineServer({
    app: IDENTITY,
    resources: (ctx) => {
      seen.databaseUrl = ctx.env.DATABASE_URL
      seen.env = ctx.env.ENV
      return {}
    },
    config: () => ({ server: { cookieNames: ['token'] } }),
    clients: () => ({}),
    services: () => ({}),
    middlewares: () => [],
    routers: ({ app }) => {
      app.get('/probe', { schema: ROUTE_SCHEMA }, async () => ({ ok: true }))
    },
  })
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

  it('数据层被结算到 *_test（resources 从 ctx.env 拿到的就是测试目标），且不改写全局 process.env', async () => {
    useEnv({ DATABASE_URL: APP_URL })
    const seen: SeenDatabaseUrl = {}

    const testServer = await createTestServer(buildServer(seen))

    // resources 从 `ctx.env.DATABASE_URL` 读到的是结算后的测试目标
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

  it('环境闸门：非可清理环境在装配之前就失败（resources 一次都没跑）', async () => {
    useEnv({ DATABASE_URL: APP_URL, ENV: 'production' })
    const onResources = vi.fn(buildServer().resources)

    const server = defineServer({ ...buildServer(), resources: onResources })

    await expect(createTestServer(server)).rejects.toThrow(/ENV="production"/)
    expect(onResources).not.toHaveBeenCalled()
  })

  it('schema 闸门：目标不以 *_test 结尾时拒绝装配', async () => {
    useEnv({ DATABASE_URL: APP_URL, TEST_DATABASE_URL: APP_URL })
    const onResources = vi.fn(buildServer().resources)

    const server = defineServer({ ...buildServer(), resources: onResources })

    await expect(createTestServer(server)).rejects.toThrow(/必须以 _test 结尾/)
    expect(onResources).not.toHaveBeenCalled()
  })

  it('关闭时走同一套七步流程（services 的 dispose 被调用）', async () => {
    useEnv({ DATABASE_URL: APP_URL })
    const onDispose = vi.fn()

    const server = defineServer({
      ...buildServer(),
      services: () => ({ unit: { dispose: onDispose } }),
    })

    const testServer = await createTestServer(server)
    await testServer.app.close()

    expect(onDispose).toHaveBeenCalledTimes(1)
  })

  it('业务路由缺少 schema 时注册即失败（守卫在测试入口同样生效）', async () => {
    useEnv({ DATABASE_URL: APP_URL })

    const server = defineServer({
      ...buildServer(),
      routers: ({ app }) => {
        app.get('/bad', async () => ({ ok: true }))
      },
    })

    await expect(createTestServer(server)).rejects.toThrow(/GET \/bad 缺少 schema/)
  })

  it('返回装配产物本身：resources / config / clients / services 与槽位一一对应', async () => {
    useEnv({ DATABASE_URL: APP_URL })

    const resources = { cache: { get: () => undefined } }
    const config = { server: { cookieNames: ['token'] } }
    const clients = { account: { verify: async () => true } }
    const services = { user: { name: () => 'user' } }

    const testServer = await createTestServer(
      defineServer({
        app: IDENTITY,
        resources: () => resources,
        config: () => config,
        clients: () => clients,
        services: () => services,
        middlewares: () => [],
        routers: () => {},
      }),
    )

    // 装配产物直接交出来：测试能断言/操作它们本身，而不是再构造一份副本。
    // `resources` / `clients` 经过 `Live<T>` 视图（剔 `false` 键），所以按值比较；
    // `config` / `services` 就是槽位原始返回值，引用相同。
    expect(testServer.resources).toEqual(resources)
    expect(testServer.clients).toEqual(clients)
    expect(testServer.config).toBe(config)
    expect(testServer.services).toBe(services)
    // env 是**改写后**的快照（resources 看到的就是它）
    expect(testServer.env.DATABASE_URL).toContain('schema=probe_test')

    await testServer.app.close()
  })

  it('只有定义一个参数：没有「半个生产」的配置入口', () => {
    // 签名只有一个必填参数。这条断言盯着「别再加 options」——一旦加了，测试就能绕开
    // 生产接线，本入口随即失去证明力。
    expect(createTestServer.length).toBe(1)
  })
})
