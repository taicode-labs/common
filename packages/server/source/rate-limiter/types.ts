export interface RateLimitInfo {
  count: number
  windowStart: Date
  windowEnd: Date
}

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  resetAt: Date
  limit: number
  window: number // 窗口大小（秒）
}

export interface RateLimitStore {
  get(key: string): Promise<RateLimitInfo | null>
  set(key: string, info: RateLimitInfo): Promise<void>
  delete(key: string): Promise<void>
  cleanup?(): Promise<void>
}

export interface RateLimitConfig {
  limit: number
  window: number // 窗口大小（秒）
  lockout?: number // 锁定时间（秒），可选
}

export interface RateLimiterOptions {
  store?: RateLimitStore
}
