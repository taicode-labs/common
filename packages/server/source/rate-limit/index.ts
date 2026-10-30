import { UserError } from '@taicode/common-base'

import { createRateLimitKey, RateLimiter } from './limiter.js'
import { MemoryRateLimitStore } from './memory-store.js'
import { readServerIdentity } from '../core/modules/identity/index.js'

import type { RateLimitRule } from '../core/type-augment.js'
import type { Middleware, MiddlewareContext } from '../core/types.js'
import type { RateLimitStore } from './types.js'
import type { FastifyRequest } from 'fastify'

/**
 * 标准中间件单元 `rateLimit`（可替换；**不在默认预设内**）。
 *
 * 路由级限流；存储后端由调用方注入（缺省进程内 memory）。`TOO_MANY_REQUESTS` 经 `UserError`
 * 仍映射 **400**。路由未声明 `config.rateLimit` 且未给 `defaultLimit` 时该项空转。
 *
 * 注：中间件的 ctx 看不到 `resources`（中间件不得直连数据层），因此 Redis store 需由调用方
 * 在 `services` 侧构造后注入（`store`），框架不再自行探测 Redis。
 */

export interface RateLimitMiddlewareOptions {
  /** 存储后端（缺省进程内 memory） */
  store?: RateLimitStore
  /** 限流键前缀（缺省 `<service>:`） */
  keyPrefix?: string
  /** 缺省规则：路由未声明 `config.rateLimit` 时使用 */
  defaultLimit?: { max: number; windowMs: number }
}

function resolveRule(request: FastifyRequest, defaultRule: RateLimitRule | undefined): RateLimitRule | undefined {
  const configured = request.routeOptions?.config?.rateLimit
  return configured ?? defaultRule
}

function buildKeys(request: FastifyRequest, keys: string[]): string[] {
  return keys.map((key) => {
    if (key === 'ip') {
      return `ip:${request.ip}`
    }
    if (key === 'user') {
      return `user:${String((request.user as { id?: unknown })?.id ?? 'anonymous')}`
    }
    if (key === 'path') {
      return `path:${request.routeOptions?.url ?? request.url}`
    }
    return `${key}:${String((request as unknown as Record<string, unknown>)[key] ?? '')}`
  })
}

export function createRateLimitMiddleware<C = unknown, S = unknown>(ctx: MiddlewareContext<C, S>, options: RateLimitMiddlewareOptions = {}): Middleware {
  void ctx

  return (app) => {
    const limiter = new RateLimiter({ store: options.store ?? new MemoryRateLimitStore() })
    const prefix = options.keyPrefix ?? `${readServerIdentity(app)?.service ?? ''}:`
    const defaultRule: RateLimitRule | undefined = options.defaultLimit
      ? { limit: options.defaultLimit.max, window: options.defaultLimit.windowMs / 1000 }
      : undefined

    app.addHook('preValidation', async (request) => {
      const rule = resolveRule(request, defaultRule)
      if (!rule) {
        return
      }

      const keys = buildKeys(request, rule.keys ?? ['ip']).map((key) => createRateLimitKey(prefix, key))
      const result = await limiter.checkMultiLimit(keys, { limit: rule.limit, window: rule.window })
      if (!result.allowed) {
        throw new UserError('TOO_MANY_REQUESTS', undefined, '请求过于频繁')
      }
    })
  }
}

// ── 限流实现（与中间件同一模块）─────────────────────────────────
export { RateLimiter, createRateLimitKey } from './limiter.js'
export { MemoryRateLimitStore } from './memory-store.js'
export { RedisRateLimitStore } from './redis-store.js'
export type { RedisRateLimitStoreOptions } from './redis-store.js'
export type { RateLimitConfig, RateLimitInfo, RateLimiterOptions, RateLimitResult, RateLimitStore } from './types.js'
