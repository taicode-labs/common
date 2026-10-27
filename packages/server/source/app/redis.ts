import { createRedisClient, RedisCache } from '../redis-cache/index.js'

import type { ConfigEnv } from './env.js'
import type { LoggerLike, RedisHandle } from './types.js'

/**
 * 引导期 Redis / cache helper（设计 §3.1 ②③ / §3.2 规则 A / D9）。
 *
 * `setup` 统一引导块里**按需调用**（框架自己不再创建 Redis）：
 *
 * ```ts
 * setup: (ctx): MySetup => {
 *   const redis = createRedis(ctx) // 无 REDIS_URL → undefined
 *   return { database, redis, cache: createCache(ctx, redis) }
 * }
 * ```
 *
 * 连接串 `REDIS_URL` 由 helper 直接读 env（固定约定），**不**取自 `loadConfig` 返回值；
 * `redis` / `cache` 一律是**惰性包装**（规则 A）：构造时不建连、不 ping，首次真正使用才建连。
 */

/** 一级/二级缓存默认 TTL（秒），与 `RedisCache` 默认一致 */
export const DEFAULT_REDIS_CACHE_TTL_SECONDS = 300

/** 引导期 helper 需要的 ctx 投影（`setup(ctx)` / `ConfigContext` 都满足） */
export interface RedisSetupParams {
  env: ConfigEnv
  service: string
  log: LoggerLike
  /** 显式连接串（测试用；缺省读 `process.env.REDIS_URL`） */
  redisUrl?: string
}

/**
 * 构造 Redis 句柄（惰性包装，规则 A：不建连、不 ping）。
 *
 * 无 `REDIS_URL` 时返回 `undefined` —— 资源包里写成 `redis: RedisHandle | undefined`
 * 即可（显式可选，运行时缺省）。
 */
export function createRedis(params: RedisSetupParams): RedisHandle | undefined {
  const redisUrl = params.redisUrl ?? process.env.REDIS_URL

  if (!redisUrl) {
    params.log.debug(
      { service: params.service },
      '[redis] REDIS_URL not configured; cache falls back to in-process L1',
    )
    return undefined
  }

  const client = createRedisClient({ url: redisUrl })
  return {
    client,
    dispose: async () => {
      if (client.isOpen) {
        await client.quit().catch(() => undefined)
      } else {
        client.destroy()
      }
    },
  }
}

/**
 * 构造缓存（前缀固定 `<service>:`）。
 *
 * - 传 `redis` → 复用同一个客户端（**推荐**：一条连接同时给 cache 与失效通道）；
 * - 未传 `redis` 但有 `REDIS_URL` → 自建客户端（由 `RedisCache` 自己持有并断开）；
 * - 都没有 → 纯进程内一级缓存（不建连）。
 */
export function createCache(params: RedisSetupParams, redis?: RedisHandle): RedisCache {
  const prefix = `${params.service}:`

  if (redis) {
    return new RedisCache({ prefix, redisClient: redis.client as never })
  }

  const redisUrl = params.redisUrl ?? process.env.REDIS_URL
  if (redisUrl) {
    return new RedisCache({ prefix, redisUrl })
  }

  params.log.debug(
    { service: params.service },
    '[redis] REDIS_URL not configured; cache falls back to in-process L1',
  )
  return new RedisCache({ prefix })
}
