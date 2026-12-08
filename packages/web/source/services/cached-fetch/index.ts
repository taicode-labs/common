import { StatefulService } from '../../core/builtin/state/index.js'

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
 * - 可订阅的状态（继承 `StatefulService`），不依赖状态库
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
> extends StatefulService<CachedFetchState<TData>> {
  protected cacheTTLMs = 5_000

  private state: CachedFetchState<TData> = { inited: false, loading: false, data: undefined }

  private cache = new Map<string, CachedResult<TData>>()
  private inflight = new Map<string, Promise<TData>>()
  private lastKey: string | null = null
  /** 每次切换可见 key 自增；迟到的旧请求不能覆盖当前可见的数据 */
  private requestId = 0
  /** 每个 key 的在途请求数：loading 只反映当前可见 key 是否在加载 */
  private pendingKeys = new Map<string, number>()

  public get inited(): boolean {
    return this.state.inited
  }

  public get loading(): boolean {
    return this.state.loading
  }

  public get data(): TData | undefined {
    return this.state.data
  }

  /** 状态全部收在 `state` 上；订阅与快照缓存由基类负责 */
  protected build(): CachedFetchState<TData> {
    return this.state
  }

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

    const cached = this.cache.get(key)
    if (cached !== undefined && cached.expiresAt > this.now()) {
      this.select(key)
      this.commit({ data: cached.data, loading: false })
      return cached.data
    }

    // 同一个 key 的在途请求共享结果，即使期间切到过别的 key 也一样
    const inflight = this.inflight.get(key)
    if (inflight !== undefined) {
      this.select(key)
      this.commit({ loading: true })
      const result = await inflight
      if (this.lastKey === key) this.commit({ data: result })
      return result
    }

    const requestId = this.select(key)
    this.pendingKeys.set(key, (this.pendingKeys.get(key) ?? 0) + 1)
    this.commit({ loading: true })

    const request = this.fetch(params)
      .then((result) => {
        const cached: CachedResult<TData> = {
          data: result,
          expiresAt: this.now() + this.cacheTTLMs,
        }
        this.cache.set(key, cached)
        // 缓存照写（按 key 隔离），但只有当前可见且最新的请求能改状态
        if (requestId === this.requestId && this.lastKey === key) this.commit({ data: result })
        return result
      })
      .finally(() => {
        this.inflight.delete(key)
        const remaining = (this.pendingKeys.get(key) ?? 1) - 1
        if (remaining > 0) this.pendingKeys.set(key, remaining)
        else this.pendingKeys.delete(key)
        // 别的 key 还在途不影响当前视图的 loading
        this.commit({ loading: this.lastKey !== null && (this.pendingKeys.get(this.lastKey) ?? 0) > 0 })
      })

    this.inflight.set(key, request)
    return request
  }

  /** 切换可见 key，并让此前发起的请求不再写入可见状态 */
  private select(key: string): number {
    this.lastKey = key
    return ++this.requestId
  }

  /**
   * 清除缓存
   */
  public clearCache() {
    this.cache.clear()
    this.inflight.clear()
    this.lastKey = null
  }

  public async init(): Promise<void> {
    this.commit({ inited: true })
  }

  private commit(patch: Partial<CachedFetchState<TData>>): void {
    this.state = { ...this.state, ...patch }
    this.emit()
  }
}