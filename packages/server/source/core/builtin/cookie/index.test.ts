import Fastify from 'fastify'
import { describe, expect, it } from 'vitest'

import { registerCookie } from './index.js'

import type { ConfigEnv } from '../../design/env/index.js'
import type { AuthCookieOptions } from './index.js'
import type { FastifyInstance, FastifyReply } from 'fastify'

interface AuthCookieReply {
  setAuthCookie(name: string, value: string, options?: AuthCookieOptions): void
}

function setAuthCookie(reply: FastifyReply, name: string, value: string, options?: AuthCookieOptions): void {
  const target = reply as unknown as AuthCookieReply
  target.setAuthCookie(name, value, options)
}

function createApp(env: string, readConfig: () => unknown): FastifyInstance {
  const app = Fastify({ logger: false })
  registerCookie(app, { env: { ENV: env } as ConfigEnv, readConfig })
  return app
}

interface CookieResponse {
  headers: Record<string, unknown>
}

function cookieOf(response: CookieResponse): string {
  const header = response.headers['set-cookie']
  return Array.isArray(header) ? header.join('\n') : String(header)
}

describe('registerCookie', () => {
  it('domain 从配置请求期现读，path 默认 /，sameSite lax', async () => {
    let domain: string | undefined = '.demo.test'
    const app = createApp('development', () => ({ domain }))
    app.get('/login', async (_request, reply) => {
      setAuthCookie(reply, 'token', 'abc')
      return { ok: true }
    })

    const first = cookieOf(await app.inject({ url: '/login' }))
    expect(first).toContain('token=abc')
    expect(first).toContain('Domain=.demo.test')
    expect(first).toContain('Path=/')
    expect(first).toContain('SameSite=Lax')
    expect(first).not.toContain('Secure')

    domain = '.next.test'
    const second = cookieOf(await app.inject({ url: '/login' }))
    expect(second).toContain('Domain=.next.test')
  })

  it('生产环境加 Secure', async () => {
    const app = createApp('production', () => undefined)
    app.get('/login', async (_request, reply) => {
      setAuthCookie(reply, 'token', 'abc')
      return { ok: true }
    })

    const cookie = cookieOf(await app.inject({ url: '/login' }))
    expect(cookie).toContain('Secure')
    expect(cookie).not.toContain('Domain=')
  })

  it('显式选项覆盖默认值', async () => {
    const app = createApp('development', () => ({ domain: '.from-config.test' }))
    app.get('/login', async (_request, reply) => {
      setAuthCookie(reply, 'token', 'abc', { domain: '.explicit.test', maxAge: 60, path: '/api' })
      return { ok: true }
    })

    const cookie = cookieOf(await app.inject({ url: '/login' }))
    expect(cookie).toContain('Domain=.explicit.test')
    expect(cookie).toContain('Path=/api')
    expect(cookie).toContain('Max-Age=60')
  })
})
