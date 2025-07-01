import { action, computed, observable } from 'mobx'
import { catchIt } from '@taicode/common-base'

import { SideCache } from '../side-cache'

type ApiFunc<P extends unknown[], R = unknown> = (...args: P) => Promise<R>

export class CacheApi<P extends unknown[], R> {
  private cache = new SideCache<R>()

  // 记录当前正在进行的请求数量
  @observable
  private accessor pendingRequests = 0

  constructor(private func: ApiFunc<P, R>) {
    this.send = this.send.bind(this)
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
  async send(...args: P): Promise<R> {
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
}
