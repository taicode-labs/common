/**
 * 框架统一提供的类型增强（设计 §8「类型增强」红线）。
 *
 * `request.user` / `request.token` / `request.id` 与 `routeOptions.config.accessControls`（以及
 * 限流规则 `rateLimit`）的 `declare module 'fastify'` 由 common 统一提供，各仓删除自建声明。
 */

import type { RequestContext } from './modules/context/index.js'

/** 路由级访问控制声明（各服务在 `routeOptions.config.accessControls` 里写） */
export type AccessControl = 'NoLoginRequired' | 'IgnorePermission' | 'RequiredSecurityCode'

/** 路由级限流规则（`createRateLimitMiddleware` 消费，另有路由级 `config.rateLimit`） */
export interface RateLimitRule {
  limit: number
  /** 窗口大小（秒） */
  window: number
  /** 限流键维度，默认 `['ip']` */
  keys?: string[]
}

declare module 'fastify' {
  interface FastifyRequest {
    /** 认证后由 `auth` 中间件填充 */
    user?: unknown
    /** 认证后由 `auth` 中间件填充 */
    token?: unknown
    /** 由 core 固定注入的请求级上下文（`registerRequestContext`） */
    ctx?: RequestContext
  }

  interface FastifyContextConfig {
    /** 路由级访问控制（`NoLoginRequired` / `IgnorePermission` / `RequiredSecurityCode`） */
    accessControls?: AccessControl[]
    /** 路由级限流规则 */
    rateLimit?: RateLimitRule
  }
}
