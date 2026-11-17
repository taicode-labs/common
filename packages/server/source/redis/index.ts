// Redis 子包出口：底层客户端 / 缓存实现 + 模块工厂。
//
// `REDIS_URL` 由 `redis` 模块从 `env` 读（固定约定），**不**取自 `config`；
// redis / cache 一律是**惰性包装**：构造时不建连、不 ping，首次真正使用才建连——
// 「出 spec 不连库 / Redis」结构性成立。释放归模块生命周期。
//
// 两种用法都保留：
// - **模块**（推荐，`defineApp` 里当普通依赖）：`createRedisModule` / `createCacheModule`；
// - **helper**（工具进程 / 非模块上下文）：`createRedis` / `createCache`。

// ── 模块工厂 ──────────────────────────────────────────────────────────────
export { createRedisModule, createCacheModule } from './modules.js'
export type { CacheModuleOptions, RedisModule } from './modules.js'

// ── 缓存 / 客户端实现（与惰性 helper 同一模块）───────────────────────────
export { RedisCache, createRedisClient, createRedis, createCache } from './cache.js'
export type { CacheSetupParams, CreateRedisClientOptions, RedisCacheL1Options, RedisCacheOptions, RedisHandle } from './cache.js'
export type { RedisClientType } from 'redis'
