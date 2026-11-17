import { normalizeLogger } from '../core/logger.js'
import { defineModule } from '../core/runtime/layers.js'
import { RedisCache, createRedis } from './cache.js'

import type { AnyModule } from '@taicode/common-base/app'
import type { EnvModule } from '../core/framework/env.js'
import type { RedisCacheL1Options, RedisHandle } from './cache.js'

/**
 * `redis` 模块（`store` 层）：按 `env.REDIS_URL` 构造**惰性**句柄。
 *
 * - 无 `REDIS_URL` → 值是 `undefined`：缓存模块据此退回纯进程内 L1，队列模块据此报装配错误；
 * - 句柄归模块生命周期：`dispose` 关掉客户端（从未建连时也幂等）。
 *
 * 模块名固定为 `redis`——它是「本服务的那条 Redis 连接」这一件事，一个图里只该有一份。
 */
export function createRedisModule<Env = object>(env: EnvModule<Env>) {
  return defineModule('store', {
    name: 'redis',
    dependencies: [env] as [EnvModule<Env>],
    setup: ({ deps, log }) => {
      const handle = createRedis(deps.env, normalizeLogger(log))

      return {
        value: handle,
        dispose: async () => {
          await handle?.dispose()
        },
      }
    },
  })
}

export type RedisModule<Env = object> = ReturnType<typeof createRedisModule<Env>>

export interface CacheModuleOptions<Redis extends AnyModule = AnyModule> {
  /** 模块名：同一图里多个缓存实例靠它区分（模块值是 `RedisCache`） */
  readonly name: string
  /** `createRedisModule()` 的产物；值为 `undefined` 时缓存退回纯 L1 */
  readonly redis: Redis
  /** 键前缀，通常形如 `<service>:`；不同服务 / 环境必须不同 */
  readonly prefix: string
  /** 默认过期时间（秒），默认 300 */
  readonly defaultTtlSeconds?: number
  /** 空值过期时间（秒），默认 10 */
  readonly nullTtlSeconds?: number
  /** 一级缓存配置；传 `false` 关闭 */
  readonly l1?: RedisCacheL1Options | false
}

/**
 * `cache` 模块（`client` 层）：把 `redis` 句柄包成带前缀的 `RedisCache`。
 *
 * 缓存实例按业务命名空间创建（`name` + `prefix`），复用同一条 Redis 连接；
 * 未配置 Redis 时自动退化为纯进程内 L1，业务代码不需要分支。
 */
export function createCacheModule<Redis extends AnyModule>(options: CacheModuleOptions<Redis>) {
  return defineModule('client', {
    name: options.name,
    dependencies: [options.redis] as [Redis],
    setup: ({ deps }) => {
      const handle = (deps as unknown as Record<string, unknown>)[options.redis.name] as RedisHandle | undefined

      const cache = new RedisCache({
        prefix: options.prefix,
        defaultTtlSeconds: options.defaultTtlSeconds,
        nullTtlSeconds: options.nullTtlSeconds,
        l1: options.l1,
        // 句柄存在就复用它的连接；没有则完全不碰网络，只留 L1
        redisClient: handle?.client as never,
      })

      return {
        value: cache,
        dispose: () => cache.dispose(),
      }
    },
  })
}

export type CacheModule<Redis extends AnyModule = AnyModule> = ReturnType<typeof createCacheModule<Redis>>
