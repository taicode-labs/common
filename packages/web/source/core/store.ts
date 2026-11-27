import type { CookieOptions, Platform } from './platform.js'

/**
 * 键值存储抽象。
 *
 * 内核只依赖这个接口：浏览器里落到 `localStorage` / `sessionStorage` / cookie，非浏览器
 * 环境或别的宿主（小程序、原生壳、测试）换成内存实现或宿主自己的持久化即可，内核代码
 * 不直接碰浏览器的存储全局。
 */
export interface KeyValueStore {
  get(key: string): string | null
  set(key: string, value: string): void
  remove(key: string): void
}

export interface KeyValueStoreOptions {
  /** 键前缀：同一份宿主存储里隔离不同业务，默认不加前缀 */
  readonly prefix?: string
}

/** 内存实现：进程内可读写、不持久化，用作 SSR / 测试 / 非浏览器平台的兜底 */
export function createMemoryStore(initial: Readonly<Record<string, string>> = {}): KeyValueStore {
  const values = new Map(Object.entries(initial))
  return {
    get: (key) => values.get(key) ?? null,
    set: (key, value) => { values.set(key, value) },
    remove: (key) => { values.delete(key) },
  }
}

function browserStorage(pick: () => Storage): Storage | undefined {
  try {
    return pick()
  } catch {
    return undefined
  }
}

/**
 * 浏览器 Storage 实现：读不到或读写异常（隐私模式、配额、被禁用）时静默降级到内存。
 *
 * 降级值按实现实例隔离，不会串到其他 store。
 */
function createBrowserStore(pick: () => Storage): KeyValueStore {
  if (typeof window === 'undefined') return createMemoryStore()

  let fallback: KeyValueStore | undefined
  const memory = (): KeyValueStore => (fallback ??= createMemoryStore())

  return {
    get(key) {
      const storage = browserStorage(pick)
      if (storage === undefined) return memory().get(key)
      try {
        return storage.getItem(key)
      } catch {
        return memory().get(key)
      }
    },
    set(key, value) {
      const storage = browserStorage(pick)
      if (storage === undefined) {
        memory().set(key, value)
        return
      }
      try {
        storage.setItem(key, value)
      } catch {
        memory().set(key, value)
      }
    },
    remove(key) {
      const storage = browserStorage(pick)
      if (storage === undefined) {
        memory().remove(key)
        return
      }
      try {
        storage.removeItem(key)
      } catch {
        memory().remove(key)
      }
    },
  }
}

/** 浏览器 localStorage 实现；不可用时退回内存 */
export function createLocalStorageStore(): KeyValueStore {
  return createBrowserStore(() => window.localStorage)
}

/** 浏览器 sessionStorage 实现；不可用时退回内存 */
export function createSessionStorageStore(): KeyValueStore {
  return createBrowserStore(() => window.sessionStorage)
}

/** 默认的浏览器本地存储；非浏览器环境自动退回内存实现 */
export const localStorageStore: KeyValueStore = createLocalStorageStore()

/** 默认的浏览器会话存储；非浏览器环境自动退回内存实现 */
export const sessionStorageStore: KeyValueStore = createSessionStorageStore()

function keyOf(prefix: string, key: string): string {
  return `${prefix}${key}`
}

/**
 * 默认的持久化 store：包一层 `platform.storage.local`，供 store 层的业务模块直接用。
 *
 * ```ts
 * export const drafts = defineStore({
 *   name: 'drafts',
 *   create: ({ platform }) => new LocalStore(platform, { prefix: 'draft:' }),
 * })
 * ```
 */
export class LocalStore implements KeyValueStore {
  private readonly platform: Platform
  private readonly prefix: string

  constructor(platform: Platform, options: KeyValueStoreOptions = {}) {
    this.platform = platform
    this.prefix = options.prefix ?? ''
  }

  get(key: string): string | null {
    return this.platform.storage.local.get(keyOf(this.prefix, key))
  }

  set(key: string, value: string): void {
    this.platform.storage.local.set(keyOf(this.prefix, key), value)
  }

