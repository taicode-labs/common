import { LruCache, logger } from '@taicode/common-base'
import { createClient, type RedisClientType } from 'redis'

import type { ConfigEnv } from '../core/env.js'
import type { LoggerLike } from '../core/logger.js'

/**
 * 进程内一级缓存配置。
 *
 * 一级缓存的意义是把「同一个进程内的高频重复读取」压缩到零网络开销：
 * Redis 的一次 GET 大约 0.2~1ms，而进程内查表是纳秒级。
 * 鉴权这类每请求都要走的路径，一级缓存带来的收益非常可观。
 */
export interface RedisCacheL1Options {
  /**
   * 一级缓存容量（条目数），默认 500。
   * 达到容量后按 LRU 淘汰，因此只需保证「热点」能装下即可。
   */
  maxSize?: number
  /**
   * 一级缓存存活时间（毫秒），默认 5000。
   *
   * 刻意比二级缓存短一个数量级：跨实例的失效通知依赖 Redis 的键删除，
   * 一级缓存无法被其他实例感知，只能靠短 TTL 自然过期来收敛。
   * 这也意味着一级缓存越短，权限变更生效越快。
   */
  ttlMs?: number
}

export interface RedisCacheOptions {
  /**
   * 键前缀，通常形如 `account:`。
   * 服务名 + 环境一起放进来可以避免不同服务、不同环境互相污染。
   */
  prefix: string
  /** Redis 连接串；与 redisClient 二选一 */
  redisUrl?: string
  /** 外部 Redis 客户端（多个缓存共享同一条连接时使用）；与 redisUrl 二选一 */
  redisClient?: RedisClientType
  /** 默认过期时间（秒），默认 300 */
  defaultTtlSeconds?: number
  /**
   * 空值（null / undefined）的过期时间（秒），默认 10。
   * 空值必须缓存但必须短，否则「删除后立刻重建」的语义会被缓存彻底挡住（缓存穿透）。
   */
  nullTtlSeconds?: number
  /** 一级缓存配置；传 false 关闭一级缓存，默认为开启 */
  l1?: RedisCacheL1Options | false
}

interface L1Entry {
  value: unknown
  expiredTime: number
}

/** 单次日志的最小间隔（毫秒），避免 Redis 故障时刷爆日志 */
const ERROR_LOG_INTERVAL_MS = 30_000

/** 删除键时的批大小 */
const SCAN_COUNT = 200

/**
 * Redis 缓存（可选带进程内一级缓存）。
 *
 * 设计原则：
 * 1. **缓存故障绝不影响业务**：所有方法都不会抛出异常，Redis 不可用时
 *    自动退化为「不带缓存的直读」或「仅一级缓存」，调用方无需 try/catch。
 * 2. **一级缓存是可选加速层**：`l1` 关闭时退化为纯 Redis 缓存；
 *    不传 `redisUrl`/`redisClient` 时退化为纯一级缓存（单测里就这么用）。
 * 3. **空值也缓存**：防止不存在的 key 每次穿透到数据库。
 * 4. **TTL 带抖动**：避免同一时刻写入的大量键同时过期，形成瞬时数据库尖峰。
 */
export class RedisCache {
  private readonly prefix: string
  private readonly redis: RedisClientType | null = null
  private readonly isExternalRedis: boolean = false
  private readonly defaultTtlSeconds: number
  private readonly nullTtlSeconds: number

  private readonly l1: LruCache<L1Entry> | null
  private readonly l1TtlMs: number

  /** 请求合并：同一个 key 的并发 miss 只触发一次 loader，防止缓存击穿 */
  private readonly inFlight = new Map<string, Promise<unknown>>()

  private lastErrorLogTime = 0

