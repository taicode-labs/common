import { MemoryRateLimitStore } from './memory-store.js'
import type { RateLimitConfig, RateLimitInfo, RateLimitResult, RateLimiterOptions, RateLimitStore } from './types.js'

export class RateLimiter {
  private readonly store: RateLimitStore

  constructor(options: RateLimiterOptions = {}) {
    this.store = options.store ?? new MemoryRateLimitStore()
  }

  async checkLimit(key: string, config: RateLimitConfig): Promise<RateLimitResult> {
    const now = new Date()
    const windowStart = new Date(now.getTime())
    const windowEnd = new Date(now.getTime() + config.window * 1000)

    // 获取当前计数
    let currentInfo = await this.store.get(key)

    // 如果没有记录，或者窗口已过期，创建新记录
    if (!currentInfo || currentInfo.windowEnd < now) {
      currentInfo = {
        count: 0,
        windowStart,
        windowEnd,
      }
    }

    // 增加计数
    currentInfo.count += 1

    // 保存到存储
    await this.store.set(key, currentInfo)

    // 计算是否允许
    const allowed = currentInfo.count <= config.limit
    const remaining = Math.max(0, config.limit - currentInfo.count)

    return {
      allowed,
      remaining,
      resetAt: currentInfo.windowEnd,
      limit: config.limit,
      window: config.window,
    }
  }

  async resetLimit(key: string): Promise<void> {
    await this.store.delete(key)
  }

  /**
   * 清空全部计数（保留 store 的 GC 定时器）。
   *
   * 测试复位专用：`createRateLimitService()` 把它接成服务的 `clean()`，预设再登记到
   * `registerFrameworkCleanup()`，`TestServer.reset()` 据此归零——用例才能从零配额开始，
   * 而不必靠伪造 IP 或重建整个实例。
   */
  async clear(): Promise<void> {
    await this.store.clear?.()
  }

  /**
   * 释放存储持有的常驻资源（GC 定时器）并清空数据。
   *
   * 只在 `app.close()` 时由框架调用；测试复位走 `clear()`，定时器保留。
   */
  async dispose(): Promise<void> {
    await this.store.destroy?.()
    await this.store.clear?.()
  }

  async getLimitInfo(key: string): Promise<RateLimitInfo | null> {
    return await this.store.get(key)
  }

  /**
   * 检查多个限流键，取最严格的限制
   */
  async checkMultiLimit(keys: string[], config: RateLimitConfig): Promise<RateLimitResult> {
    let strictestResult: RateLimitResult | null = null

    for (const key of keys) {
      const result = await this.checkLimit(key, config)

      if (!strictestResult || !result.allowed) {
        strictestResult = result
      } else if (result.remaining < strictestResult.remaining) {
        strictestResult = result
      }
    }

    return strictestResult!
  }
}

/**
 * 创建限流键的辅助函数
 */
export function createRateLimitKey(prefix: string, ...parts: string[]): string {
  return `rate-limit:${prefix}:${parts.join(':')}`
}