  remove(key: string): void {
    this.platform.storage.local.remove(keyOf(this.prefix, key))
  }
}

/**
 * 默认的会话 store：包一层 `platform.storage.session`，关闭会话后由宿主清理。
 *
 * 适合登录票据、一次性引导状态这类不需要跨会话保留的数据。
 */
export class SessionStore implements KeyValueStore {
  private readonly platform: Platform
  private readonly prefix: string

  constructor(platform: Platform, options: KeyValueStoreOptions = {}) {
    this.platform = platform
    this.prefix = options.prefix ?? ''
  }

  get(key: string): string | null {
    return this.platform.storage.session.get(keyOf(this.prefix, key))
  }

  set(key: string, value: string): void {
    this.platform.storage.session.set(keyOf(this.prefix, key), value)
  }

  remove(key: string): void {
    this.platform.storage.session.remove(keyOf(this.prefix, key))
  }
}

export interface CookieStoreOptions extends KeyValueStoreOptions, CookieOptions {}

/**
 * 默认的 cookie store：包一层 `platform.storage.cookie`，值按 URI 编码后写入。
 *
 * 注意 cookie 有约 4KB 的大小限制、每次请求都会带上，适合存小段的偏好 / 标记，不适合
 * 存业务数据。`path` 默认 `/`，其余属性（`maxAge` / `expires` / `sameSite` / `secure` /
 * `domain`）透传给宿主。
 *
 * 构造时的属性是**默认值**：同一个 store 里的不同 key 有效期往往不同（偏好存一年、
 * 引导标记只存一天），`set` 的第三个参数按次覆盖，未给的字段沿用默认值。
 *
 * ```ts
 * export const preferences = defineStore({
 *   name: 'preferences',
 *   create: ({ platform }) => new CookieStore(platform, { maxAge: 60 * 60 * 24 * 365 }),
 * })
 *
 * preferences.set('locale', 'zh-CN')
 * preferences.set('banner-dismissed', '1', { maxAge: 60 * 60 * 24 })
 * ```
 */
export class CookieStore implements KeyValueStore {
  private readonly platform: Platform
  private readonly prefix: string
  private readonly options: CookieOptions

  constructor(platform: Platform, options: CookieStoreOptions = {}) {
    const { prefix = '', ...cookie } = options
    this.platform = platform
    this.prefix = prefix
    this.options = { path: '/', ...cookie }
  }

  get(key: string): string | null {
    const value = this.platform.storage.cookie.get(keyOf(this.prefix, key))
    if (value === null) return null
    try {
      return decodeURIComponent(value)
    } catch {
      // 宿主或服务端写入的值可能不是 URI 编码，按原样返回
      return value
    }
  }

  /** 写入；第三个参数按次覆盖构造时的属性（例如给单个 key 不同的有效期） */
  set(key: string, value: string, options?: CookieOptions): void {
    this.platform.storage.cookie.set(keyOf(this.prefix, key), encodeURIComponent(value), this.resolveOptions(options))
  }

  /** 删除；`path` / `domain` 与写入时不一致时按次覆盖，否则删不掉 */
  remove(key: string, options?: Pick<CookieOptions, 'path' | 'domain'>): void {
    this.platform.storage.cookie.remove(keyOf(this.prefix, key), {
      path: options?.path ?? this.options.path,
      domain: options?.domain ?? this.options.domain,
    })
  }

  private resolveOptions(overrides: CookieOptions = {}): CookieOptions {
    const merged: CookieOptions = { ...this.options, ...overrides }
    const base: CookieOptions = {
      path: merged.path,
      domain: merged.domain,
      sameSite: merged.sameSite,
      secure: merged.secure,
    }
    // 两种有效期同时出现时浏览器只认一种，按本次写入的意图只保留一种
    if (overrides.maxAge !== undefined) return { ...base, maxAge: merged.maxAge }
    if (overrides.expires !== undefined) return { ...base, expires: merged.expires }
    return merged
  }
}
