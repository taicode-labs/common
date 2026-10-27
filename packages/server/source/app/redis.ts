import { createRedisClient, RedisCache } from '../redis-cache/index.js'

import type { ConfigEnv } from './env.js'
import type { LoggerLike, RedisHandle } from './types.js'

/**
 * 数据层单元 `redis` / `cache` 引导（设计 §3.1 ②③ / §3.2 规则 A / D9）。
 *
 * 连接串 `REDIS_URL` 由**框架在配置前**直接读 env（固定约定），**不**取自 `loadConfig` 返回值；
 * `redis` / `cache` 一律是**惰性包装**（规则 A）：构造时不建连、不 ping，首次真正使用才建连。
 */

/** 一级/二级缓存默认 TTL（秒），与 `RedisCache` 默认一致 */
export const DEFAULT_REDIS_CACHE_TTL_SECONDS = 300

export interface RedisBootstrap {
  redis?: RedisHandle
  cache: RedisCache
}

/** `createRedisBootstrap` 入参（参数签名内联对象类型已按 lint 规则外提） */
export interface RedisBootstrapParams {
  env: ConfigEnv
  service: string
  log: LoggerLike
  redisUrl?: string
}

export function createRedisBootstrap(params: RedisBootstrapParams): RedisBootstrap {
  const redisUrl = params.redisUrl ?? process.env.REDIS_URL

  if (!redisUrl) {
    // 无 REDIS_URL：cache 退化为纯进程内一级缓存（不建连）
    params.log.debug({ service: params.service }, '[redis] REDIS_URL not configured; cache falls back to in-process L1')
    return { cache: new RedisCache({ prefix: `${params.service}:` }) }
  }

  const client = createRedisClient({ url: redisUrl })
  const redis: RedisHandle = {
    client,
    dispose: async () => {
      if (client.isOpen) {
        await client.quit().catch(() => undefined)
      } else {
        client.destroy()
      }
    },
  }

  return { redis, cache: new RedisCache({ prefix: `${params.service}:`, redisClient: client }) }
}
