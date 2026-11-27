/**
 * 键值存储抽象。
 *
 * 内核只依赖这个接口：浏览器里落到 `localStorage`，非浏览器环境或别的宿主（小程序、
 * 原生壳、测试）换成内存实现或宿主自己的持久化即可，内核代码不直接碰 `localStorage`。
 */
export interface WebStore {
  get(key: string): string | null
  set(key: string, value: string): void
  remove(key: string): void
}

/** 内存实现：进程内可读写、不持久化，用作 SSR / 测试 / 非浏览器平台的兜底 */
export function createMemoryStore(initial: Readonly<Record<string, string>> = {}): WebStore {
  const values = new Map(Object.entries(initial))
  return {
    get: (key) => values.get(key) ?? null,
    set: (key, value) => { values.set(key, value) },
    remove: (key) => { values.delete(key) },
  }
}

/**
 * 浏览器实现：读写异常（隐私模式、配额、被禁用）时静默降级到内存。
 *
 * 降级值按实现实例隔离，不会串到其他 store。
 */
export function createWebStore(): WebStore {
  if (typeof window === 'undefined' || window.localStorage === undefined) return createMemoryStore()

  let fallback: WebStore | undefined
  const memory = (): WebStore => (fallback ??= createMemoryStore())

  return {
    get(key) {
      try {
        return window.localStorage.getItem(key)
      } catch {
        return memory().get(key)
      }
    },
    set(key, value) {
      try {
        window.localStorage.setItem(key, value)
      } catch {
        memory().set(key, value)
      }
    },
    remove(key) {
      try {
        window.localStorage.removeItem(key)
      } catch {
        memory().remove(key)
      }
    },
  }
}

/** 默认的浏览器存储；非浏览器环境自动退回内存实现 */
export const webStore: WebStore = createWebStore()
