import type { SystemError, UserError } from '@taicode/common-base'
import type { RequestContext } from './modules/context/index.js'
import type { FastifyBaseLogger, FastifyInstance, RawServerDefault } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import type { IncomingMessage, ServerResponse } from 'node:http'

/**
 * 路由级类型安全的载体：带 `ZodTypeProvider` 的 `FastifyInstance`。
 *
 * 裸 `FastifyInstance` 会让路由的 `params` / `body` / `query` 全是 `unknown`；带上 provider 后
 * `request.params.id` 有类型。
 */
export type AppInstance = FastifyInstance<
  RawServerDefault,
  IncomingMessage,
  ServerResponse,
  FastifyBaseLogger,
  ZodTypeProvider
>

/** OpenAPI 文档对象（结构由 `@fastify/swagger` 决定，框架不解析） */
export type OpenApiDocument = Record<string, unknown>

/** 路由级访问控制声明（各服务在 `routeOptions.config.accessControls` 里写） */
export type AccessControl = 'NoLoginRequired' | 'IgnorePermission' | 'RequiredSecurityCode'

/**
 * 存储错误分类器（响应层用）。
 *
 * 一个模块一个分类器：只认领自己错误域内的错误，认领不了返回 `null` 交给下一个。
 * 返回值只能是 `UserError`（→400）或 `SystemError`（→500）。`start()` 按模块名收集，
 * `startServer()` 写入 `core` 模块；全部未命中 / 一个都没声明 → 响应层落 `UNKNOWN_ERROR` 兜底。
 */
export type ErrorClassifier = (error: unknown) => UserError | SystemError | null

/** 路由级限流规则（`rateLimitPlugin` 消费） */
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
