import type { RedisCache, RedisCacheOptions } from './cache.js'
import type { RedisClientType } from 'redis'

export type { RedisClientType } from 'redis'

/** `redisStore` 读取的 env 面（`REDIS_URL` 缺省 → 不建连，cache 退化为纯进程内 L1） */
export interface RedisEnv {
  REDIS_URL?: string
}

/** 通过 store 构造缓存时的入参：连接由 store 统一持有，调用方只关心命名空间与 TTL 策略 */
export type RedisStoreCacheOptions = Omit<RedisCacheOptions, 'redisClient' | 'redisUrl'>

export interface RedisStore {
  /** 共享客户端；未配置 `REDIS_URL` 时为 `null`（所有使用方都必须能处理这种情况） */
  readonly client: RedisClientType | null
  /** 建立连接（幂等；未配置 Redis 时直接 resolve） */
  connect(): Promise<void>
  /** 复用 store 的连接构造缓存；未配置 Redis 时得到纯 L1 缓存 */
  createCache(options: RedisStoreCacheOptions): RedisCache
  /** 释放连接（幂等） */
  dispose(): Promise<void>
}
