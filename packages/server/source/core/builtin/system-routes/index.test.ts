import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { defineServer } from '../../design/server/define.js'
import { createTestServer } from '../../test-support/test-server.js'
import { defineConfig, defineService } from '../../design/unit/define.js'

import type { AuthConfig } from '../../design/server/auth.js'
import type { AuthVerifyResult } from '../auth/index.js'

const ORIGINAL_ENV = { ...process.env }

beforeEach(() => {
  process.env.DATABASE_URL = 'postgres://user:pass@localhost:5432/app?schema=app_test'
  process.env.ENV = 'test'
  process.env.LOG_LEVEL = 'silent'
  process.env.API_PORT = '0'
})

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

const identity = { service: 'demo', title: 'Demo', version: '2.3.4' }

/** 任何凭证都通过：系统路由本身不关心鉴权，这里只是让 `GET /system/health` 有身份 */
const anyUserAuth = {
  create: () => ({
    async verify(): Promise<AuthVerifyResult> {
      return { user: { id: 'tester' }, token: 'test-token' }
    },
    async registerOpenApi(): Promise<void> {},
  }),
} satisfies AuthConfig

const serverConfig = defineConfig({
  name: 'server',
  create: () => ({ url: 'https://api.demo.test', cookieNames: ['legacy-config-name'] }),
})

function createDemo(health: boolean) {
  const probe = defineService({
    name: 'probe',
    create: () => ({ health: async (): Promise<boolean> => health }),
  })

  return defineServer({
    modules: { auth: anyUserAuth,
      stores: [],
      configs: [serverConfig],
      services: [probe],
      routes: [],
    },
    manifest: {
      identity: identity,
    },
  })
}

describe('系统路由', () => {
  it('GET / 返回服务名，GET /health 免登录', async () => {
    const ts = await createTestServer(createDemo(true))

    try {
      const root = await ts.app.inject({ method: 'GET', url: '/' })
      expect(root.statusCode).toBe(200)
      expect(root.json()).toMatchObject({ status: 'SUCCESS', data: 'demo' })

      const health = await ts.app.inject({ method: 'GET', url: '/health' })
      expect(health.statusCode).toBe(200)
      expect(health.json()).toMatchObject({ data: { healthy: true } })
    } finally {
      await ts.app.close()
    }
  })

  it('GET /system/health 与 /health 同一判定；不健康 → 500 UNKNOWN_ERROR', async () => {
    const healthy = await createTestServer(createDemo(true))
    const broken = await createTestServer(createDemo(false))

    try {
      const ok = await healthy.app.inject({ method: 'GET', url: '/system/health', headers: { authorization: 'Bearer any' } })
      expect(ok.statusCode).toBe(200)
      expect(ok.json()).toMatchObject({ data: { healthy: true } })

      const failed = await broken.app.inject({ method: 'GET', url: '/health' })
      expect(failed.statusCode).toBe(500)
      expect(failed.json()).toMatchObject({ status: 'UNKNOWN_ERROR' })
    } finally {
      await healthy.app.close()
      await broken.app.close()
    }
  })

  it('GET /system/openapi 免登录、原样返回文档（不套信封）', async () => {
    const ts = await createTestServer(createDemo(true))

    try {
      const response = await ts.app.inject({ method: 'GET', url: '/system/openapi' })

      expect(response.statusCode).toBe(200)
      expect(response.headers['content-type']).toMatch(/application\/json/)
      const document = response.json() as { openapi?: string; paths?: Record<string, unknown>; status?: unknown }
      expect(document.status).toBeUndefined()
      expect(document.openapi).toBeTypeOf('string')
      expect(document.paths).toHaveProperty('/health')
    } finally {
      await ts.app.close()
    }
  })

  it('GET /system/info 只公开版本与运行时，cookieNames 是固定值', async () => {
    const ts = await createTestServer(createDemo(true))

    try {
      const response = await ts.app.inject({ method: 'GET', url: '/system/info' })

      expect(response.statusCode).toBe(200)
      const data = response.json().data as { version: Record<string, unknown>; runtime: Record<string, unknown> }
      expect(data.version).toMatchObject({ app: '2.3.4', name: 'demo', title: 'Demo', node: process.version, platform: process.platform })
      expect(data.runtime).toEqual({ serverUrl: 'https://api.demo.test', cookieNames: ['taicode_auth'] })
    } finally {
      await ts.app.close()
    }
  })
})
