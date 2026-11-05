import { UserError } from '@taicode/common-base'

import { createRateLimitKey, RateLimiter } from './limiter.js'
import { MemoryRateLimitStore } from './memory-store.js'
import { readServerIdentity } from '../core/modules/identity/index.js'

import type { RateLimitRule } from '../core/type-augment.js'
import type { Middleware, MiddlewareContext, MiddlewareUnit } from '../core/types.js'
import type { RateLimitStore } from './types.js'
import type { FastifyRequest } from 'fastify'

/**
 * 标准中间件单元 `rateLimit`（可替换；**不在默认预设内**）。
 *
 * **规则只有一个来源：路由的 `config.rateLimit`**（与 `auth` 的 `accessControls` 同一取向）。
 * 存储后端由调用方注入（缺省进程内 memory）。`TOO_MANY_REQUESTS` 经 `UserError` 仍映射 **400**。
 * 路由未声明 `config.rateLimit` 时该项空转。
 *
 * 注：中间件的 ctx 看不到 `resources`（中间件不得直连数据层），因此 Redis store 需由调用方
 * 在 `services` 侧构造后注入（`store`），框架不再自行探测 Redis。
 */

export interface RateLimitMiddlewareOptions {
  /** 存储后端（缺省进程内 memory） */
  store?: RateLimitStore
}

function resolveRule(request: FastifyRequest): RateLimitRule | undefined {
  return request.routeOptions?.config?.rateLimit
}

/**
 * 把路由声明的 `config.rateLimit.keys` 映射成限流键片段。
 *
 * 内置维度（**语义固定，不要靠 `as` 强转绕过**）：
 * - `ip`：请求 IP
 * - `user`：已登录用户 ID（未登录归到 `anonymous`，结果所有未登录请求共用一个计数器）
 * - `userId`：已登录用户 ID，**未登录直接抛 `AUTH_FAILED`**（用于「必须先登录」的路由）
 * - `username`：请求体 `username` 优先、其次已登录用户的 `username`（**登录前**防爆破的唯一可用维度）
 * - `path`：路由模板而不是具体 URL（避免 `/x/1`、`/x/2` 各占一个桶）
 *
 * `user` 与 `userId` 的区别**不是笔误**：前者容忍匿名（共享 `anonymous` 桶），后者要求身份存在。
 * 路由若写了 `userId` 却没挂 `authReqired`，限流会先于业务报错——这是刻意的：
 * 声明了「按用户限流」却不提供用户，本身就是装配错误。
 */
function buildKeys(request: FastifyRequest, keys: string[]): string[] {
  return keys.map((key) => {
    if (key === 'ip') {
      return `ip:${request.ip}`
    }
    if (key === 'user') {
      return `user:${String((request.user as { id?: unknown })?.id ?? 'anonymous')}`
    }
    if (key === 'userId') {
      const userId = (request.user as { id?: unknown } | undefined)?.id
      if (typeof userId !== 'string' || !userId) {
        throw new UserError('AUTH_FAILED', { operation: 'rateLimit.userId' }, '该路由的限流键要求已登录用户')
      }
      return `user:${userId}`
    }
    if (key === 'username') {
      const username =
        (request.body as { username?: unknown } | undefined)?.username ??
        (request.user as { username?: unknown } | undefined)?.username
      if (typeof username !== 'string' || !username) {
        throw new UserError('AUTH_FAILED', { operation: 'rateLimit.username' }, '该路由的限流键要求 username')
      }
      // 用户名大小写不敏感：`Admin` 与 `admin` 撞同一个计数器
      return `username:${username.toLowerCase()}`
    }
    if (key === 'path') {
      return `path:${request.routeOptions?.url ?? request.url}`
    }
    return `${key}:${String((request as unknown as Record<string, unknown>)[key] ?? '')}`
  })
}

export function createRateLimitMiddleware<C = unknown, S = unknown>(_ctx: MiddlewareContext<C, S>, options: RateLimitMiddlewareOptions = {}): MiddlewareUnit {
  const register: Middleware = (app) => {
    const limiter = new RateLimiter({ store: options.store ?? new MemoryRateLimitStore() })
    const prefix = `${readServerIdentity(app)?.service ?? ''}:`

    app.addHook('preValidation', async (request) => {
      const rule = resolveRule(request)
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

  return { name: 'rateLimit', register }
}

// ── 限流实现（与中间件同一模块）─────────────────────────────────
export { RateLimiter, createRateLimitKey } from './limiter.js'
export { MemoryRateLimitStore } from './memory-store.js'
export { RedisRateLimitStore } from './redis-store.js'
export type { RedisRateLimitStoreOptions } from './redis-store.js'
export type { RateLimitConfig, RateLimitInfo, RateLimiterOptions, RateLimitResult, RateLimitStore } from './types.js'
