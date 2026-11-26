import { Service } from '@taicode/common-base/service'

interface CachedResult<T> {
  data: T
  expiresAt: number
}

/** 供 `useServiceState` 订阅的只读状态 */
export type CachedFetchState<TData> = {
  readonly inited: boolean
  readonly loading: boolean
  readonly data: TData | undefined
}

/**
 * 带 TTL 缓存和 in-flight 请求去重的数据获取基类
 *
 * 子类通过实现 `fetch` 方法定义数据获取逻辑，基类负责：
 * - 基于 cache key 的 TTL 缓存
 * - 相同 key 的并发请求去重
 * - 可订阅的状态（`subscribe` / `snapshot`），不依赖状态库
 *
 * @typeParam TData - 缓存的数据类型
 * @typeParam TParams - 查询参数类型（用于生成 cache key）
 *
 * @example
 * ```ts
 * class UserService extends CachedFetchService<User[], QueryParams> {
 *   protected async fetch(params: QueryParams) {
 *     const result = await api.queryUsers(params)
 *     return result.data.list
 *   }
 * }
 * ```
 */
export abstract class CachedFetchService<
  TData,
  TParams = void,
> extends Service {
  protected cacheTTLMs = 5_000

  private state: CachedFetchState<TData> = { inited: false, loading: false, data: undefined }

  private readonly listeners = new Set<() => void>()

  private cache = new Map<string, CachedResult<TData>>()
  private inflight = new Map<string, Promise<TData>>()
  private lastKey: string | null = null

  public get inited(): boolean {
    return this.state.inited
  }

  public get loading(): boolean {
    return this.state.loading
  }

  public get data(): TData | undefined {
    return this.state.data
  }

  /** 稳定引用，可直接交给 `useServiceState` */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** 未变化时返回同一引用 */
  snapshot = (): CachedFetchState<TData> => this.state

  /**
   * 子类实现：实际的数据获取逻辑
   */
  protected abstract fetch(params: TParams): Promise<TData>

  /**
   * 生成缓存 key，默认使用 JSON.stringify
   */
  protected cacheKey(params: TParams): string {
    return JSON.stringify(params) ?? 'undefined'
  }

  private now() {
    return Date.now()
  }

  /**
   * 执行查询（带缓存和去重）
   */
  public async query(params: TParams): Promise<TData> {
    const key = this.cacheKey(params)

    // 相同 key 且缓存有效
    if (this.lastKey === key) {
      const cached = this.cache.get(key)
      if (cached && cached.expiresAt > this.now()) {
        this.commit({ data: cached.data })
        return cached.data
      }

      // 相同 key 的请求正在进行中
      const pending = this.inflight.get(key)
      if (pending) {
        const result = await pending
        this.commit({ data: result })
        return result
      }
    }

    this.lastKey = key
    this.commit({ loading: true })

    const request = this.fetch(params)
      .then((result) => {
        const cached: CachedResult<TData> = {
          data: result,
          expiresAt: this.now() + this.cacheTTLMs,
        }
        this.cache.set(key, cached)
        this.commit({ data: result })
        return result
      })
      .finally(() => {
        this.inflight.delete(key)
        this.commit({ loading: false })
      })

    this.inflight.set(key, request)
    return request
  }

  /**
   * 清除缓存
   */
  public clearCache() {
    this.cache.clear()
    this.inflight.clear()
    this.lastKey = null
  }

  public async init(): Promise<boolean> {
    this.commit({ inited: true })
    return true
  }

  private commit(patch: Partial<CachedFetchState<TData>>): void {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }
}