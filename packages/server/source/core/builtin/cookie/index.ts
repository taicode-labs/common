import cookie from '@fastify/cookie' // eslint-disable-line import/default -- @fastify/cookie 是 CJS `export =`，esModuleInterop 下默认导入即正确用法

import type { ConfigEnv } from '../../design/env/index.js'
import type { FastifyInstance, FastifyReply } from 'fastify'

export interface AuthCookieOptions {
  maxAge?: number
  path?: string
  domain?: string
}

interface CookieReadableServerConfig {
  domain?: string
}

export interface CookieOptions {
  env: ConfigEnv
  /** 取最新配置中某个键的访问器（每次调用现读，不得缓存返回值） */
  readConfig: (key: string) => unknown
}

function resolveCookieDomain(server: unknown): string | undefined {
  return (server as CookieReadableServerConfig | undefined)?.domain
}

/** `@fastify/cookie` + `reply.setAuthCookie`（domain 请求期惰性读取） */
export function registerCookie(app: FastifyInstance, options: CookieOptions): void {
  app.register(cookie)

  app.decorateReply(
    'setAuthCookie',
    function setAuthCookie(this: FastifyReply, name: string, value: string, cookieOptions: AuthCookieOptions = {}) {
      this.setCookie(name, value, {
        path: cookieOptions.path ?? '/',
        maxAge: cookieOptions.maxAge,
        domain: cookieOptions.domain ?? resolveCookieDomain(options.readConfig('server')),
        sameSite: 'lax',
        secure: options.env.ENV === 'production',
      })
    },
  )
}
