import { createRedisClient, RedisCache } from './cache.js'

import type { ConfigEnv } from '../core/env.js'
import type { LoggerLike, RedisHandle } from '../core/types.js'

/**
 * 引导期 Redis / cache helper（N2 §2.13）。
 *
 * 在 `resources(ctx)` 槽位里按需调用（框架自己**不**创建 Redis）；释放**在创建处**登记：
 *
 * ```ts
 * resources: (ctx) => {
 *   const redis = createRedis(ctx.env, ctx.log)          // 无 REDIS_URL → undefined
 *   if (redis) {
 *     ctx.disposer.add(() => redis.dispose())            // 关闭时 resources 阶段最后 flush
 *   }
 *   return { redis, cache: createCache({ env: ctx.env, prefix: 'account', redis }) }
 * }
 * ```
 *
 * `REDIS_URL` 由 helper 直接读 `env`（固定约定），**不**取自 `config`；`redis` / `cache` 一律是
 * **惰性包装**：构造时不建连、不 ping，首次真正使用才建连 —— 「出 spec 不连库/Redis」结构性成立。
 * 释放永远走调用方在 `ctx.disposer` 里的登记，框架不替资源持有句柄。
 */

/**
 * 构造 Redis 句柄（惰性包装：不建连、不 ping）。
 *
 * 无 `REDIS_URL` 时返回 `undefined` —— 资源包里写成 `redis: RedisHandle | undefined` 即可
 * （显式可选，运行时缺省）。
 */
export function createRedis(env: ConfigEnv, log?: LoggerLike): RedisHandle | undefined {
  const redisUrl = env.REDIS_URL

  if (!redisUrl) {
    log?.debug({}, '[redis] REDIS_URL not configured; cache falls back to in-process L1')
    return undefined
  }

  const client = createRedisClient({ url: redisUrl })
  return {
    client,
    dispose: async () => {
      if (client.isOpen) {
        await client.quit().catch(() => undefined)
      } else {
        // 未建连（从未使用过）时 `destroy()` 会抛 "The client is closed"；释放必须是幂等的
        try {
          client.destroy()
        } catch {
          // 已关闭：无事可做
        }
      }
    },
  }
}

/** `createCache` 入参 */
export interface CacheSetupParams {
  env: ConfigEnv
  /** 键前缀（通常形如 `<service>:`），避免不同服务 / 环境互相污染 */
  prefix: string
  /** 复用既有 Redis 句柄（**推荐**：一条连接同时给 cache 与其它消费者） */
  redis?: RedisHandle
  log?: LoggerLike
}

/**
 * 构造缓存（前缀由调用方给出）。
 *
 * - 传 `redis` → 复用同一个客户端；
 * - 未传 `redis` 但有 `REDIS_URL` → 自建客户端（由 `RedisCache` 自己持有并断开）；
 * - 都没有 → 纯进程内一级缓存（不建连）。
 */
export function createCache(params: CacheSetupParams): RedisCache {
  if (params.redis) {
    return new RedisCache({ prefix: params.prefix, redisClient: params.redis.client as never })
  }

  const redisUrl = params.env.REDIS_URL
  if (redisUrl) {
    return new RedisCache({ prefix: params.prefix, redisUrl })
  }

  params.log?.debug({}, '[redis] REDIS_URL not configured; cache falls back to in-process L1')
  return new RedisCache({ prefix: params.prefix })
}

// ── 缓存 / 客户端实现（与引导期 helper 同一模块）───────────────
export { RedisCache, createRedisClient } from './cache.js'
export type { CreateRedisClientOptions, RedisCacheL1Options, RedisCacheOptions } from './cache.js'
export type { RedisClientType } from 'redis'
