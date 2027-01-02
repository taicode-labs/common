import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RedisCache, createRedisClient } from './cache.js'

// 二级缓存用例需要真实 Redis：只在显式提供 REDIS_URL 时运行；一级缓存用例始终运行
const REDIS_URL = process.env.REDIS_URL ?? ''

describe('RedisCache', () => {
  describe('纯一级缓存（未配置 Redis）', () => {
    let cache: RedisCache

    beforeEach(() => {
      cache = new RedisCache({ prefix: 'test-l1-only:', l1: { maxSize: 2, ttlMs: 1000 } })
    })

    afterEach(async () => {
      await cache.dispose()
    })

    it('应该在未配置 Redis 时退化为纯进程内缓存', async () => {
      await cache.set('a', { value: 1 })

      expect(await cache.get<{ value: number }>('a')).toEqual({ value: 1 })
      expect(cache.size).toBe(1)
      expect(cache.capacity).toBe(2)
    })

    it('应该按 LRU 容量淘汰', async () => {
      await cache.set('a', 1)
      await cache.set('b', 2)
      await cache.get('a') // 让 a 变成最近使用
      await cache.set('c', 3)

      expect(await cache.get('b')).toBeNull()
      expect(await cache.get('a')).toBe(1)
      expect(await cache.get('c')).toBe(3)
    })

    it('一级缓存过期后应该重新读取', async () => {
      await cache.set('a', 1)
      expect(await cache.get('a')).toBe(1)

      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000)
      expect(await cache.get('a')).toBeNull()
      vi.restoreAllMocks()
    })

    it('clear 应该清空一级缓存', async () => {
      await cache.set('a', 1)
      cache.clear()

      expect(cache.size).toBe(0)
      expect(await cache.get('a')).toBeNull()
    })

    it('getOrSet 应该只在未命中时执行 loader', async () => {
      const loader = vi.fn(async () => ({ value: 42 }))

      expect(await cache.getOrSet('key', loader)).toEqual({ value: 42 })
      expect(await cache.getOrSet('key', loader)).toEqual({ value: 42 })

      expect(loader).toHaveBeenCalledTimes(1)
    })

    it('getOrSet 应该与 get/set/delete 共用同一份缓存', async () => {
      await cache.set('shared', { value: 1 })

      const loader = vi.fn(async () => ({ value: 2 }))
      expect(await cache.getOrSet('shared', loader)).toEqual({ value: 1 })
      expect(loader).not.toHaveBeenCalled()

      await cache.delete('shared')
      expect(await cache.getOrSet('shared', loader)).toEqual({ value: 2 })
      expect(loader).toHaveBeenCalledTimes(1)
    })

    it('并发 getOrSet 应该只执行一次 loader', async () => {
      let release!: () => void
      const gate = new Promise<void>(resolve => { release = resolve })
      const loader = vi.fn(async () => {
        await gate
        return 7
      })

      const tasks = [cache.getOrSet('key', loader), cache.getOrSet('key', loader), cache.getOrSet('key', loader)]
      release()

      expect(await Promise.all(tasks)).toEqual([7, 7, 7])
      expect(loader).toHaveBeenCalledTimes(1)
    })
  })

  describe.skipIf(REDIS_URL === '')('二级缓存（Redis）', () => {
    let redis: ReturnType<typeof createRedisClient>
    let cache: RedisCache
    let other: RedisCache

    beforeEach(async () => {
      redis = createRedisClient({ url: REDIS_URL }) // REDIS_URL 非空由 describe.skipIf 保证
      await redis.connect()

      cache = new RedisCache({ prefix: 'test:redis-cache:', redisClient: redis, defaultTtlSeconds: 60 })
      // 另一个实例模拟「另一个进程」，一级缓存不共享，二级缓存共享
      other = new RedisCache({ prefix: 'test:redis-cache:', redisClient: redis, defaultTtlSeconds: 60 })

      await cache.deleteByPrefix('')
    })

    afterEach(async () => {
      await cache.deleteByPrefix('')
      await cache.dispose()
      await other.dispose()
      if (redis.isOpen) redis.disconnect()
    })

    it('应该通过 Redis 让不同实例共享缓存', async () => {
      await cache.set('shared', { hello: 'world' })

      expect(await other.get<{ hello: string }>('shared')).toEqual({ hello: 'world' })
    })

    it('Redis 中的键名应该只拼接一次前缀', async () => {
      await cache.getOrSet('user:1', async () => 'ok')

      expect(await redis.keys('test:redis-cache:*')).toEqual(['test:redis-cache:user:1'])
      expect(await other.get('user:1')).toBe('ok')
    })

    it('应该缓存空值以防止穿透', async () => {
      await cache.set('missing', null)

      expect(await other.get('missing')).toBeNull()
      expect(await redis.get('test:redis-cache:missing')).toBe('null')
    })

    it('空值不应该写入一级缓存', async () => {
      await cache.set('missing', null)

      expect(cache.size).toBe(0)
    })

    it('deleteByPrefix 应该只删除本前缀下的键', async () => {
      const otherPrefix = new RedisCache({ prefix: 'test:other-prefix:', redisClient: redis })
      await otherPrefix.deleteByPrefix('')

      await cache.set('user:1', 1)
      await cache.set('user:2', 2)
      await cache.set('role:1', 3)
      await otherPrefix.set('user:1', 99)

      const deleted = await cache.deleteByPrefix('user:')
      expect(deleted).toBe(2)

      expect(await cache.get('user:1')).toBeNull()
      expect(await cache.get('role:1')).toBe(3)
      expect(await otherPrefix.get('user:1')).toBe(99)

      await otherPrefix.deleteByPrefix('')
      await otherPrefix.dispose()
    })

    it('deleteByPrefix 应该同时清空一级缓存', async () => {
      await cache.set('user:1', 1)
      expect(cache.size).toBe(1)

      await cache.deleteByPrefix('user:')

      expect(cache.size).toBe(0)
      expect(await cache.get('user:1')).toBeNull()
    })

    it('clear 应该同时清理一二级缓存', async () => {
      await cache.set('user:1', 1)
      cache.clear()

      expect(cache.size).toBe(0)

      // clear 内部的二级缓存清理是异步的，等待其落地
      await vi.waitFor(async () => {
        expect(await redis.get('test:redis-cache:user:1')).toBeNull()
      })
    })

    it('delete 应该同时删除一二级缓存', async () => {
      await cache.set('user:1', 1)
      await other.get('user:1') // 让另一个实例也有一级缓存
      await cache.delete('user:1')

      expect(await cache.get('user:1')).toBeNull()
      expect(await redis.get('test:redis-cache:user:1')).toBeNull()
    })

    it('Redis 不可用时应安静降级而不抛错', async () => {
      redis.disconnect()

      await expect(cache.get('anything')).resolves.toBeNull()
      await expect(cache.set('anything', 1)).resolves.toBeUndefined()
      await expect(cache.delete('anything')).resolves.toBeUndefined()
      await expect(cache.deleteByPrefix('')).resolves.toBe(0)
    })

    it('Redis 不可用时 getOrSet 仍应返回 loader 结果', async () => {
      redis.disconnect()

      await expect(cache.getOrSet('k', async () => 'value')).resolves.toBe('value')
    })
  })
})
