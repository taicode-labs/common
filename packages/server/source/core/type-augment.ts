/**
 * Fastify 类型增强：`request.user` / `request.token` 与路由级 `config.accessControls` /
 * `config.rateLimit`。auth 与限流中间件迁回后直接消费这些声明。
 *
 * 应用自己的路由级声明也走 `FastifyContextConfig`：包里写一次
 *
 * ```ts
 * declare module 'fastify' {
 *   interface FastifyContextConfig {
 *     flags?: readonly string[]
 *   }
 * }
 * ```
 *
 * 之后 `defineRouter({ config: { flags: ['beta'] } })` 就有类型，插件 / 钩子在请求期
 * 用 `request.routeOptions.config.flags` 读回。
 */

import type { FastifyContextConfig } from 'fastify'

/** 路由级访问控制声明 */
export type AccessControl = 'NoLoginRequired' | 'IgnorePermission' | 'RequiredSecurityCode'

export interface RateLimitRule {
  limit: number
  /** 窗口大小（秒） */
  window: number
  /** 限流键维度，默认 `['ip']` */
  keys?: string[]
}

/**
 * 路由级自定义声明：`defineRouter({ config })` 原样进 `app.route({ config })`。
 *
 * 保留键（`accessControls` / `rateLimit`）不在这个类型里——它们只能由 `access` /
 * `rateLimit` 声明，免得同一件事出现两个写法。
 */
export type RouteConfig = Omit<FastifyContextConfig, 'accessControls' | 'rateLimit'>

declare module 'fastify' {
  interface FastifyRequest {
    /** 认证后由 auth 中间件填充 */
    user?: unknown
    /** 认证后由 auth 中间件填充 */
    token?: unknown
  }

  interface FastifyContextConfig {
    accessControls?: AccessControl[]
    rateLimit?: RateLimitRule
  }
}
