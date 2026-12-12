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
  cookieDomains?: readonly string[]
}

export interface CookieOptions {
  env: ConfigEnv
  /** 取最新配置中某个键的访问器（每次调用现读，不得缓存返回值） */
  readConfig: (key: string) => unknown
}

/** 统一域名写法：去掉首尾点、转小写；空串视为未配置 */
function normalizeDomain(domain: string | undefined): string | undefined {
  if (typeof domain !== 'string') return undefined
  const normalized = domain.trim().toLowerCase().replace(/^\.+/, '').replace(/\.+$/, '')
  return normalized === '' ? undefined : normalized
}

/**
 * 本次要写入的域层级（不含 host-only）。
 *
 * 显式 `domain` 优先于配置；配置侧是 `server.domain` + `server.cookieDomains`。
 * 去重后返回，避免同一域写两条同名 Cookie。
 */
function resolveCookieDomains(server: unknown, explicit?: string): string[] {
  const config = server as CookieReadableServerConfig | undefined
  const candidates = explicit === undefined ? [config?.domain, ...(config?.cookieDomains ?? [])] : [explicit]
  const domains: string[] = []
  for (const candidate of candidates) {
    const domain = normalizeDomain(candidate)
    if (domain !== undefined && !domains.includes(domain)) {
      domains.push(domain)
    }
  }
  return domains
}

/**
 * `@fastify/cookie` + `reply.setAuthCookie`。
 *
 * 登录 Cookie 始终写 host-only，再**额外**写到配置的每个域层级。这样浏览器能读到的
 * 同名副本都被本次写入覆盖，避免父域旧值排在 Cookie 头前面被优先取到。
 * domain 同样在请求期惰性读取，配置刷新后下一个请求即生效。
 */
export function registerCookie(app: FastifyInstance, options: CookieOptions): void {
  app.register(cookie)

  app.decorateReply(
    'setAuthCookie',
    function setAuthCookie(this: FastifyReply, name: string, value: string, cookieOptions: AuthCookieOptions = {}) {
      const attributes = {
        path: cookieOptions.path ?? '/',
        maxAge: cookieOptions.maxAge,
        sameSite: 'lax',
        secure: options.env.ENV === 'production',
      } as const

      // host-only：请求主机上的同名 Cookie 也由本次写入接管
      this.setCookie(name, value, attributes)

      const hostname = this.request.hostname.toLowerCase()
      for (const domain of resolveCookieDomains(options.readConfig('server'), cookieOptions.domain)) {
        // 域与请求主机相同时，浏览器存的其实还是同一份，无需重复写
        if (domain === hostname) continue
        this.setCookie(name, value, { ...attributes, domain })
      }
    },
  )
}
