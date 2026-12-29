import { UserError } from '@taicode/common-base'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { createTestServer } from '../../test-support/test-server.js'
import { generateOpenApi, refreshConfig, startServer } from './entries.js'
import { defineRouter, withRawResponse } from '../router.js'
import { definePlugin, defineServer } from './define.js'
import { defineClient, defineConfig, defineService, defineStore } from '../unit/define.js'
import { defineStoreSeed } from '../unit/store-seed.js'

import type { AuthVerifyPayload } from '../../builtin/auth/index.js'
import type { AuthConfig } from './auth.js'

const ORIGINAL_ENV = { ...process.env }

beforeEach(() => {
  // 测试入口只做 env 结算与闸门，不真的连库：假连接串足够让闸门通过
  process.env.DATABASE_URL = 'postgres://user:pass@localhost:5432/app?schema=app_test'
  process.env.ENV = 'test'
  process.env.LOG_LEVEL = 'silent'
  process.env.API_PORT = '0'
})

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

interface DemoState {
  version: number
  storeCreates: number
  seedCleans: number
  storeDisposes: number
  serviceInits: number
  configCreates: number
  readyTasks: number
  /** 各层 `create(ctx)` 实际拿到的键（验证类型隔离在运行期同样成立） */
  storeContextKeys: string[]
  configContextKeys: string[]
  clientContextKeys: string[]
  serviceContextKeys: string[]
}

function createDemo() {
  const state: DemoState = {
    version: 1,
    storeCreates: 0,
    seedCleans: 0,
    storeDisposes: 0,
    serviceInits: 0,
    configCreates: 0,
    readyTasks: 0,
    storeContextKeys: [],
    configContextKeys: [],
    clientContextKeys: [],
    serviceContextKeys: [],
  }

  const database = defineStore({
    name: 'database',
    create: (ctx) => {
      state.storeCreates += 1
      state.storeContextKeys = Object.keys(ctx)
      return { marker: `db#${state.storeCreates}` }
    },
    seeds: [
      defineStoreSeed<{ marker: string }>({
        name: 'baseline',
        environments: ['test'],
        load: () => {},
        clean: () => {
          state.seedCleans += 1
        },
      }),
    ],
    dispose: () => {
      state.storeDisposes += 1
    },
  })

  const settings = defineConfig.from({
    name: 'settings',
    loader: (ctx) => {
      state.configCreates += 1
      state.configContextKeys = Object.keys(ctx)
      return { version: state.version, nested: { label: `v${state.version}`, tags: [`t${state.version}`] } }
    },
  })

  const webhook = defineClient({
    name: 'webhook',
    uses: [settings] as const,
    create: (ctx) => {
      state.clientContextKeys = Object.keys(ctx)
      return { url: `https://hook.test/v${ctx.configs.settings.version}`, send: (): string => 'sent' }
    },
  })

  // 测试里的登录路由需要一份可用的 auth 实现：实现放在独立配置对象中，由 config.auth 登记
  const demoAuth = {
    create: () => ({
      verify: async (payload: AuthVerifyPayload) => ({ user: { id: 'tester' }, token: payload.token }),
      registerOpenApi: async () => {},
    }),
  } satisfies AuthConfig

  const userService = defineService({
    name: 'user',
    uses: [database, settings, webhook] as const,
    create: (ctx) => {
      state.serviceContextKeys = Object.keys(ctx)
      // 装配期就把活视图与子对象存进闭包：刷新后这些旧引用必须仍然读到新值
      const settingsView = ctx.configs.settings
      const nested = settingsView.nested
      const tags = nested.tags
      return {
        describe: (): string => `user@v${settingsView.version}`,
        captured: (): string => `v${settingsView.version}/${nested.label}/${tags[0]}`,
        marker: (): string => ctx.stores.database.marker,
        notify: (): string => ctx.clients.webhook.send(),
      }
    },
    init: () => {
      state.serviceInits += 1
    },
  })

  const helloRouter = defineRouter({
    method: 'GET',
    path: '/hello/get',
    operationId: 'getHello',
    summary: '打招呼',
    access: { roles: ['demo/basic'] },
    uses: [settings, userService] as const,
    response: z.object({
      greeting: z.string(),
      captured: z.string(),
      marker: z.string(),
      notified: z.string(),
      configKeys: z.array(z.string()),
      serviceKeys: z.array(z.string()),
    }),
    handler: (_request, ctx) => ({
      greeting: ctx.services.user.describe(),
      captured: ctx.services.user.captured(),
      marker: ctx.services.user.marker(),
      notified: ctx.services.user.notify(),
      configKeys: Object.keys(ctx.configs),
      serviceKeys: Object.keys(ctx.services),
    }),
  })

  const createWidgetRouter = defineRouter({
    method: 'POST',
    path: '/widget/create',
    operationId: 'createWidget',
    summary: '新建组件',
    access: 'public',
    status: 201,
    request: { body: z.object({ name: z.string() }) },
    response: z.object({ id: z.string() }),
    handler: ({ body }) => ({ id: `w-${body.name}` }),
  })

  const rawRouter = defineRouter({
    method: 'GET',
    path: '/raw/get',
    operationId: 'getRaw',
    summary: '原样响应',
    access: 'public',
    response: z.object({}),
    handler: () =>
      withRawResponse((reply) => {
        reply.type('text/plain')
        reply.send('pong')
      }),
  })

  const boomRouter = defineRouter({
    method: 'GET',
    path: '/error/get',
    operationId: 'getError',
    summary: '用户错误',
    access: 'public',
    response: z.object({}),
    handler: () => {
      throw new UserError('BOOM', undefined, 'boom!')
    },
  })

  const readyPlugin = definePlugin({
    name: 'ready',
    setup: (_app, ctx) => {
      ctx.onReady(() => {
        state.readyTasks += 1
      })
    },
  })

  const server = defineServer({
    layers: {
      stores: [database],
      configs: [settings],
      clients: [webhook],
      services: [userService],
      routes: [helloRouter, createWidgetRouter, rawRouter, boomRouter],
      plugins: [readyPlugin],
    },
    config: {
      app: { service: 'demo', title: 'Demo', version: '1.0.0' },
      auth: demoAuth,
    },
  })

  return { server, state }
}

