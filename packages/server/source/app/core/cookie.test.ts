import Fastify from 'fastify'
import { describe, expect, it } from 'vitest'

import { registerCookie } from './cookie.js'
import { createTestConfigEnv } from '../tests/test-support.js'

import type { ConfigEnv } from '../env.js'
import type { FastifyInstance } from 'fastify'

/**
 * cookie core（设计 §5.1）。
 *
 * cookie 名 / domain 从 `readConfig('server')` 取，且**请求期惰性现读**（刷新后即生效）；
 * 显式设 `sameSite`（默认 `lax`）与 `secure`（默认 `ENV === 'production'`）。
 */

/** `registerCookie` 装饰的 reply 方法（框架未给 `setAuthCookie` 提供 `declare module` 增强） */
interface AuthCookieReply {
  setAuthCookie: (
    name: string,
    value: string,
    options?: { maxAge?: number; path?: string; domain?: string },
  ) => void
}

interface ServerConfigStub {
  cookieNames?: string[]
  domain?: string
}

interface CreateCookieAppOptions {
  env?: ConfigEnv
  server?: ServerConfigStub
  onRead?: (key: string) => void
}

interface CookieApp {
  app: FastifyInstance
  server: ServerConfigStub
}

function createCookieApp(options: CreateCookieAppOptions): CookieApp {
  const server: ServerConfigStub = options.server ?? { cookieNames: ['token'], domain: 'a.example' }
  const app = Fastify()
  registerCookie(app, {
    env: options.env ?? createTestConfigEnv(),
    readConfig: (key) => {
      options.onRead?.(key)
      return key === 'server' ? server : undefined
    },
  })
  app.get('/set', (_request, reply) => {
    ;(reply as unknown as AuthCookieReply).setAuthCookie('token', 'value')
    return { ok: true }
  })
  app.get('/set-custom', (_request, reply) => {
    ;(reply as unknown as AuthCookieReply).setAuthCookie('sid', 'value', {
      domain: 'override.example',
      path: '/app',
      maxAge: 60,
    })
    return { ok: true }
  })
  return { app, server }
}

async function setCookieHeader(app: FastifyInstance, url = '/set'): Promise<string> {
  const response = await app.inject({ method: 'GET', url })
  const header = response.headers['set-cookie']
  return Array.isArray(header) ? header.join(';') : String(header)
}

describe('setAuthCookie', () => {
  it('默认 path=/、sameSite=lax；domain 取配置', async () => {
    const { app } = createCookieApp({})

    const header = await setCookieHeader(app)

    expect(header).toContain('token=value')
    expect(header).toContain('Path=/')
    expect(header).toContain('Domain=a.example')
    expect(header).toContain('SameSite=Lax')
    expect(header).not.toContain('Secure')
    expect(header).not.toContain('Max-Age')
  })

  it('配置没有 domain / cookieNames 时不写 Domain，默认名仍是 token', async () => {
    const { app } = createCookieApp({ server: {} })

    const header = await setCookieHeader(app)

    expect(header).toContain('token=value')
    expect(header).not.toContain('Domain=')
  })

  it('ENV=production → 自动加 Secure', async () => {
    const { app } = createCookieApp({ env: createTestConfigEnv({ ENV: 'production' }) })

    expect(await setCookieHeader(app)).toContain('Secure')
  })

  it('显式 domain / path / maxAge 覆盖配置', async () => {
    const { app } = createCookieApp({})

    const header = await setCookieHeader(app, '/set-custom')

    expect(header).toContain('sid=value')
    expect(header).toContain('Path=/app')
    expect(header).toContain('Domain=override.example')
    expect(header).toContain('Max-Age=60')
  })

  it('domain 惰性读取：注册期不读配置，每次读写最新值', async () => {
    const reads: string[] = []
    const { app, server } = createCookieApp({ onRead: (key) => reads.push(key) })

    await app.ready()
    expect(reads).toEqual([])

    await setCookieHeader(app)
    expect(reads).toContain('server')

    // 配置刷新后（同一 app 不重注册）立即生效
    server.domain = 'b.example'
    expect(await setCookieHeader(app)).toContain('Domain=b.example')
  })
})
