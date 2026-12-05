/**
 * Fastify 类型增强：`request.user` / `request.token` 与路由级 `config.accessControls` /
 * `config.rateLimit`。内置能力插件直接消费这些声明。
 */

/** 路由级访问控制声明 */
export type AccessControl = 'NoLoginRequired' | 'IgnorePermission' | 'RequiredSecurityCode'

/** 限流键维度：每个取值都有框架定义好的语义（见 `rate-limit/index.ts`） */
export type RateLimitKey = 'ip' | 'user' | 'userId' | 'username' | 'path'

export interface RateLimitRule {
  limit: number
  /** 窗口大小（秒） */
  window: number
  /** 限流键维度，默认 `['ip']` */
  keys?: readonly RateLimitKey[]
}

declare module 'fastify' {
  interface FastifyRequest {
    /** 认证后由 auth 中间件填充 */
    user?: unknown
    /** 认证后由 auth 中间件填充 */
    token?: unknown
    /** auth 实现返回的受信认证上下文（凭证类型、服务身份等） */
    authContext?: import('../../builtin/auth/index.js').AuthVerificationContext
  }

  interface FastifyContextConfig {
    accessControls?: AccessControl[]
    rateLimit?: RateLimitRule
  }
}