describe('generateOpenApi', () => {
  it('只出 spec：不构造任何单元、不需要数据库', async () => {
    let storeCreated = false
    const database = defineStore({ name: 'database', create: () => { storeCreated = true; return {} } })
    const { server } = createDemo()
    const withExplodingStore = defineServer({
      layers: {
        stores: [database],
        configs: [],
        services: [],
        routes: server.definition.layers.routes,
      },
      config: {
        app: server.definition.config.app,
      },
    })

    const document = await generateOpenApi(withExplodingStore)
    const paths = document.paths as Record<string, Record<string, Record<string, unknown>>>

    expect(storeCreated).toBe(false)
    expect(paths['/hello/get']?.get?.operationId).toBe('getHello')
    expect(paths['/hello/get']?.get?.['x-roles']).toEqual(['demo/basic'])
    expect(paths['/hello/get']?.get?.tags).toEqual(['hello'])
    expect(Object.keys(paths['/hello/get']?.get?.responses ?? {})).toEqual(expect.arrayContaining(['200', '400', '500']))
  })
})

describe('createTestServer', () => {
  it('装配出的路由按 uses 只拿到声明过的键', async () => {
    const { server } = createDemo()
    const ts = await createTestServer(server)

    try {
      const response = await ts.app.inject({ method: 'GET', url: '/hello/get', headers: { authorization: 'Bearer test-token' } })

      expect(response.statusCode).toBe(200)
      expect(response.json()).toEqual({
        status: 'SUCCESS',
        message: 'ok',
        data: {
          greeting: 'user@v1',
          captured: 'v1/v1/t1',
          marker: 'db#1',
          notified: 'sent',
          configKeys: ['settings'],
          serviceKeys: ['user'],
        },
      })
      expect(ts.routes.map((route) => `${route.method} ${route.path}`)).toEqual(['GET /hello/get', 'POST /widget/create', 'GET /raw/get', 'GET /error/get'])
      expect(ts.services.user.describe()).toBe('user@v1')
      expect(ts.stores.database.marker).toBe('db#1')
      // 不 listen：测试入口只装配，请求走 inject
      expect(ts.app.server.listening).toBe(false)
    } finally {
      await ts.app.close()
    }
  })

  it('每层 create(ctx) 只拿到自己能用的键', async () => {
    const { server, state } = createDemo()
    const ts = await createTestServer(server)

    try {
      expect([...state.storeContextKeys].sort()).toEqual(['env', 'log'])
      expect([...state.configContextKeys].sort()).toEqual(['env', 'log', 'stores'])
      expect([...state.clientContextKeys].sort()).toEqual(['configs', 'log', 'stores'])
      expect([...state.serviceContextKeys].sort()).toEqual(['clients', 'configs', 'log', 'services', 'stores'])
    } finally {
      await ts.app.close()
    }
  })

  it('env 快照只属于本次装配：测试入口不改写 process.env', async () => {
    const { server } = createDemo()
    const databaseUrl = process.env.DATABASE_URL

    const ts = await createTestServer(server)

    try {
      expect(ts.env.ENV).toBe('test')
      expect(ts.env.DATABASE_URL).toBe(databaseUrl)
      expect(process.env.DATABASE_URL).toBe(databaseUrl)
    } finally {
      await ts.app.close()
    }
  })

  it('status: 201 同时决定运行期响应码；错误走统一错误信封', async () => {
    const { server } = createDemo()
    const ts = await createTestServer(server)

    try {
      const createResponse = await ts.app.inject({ method: 'POST', url: '/widget/create', payload: { name: 'a' } })
      expect(createResponse.statusCode).toBe(201)
      expect(createResponse.json()).toEqual({ status: 'SUCCESS', message: 'ok', data: { id: 'w-a' } })

      const boomResponse = await ts.app.inject({ method: 'GET', url: '/error/get' })
      expect(boomResponse.statusCode).toBe(400)
      expect(boomResponse.json()).toEqual({ status: 'BOOM', message: 'boom!', data: null })
    } finally {
      await ts.app.close()
    }
  })

  it('withRawResponse() 接管响应：不套信封', async () => {
    const { server } = createDemo()
    const ts = await createTestServer(server)

    try {
      const response = await ts.app.inject({ method: 'GET', url: '/raw/get' })

      expect(response.statusCode).toBe(200)
      expect(response.body).toBe('pong')
      expect(response.headers['content-type']).toMatch(/text\/plain/)
    } finally {
      await ts.app.close()
    }
  })

  it('refreshConfig 后活视图立刻读到新值', async () => {
    const { server, state } = createDemo()
    const ts = await createTestServer(server)

    try {
      state.version = 2
      await refreshConfig(ts.app)

      const response = await ts.app.inject({ method: 'GET', url: '/hello/get', headers: { authorization: 'Bearer test-token' } })

      expect(response.json()).toMatchObject({ data: { greeting: 'user@v2' } })
    } finally {
      await ts.app.close()
    }
  })

  it('刷新后，装配期捕获的旧引用与子对象都立即读到新值', async () => {
    const { server, state } = createDemo()
    const ts = await createTestServer(server)

    try {
      const view = ts.configs.settings
      const nested = view.nested
      const tags = nested.tags

      expect(view.version).toBe(1)
      expect(nested.label).toBe('v1')
      expect(tags[0]).toBe('t1')

      state.version = 2
      await refreshConfig(ts.app)

      expect(view.version).toBe(2)
      expect(nested.label).toBe('v2')
      expect(tags[0]).toBe('t2')
      expect([...tags]).toEqual(['t2'])
      // service 在 create 时存进闭包的引用同样读到当前值
      expect(ts.services.user.captured()).toBe('v2/v2/t2')
    } finally {
      await ts.app.close()
    }
  })

  it('reset 清数据、重放基线任务、重跑配置，但不重跑 init()', async () => {
    const { server, state } = createDemo()
    const ts = await createTestServer(server)

    try {
      expect(state.readyTasks).toBe(1)
      expect(state.serviceInits).toBe(1)
      state.version = 2

      await ts.reset()

      expect(state.seedCleans).toBe(1)
      expect(state.readyTasks).toBe(2)
      expect(state.serviceInits).toBe(1)
      expect(state.storeCreates).toBe(1)
      // 装配时 seed 之后刷新一次（1 → 2），reset 再刷新一次（→ 3）：活视图立刻读到新一份
      expect(state.configCreates).toBe(3)
      expect(ts.configs.settings.version).toBe(2)
    } finally {
      await ts.app.close()
    }
  })

  it('reprovision 关掉旧实例并重新装配（init 重跑、内存态归零）', async () => {
    const { server, state } = createDemo()
    const first = await createTestServer(server)

    const second = await first.reprovision()

    try {
      expect(second).not.toBe(first)
      expect(state.storeCreates).toBe(2)
      expect(state.serviceInits).toBe(2)
      expect(second.stores.database.marker).toBe('db#2')
      // 重新装配沿用同一份 env 快照：测试目标不因 re-provision 漂移
      expect(second.env).toEqual(first.env)
    } finally {
      await second.app.close()
    }
  })
})

