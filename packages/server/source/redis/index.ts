// Redis 接入（`@taicode/common-server/redis`）。
//
// 非内置模块的公开面只从本文件出去：store 在 `units.ts`，缓存与客户端实现在 `cache.ts`，
// 公开类型在 `types.ts`。组织规则见 `product/designs/create-server/design.md` §3.1。

export { redisStore } from './units.js'

export { RedisCache, createRedisClient } from './cache.js'
export type { CreateRedisClientOptions, RedisCacheL1Options, RedisCacheOptions } from './cache.js'

export type { RedisCacheSetupOptions, RedisEnv, RedisStore } from './types.js'
export type { RedisClientType } from 'redis'
