import type { CookieOptions, Platform } from './index.js'

/**
 * 键值存储抽象。
 *
 * 内核只依赖这个接口：浏览器里落到 `localStorage` / `sessionStorage` / cookie，非浏览器
 * 环境或别的宿主（小程序、原生壳、测试）换成内存实现或宿主自己的持久化即可，内核代码
 * 不直接碰浏览器的存储全局。
 */
export interface KeyValueStore {
  get(key: string): string | null
  /** 写入；`options.ttl` 覆盖实例默认存活时间 */
  set(key: string, value: string, options?: KeyValueStoreSetOptions): void
  remove(key: string): void
}

export interface KeyValueStoreOptions {
  /** 键前缀：同一份宿主存储里隔离不同业务，默认不加前缀 */
  readonly prefix?: string
  /** 默认存活时间（毫秒）；不传表示永久 */
  readonly ttl?: number
}

export interface KeyValueStoreSetOptions {
  /** 本次写入的存活时间（毫秒）；覆盖实例默认值，`<= 0` 表示立即过期 */
  readonly ttl?: number
}

/** 内存实现：进程内可读写、不持久化，用作 SSR / 测试 / 非浏览器平台的兜底 */
export function createMemoryKeyValueStore(initial: Readonly<Record<string, string>> = {}): KeyValueStore {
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
  if (typeof window === 'undefined') return createMemoryKeyValueStore()

  let fallback: KeyValueStore | undefined
  const memory = (): KeyValueStore => (fallback ??= createMemoryKeyValueStore())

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

// 带 TTL 的值包成信封再落盘：宿主存储只认字符串，过期时间只能跟值一起存。
// 用哨兵前缀区分信封与普通值，历史上写入的原始字符串照常读取。
const TTL_MARK = '\u0000ttl:'

interface TtlEnvelope {
  readonly expiresAt: number
  readonly value: string
}

function wrapTtl(value: string, ttl: number | undefined): string {
  if (ttl === undefined) return value
  const envelope: TtlEnvelope = { expiresAt: Date.now() + ttl, value }
  return `${TTL_MARK}${JSON.stringify(envelope)}`
}

function unwrapTtl(raw: string): TtlEnvelope | null {
  if (!raw.startsWith(TTL_MARK)) return null
  try {
    const parsed: unknown = JSON.parse(raw.slice(TTL_MARK.length))
    if (typeof parsed !== 'object' || parsed === null) return null
    const { expiresAt, value } = parsed as Partial<TtlEnvelope>
    if (typeof expiresAt !== 'number' || typeof value !== 'string') return null
    return { expiresAt, value }
  } catch {
    return null
  }
}

/** 基于平台键值存储的 store：统一处理前缀与 TTL 信封 */
abstract class PlatformStore implements KeyValueStore {
  private readonly storage: KeyValueStore
  private readonly prefix: string
  private readonly ttl: number | undefined

  protected constructor(storage: KeyValueStore, options: KeyValueStoreOptions = {}) {
    this.storage = storage
    this.prefix = options.prefix ?? ''
    this.ttl = options.ttl
  }

  get(key: string): string | null {
    const storageKey = keyOf(this.prefix, key)
    const raw = this.storage.get(storageKey)
    if (raw === null) return null
    const envelope = unwrapTtl(raw)
    if (envelope === null) return raw
    if (envelope.expiresAt > Date.now()) return envelope.value
    // 过期即删，别让失效数据一直占着宿主存储
    this.storage.remove(storageKey)
    return null
  }

  set(key: string, value: string, options: KeyValueStoreSetOptions = {}): void {
    this.storage.set(keyOf(this.prefix, key), wrapTtl(value, options.ttl ?? this.ttl))
  }

  remove(key: string): void {
    this.storage.remove(keyOf(this.prefix, key))
  }
}

/**
 * 默认的持久化 store：包一层 `platform.storage.local`，供 store 层的业务模块直接用。
 *
 * 构造时的 `ttl` 是该实例的默认存活时间（毫秒），`set` 的第三个参数按次覆盖；不传
 * ttl 的写入永久有效。
 *
 * ```ts
 * export const drafts = defineStore({
 *   name: 'drafts',
 *   create: ({ platform }) => new LocalStore(platform, { prefix: 'draft:', ttl: 60_000 }),
 * })
 * ```
 */
export class LocalStore extends PlatformStore {
  constructor(platform: Platform, options: KeyValueStoreOptions = {}) {
    super(platform.storage.local, options)
  }
}

/**
 * 默认的会话 store：包一层 `platform.storage.session`，关闭会话后由宿主清理。
 *
 * 适合登录票据、一次性引导状态这类不需要跨会话保留的数据；也可以用 `ttl` 在会话内
 * 提前失效。
 */
export class SessionStore extends PlatformStore {
  constructor(platform: Platform, options: KeyValueStoreOptions = {}) {
    super(platform.storage.session, options)
  }
}

export interface CookieStoreOptions extends KeyValueStoreOptions, CookieOptions {}

export interface CookieStoreSetOptions extends KeyValueStoreSetOptions, CookieOptions {}

/**
 * 默认的 cookie store：包一层 `platform.storage.cookie`，值按 URI 编码后写入。
 *
 * 注意 cookie 有约 4KB 的大小限制、每次请求都会带上，适合存小段的偏好 / 标记，不适合
 * 存业务数据。`path` 默认 `/`，其余属性（`maxAge` / `expires` / `sameSite` / `secure` /
 * `domain`）透传给宿主；也可以直接用 `ttl`（毫秒），内部按秒向上取整换算成 `maxAge`。
 *
 * 构造时的属性是**默认值**：同一个 store 里的不同 key 有效期往往不同（偏好存一年、
 * 引导标记只存一天），`set` 的第三个参数按次覆盖，未给的字段沿用默认值。
 *
 * ```ts
 * export const preferences = defineStore({
 *   name: 'preferences',
 *   create: ({ platform }) => new CookieStore(platform, { ttl: 365 * 24 * 60 * 60 * 1000 }),
 * })
 *
 * preferences.set('locale', 'zh-CN')
 * preferences.set('banner-dismissed', '1', { ttl: 24 * 60 * 60 * 1000 })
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
    this.options = { path: '/', ...toCookieOptions(cookie) }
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
  set(key: string, value: string, options: CookieStoreSetOptions = {}): void {
    this.platform.storage.cookie.set(keyOf(this.prefix, key), encodeURIComponent(value), this.resolveOptions(options))
  }

  /** 删除；`path` / `domain` 与写入时不一致时按次覆盖，否则删不掉 */
  remove(key: string, options?: Pick<CookieOptions, 'path' | 'domain'>): void {
    this.platform.storage.cookie.remove(keyOf(this.prefix, key), {
      path: options?.path ?? this.options.path,
      domain: options?.domain ?? this.options.domain,
    })
  }

  private resolveOptions(overrides: CookieStoreSetOptions): CookieOptions {
    const merged: CookieOptions = { ...this.options, ...toCookieOptions(overrides) }
    const base: CookieOptions = {
      path: merged.path,
      domain: merged.domain,
      sameSite: merged.sameSite,
      secure: merged.secure,
    }
    // 两种有效期同时出现时浏览器只认一种，按本次写入的意图只保留一种
    if (overrides.ttl !== undefined || overrides.maxAge !== undefined) return { ...base, maxAge: merged.maxAge }
    if (overrides.expires !== undefined) return { ...base, expires: merged.expires }
    return merged
  }
}

/** `ttl`（毫秒）换算成 cookie 的 `maxAge`（秒）；两者同时给时以 `ttl` 为准 */
function toCookieOptions(options: CookieStoreOptions | CookieStoreSetOptions): CookieOptions {
  const { ttl, ...cookie } = options
  if (ttl === undefined) return cookie
  // 只合并显式给出的属性，别让 undefined 覆盖调用方已有的默认值
  return {
    ...(cookie.path === undefined ? {} : { path: cookie.path }),
    ...(cookie.domain === undefined ? {} : { domain: cookie.domain }),
    ...(cookie.sameSite === undefined ? {} : { sameSite: cookie.sameSite }),
    ...(cookie.secure === undefined ? {} : { secure: cookie.secure }),
    maxAge: Math.ceil(ttl / 1000),
  }
}
