import { createRateLimitKey, RateLimiter } from '../../rate-limiter/rate-limiter.js'
import { MemoryRateLimitStore } from '../../rate-limiter/memory-store.js'
import { RedisRateLimitStore } from '../../rate-limiter/redis-store.js'
import { UserError } from '../errors.js'
import { attachAdapter } from './internal.js'

import type { RateLimitRule } from '../type-augment.js'
import type { MiddlewareUnit, ServiceContext } from '../types.js'
import type { RateLimitStore } from '../../rate-limiter/types.js'
import type { FastifyRequest } from 'fastify'

/**
 * 标准中间件单元 `rateLimit`（设计 §5.2，可替换；**不在默认预设内**）。
 *
 * 路由级限流 + Redis store（未配 Redis 自动降级 memory + warn）；`TOO_MANY_REQUESTS` 经
 * `UserError` 仍映射 **400**（契约 §8）。路由未声明 `config.rateLimit` 且未给 `defaultLimit`
 * 时该项空转（`no-op`）。
 */

export interface RateLimitMiddlewareOptions {
  /** 存储后端，默认 `'redis'`（无可用 Redis 时自动降级 memory + warn） */
  store?: 'redis' | 'memory'
  /** 缺省规则：路由未声明 `config.rateLimit` 时使用 */
  defaultLimit?: { max: number; windowMs: number }
}

/**
 * 从 ctx 读 Redis 客户端：`redis` 是资源包里的**约定键**（`createRedis(ctx)` 的返回值），
 * 框架中间件是泛型的，无法从 `Setup` 静态得知，故按形状收窄。
 */
function readRedisClient(ctx: unknown): unknown {
  const redis = (ctx as { redis?: { client?: unknown } }).redis
  return redis?.client
}

function createStore<Setup, Config>(options: RateLimitMiddlewareOptions, ctx: ServiceContext<Setup, Config>): RateLimitStore {
  const store = options.store ?? 'redis'
  const redisClient = readRedisClient(ctx) as never
  if (store === 'redis' && redisClient) {
    return new RedisRateLimitStore({ prefix: `${ctx.service}:rate-limit:`, redisClient })
  }
  if (store === 'redis') {
    ctx.log.warn({ service: ctx.service }, '[middleware] redis unavailable; rate limit falls back to memory store')
  }
  return new MemoryRateLimitStore()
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

export function createRateLimitMiddleware<Setup = unknown, Config = unknown>(
  options: RateLimitMiddlewareOptions = {},
): MiddlewareUnit<Setup, Config> {
  const unit: MiddlewareUnit<Setup, Config> = {
    name: 'rateLimit',
    handle: (_input, next) => next(),
  }

  return attachAdapter(unit, {
    register: (app, ctx) => {
      const limiter = new RateLimiter({ store: createStore(options, ctx) })
      const defaultRule: RateLimitRule | undefined = options.defaultLimit
        ? { limit: options.defaultLimit.max, window: options.defaultLimit.windowMs / 1000 }
        : undefined

      app.addHook('preValidation', async (request) => {
        const rule = resolveRule(request, defaultRule)
        if (!rule) {
          return
        }

        const keys = buildKeys(request, rule.keys ?? ['ip']).map((key) =>
          createRateLimitKey(ctx.service, key),
        )
        const result = await limiter.checkMultiLimit(keys, { limit: rule.limit, window: rule.window })
        if (!result.allowed) {
          throw new UserError('TOO_MANY_REQUESTS', undefined, '请求过于频繁')
        }
      })
    },
  })
}