  constructor(options: RedisCacheOptions) {
    if (!options.prefix) {
      throw new Error('[RedisCache] prefix is required')
    }
    if (options.redisUrl && options.redisClient) {
      throw new Error('[RedisCache] Cannot specify both redisUrl and redisClient')
    }

    this.prefix = options.prefix
    this.defaultTtlSeconds = options.defaultTtlSeconds ?? 300
    this.nullTtlSeconds = options.nullTtlSeconds ?? 10

    if (options.l1 !== false) {
      const l1Options = options.l1 ?? {}
      this.l1TtlMs = l1Options.ttlMs ?? 5_000
      this.l1 = new LruCache<L1Entry>(l1Options.maxSize ?? 500)
    } else {
      this.l1 = null
      this.l1TtlMs = 0
    }

    if (options.redisClient) {
      this.redis = options.redisClient
      this.isExternalRedis = true
    } else if (options.redisUrl) {
      this.redis = createRedisClient({ url: options.redisUrl, logPrefix: this.getLogPrefix() })
    }
  }

  /** 一级缓存条目数（未开启时为 0） */
  public get size(): number {
    return this.l1?.size ?? 0
  }

  /** 一级缓存容量（未开启时为 0） */
  public get capacity(): number {
    return this.l1?.capacity ?? 0
  }

  /** 二级缓存是否可用。不可用时所有操作都会安静地退化为直读，不会抛错。 */
  public get remoteReady(): boolean {
    return this.redis === null || this.redis.isReady
  }

  /**
   * 建立连接。
   * 外部传入的客户端由持有者负责连接，这里直接返回。
   */
  public async connect(): Promise<void> {
    if (this.redis === null || this.isExternalRedis) return
    if (this.redis.isOpen) return

    await this.redis.connect()
  }

  /** 断开连接（外部分享的客户端不会被断开） */
  public disconnect(): void {
    if (this.redis === null || this.isExternalRedis) return
    if (!this.redis.isOpen) return

    this.redis.disconnect()
  }

  /**
   * 释放实例资源。
   *
   * 只清理进程内的东西，**不会**动 Redis：二级缓存是多实例共享的，
   * 某个进程退出不应该把别人的缓存一起清掉。
   */
  public async dispose(): Promise<void> {
    this.l1?.clear()
    this.inFlight.clear()
    this.disconnect()
  }

  /**
   * 清空一级缓存（同步），并尽力异步清空二级缓存里该前缀下的全部键。
   * 二级缓存的清理不阻塞调用方，失败也不影响结果。
   */
  public clear(): void {
    this.l1?.clear()

    if (this.redis?.isReady) {
      void this.deleteByPrefix('')
    }
  }

  public async get<T>(key: string): Promise<T | null> {
    return await this.getByCacheKey<T>(this.buildKey(key))
  }

