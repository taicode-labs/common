import type { RateLimitInfo, RateLimitStore } from './types.js'

interface MemoryStoreEntry {
  info: RateLimitInfo
  expiresAt: number
}

export class MemoryRateLimitStore implements RateLimitStore {
  private store = new Map<string, MemoryStoreEntry>()
  private cleanupInterval: NodeJS.Timeout | null = null

  constructor(cleanupIntervalMs = 60000) {
    // 定期清理过期数据
    this.cleanupInterval = setInterval(() => {
      this.cleanup()
    }, cleanupIntervalMs)

    // 防止内存泄漏
    if (this.cleanupInterval.unref) {
      this.cleanupInterval.unref()
    }
  }

  async get(key: string): Promise<RateLimitInfo | null> {
    const entry = this.store.get(key)
    if (!entry) return null

    if (Date.now() > entry.expiresAt) {
      this.store.delete(key)
      return null
    }

    return entry.info
  }

  async set(key: string, info: RateLimitInfo): Promise<void> {
    const expiresAt = info.windowEnd.getTime()
    this.store.set(key, { info, expiresAt })
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key)
  }

  async cleanup(): Promise<void> {
    const now = Date.now()
    for (const [key, entry] of this.store.entries()) {
      if (now > entry.expiresAt) {
        this.store.delete(key)
      }
    }
  }

  /**
   * 清空全部计数，**保留定时清理器**（它只是 GC，不属于「数据」）。
   *
   * 只影响本实例：进程内 store 的键本来就只在本进程可见。
   */
  async clear(): Promise<void> {
    this.store.clear()
  }

  destroy(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval)
      this.cleanupInterval = null
    }
    this.store.clear()
  }
}
