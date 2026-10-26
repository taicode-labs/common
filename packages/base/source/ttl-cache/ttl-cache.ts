/**
 * TTL 缓存条目接口
 */
interface TtlCacheEntry<T> {
  /** 缓存值 */
  value: T
  /** 过期时间戳 */
  expireAt: number
  /** 创建时间戳 */
  createdAt: number
}

/**
 * TTL 缓存配置选项
 */
export interface TtlCacheOptions {
  /** 默认 TTL 时间（毫秒），默认为 5 分钟 */
  defaultTtl?: number
  /** 清理间隔（毫秒），默认为 1 分钟 */
  cleanupInterval?: number
  /** 最大缓存条目数量，默认无限制 */
  maxSize?: number
  /** 是否启用自动清理，默认为 true */
  enableCleanup?: boolean
}

/**
 * TTL 缓存统计信息
 */
export interface TtlCacheStats {
  /** 当前条目数量 */
  size: number
  /** 最大条目数量限制 */
  maxSize?: number
  /** 命中次数 */
  hits: number
  /** 未命中次数 */
  misses: number
  /** 过期次数 */
  expiredCount: number
  /** 命中率 */
  hitRate: number
}

/**
 * TTL（Time To Live）缓存实现
 * 支持过期时间、自动清理、统计信息等功能
 * 
 * 特点：
 * - 支持为每个条目设置独立的 TTL
 * - 自动定期清理过期条目
 * - 支持最大容量限制
 * - 提供详细的统计信息
 * - 优雅的资源清理机制
 */
export class TtlCache<T> {
  private cache: Map<string, TtlCacheEntry<T>>
  private cleanupTimer?: ReturnType<typeof setInterval>
  private readonly options: Required<TtlCacheOptions>
  private stats: TtlCacheStats

  constructor(options: TtlCacheOptions = {}) {
    this.options = {
      defaultTtl: options.defaultTtl ?? 5 * 60 * 1000, // 默认5分钟
      cleanupInterval: options.cleanupInterval ?? 60 * 1000, // 默认1分钟清理一次
      maxSize: options.maxSize ?? Infinity,
      enableCleanup: options.enableCleanup ?? true
    }

    if (this.options.defaultTtl <= 0) {
      throw new Error('defaultTtl must be greater than 0')
    }
    if (this.options.cleanupInterval <= 0) {
      throw new Error('cleanupInterval must be greater than 0')
    }
    if (this.options.maxSize <= 0) {
      throw new Error('maxSize must be greater than 0')
    }

    this.cache = new Map<string, TtlCacheEntry<T>>()
    this.stats = {
      size: 0,
      maxSize: this.options.maxSize === Infinity ? undefined : this.options.maxSize,
      hits: 0,
      misses: 0,
      expiredCount: 0,
      hitRate: 0
    }

    if (this.options.enableCleanup) {
      this.startCleanup()
    }
  }

  /**
   * 设置缓存项
   * @param key 缓存键
   * @param value 缓存值
   * @param ttl 过期时间（毫秒），默认使用构造函数中的值
   */
  set(key: string, value: T, ttl?: number): void {
    const now = Date.now()
    const actualTtl = ttl ?? this.options.defaultTtl
    const expireAt = now + actualTtl

    // 检查容量限制
    if (!this.cache.has(key) && this.cache.size >= this.options.maxSize) {
      // 尝试清理过期条目
      this.cleanup()
      
      // 如果清理后仍然超过容量，删除最旧的条目
      if (this.cache.size >= this.options.maxSize) {
        this.evictOldest()
      }
    }

    const entry: TtlCacheEntry<T> = {
      value,
      expireAt,
      createdAt: now
    }

    this.cache.set(key, entry)
    this.updateStats()
  }

  /**
   * 获取缓存项
   * @param key 缓存键
   * @returns 缓存值或 undefined
   */
  get(key: string): T | undefined {
    const entry = this.cache.get(key)
    
    if (!entry) {
      this.stats.misses++
      this.updateHitRate()
      return undefined
    }

    const now = Date.now()
    if (now > entry.expireAt) {
      this.cache.delete(key)
      this.stats.expiredCount++
      this.stats.misses++
      this.updateStats()
      return undefined
    }

    this.stats.hits++
    this.updateHitRate()
    return entry.value
  }

  /**
   * 检查缓存项是否存在且未过期
   * @param key 缓存键
   */
  has(key: string): boolean {
    const entry = this.cache.get(key)
    if (!entry) {
      return false
    }

    const now = Date.now()
    if (now > entry.expireAt) {
      this.cache.delete(key)
      this.stats.expiredCount++
      this.updateStats()
      return false
    }

    return true
  }

