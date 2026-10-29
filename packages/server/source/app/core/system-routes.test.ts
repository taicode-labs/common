import { describe, expect, it } from 'vitest'

import { defineServer, generateOpenApi, startServer } from '../entries.js'

import type { Server } from '../types.js'

/**
 * 框架内置系统路由（`core/system-routes.ts`）——**框架自动注册、应用侧零注册**。
 *
 * 四个端点与既有应用 `createSystemRouter` 契约对齐（路径 / 方法 / 信封 / NoLogin 语义）：
 * `GET /`、`GET /health`、`POST /system/health`、`POST /system/info`。
 *
 * 本文件同时验证：即使 `routers` 槽位不写任何业务路由（`() => {}`），框架仍自动注册系统路由。
 */

interface TestConfig {
  server?: { serverUrl?: string; url?: string; cookieNames?: string[] } | null
  admin?: { usernames?: string[] } | null
}

/** 建一个无业务路由的最小服务器（`routers` 必填但不注册任何业务路由，验证系统路由由框架自动注册） */
function createServer(services: Record<string, unknown> = {}, config: TestConfig = {}): Server<Record<string, never>, TestConfig, Record<string, unknown>> {
  return defineServer({
    app: { service: 'system-routes-test', title: 'System Routes Test', version: '9.9.9' },
    resources: () => ({}),
    config: () => config,
    services: () => services,
    middlewares: () => [],
    // `routers` 必填：无业务路由也要显式传入空实现
    routers: () => {},
  })
}

describe('框架内置系统路由（core/system-routes.ts）', () => {
  it('GET /：返回服务可用性（信封 `data` = identity.service）', async () => {
    const app = await startServer(createServer(), { listen: false })
    try {
      const response = await app.inject({ method: 'GET', url: '/' })
      expect(response.statusCode).toBe(200)
      expect(response.json()).toEqual({ status: 'SUCCESS', message: 'ok', data: 'system-routes-test' })
    } finally {
      await app.close()
    }
  })

  it('GET /health：全部 service 健康 → { healthy: true }', async () => {
    const app = await startServer(createServer({ ok: { health: async () => true } }), { listen: false })
    try {
      const response = await app.inject({ method: 'GET', url: '/health' })
      expect(response.statusCode).toBe(200)
      expect(response.json()).toEqual({ status: 'SUCCESS', message: 'ok', data: { healthy: true } })
    } finally {
      await app.close()
    }
  })

  it('GET /health：任一 service 不健康 → 500 UNKNOWN_ERROR', async () => {
    const app = await startServer(createServer({ bad: { health: async () => false } }), { listen: false })
    try {
      const response = await app.inject({ method: 'GET', url: '/health' })
      expect(response.statusCode).toBe(500)
      expect(response.json()).toEqual({ status: 'UNKNOWN_ERROR', message: '系统错误', data: null })
    } finally {
      await app.close()
    }
  })

  it('GET /health：service 的 health() 抛错 → 500 UNKNOWN_ERROR', async () => {
    const app = await startServer(
      createServer({
        boom: {
          health: async () => {
            throw new Error('down')
          },
        },
      }),
      { listen: false },
    )
    try {
      const response = await app.inject({ method: 'GET', url: '/health' })
      expect(response.statusCode).toBe(500)
      expect(response.json()).toMatchObject({ status: 'UNKNOWN_ERROR', data: null })
    } finally {
      await app.close()
    }
  })

  it('POST /system/health：健康两态与 GET /health 同口径', async () => {
    const healthy = await startServer(createServer({ ok: { health: async () => true } }), { listen: false })
    const unhealthy = await startServer(createServer({ bad: { health: async () => false } }), { listen: false })
    try {
      const okResponse = await healthy.inject({ method: 'POST', url: '/system/health' })
      expect(okResponse.statusCode).toBe(200)
      expect(okResponse.json()).toEqual({ status: 'SUCCESS', message: 'ok', data: { healthy: true } })

      const badResponse = await unhealthy.inject({ method: 'POST', url: '/system/health' })
      expect(badResponse.statusCode).toBe(500)
      expect(badResponse.json()).toMatchObject({ status: 'UNKNOWN_ERROR', data: null })
    } finally {
      await healthy.close()
      await unhealthy.close()
    }
  })

  it('POST /system/info：version 取自身份块 + 进程；runtime 现读配置（server / admin）', async () => {
    const app = await startServer(
      createServer(
        {},
        {
          server: { serverUrl: 'https://api.example.com', cookieNames: ['token', 'sid'] },
          admin: { usernames: ['root', 'ops'] },
        },
      ),
      { listen: false },
    )
    try {
      const response = await app.inject({ method: 'POST', url: '/system/info' })
      expect(response.statusCode).toBe(200)

      const body = response.json() as {
        status: string
        data: { version: Record<string, unknown>; runtime: Record<string, unknown> }
      }
      expect(body.status).toBe('SUCCESS')
      expect(body.data.version).toMatchObject({
        app: '9.9.9',
        name: 'system-routes-test',
        title: 'System Routes Test',
        node: process.version,
        platform: process.platform,
      })
      expect(body.data.runtime).toEqual({
        serverUrl: 'https://api.example.com',
        cookieNames: ['token', 'sid'],
        adminUsernames: ['root', 'ops'],
      })
    } finally {
      await app.close()
    }
  })

  it('POST /system/info：配置缺失时 runtime 缺省为 null / []', async () => {
    const app = await startServer(createServer(), { listen: false })
    try {
      const response = await app.inject({ method: 'POST', url: '/system/info' })
      const body = response.json() as { data: { runtime: Record<string, unknown> } }
      expect(body.data.runtime).toEqual({ serverUrl: null, cookieNames: [], adminUsernames: [] })
    } finally {
      await app.close()
    }
  })

  it('POST /system/info：server 配置用 `url`（兼容字段名）也能取到', async () => {
    const app = await startServer(createServer({}, { server: { url: 'https://alt.example.com' } }), {
      listen: false,
    })
    try {
      const response = await app.inject({ method: 'POST', url: '/system/info' })
      const body = response.json() as { data: { runtime: Record<string, unknown> } }
      expect(body.data.runtime).toEqual({ serverUrl: 'https://alt.example.com', cookieNames: [], adminUsernames: [] })
    } finally {
      await app.close()
    }
  })

  it('routers 必填：注册业务路由时系统路由已在位', async () => {
    const server = defineServer({
      app: { service: 'system-routes-with-business', title: 'With Business', version: '1.0.0' },
      resources: () => ({}),
      config: () => ({}),
      services: () => ({}),
      middlewares: () => [],
      routers: (ctx) => {
        ctx.app.get('/business/ping', () => ({ pong: true }))
      },
    })
    const app = await startServer(server, { listen: false })
    try {
      const business = await app.inject({ method: 'GET', url: '/business/ping' })
      expect(business.statusCode).toBe(200)
      expect(business.json()).toEqual({ status: 'SUCCESS', message: 'ok', data: { pong: true } })

      const systemRoot = await app.inject({ method: 'GET', url: '/' })
      expect(systemRoot.statusCode).toBe(200)
    } finally {
      await app.close()
    }
  })

  it('generateOpenApi：出 spec 路径同样包含 4 条系统路由（不读配置）', async () => {
    const spec = (await generateOpenApi(createServer())) as unknown as { paths?: Record<string, unknown> }
    expect(Object.keys(spec.paths ?? {})).toEqual(
      expect.arrayContaining(['/', '/health', '/system/health', '/system/info']),
    )
  })
})
