import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { defineServer } from '../../design/server/define.js'
import { createTestServer } from '../../test-support/test-server.js'
import { defineConfig } from '../../design/unit/define.js'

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

const identity = { service: 'demo', title: 'Demo', version: '1.0.0' }

function createServer(configs: Parameters<typeof defineServer>[0]['modules']['configs']) {
  return defineServer({
    modules: {
      stores: [],
      configs,
      services: [],
      routes: [],
    },
    manifest: {
      identity: identity,
    },
  })
}

describe('CORS', () => {
  it('未配置 → 放行任意来源，且带 credentials', async () => {
    const ts = await createTestServer(createServer([]))

    try {
      const response = await ts.app.inject({ method: 'GET', url: '/', headers: { origin: 'https://any.test' } })

      expect(response.statusCode).toBe(200)
      expect(response.headers['access-control-allow-origin']).toBe('https://any.test')
      expect(response.headers['access-control-allow-credentials']).toBe('true')
    } finally {
      await ts.app.close()
    }
  })

  it('配置了 origins → 只放行列出的来源（请求期现读配置）', async () => {
    const corsConfig = defineConfig({ name: 'cors', create: () => ({ enabled: true, origins: ['https://allowed.test'] }) })
    const ts = await createTestServer(createServer([corsConfig]))

    try {
      const allowed = await ts.app.inject({ method: 'GET', url: '/', headers: { origin: 'https://allowed.test' } })
      expect(allowed.headers['access-control-allow-origin']).toBe('https://allowed.test')

      const denied = await ts.app.inject({ method: 'GET', url: '/', headers: { origin: 'https://other.test' } })
      expect(denied.headers['access-control-allow-origin']).toBeUndefined()
    } finally {
      await ts.app.close()
    }
  })
})