  public async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    await this.setByCacheKey(this.buildKey(key), value, ttlSeconds)
  }

  public async delete(key: string): Promise<void> {
    const cacheKey = this.buildKey(key)
    this.l1?.delete(cacheKey)

    if (!this.redis?.isReady) return

    try {
      await this.redis.del(cacheKey)
    } catch (error) {
      this.logError('delete', cacheKey, error)
    }
  }

  /**
   * 按前缀批量删除。传空字符串表示清空当前缓存实例的全部键。
   *
   * 用于「改了一批数据，相关的缓存全部作废」的场景：
   * 与其维护精细的依赖关系，不如按命名空间整体作废——
   * 这类写操作本身频率很低，一次 SCAN 的代价可以接受。
   */
  public async deleteByPrefix(prefix: string): Promise<number> {
    this.l1?.clear()

    if (!this.redis?.isReady) return 0

    const match = `${this.prefix}${prefix}*`
    let deleted = 0
    let cursor = '0'

    try {
      do {
        const result = await this.redis.scan(cursor, { MATCH: match, COUNT: SCAN_COUNT })
        cursor = result.cursor
        if (result.keys.length > 0) {
          deleted += await this.redis.del(result.keys)
        }
      } while (cursor !== '0')
    } catch (error) {
      this.logError('deleteByPrefix', match, error)
    }

    return deleted
  }

  /**
   * 读缓存，未命中时执行 loader 并回填。
   *
   * 并发调用同一个 key 时只会执行一次 loader（请求合并），
   * 这是鉴权链路上最容易被打穿的场景：热点用户缓存刚失效，
   * 同一瞬间几十个请求同时涌入。
   */
  public async getOrSet<T>(key: string, loader: () => Promise<T>, ttlSeconds?: number): Promise<T> {
    const cacheKey = this.buildKey(key)

    const local = this.getLocal<T>(cacheKey)
    if (local !== undefined) return local

    const remote = await this.getByCacheKey<T>(cacheKey)
    if (remote !== null) return remote

    const pending = this.inFlight.get(cacheKey)
    if (pending !== undefined) return await pending as T

    const task = (async (): Promise<T> => {
      const value = await loader()
      await this.setByCacheKey(cacheKey, value, ttlSeconds)
      return value
    })()

    this.inFlight.set(cacheKey, task)

    try {
      return await task
    } finally {
      if (this.inFlight.get(cacheKey) === task) {
        this.inFlight.delete(cacheKey)
      }
    }
  }

  /**
   * 生成最终键。
   * 注意：调用方传入的 key 里已经带了业务前缀（如 `user:`），
   * 因此这里只负责拼接实例前缀。
   */
  private buildKey(key: string): string {
    return `${this.prefix}${key}`
  }

  /** 以下两个方法接收「已经拼好前缀的最终键」，供 getOrSet 避免重复拼前缀 */
  private async getByCacheKey<T>(cacheKey: string): Promise<T | null> {
    const local = this.getLocal<T>(cacheKey)
    if (local !== undefined) return local

    if (!this.redis?.isReady) return null

    try {
      const raw = await this.redis.get(cacheKey)
      if (raw === null) return null

      const value = JSON.parse(raw) as T
      this.setLocal(cacheKey, value)
      return value
    } catch (error) {
      this.logError('get', cacheKey, error)
      return null
    }
  }

  private async setByCacheKey<T>(cacheKey: string, value: T, ttlSeconds?: number): Promise<void> {
    this.setLocal(cacheKey, value)

    if (!this.redis?.isReady) return

    try {
      await this.redis.set(cacheKey, JSON.stringify(value), { EX: this.resolveTtl(value, ttlSeconds) })
    } catch (error) {
      this.logError('set', cacheKey, error)
    }
  }

  private getLocal<T>(cacheKey: string): T | undefined {
    if (this.l1 === null) return undefined

    const entry = this.l1.get(cacheKey)
    if (entry === undefined) return undefined
    if (entry.expiredTime < Date.now()) {
      this.l1.delete(cacheKey)
      return undefined
    }

    return entry.value as T
  }

  private setLocal(cacheKey: string, value: unknown): void {
    if (this.l1 === null) return

    // 空值不写入一级缓存：一级缓存无法被其他实例失效，
    // 让「不存在」在本地停留可能会显著拖慢新建资源的可见性。
    if (value === null || value === undefined) return

    this.l1.set(cacheKey, { value, expiredTime: Date.now() + this.l1TtlMs })
  }

  private resolveTtl(value: unknown, ttlSeconds?: number): number {
    if (value === null || value === undefined) {
      return this.nullTtlSeconds
    }

    const base = ttlSeconds ?? this.defaultTtlSeconds

    // ±10% 抖动：避免大批量键在同毫秒写入后在同一个时刻集体过期
    const jitter = base * (0.9 + Math.random() * 0.2)

    return Math.max(1, Math.round(jitter))
  }

  private getLogPrefix(): string {
    return `RedisCache:${this.prefix}`
  }

  private logError(operation: string, key: string, error: unknown): void {
    const now = Date.now()
    if (now - this.lastErrorLogTime < ERROR_LOG_INTERVAL_MS) return

    this.lastErrorLogTime = now
    logger.error(`[${this.getLogPrefix()}] ${operation} failed, cache degraded to pass-through:`, key, error)
  }
}

