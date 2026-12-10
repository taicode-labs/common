import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { defineServer } from '../../design/server/define.js'
import { createTestServer } from '../../test-support/test-server.js'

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

function createServer(configs: Parameters<typeof defineServer>[0]['configs']) {
  return defineServer({ app: identity, stores: [], configs, services: [], routes: [] })
}

describe('CORS', () => {
  it('公共域名与本地开发来源放行，且带 credentials', async () => {
    const ts = await createTestServer(createServer([]))

    try {
      for (const origin of [
        'https://account.taicode.app',
        'https://expense.taicode.dev',
        'http://localhost:8428',
        'http://127.0.0.1:3000',
      ]) {
        const response = await ts.app.inject({ method: 'GET', url: '/', headers: { origin } })

        expect(response.statusCode).toBe(200)
        expect(response.headers['access-control-allow-origin']).toBe(origin)
        expect(response.headers['access-control-allow-credentials']).toBe('true')
      }
    } finally {
      await ts.app.close()
    }
  })

  it('公共域名之外的来源被拒绝', async () => {
    const ts = await createTestServer(createServer([]))

    try {
      const denied = await ts.app.inject({ method: 'GET', url: '/', headers: { origin: 'https://other.test' } })
      expect(denied.headers['access-control-allow-origin']).toBeUndefined()
    } finally {
      await ts.app.close()
    }
  })
})
