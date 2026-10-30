import { describe, expect, it, vi } from 'vitest'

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

  it('不构造 resources / services（文档不来自它们，构造它们只为了跑服务）', async () => {
    const onResources = vi.fn()
    const onServices = vi.fn()

    const server = defineServer({
      app: IDENTITY,
      resources: () => {
        onResources()
        return {}
      },
      config: () => {
        throw new Error('config 不应在出 spec 路径被调用')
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
  it('运行期照常提交权限目录（与出 spec 入口相反）', async () => {
    const registerPermissionOperations = vi.fn(async () => {})

    const app = await startServer(buildStartableServer(registerPermissionOperations), { listen: false })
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
})
