import { beforeAll, describe, expect, it, vi } from 'vitest'

import { createAuthMiddleware } from '../auth/index.js'
import { defineServer, generateOpenApi, startServer } from './entries.js'
import { routerSchema } from './modules/schema/builders.js'

const IDENTITY = { service: 'probe', title: 'Probe', version: '0.0.0' }

const ROUTE_SCHEMA = routerSchema({
  operationId: 'probeGet',
  summary: '探测',
  description: '探测路由',
  tags: ['探测'],
})

/**
 * 出 spec 用的定义：`config` 工厂**故意抛错**、`middlewares` 工厂记调用次数。
 *
 * 两者都能跑通就证明：出 spec 路径**既不需要配置有效**，**也不装配任何中间件**
 * （它的文档只取决于路由声明 + zod 转换）。
 */
function buildServer(registerPermissionOperations: () => Promise<void>, onMiddlewares = vi.fn()) {
  return defineServer({
    app: IDENTITY,
    resources: () => ({}),
    config: () => {
      throw new Error('config 不应在出 spec 路径被调用')
    },
    clients: () => ({}),
    services: () => ({}),
    middlewares: (ctx) => {
      onMiddlewares()

      return {
        auth: createAuthMiddleware(ctx, {
          client: { verify: async () => ({ user: {}, token: 't' }), registerPermissionOperations },
        }),
      }
    },
    routers: ({ app }) => {
      app.get('/probe', { schema: ROUTE_SCHEMA }, async () => ({ ok: true }))
    },
  })
}

/** 启动用的定义：`config` 正常返回值（`startServer` 会跑它）。 */
function buildStartableServer(registerPermissionOperations: () => Promise<void>) {
  return defineServer({
    app: IDENTITY,
    resources: () => ({}),
    config: () => ({ server: { cookieNames: ['token'] } }),
    clients: () => ({}),
    services: () => ({}),
    middlewares: (ctx) => ({
      auth: createAuthMiddleware(ctx, {
        client: { verify: async () => ({ user: {}, token: 't' }), registerPermissionOperations },
      }),
    }),
    routers: ({ app }) => {
      app.get('/probe', { schema: ROUTE_SCHEMA }, async () => ({ ok: true }))
    },
  })
}

describe('generateOpenApi', () => {
  it('产出完整文档（含框架系统路由与业务路由）', async () => {
    const spec = await generateOpenApi(buildServer(async () => {}))

    expect(Object.keys(spec.paths ?? {})).toEqual(
      expect.arrayContaining(['/', '/health', '/system/openapi', '/system/info', '/probe']),
    )
    expect(spec.info).toEqual({ title: 'Probe', version: '0.0.0' })
    expect(spec.openapi).toBe('3.0.3')
  })

  it('不向鉴权提供方提交权限目录（构建期不产生写操作）', async () => {
    const registerPermissionOperations = vi.fn(async () => {})

    await generateOpenApi(buildServer(registerPermissionOperations))

    expect(registerPermissionOperations).not.toHaveBeenCalled()
  })

  it('不装配中间件（文档只取决于路由声明，副作用随之消失）', async () => {
    const onMiddlewares = vi.fn()

    await generateOpenApi(buildServer(async () => {}, onMiddlewares))

    // `auth` 单元在出文档路径里压根不会被构造——这是「不向鉴权方写数据」的根因，
    // 而不是靠某个入口标记把它关掉。
    expect(onMiddlewares).not.toHaveBeenCalled()
  })

  it('不构造 resources / config / clients / services（文档不来自它们，构造它们只为了跑服务）', async () => {
    const onResources = vi.fn()
    const onServices = vi.fn()
    const onClients = vi.fn()

    const server = defineServer({
      app: IDENTITY,
      resources: () => {
        onResources()
        return {}
      },
      config: () => {
        throw new Error('config 不应在出 spec 路径被调用')
      },
      clients: () => {
        onClients()
        return {}
      },
      services: () => {
        onServices()
        return {}
      },
      middlewares: () => ({}),
      routers: ({ app }) => {
        app.get('/probe', { schema: ROUTE_SCHEMA }, async () => ({ ok: true }))
      },
    })

    const spec = await generateOpenApi(server)

    expect(onResources).not.toHaveBeenCalled()
    expect(onClients).not.toHaveBeenCalled()
    expect(onServices).not.toHaveBeenCalled()
    // 传的是空 services 占位，路由仍能正常注册并进入文档
    expect(Object.keys(spec.paths ?? {})).toContain('/probe')
  })

  it('不跑 config 槽位（出 spec 不要求配置有效）', async () => {
    // `config` 工厂本身就会抛错，能出 spec 即证明它没被调用
    await expect(generateOpenApi(buildServer(async () => {}))).resolves.toBeDefined()
  })

  it('不监听端口（不占用 API_PORT）', async () => {
    const spec = await generateOpenApi(buildServer(async () => {}))

    expect(spec.servers).toEqual([{ url: '/' }])
  })

  it('业务路由违反 schema 契约时出 spec 直接失败（不给漏声明留活路）', async () => {
    const server = defineServer({
      app: IDENTITY,
      resources: () => ({}),
      config: () => ({}),
      clients: () => ({}),
      services: () => ({}),
      middlewares: () => ({}),
      routers: ({ app }) => {
        // 故意不声明 schema，验证运行期守卫
        app.get('/bad', async () => ({ ok: true }))
      },
    })

    await expect(generateOpenApi(server)).rejects.toThrow(/GET \/bad 缺少 schema/)
  })
})

