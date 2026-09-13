export { RedisCache, createRedisClient } from './redis-cache.js'
export type { RedisCacheL1Options, RedisCacheOptions } from './redis-cache.js'
// 直接透出 redis 客户端的类型，业务侧接入时不必再自己依赖 redis 包
export type { RedisClientType } from 'redis'
