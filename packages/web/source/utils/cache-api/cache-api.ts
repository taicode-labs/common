import { catchIt } from '@taicode/common-base'

import { SideCache } from '../side-cache/index.js'

type ApiFunc<P extends unknown[], R = unknown> = (...args: P) => Promise<R>

/** 供 `useServiceState` 订阅的只读状态 */
export type CacheApiState<R> = {
  readonly loading: boolean
  readonly empty: boolean
  readonly value: R | undefined
}

/**
 * 把「一个异步接口 + 缓存」包成可订阅的状态工具，不是 service 模块：
 * 它没有 name / uses，不参与模块图，只由页面或 service 自己创建持有。
 *
 * 订阅走 `subscribe` / `snapshot`（6.1 契约），需要响应式更新时交给
 * `useServiceState`，不依赖状态库。
 */
export class CacheApi<P extends unknown[], R> {

  private readonly cache = new SideCache<R>()

  // 记录最近一次调用的参数
  private lastArgs: P | undefined

  // 记录当前正在进行的请求数量
  private pendingRequests = 0

  private state: CacheApiState<R> = { loading: false, empty: true, value: undefined }

  private readonly listeners = new Set<() => void>()

  constructor(private func: ApiFunc<P, R>) {}

  /** 稳定引用，可直接交给 `useServiceState` */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** 未变化时返回同一引用 */
  snapshot = (): CacheApiState<R> => this.state

  public get loading(): boolean {
    return this.state.loading
  }

  public get empty(): boolean {
    return this.state.empty
  }

  public get value(): R | undefined {
    return this.state.value
  }

  public call = async (...args: P): Promise<R> => {
    // 记录最近一次调用的参数
    this.lastArgs = args

    // 增加待处理请求计数
    this.pendingRequests++
    this.commit()

    const result = await catchIt(async () => {
      return await this.cache.handle(args, async () => {
        return await this.func(...args)
      })
    })

    // 减少待处理请求计数
    this.pendingRequests--
    this.commit()

    if (result.isError()) {
      throw result.error
    }

    return result.value
  }

  /**
   * 使用最近一次的参数刷新数据
   * @param force 强制刷新，清除缓存
   */
  public refresh = async (force: boolean = false): Promise<R> => {
    if (this.lastArgs === undefined) {
      throw new Error('没有可用的参数来刷新数据，请先调用 call 方法')
    }

    if (force) {
      // 强制刷新，先清除缓存
      this.cache.clear(this.lastArgs)
    }

    // 重新调用最近一次的参数
    return await this.call(...this.lastArgs)
  }

  /**
   * 重置缓存和状态
   */
  public reset = async (): Promise<void> => {
    while (this.pendingRequests > 0) {
      await new Promise(resolve => setTimeout(resolve, 0))
    }
    this.lastArgs = undefined
    this.cache.clear()
    this.commit()
  }

  private commit(): void {
    const next: CacheApiState<R> = {
      loading: this.pendingRequests > 0,
      empty: this.cache.empty,
      value: this.cache.value,
    }

    if (
      next.loading === this.state.loading
      && next.empty === this.state.empty
      && Object.is(next.value, this.state.value)
    ) return

    this.state = next
    for (const listener of this.listeners) listener()
  }
}