describe('startServer', () => {
  // 入口一定 listen，所以这里要一个合法端口：`0` 让内核分配空闲端口，测试不抢固定端口
  beforeAll(() => {
    process.env.API_PORT = '0'
  })

  it('运行期照常提交权限目录（与出 spec 入口相反）', async () => {
    const registerPermissionOperations = vi.fn(async () => {})

    const app = await startServer(buildStartableServer(registerPermissionOperations))

    // `startServer` 的契约就是「一定 listen」：端口交给内核分配（`API_PORT=0`），不靠开关
    expect(app.server.listening).toBe(true)
    // startServer 内部已 `ready()`，钩子应在返回前执行完
    expect(registerPermissionOperations).toHaveBeenCalledTimes(1)

    const [payload] = registerPermissionOperations.mock.calls[0] as unknown as [
      { service: string; version: string; operations: { operation: string }[] },
    ]
    expect(payload.service).toBe('probe')
    expect(payload.version).toBe('0.0.0')
    expect(payload.operations.map((item) => item.operation)).toEqual(
      expect.arrayContaining(['probeGet', 'getOpenApiDocument']),
    )

    await app.close()
  })

  it('clients 在 config 之后、services 之前构造，并被 services / middlewares / routers 共享同一实例', async () => {
    const order: string[] = []
    const seen: Record<string, unknown> = {}

    const server = defineServer({
      app: IDENTITY,
      resources: () => ({}),
      config: () => {
        order.push('config')
        return { account: { serviceUrl: 'https://account.invalid' } }
      },
      clients: (ctx) => {
        order.push('clients')
        // 客户端地址来自业务配置（不是 env）——这正是它不能放进 resources 的原因
        return { account: { baseUrl: ctx.config.account.serviceUrl } }
      },
      services: (ctx) => {
        order.push('services')
        // 两个 service 拿到的是**同一份**客户端实例：services 之间禁止互依，只能靠这一层共享
        seen.serviceFirst = ctx.clients.account
        seen.serviceSecond = ctx.clients.account
        return {}
      },
      middlewares: (ctx) => {
        seen.middleware = ctx.clients.account
        return {}
      },
      routers: (ctx) => {
        order.push('routers')
        seen.router = ctx.clients.account
        ctx.app.get('/probe', { schema: ROUTE_SCHEMA }, async () => ({ ok: true }))
      },
    })

    const app = await startServer(server)

    expect(order).toEqual(['config', 'clients', 'services', 'routers'])
    expect(seen.serviceFirst).toEqual({ baseUrl: 'https://account.invalid' })
    expect(seen.serviceSecond).toBe(seen.serviceFirst)
    expect(seen.middleware).toBe(seen.serviceFirst)
    expect(seen.router).toBe(seen.serviceFirst)

    await app.close()
  })

  it('clients 阶段在 services 之后关闭（服务 dispose 时外部客户端仍可用）', async () => {
    const order: string[] = []

    const server = defineServer({
      app: IDENTITY,
      resources: () => ({}),
      config: () => ({}),
      clients: (ctx) => {
        ctx.disposer.add(() => {
          order.push('clients')
        })
        return {}
      },
      services: (ctx) => {
        ctx.disposer.add(() => {
          order.push('services')
        })
        return {}
      },
      middlewares: () => ({}),
      routers: () => {},
    })

    const app = await startServer(server)
    await app.close()

    expect(order).toEqual(['services', 'clients'])
  })
})
