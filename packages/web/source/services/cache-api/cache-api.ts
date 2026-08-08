import { action, computed, observable, when } from 'mobx'
import { catchIt } from '@taicode/common-base'

import { SideCache } from '../side-cache/index.js'

type ApiFunc<P extends unknown[], R = unknown> = (...args: P) => Promise<R>

export class CacheApi<P extends unknown[], R> {
  
  private readonly cache = new SideCache<R>()

  // 记录最近一次调用的参数
  private lastArgs: P | undefined

  // 记录当前正在进行的请求数量
  @observable
  private accessor pendingRequests = 0

  constructor(private func: ApiFunc<P, R>) {
    this.call = this.call.bind(this)
  }

  @computed
  get loading(): boolean {
    return this.pendingRequests > 0
  }

  @computed
  get empty(): boolean {
    return this.cache.empty
  }

  @computed
  get value(): R | undefined {
    return this.cache.value
  }

  @action.bound
  async call(...args: P): Promise<R> {
    // 记录最近一次调用的参数
    this.lastArgs = args

    // 增加待处理请求计数
    this.pendingRequests++

    const result = await catchIt(async () => {
      return await this.cache.handle(args, async () => {
        return await this.func(...args)
      })
    })

    // 减少待处理请求计数
    this.pendingRequests--

    if (result.isError()) {
      throw result.error
    }

    return result.value
  }

  /**
   * 使用最近一次的参数刷新数据
   * @param force 强制刷新，清除缓存
   */
  @action.bound
  async refresh(force: boolean = false): Promise<R> {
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
  @action.bound
  async reset(): Promise<void> {
    await when(() => this.pendingRequests === 0)
    this.lastArgs = undefined
    this.cache.clear()
  }
}
