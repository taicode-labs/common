import { action, computed, observable, runInAction } from 'mobx'

interface CacheValue<T> {
  data: T
  createTime: string
}

function isPromiseLike<T>(value: any): value is PromiseLike<T> {
  return value != null && typeof value.then === 'function'
}

export class SideCache<T> {
  @observable
  private accessor emptyFlag: boolean = true

  @observable
  private accessor currentKey: string | undefined

  @observable.ref
  private accessor cache: Record<string, CacheValue<T>> = {}

  @computed
  public get value(): T | undefined {
    if (this.currentKey == null) return undefined
    const cacheItem = this.cache[this.currentKey]
    return cacheItem ? cacheItem.data : undefined
  }

  @computed
  public get empty(): boolean {
    return this.emptyFlag
  }

  handle<F extends ((...args: unknown[]) => T)>(key: unknown, func: F): T
  handle<F extends ((...args: unknown[]) => Promise<T> | T)>(key: unknown, func: F): Promise<T> | T
  @action.bound public handle<F extends ((...args: unknown[]) => Promise<T> | T)>(key: unknown, func: F): Promise<T> | T {
    // 不需要跨设备、软件一致，所以直接用 JSON.stringify
    // 但需要处理 JSON.stringify(undefined) 返回 undefined 的情况
    const keyStringify = JSON.stringify(key) ?? 'undefined'

    // 这会让外面立马可以拿到之前缓存的值，如果存在的话
    runInAction(() => this.currentKey = keyStringify)

    const funcReturn = func()

    if (isPromiseLike(funcReturn)) {
      return funcReturn.then(result => runInAction(() => {
        this.emptyFlag = false
        this.cache = {
          ...this.cache,
          [keyStringify]: {
            data: result,
            createTime: new Date().toISOString()
          }
        }

        return result
      }))
    }

    runInAction(() => {
      this.emptyFlag = false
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
