import cookie from '@fastify/cookie' // eslint-disable-line import/default -- @fastify/cookie 是 CJS `export =`，esModuleInterop 下默认导入即正确用法

import type { ConfigEnv } from '../env.js'
import type { FastifyInstance, FastifyReply } from 'fastify'

/**
 * core `cookie`（设计 §5.1）——**框架内置、锁定、不可替换/修改**。
 *
 * `@fastify/cookie`；cookie 名 / domain 从 `ctx.readConfig('server')` 取（**请求期惰性现读**，刷新后即生效）；
 * 显式设 `sameSite`（默认 `lax`）与 `secure`（默认 `ENV === 'production'`）；注册在 `auth` 之前
 * （框架内置序），故 `auth` 读 cookie 无需用户保证。
 */

export interface AuthCookieOptions {
  maxAge?: number
  path?: string
  domain?: string
}

interface CookieReadableServerConfig {
  cookieNames?: string[]
  domain?: string
}

export interface CookieCoreOptions {
  env: ConfigEnv
  /** 取最新配置中某个键的访问器（**每次调用现读**，不得缓存返回值） */
  readConfig: (key: string) => unknown
}

/** 从 `readConfig('server')` 的返回值读取 cookie 名列表（缺省 `['token']`，对齐四家现状） */
export function resolveCookieNames(server: unknown): string[] {
  const names = (server as CookieReadableServerConfig | undefined)?.cookieNames
  return Array.isArray(names) && names.length > 0 ? names : ['token']
}

/** 从 `readConfig('server')` 的返回值读取 cookie domain */
export function resolveCookieDomain(server: unknown): string | undefined {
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
