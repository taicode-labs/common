import { createClient, type RedisClientType } from 'redis'
import { logger } from '@taicode/common-base'
import { MemoryRateLimitStore } from './memory-store.js'
import type { RateLimitInfo, RateLimitStore } from './types.js'

export interface RedisRateLimitStoreOptions {
  /** 键前缀，避免与其他用途的键混在一起 */
  prefix?: string
  /** Redis 连接串；与 redisClient 二选一 */
  redisUrl?: string
  /** 外部 Redis 客户端；与 redisUrl 二选一 */
  redisClient?: RedisClientType
  /**
   * Redis 不可用时的降级存储，默认使用进程内 MemoryRateLimitStore。
   * 刻意不降级为「不限流」：多实例之间不再共享计数已经是能力损失，
   * 但单实例内仍然能挡住突发，比彻底放行安全得多。
   */
  fallback?: RateLimitStore
}

/**
 * 基于 Redis 的限流存储。
 *
 * 与 MemoryRateLimitStore 保持完全相同的「固定窗口」语义：
 * 窗口在第一次请求时开启，窗口结束时间写入存储并随窗口一起过期。
 * 区别只在于计数放在 Redis 里，因此多副本部署下 limit 是全局生效的
 * （进程内计数在 N 个副本下等于把 limit 放大了 N 倍）。
 *
 * 读改写之间存在极小的竞态窗口（并发请求可能少计一次），
 * 对限流来说这种近似完全可接受，换来的是无需 Lua 脚本的简单实现。
 */
export class RedisRateLimitStore implements RateLimitStore {
  private readonly prefix: string
  private readonly redis: RedisClientType | null = null
  private readonly isExternalRedis: boolean = false
  private readonly fallback: RateLimitStore

  private lastErrorLogTime = 0

  constructor(options: RedisRateLimitStoreOptions = {}) {
    if (options.redisUrl && options.redisClient) {
      throw new Error('[RedisRateLimitStore] Cannot specify both redisUrl and redisClient')
    }

    this.prefix = options.prefix ?? 'rate-limit:'
    this.fallback = options.fallback ?? new MemoryRateLimitStore()

    if (options.redisClient) {
      this.redis = options.redisClient
      this.isExternalRedis = true
    } else if (options.redisUrl) {
      this.redis = createClient({
        url: options.redisUrl,
        socket: {
          connectTimeout: 5_000,
          reconnectStrategy: (retries) => Math.min(retries * 200, 3_000),
        },
      })
      this.redis.on('error', (error) => {
        logger.error('[RedisRateLimitStore] Redis Client Error:', error)
      })
    }
  }

  public async connect(): Promise<void> {
    if (this.redis === null || this.isExternalRedis || this.redis.isOpen) return
    await this.redis.connect()
  }

  public disconnect(): void {
    if (this.redis === null || this.isExternalRedis || !this.redis.isOpen) return
    this.redis.disconnect()
  }

  public async get(key: string): Promise<RateLimitInfo | null> {
    if (!this.redis?.isReady) {
      return this.fallback.get(key)
    }

    try {
      const raw = await this.redis.get(this.buildKey(key))
      if (raw === null) return null

      const info = JSON.parse(raw) as { count: number; windowStart: string; windowEnd: string }
      return {
        count: info.count,
        windowStart: new Date(info.windowStart),
        windowEnd: new Date(info.windowEnd),
      }
    } catch (error) {
      this.logError('get', error)
      return this.fallback.get(key)
    }
  }

  public async set(key: string, info: RateLimitInfo): Promise<void> {
    if (!this.redis?.isReady) {
      return this.fallback.set(key, info)
    }

    const ttlSeconds = Math.ceil((info.windowEnd.getTime() - Date.now()) / 1000)
    if (ttlSeconds <= 0) return

    try {
      await this.redis.set(this.buildKey(key), JSON.stringify(info), { EX: ttlSeconds })
    } catch (error) {
      this.logError('set', error)
      await this.fallback.set(key, info)
    }
  }

  public async delete(key: string): Promise<void> {
    await this.fallback.delete(key)

    if (!this.redis?.isReady) return

    try {
      await this.redis.del(this.buildKey(key))
    } catch (error) {
      this.logError('delete', error)
    }
  }

  /** Redis 的键自带过期时间，无需额外清理 */
  public async cleanup(): Promise<void> {
    await this.fallback.cleanup?.()
  }

  /**
   * 清空**本前缀下**的全部计数（`SCAN` + `DEL`，不用 `KEYS`——后者在大库上会阻塞）。
   *
   * `fallback` 一并清掉：降级期间写入的计数也是计数，漏清就会留下「只有降级那段没重置」
   * 的诡异状态。
   *
   * 前缀是构造参数，所以它只会删自己这批键，不会碰同一 Redis 上其它用途的数据。
   *
   * ## 已知不足：扫描中途失败只记日志、不抛
   *
   * 与 `get` / `set` 的降级策略保持一致（Redis 抖动不该让业务抛错），但 `clear()` 的
   * 唯一用途是「让下一条用例从零配额开始」：静默失败 = 旧桶保留 = 又变成「顺序相关的
   * 偶发红」，正是本方法要消灭的形态。
   *
   * TODO（需单独评审，行为变更）：测试路径上让失败冒泡（或返回 `boolean` 交由
   * `cleanServiceUnits()` 判错），生产路径继续降级。当前 Redis 侧无对应单测。
   */
  public async clear(): Promise<void> {
    await this.fallback.clear?.()

    if (!this.redis?.isReady) return

    try {
      let cursor = '0'
      do {
        const reply = await this.redis.scan(cursor, { MATCH: `${this.prefix}*`, COUNT: 200 })
        cursor = reply.cursor
        if (reply.keys.length > 0) {
          await this.redis.del(reply.keys)
        }
      } while (cursor !== '0')
    } catch (error) {
      this.logError('clear', error)
    }
  }

  private buildKey(key: string): string {
    return `${this.prefix}${key}`
  }

  private logError(operation: string, error: unknown): void {
    const now = Date.now()
    if (now - this.lastErrorLogTime < 30_000) return

    this.lastErrorLogTime = now
    logger.error(`[RedisRateLimitStore] ${operation} failed, fallback to memory store:`, error)
  }
}
