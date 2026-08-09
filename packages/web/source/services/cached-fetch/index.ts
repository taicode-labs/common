import { action, observable, runInAction } from 'mobx'
import { Service } from '@taicode/common-base/service'

interface CachedResult<T> {
  data: T
  expiresAt: number
}

/**
 * 带 TTL 缓存和 in-flight 请求去重的数据获取基类
 *
 * 子类通过实现 `fetch` 方法定义数据获取逻辑，基类负责：
 * - 基于 cache key 的 TTL 缓存
 * - 相同 key 的并发请求去重
 * - observable 状态管理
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

  @observable
  public accessor inited = false

  @observable
  public accessor loading = false

  @observable.ref
  public accessor data: TData | undefined

  private cache = new Map<string, CachedResult<TData>>()
  private inflight = new Map<string, Promise<TData>>()
  private lastKey: string | null = null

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
  @action
  public async query(params: TParams): Promise<TData> {
    const key = this.cacheKey(params)

    // 相同 key 且缓存有效
    if (this.lastKey === key) {
      const cached = this.cache.get(key)
      if (cached && cached.expiresAt > this.now()) {
        runInAction(() => {
          this.data = cached.data
        })
        return cached.data
      }

      // 相同 key 的请求正在进行中
      const pending = this.inflight.get(key)
      if (pending) {
        const result = await pending
        runInAction(() => {
          this.data = result
        })
        return result
      }
    }

    this.lastKey = key
    runInAction(() => {
      this.loading = true
    })

    const request = this.fetch(params)
      .then((result) => {
        const cached: CachedResult<TData> = {
          data: result,
          expiresAt: this.now() + this.cacheTTLMs,
        }
        this.cache.set(key, cached)
        runInAction(() => {
          this.data = result
        })
        return result
      })
      .finally(() => {
        this.inflight.delete(key)
        runInAction(() => {
          this.loading = false
        })
      })

    this.inflight.set(key, request)
    return request
  }

  /**
   * 清除缓存
   */
  @action
  public clearCache() {
    this.cache.clear()
    this.inflight.clear()
    this.lastKey = null
  }

  public async init(): Promise<boolean> {
    runInAction(() => {
      this.inited = true
    })
    return true
  }
}
