/**
 * Fastify 类型增强：`request.user` / `request.token` 与路由级 `config.accessControls` /
 * `config.rateLimit`。auth 与限流中间件迁回后直接消费这些声明。
 */

/** 路由级访问控制声明 */
export type AccessControl = 'NoLoginRequired' | 'IgnorePermission' | 'RequiredSecurityCode'

export interface RateLimitRule {
  limit: number
  /** 窗口大小（秒） */
  window: number
  /** 限流键维度，默认 `['ip']` */
  keys?: string[]
}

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
