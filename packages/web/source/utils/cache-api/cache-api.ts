import { catchIt } from '@taicode/common-base'

import { ServiceStore } from '../../core/service-store.js'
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
 * 继承 `ServiceStore`：需要响应式更新时交给 `useServiceState`，也可以被 service 用
 * `follow()` 并进更大的状态里，不依赖状态库。
 */
export class CacheApi<P extends unknown[], R> extends ServiceStore<CacheApiState<R>> {

  private readonly cache = new SideCache<R>()

  // 记录最近一次调用的参数
  private lastArgs: P | undefined

  // 记录当前正在进行的请求数量
  private pendingRequests = 0

  constructor(private func: ApiFunc<P, R>) {
    super()
  }

  /** 快照由缓存与在途请求数折出；值不变时 `commit` 不会作废它 */
  protected build(): CacheApiState<R> {
    return {
      loading: this.pendingRequests > 0,
      empty: this.cache.empty,
      value: this.cache.value,
    }
  }

  public get loading(): boolean {
    return this.pendingRequests > 0
  }

  public get empty(): boolean {
    return this.cache.empty
  }

  public get value(): R | undefined {
    return this.cache.value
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
    const next = this.build()
    const current = this.snapshot()

    if (
      next.loading === current.loading
      && next.empty === current.empty
      && Object.is(next.value, current.value)
    ) return

    this.emit()
  }
}