describe('plugins', () => {
  const identity = { service: 'demo', title: 'Demo', version: '1.0.0' }

  it('按数组序执行，且都在路由注册之前', async () => {
    const order: string[] = []
    const first = definePlugin({ name: 'first', setup: () => { order.push('first') } })
    const second = definePlugin({ name: 'second', setup: () => { order.push('second') } })

    const server = defineServer({
      layers: {
        stores: [],
        configs: [],
        services: [],
        routes: [],
        plugins: [first, second],
      },
      config: {
        app: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      expect(order).toEqual(['first', 'second'])
    } finally {
      await ts.app.close()
    }
  })

  it('重名在装配期直接报错', async () => {
    const a = definePlugin({ name: 'dup', setup: () => {} })
    const b = definePlugin({ name: 'dup', setup: () => {} })

    const server = defineServer({
      layers: {
        stores: [],
        configs: [],
        services: [],
        routes: [],
        plugins: [a, b],
      },
      config: {
        app: identity,
      },
    })

    await expect(createTestServer(server)).rejects.toThrow(/重复的 name/)
  })

  it('ctx 只给 uses 里声明过的单元', async () => {
    const settings = defineConfig({ name: 'settings', create: () => ({ greeting: 'hi' }) })
    const seen: { configs: string[]; services: string[]; greeting: string } = { configs: [], services: [], greeting: '' }
    const scoped = definePlugin({
      name: 'scoped',
      uses: [settings] as const,
      setup: (_app, ctx) => {
        seen.configs = Object.keys(ctx.configs)
        seen.services = Object.keys(ctx.services)
        seen.greeting = ctx.configs.settings.greeting
      },
    })

    const server = defineServer({
      layers: {
        stores: [],
        configs: [settings],
        services: [],
        routes: [],
        plugins: [scoped],
      },
      config: {
        app: identity,
      },
    })
    const ts = await createTestServer(server)

    try {
      expect(seen).toEqual({ configs: ['settings'], services: [], greeting: 'hi' })
    } finally {
      await ts.app.close()
    }
  })

  it('uses 引用了本次定义之外的单元 → 装配期报错', async () => {
    const settings = defineConfig({ name: 'settings', create: () => ({}) })
    const orphan = definePlugin({ name: 'orphan', uses: [settings] as const, setup: () => {} })

    const server = defineServer({
      layers: {
        stores: [],
        configs: [],
        services: [],
        routes: [],
        plugins: [orphan],
      },
      config: {
        app: identity,
      },
    })

    await expect(createTestServer(server)).rejects.toThrow(/不在本次定义里/)
  })

  it('uses 引用 store → 装配期报错（插件只能穿过 config / clients / services）', async () => {
    const database = defineStore({ name: 'database', create: () => ({}) })
    // 编译期已禁止；这里绕过类型确认运行期同样兜底
    const bad = definePlugin({ name: 'bad', uses: [database] as never, setup: () => {} })

    const server = defineServer({
      layers: {
        stores: [database],
        configs: [],
        services: [],
        routes: [],
        plugins: [bad],
      },
      config: {
        app: identity,
      },
    })

    await expect(createTestServer(server)).rejects.toThrow(/不能引用 store/)
  })

  it('业务生命周期阶段：setup 在装配尾部，teardown 在单元释放之前', async () => {
    const seen: string[] = []
    const database = defineStore({
      name: 'database',
      create: () => ({ marker: 'db' }),
      dispose: () => {
        seen.push('dispose:database')
      },
    })

    const server = defineServer({
      layers: {
        stores: [database],
        configs: [],
        services: [],
        routes: [],
        lifecycles: [
          {
            name: 'warmup',
            direction: 'setup',
            layers: ['store'],
            run: (node, value) => {
              if (node.name === 'database') {
                seen.push(`setup:${node.kind}:${(value as { marker: string }).marker}`)
              }
            },
          },
          {
            name: 'stop',
            direction: 'teardown',
            layers: ['store'],
            run: (node) => {
              if (node.name === 'database') {
                seen.push(`stop:${node.kind}`)
              }
            },
          },
        ],
      },
      config: {
        app: identity,
      },
    })

    const ts = await createTestServer(server)

    try {
      expect(seen).toEqual(['setup:store:db'])
    } finally {
      await ts.app.close()
    }

    expect(seen).toEqual(['setup:store:db', 'stop:store', 'dispose:database'])
  })
})

describe('startServer', () => {
  it('走完整装配 + listen，关闭时逆序释放单元', async () => {
    const { server, state } = createDemo()

    const app = await startServer(server)
    const response = await app.inject({ method: 'GET', url: '/hello/get', headers: { authorization: 'Bearer test-token' } })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ data: { greeting: 'user@v1' } })

    await app.close()

    expect(state.storeDisposes).toBe(1)
  })
})
