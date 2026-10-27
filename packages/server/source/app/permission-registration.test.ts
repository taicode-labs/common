import { afterEach, describe, expect, it, vi } from 'vitest'

import { defineServer } from './define-server.js'
import { generateOpenApi } from './generate-openapi.js'
import { defaultMiddlewares } from './middleware/index.js'
import { createAuthMiddleware } from './middleware/auth.js'
import { startServer } from './start-server.js'

import type { AuthMiddlewareOptions } from './middleware/auth.js'
import type { FastifyInstance, FastifySchema } from 'fastify'

/**
 * 权限操作**自注册**（设计 §5.2 / §10-11）：`createAuthMiddleware` 默认在 `onReady` 阶段
 * 向 `${account.serviceUrl}/permission/operation/register` 提交本次启动可见的操作目录。
 *
 * 全部用例**不真实联网**：用 `vi.stubGlobal('fetch', ...)` 注入假 fetch，既验证默认实现
 * （走的就是全局 `fetch`）又保证离线。
 */

interface TestConfiguration {
  account?: { enabled?: boolean; serviceUrl?: string }
}

interface RecordedRequest {
  url: string
  method?: string
  body: unknown
}

/** 假 fetch 的响应描述：HTTP 状态 + 信封 payload */
interface FetchResponder {
  (url: string): { status: number; payload?: unknown }
}

/** 注入假 fetch：记录请求，并按 `responder` 返回最小 Response 形状 */
function stubFetch(responder: FetchResponder): { requests: RecordedRequest[]; fetchStub: ReturnType<typeof vi.fn> } {
  const requests: RecordedRequest[] = []
  const fetchStub = vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString()
    requests.push({
      url,
      method: init?.method,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    })
    const { status, payload } = responder(url)
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => payload,
    }
  })
  vi.stubGlobal('fetch', fetchStub)
  return { requests, fetchStub }
}

const listWidgetSchema = {
  operationId: 'listWidget',
  summary: 'List widgets',
  tags: ['Widget'],
} as unknown as FastifySchema

const createWidgetSchema = {
  operationId: 'createWidget',
} as unknown as FastifySchema

function createServer(configuration: TestConfiguration, authOptions?: AuthMiddlewareOptions<unknown, TestConfiguration>) {
  return defineServer({
    service: 'widgets',
    title: 'Widgets Service',
    description: '权限自注册测试用最小服务',
    version: '2.3.4',
    database: false,
    loadConfig: () => configuration,
    // 默认预设去掉 auth，换上带选项的 auth（设计 §5.2 预设只是内容）
    middlewares: (ctx) => [...defaultMiddlewares(ctx).slice(0, -1), createAuthMiddleware(authOptions)],
    services: () => ({}),
    routers: (ctx) => {
      // 公开路由（不走 verify）；本用例只关心 onReady 的自注册
      ctx.app.get(
        '/widget/list',
        { schema: listWidgetSchema, config: { accessControls: ['NoLoginRequired'] } },
        () => ({ items: [] }),
      )
      ctx.app.post(
        '/widget/create',
        { schema: createWidgetSchema, config: { accessControls: ['NoLoginRequired'] } },
        () => ({ id: 'w-1' }),
      )
    },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('权限操作自注册（设计 §5.2 / §10-11）', () => {
  it('onReady 阶段向 /permission/operation/register POST 正确请求体（service / version / operations）', async () => {
    const { requests, fetchStub } = stubFetch(() => ({ status: 200, payload: { status: 'SUCCESS', data: {} } }))

    const app: FastifyInstance = await startServer(
      createServer({ account: { enabled: true, serviceUrl: 'http://account.local' } }),
      { listen: false, runWorkers: false },
    )

    try {
      expect(fetchStub).toHaveBeenCalledTimes(1)
      expect(requests).toHaveLength(1)
      expect(requests[0].url).toBe('http://account.local/permission/operation/register')
      expect(requests[0].method).toBe('POST')
      expect(requests[0].body).toEqual({
        service: 'widgets',
        version: '2.3.4',
        operations: [
          { operation: 'listWidget', summary: 'List widgets', description: '', tags: ['Widget'] },
          { operation: 'createWidget', summary: '', description: '', tags: [] },
        ],
      })
    } finally {
      await app.close()
    }
  })

  it('account 无 serviceUrl 时不注册（自然排除 account 自身）', async () => {
    const { fetchStub } = stubFetch(() => ({ status: 200, payload: { status: 'SUCCESS' } }))

    const app = await startServer(
      createServer({ account: { enabled: false } }),
      { listen: false, runWorkers: false },
    )

    try {
      expect(fetchStub).not.toHaveBeenCalled()
    } finally {
      await app.close()
    }
  })

  it('registerPermissions: false 时不注册', async () => {
    const { fetchStub } = stubFetch(() => ({ status: 200, payload: { status: 'SUCCESS' } }))

    const app = await startServer(
      createServer({ account: { serviceUrl: 'http://account.local' } }, { registerPermissions: false }),
      { listen: false, runWorkers: false },
    )

    try {
      expect(fetchStub).not.toHaveBeenCalled()
    } finally {
      await app.close()
    }
  })

  it('注册失败（HTTP 非 2xx）不致命：startServer 仍 resolve、服务可用', async () => {
    const { fetchStub } = stubFetch(() => ({ status: 500, payload: { status: 'UNKNOWN_ERROR', message: 'boom' } }))

    const app = await startServer(
      createServer({ account: { serviceUrl: 'http://account.local' } }),
      { listen: false, runWorkers: false },
    )

    try {
      expect(fetchStub).toHaveBeenCalledTimes(1)
      const response = await app.inject({ method: 'GET', url: '/widget/list' })
      expect(response.statusCode).toBe(200)
    } finally {
      await app.close()
    }
  })

  it('HTTP ok 但信封非 SUCCESS 也不致命（成功判定与 /gateway/verify 同口径）', async () => {
    const { fetchStub } = stubFetch(() => ({ status: 200, payload: { status: 'INVALID_INPUT', message: 'bad' } }))

    const app = await startServer(
      createServer({ account: { serviceUrl: 'http://account.local' } }),
      { listen: false, runWorkers: false },
    )

    try {
      expect(fetchStub).toHaveBeenCalledTimes(1)
      const response = await app.inject({ method: 'GET', url: '/widget/list' })
      expect(response.statusCode).toBe(200)
    } finally {
      await app.close()
    }
  })

  it('fetch 抛错（网络不可达）也不致命', async () => {
    const fetchStub = vi.fn(async () => {
      throw new Error('network unreachable')
    })
    vi.stubGlobal('fetch', fetchStub)

    const app = await startServer(
      createServer({ account: { serviceUrl: 'http://account.local' } }),
      { listen: false, runWorkers: false },
    )

    try {
      expect(fetchStub).toHaveBeenCalledTimes(1)
      const response = await app.inject({ method: 'GET', url: '/widget/list' })
      expect(response.statusCode).toBe(200)
    } finally {
      await app.close()
    }
  })

  it('出 spec 路径（generateOpenApi 不调 loadConfig）不注册', async () => {
    const { fetchStub } = stubFetch(() => ({ status: 200, payload: { status: 'SUCCESS' } }))

    const spec = (await generateOpenApi(
      createServer({ account: { serviceUrl: 'http://account.local' } }),
    )) as unknown as { paths?: Record<string, unknown> }

    expect(fetchStub).not.toHaveBeenCalled()
    expect(Object.keys(spec.paths ?? {})).toEqual(
      expect.arrayContaining(['/widget/list', '/widget/create']),
    )
  })
})
