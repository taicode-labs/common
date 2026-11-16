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
  /**
   * **清空全部计数**（不是「删一个键」——那是 `delete`）。
   *
   * ## 为什么这是存储层的职责，而不是「测试自己换个 key」
   *
   * 限流的键是 `ip:` / `user:` / `path:` —— 由请求本身的属性拼成，测试**改不了**（除非
   * 伪造 `remoteAddress`）。没有 `clear()` 的时候，想「从干净配额开始」只能给每次请求换一个
   * 假 IP：一个测试文件里铺一串 `ipSeq` 计数器，注释里还得解释「为什么不能回退序号」。
   *
   * 这完全是**测试在迁就实现细节**：用例真正想表达的是「这条用例从零计数开始」，而它被
   * 迫描述成「这次请用 10.31.0.7 访问」。有了 `clear()`，`beforeEach` 一行搞定，而且
   * 不再需要任何假 IP——测试与真实请求的差别越小，证明力越强。
   *
   * ## 可选，但不是可忽略
   *
   * 声明为可选只为了让**第三方自定义 store** 不必立刻实现它；框架自带的两个实现都有。
   * 测试里用 `store.clear?.()` 而不是硬调。
   */
  clear?(): Promise<void>
  /**
   * 释放存储自身持有的常驻资源（目前是 `MemoryRateLimitStore` 的 GC 定时器）。
   *
   * 由框架在 `app.close()` 时调用；`clear()` 只清数据、**不**动定时器（测试复位还要继续用）。
   */
  destroy?(): void | Promise<void>
}

export interface RateLimitConfig {
  limit: number
  window: number // 窗口大小（秒）
}

export interface RateLimiterOptions {
  store?: RateLimitStore
}
