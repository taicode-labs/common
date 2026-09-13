import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createRedisClient } from '../redis-cache/redis-cache.js'
import { RateLimiter } from './rate-limiter.js'
import { RedisRateLimitStore } from './redis-store.js'

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379'

describe('RedisRateLimitStore', () => {
  let redis: ReturnType<typeof createRedisClient>
  let store: RedisRateLimitStore

  beforeEach(async () => {
    redis = createRedisClient({ url: REDIS_URL })
    await redis.connect()

    store = new RedisRateLimitStore({ prefix: 'test:rate-limit:', redisClient: redis })
    await store.delete('ip:1.2.3.4')
  })

  afterEach(async () => {
    await store.delete('ip:1.2.3.4')
    if (redis.isOpen) redis.disconnect()
  })

  it('应该在窗口内累计计数', async () => {
    await store.set('ip:1.2.3.4', {
      count: 1,
      windowStart: new Date(),
      windowEnd: new Date(Date.now() + 60_000),
    })

    const info = await store.get('ip:1.2.3.4')
    expect(info?.count).toBe(1)
  })

  it('应该让 RateLimiter 在多实例间共享计数', async () => {
    const anotherStore = new RedisRateLimitStore({ prefix: 'test:rate-limit:', redisClient: redis })
    const limiterA = new RateLimiter({ store })
    const limiterB = new RateLimiter({ store: anotherStore })

    const config = { limit: 2, window: 60 }

    expect((await limiterA.checkLimit('ip:1.2.3.4', config)).allowed).toBe(true)
    // 另一个「实例」能看到前一个实例的计数，因此第三次就被拦下
    expect((await limiterB.checkLimit('ip:1.2.3.4', config)).allowed).toBe(true)

    const third = await limiterA.checkLimit('ip:1.2.3.4', config)
    expect(third.allowed).toBe(false)
    expect(third.remaining).toBe(0)
  })

  it('应该为限流键设置与窗口一致的过期时间', async () => {
    await store.set('ip:1.2.3.4', {
      count: 1,
      windowStart: new Date(),
      windowEnd: new Date(Date.now() + 30_000),
    })

    const ttl = await redis.ttl('test:rate-limit:ip:1.2.3.4')
    expect(ttl).toBeGreaterThan(0)
    expect(ttl).toBeLessThanOrEqual(30)
  })

  it('窗口已过期时不应写入', async () => {
    await store.set('ip:1.2.3.4', {
      count: 1,
      windowStart: new Date(Date.now() - 120_000),
      windowEnd: new Date(Date.now() - 60_000),
    })

    expect(await redis.get('test:rate-limit:ip:1.2.3.4')).toBeNull()
  })

  it('Redis 不可用时应降级到进程内存储而不是放行', async () => {
    redis.disconnect()

    const result = await store.get('ip:1.2.3.4')
    expect(result).toBeNull()

    await store.set('ip:1.2.3.4', {
      count: 3,
      windowStart: new Date(),
      windowEnd: new Date(Date.now() + 60_000),
    })

    expect((await store.get('ip:1.2.3.4'))?.count).toBe(3)
  })
})