  /**
   * 删除缓存项
   * @param key 缓存键
   * @returns 是否成功删除
   */
  delete(key: string): boolean {
    const result = this.cache.delete(key)
    if (result) {
      this.updateStats()
    }
    return result
  }

  /**
   * 清空所有缓存
   */
  clear(): void {
    this.cache.clear()
    this.stats.expiredCount = 0
    this.updateStats()
  }

  /**
   * 获取当前缓存大小
   */
  get size(): number {
    return this.cache.size
  }

  /**
   * 获取缓存容量
   */
  get capacity(): number {
    return this.options.maxSize
  }

  /**
   * 获取所有未过期的键
   */
  keys(): string[] {
    const keys: string[] = []
    const now = Date.now()
    
    for (const [key, entry] of this.cache.entries()) {
      if (now <= entry.expireAt) {
        keys.push(key)
      }
    }
    
    return keys
  }

  /**
   * 获取所有未过期的值
   */
  values(): T[] {
    const values: T[] = []
    const now = Date.now()
    
    for (const entry of this.cache.values()) {
      if (now <= entry.expireAt) {
        values.push(entry.value)
      }
    }
    
    return values
  }

  /**
   * 获取所有未过期的键值对
   */
  entries(): Array<[string, T]> {
    const entries: Array<[string, T]> = []
    const now = Date.now()
    
    for (const [key, entry] of this.cache.entries()) {
      if (now <= entry.expireAt) {
        entries.push([key, entry.value])
      }
    }
    
    return entries
  }

  /**
   * 获取或设置缓存（如果不存在）
   * @param key 缓存键
   * @param factory 工厂函数，用于生成缓存值
   * @param ttl 过期时间（毫秒）
   */
  async getOrSet(key: string, factory: () => Promise<T>, ttl?: number): Promise<T>
  getOrSet(key: string, factory: () => T, ttl?: number): T
  getOrSet(key: string, factory: () => T | Promise<T>, ttl?: number): T | Promise<T> {
    const cached = this.get(key)
    if (cached !== undefined) {
      return cached
    }

    const result = factory()
    
    if (result instanceof Promise) {
      return result.then(value => {
        this.set(key, value, ttl)
        return value
      })
    }
    
    this.set(key, result, ttl)
    return result
  }

  /**
   * 获取缓存统计信息
   */
  getStats(): TtlCacheStats {
    this.updateStats()
    return { ...this.stats }
  }

  /**
   * 重置统计信息
   */
  resetStats(): void {
    this.stats = {
      size: this.cache.size,
      maxSize: this.options.maxSize === Infinity ? undefined : this.options.maxSize,
      hits: 0,
      misses: 0,
      expiredCount: 0,
      hitRate: 0
    }
  }

  /**
   * 手动清理过期缓存
   * @returns 清理的条目数量
   */
  cleanup(): number {
    const now = Date.now()
    let expiredCount = 0

    for (const [key, entry] of this.cache.entries()) {
      if (now > entry.expireAt) {
        this.cache.delete(key)
        expiredCount++
      }
    }

    if (expiredCount > 0) {
      this.stats.expiredCount += expiredCount
      this.updateStats()
    }

    return expiredCount
  }

  /**
   * 获取指定键的剩余 TTL 时间
   * @param key 缓存键
   * @returns 剩余时间（毫秒），如果不存在或已过期返回 -1
   */
  getTtl(key: string): number {
    const entry = this.cache.get(key)
    if (!entry) {
      return -1
    }

    const now = Date.now()
    if (now > entry.expireAt) {
      return -1
    }

    return entry.expireAt - now
  }

  /**
   * 销毁缓存实例，清理所有资源
   */
  destroy(): void {
    this.clear()
    this.stopCleanup()
  }

  /**
   * 启动定期清理过期缓存
   */
  private startCleanup(): void {
    if (this.cleanupTimer) {
      return
    }

    this.cleanupTimer = setInterval(() => {
      this.cleanup()
    }, this.options.cleanupInterval)
  }

  /**
   * 停止定期清理
   */
  private stopCleanup(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer)
      this.cleanupTimer = undefined
    }
  }

  /**
   * 驱逐最旧的缓存条目
   */
  private evictOldest(): void {
    let oldestKey: string | undefined
    let oldestTime = Infinity

    for (const [key, entry] of this.cache.entries()) {
      if (entry.createdAt < oldestTime) {
        oldestTime = entry.createdAt
        oldestKey = key
      }
    }

    if (oldestKey) {
      this.cache.delete(oldestKey)
    }
  }

  /**
   * 更新统计信息
   */
  private updateStats(): void {
    this.stats.size = this.cache.size
    this.updateHitRate()
  }

  /**
   * 更新命中率
   */
  private updateHitRate(): void {
    const total = this.stats.hits + this.stats.misses
    this.stats.hitRate = total > 0 ? this.stats.hits / total : 0
  }
}
