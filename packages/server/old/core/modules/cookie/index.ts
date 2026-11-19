import cookie from '@fastify/cookie' // eslint-disable-line import/default -- @fastify/cookie 是 CJS `export =`，esModuleInterop 下默认导入即正确用法

import type { ConfigEnv } from '../../env.js'
import type { FastifyInstance, FastifyReply } from 'fastify'

/**
 * core `cookie`（设计 §5.1）——**框架内置、锁定、不可替换/修改**。
 *
 * `@fastify/cookie`；cookie 的 domain 从 `ctx.readConfig('server')` 取（**请求期惰性现读**，刷新后即生效），
 * cookie 名由调用方（`auth` 中间件）显式给出；显式设 `sameSite`（默认 `lax`）与 `secure`
 * （默认 `ENV === 'production'`）；注册在 `auth` 之前（框架内置序），故 `auth` 读 cookie 无需用户保证。
 */

export interface AuthCookieOptions {
  maxAge?: number
  path?: string
  domain?: string
}

interface CookieReadableServerConfig {
  domain?: string
}

export interface CookieCoreOptions {
  env: ConfigEnv
  /** 取最新配置中某个键的访问器（**每次调用现读**，不得缓存返回值） */
  readConfig: (key: string) => unknown
}

/** 从 `readConfig('server')` 的返回值读取 cookie domain */
function resolveCookieDomain(server: unknown): string | undefined {
  return (server as CookieReadableServerConfig | undefined)?.domain
}

export function registerCookie(app: FastifyInstance, options: CookieCoreOptions): void {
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