/**
 * 创建 Redis 客户端。
 *
 * 与 RedisQueueCommon 保持同样的连接策略，但补了两点：
 * - 连接超时受限，避免 Redis 不可达时启动流程被拖住；
 * - 重连采用固定上限的退避，避免无意义的密集重试。
 */
export interface CreateRedisClientOptions {
  url: string
  logPrefix?: string
  connectTimeoutMs?: number
}

export function createRedisClient(options: CreateRedisClientOptions): RedisClientType {
  const logPrefix = options.logPrefix ?? 'Redis'

  const client = createClient({
    url: options.url,
    socket: {
      connectTimeout: options.connectTimeoutMs ?? 5_000,
      reconnectStrategy: (retries) => Math.min(retries * 200, 3_000),
    },
  })

  client.on('error', (error) => {
    logger.error(`[${logPrefix}] Redis Client Error:`, error)
  })

  // 带 socket 配置调用 createClient 时 TS 会把 RESP 推断成联合类型，
  // 与默认的 RESP2 客户端类型不等价，这里收敛回公开的 RedisClientType。
  return client as RedisClientType
}

/**
 * Redis 句柄（惰性包装）。
 *
 * 框架**不操作** Redis 命令，只持有并在关闭时透传 dispose；构造时不建连、不 ping。
 * 因此保持开放类型，各仓注入自己的客户端实现不受约束。
 */
export interface RedisHandle {
  client: unknown
  dispose: () => void | Promise<void>
}

/**
 * 按 `env.REDIS_URL` 构造 Redis 句柄（惰性包装：不建连、不 ping）。
 *
 * 无 `REDIS_URL` 时返回 `undefined` —— 缓存退回纯进程内 L1，队列这类「必须有 Redis」的
 * 模块则据此抛装配错误（显式可选，运行时缺省）。
 */
export function createRedis(env: ConfigEnv, log?: LoggerLike): RedisHandle | undefined {
  const redisUrl = env.REDIS_URL

  if (!redisUrl) {
    log?.debug({}, '[redis] REDIS_URL not configured; cache falls back to in-process L1')
    return undefined
  }

  const client = createRedisClient({ url: redisUrl })
  return {
    client,
    dispose: async () => {
      if (client.isOpen) {
        await client.quit().catch(() => undefined)
      } else {
        // 未建连（从未使用过）时 `destroy()` 会抛 "The client is closed"；释放必须是幂等的
        try {
          client.destroy()
        } catch {
          // 已关闭：无事可做
        }
      }
    },
  }
}

/** `createCache` 入参 */
export interface CacheSetupParams {
  env: ConfigEnv
  /** 键前缀（通常形如 `<service>:`），避免不同服务 / 环境互相污染 */
  prefix: string
  /** 复用既有 Redis 句柄（**推荐**：一条连接同时给 cache 与其它消费者） */
  redis?: RedisHandle
  log?: LoggerLike
}

/**
 * 构造缓存（前缀由调用方给出）。
 *
 * - 传 `redis` → 复用同一个客户端；
 * - 未传 `redis` 但有 `REDIS_URL` → 自建客户端（由 `RedisCache` 自己持有并断开）；
 * - 都没有 → 纯进程内一级缓存（不建连）。
 */
export function createCache(params: CacheSetupParams): RedisCache {
  if (params.redis) {
    return new RedisCache({ prefix: params.prefix, redisClient: params.redis.client as never })
  }

  const redisUrl = params.env.REDIS_URL
  if (redisUrl) {
    return new RedisCache({ prefix: params.prefix, redisUrl })
  }

  params.log?.debug({}, '[redis] REDIS_URL not configured; cache falls back to in-process L1')
  return new RedisCache({ prefix: params.prefix })
}
