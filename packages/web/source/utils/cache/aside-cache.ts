import { action, computed, observable, runInAction } from 'mobx'

interface CacheValue<T> {
  data: T
  createTime: string
}

export class AsideCache<T> {
  @observable
  private accessor currentKey: string | null = null

  @observable.ref
  private accessor cache: Record<string, CacheValue<T>> = {}

  @computed
  public get value(): T | null {
    if (this.currentKey == null) return null
    return this.cache[this.currentKey]?.data || null
  }

  @action.bound
  public async handle<F extends ((...args: unknown[]) => Promise<T | null>)>(key: unknown, func: F): Promise<T | null> {
    const keyStringify = JSON.stringify(key) // 不需要跨设备、软件一致，所以直接用 JSON.stringify
    runInAction(() => this.currentKey = keyStringify)
    const funcReturn = await func()
    if (funcReturn == null) return funcReturn
    runInAction(() => {
      this.cache = {
        ...this.cache,
        [keyStringify]: {
          data: funcReturn,
          createTime: new Date().toISOString()
        }
      }
    })

    return funcReturn
  }
}
