import { logger } from '../logger/index.js'
import { createMemoryKeyValueStore, localStorageStore, sessionStorageStore } from './store.js'

import type { KeyValueStore } from './store.js'

/**
 * 宿主平台抽象。
 *
 * 只保留换宿主时**真正需要替换**的原语：存储、请求与日志出口。文档 head、主题 class、
 * 系统外观、全局错误、下载、新窗口、环境信息都是浏览器专属副作用，收在内核的
 * `host.ts` 里，不进入平台契约——平台越小，宿主实现越不容易做错，业务模块也拿不到
 * 任意操作宿主的入口。
 */
export interface Platform {
  /** 键值存储与 cookie：local 持久化、session 会话级、cookie 随请求发送 */
  readonly storage: PlatformStorage
  /**
   * HTTP 请求：浏览器默认是全局 `fetch`；非 web 宿主可以用自己的实现处理 cookie、
   * 证书或鉴权头，业务 client 只依赖这里。
   */
  readonly fetch: FetchLike
  /** 日志出口：业务与内核都通过它输出，不直接调用全局 console */
  readonly logger: LogSink
}

/** 日志出口：只要求 console 的四个方法，宿主可以接到自己的日志系统 */
export interface LogSink {
  debug(...args: unknown[]): void
  info(...args: unknown[]): void
  warn(...args: unknown[]): void
  error(...args: unknown[]): void
}

export interface PlatformStorage {
  /** 持久化存储；浏览器是 localStorage，不可用时退回内存 */
  readonly local: KeyValueStore
  /** 会话级存储；浏览器是 sessionStorage，不可用时退回内存 */
  readonly session: KeyValueStore
  /** cookie 读写；浏览器走 document.cookie，非 web 宿主实现自己的 cookie jar */
  readonly cookie: CookieClient
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

export interface CookieOptions {
  readonly path?: string
  readonly domain?: string
  /** 有效期（秒）；≤ 0 表示立即过期 */
  readonly maxAge?: number
  readonly expires?: Date
  readonly sameSite?: 'Strict' | 'Lax' | 'None'
  readonly secure?: boolean
}

/**
 * cookie 原语：只负责单个 cookie 的读写，编码与属性合并由 store 层的 `CookieStore` 处理。
 */
export interface CookieClient {
  /** 原始值（未解码）；不存在返回 null */
  get(name: string): string | null
  set(name: string, value: string, options?: CookieOptions): void
  remove(name: string, options?: Pick<CookieOptions, 'path' | 'domain'>): void
}

export interface MemoryPlatformOptions {
  readonly local?: KeyValueStore
  readonly session?: KeyValueStore
  readonly cookie?: CookieClient
  readonly fetch?: FetchLike
  readonly logger?: LogSink
}

function globalFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  if (typeof globalThis.fetch !== 'function') {
    return Promise.reject(new Error('[web] 当前运行环境没有 fetch：请在平台的 fetch 里提供实现'))
  }
  return globalThis.fetch(input as RequestInfo, init)
}

/** 内存 cookie jar：属性与过期只影响当前实例，不做持久化 */
export function createMemoryCookieClient(): CookieClient {
  const values = new Map<string, string>()
  const expired = (options: CookieOptions | undefined): boolean =>
    (options?.maxAge !== undefined && options.maxAge <= 0)
    || (options?.expires !== undefined && options.expires.getTime() <= Date.now())

  return {
    get: (name) => values.get(name) ?? null,
    set(name, value, options) {
      if (expired(options)) {
        values.delete(name)
        return
      }
      values.set(name, value)
    },
    remove: (name) => { values.delete(name) },
  }
}

/** 默认日志出口：写到运行环境的 console，没有 console 时静默 */
export function createConsoleLogSink(): LogSink {
  const write = (method: keyof LogSink, args: readonly unknown[]): void => {
    if (typeof console === 'undefined') return
    const target = typeof console[method] === 'function' ? console[method] : console.log
    target.call(console, ...args)
  }
  return {
    debug: (...args) => { write('debug', args) },
    info: (...args) => { write('info', args) },
    warn: (...args) => { write('warn', args) },
    error: (...args) => { write('error', args) },
  }
}

/** 非浏览器兜底：内存存储、console 日志、没有文档副作用；SSR、测试直接用 */
export function createMemoryPlatform(options: MemoryPlatformOptions = {}): Platform {
  return {
    storage: {
      local: options.local ?? createMemoryKeyValueStore(),
      session: options.session ?? createMemoryKeyValueStore(),
      cookie: options.cookie ?? createMemoryCookieClient(),
    },
    fetch: options.fetch ?? globalFetch,
    logger: options.logger ?? createConsoleLogSink(),
  }
}

function cookieHeader(options: CookieOptions): string {
  const parts: string[] = []
  if (options.path !== undefined) parts.push(`path=${options.path}`)
  if (options.domain !== undefined) parts.push(`domain=${options.domain}`)
  if (options.maxAge !== undefined) parts.push(`max-age=${Math.floor(options.maxAge)}`)
  if (options.expires !== undefined) parts.push(`expires=${options.expires.toUTCString()}`)
  if (options.sameSite !== undefined) parts.push(`samesite=${options.sameSite}`)
  if (options.secure === true) parts.push('secure')
  return parts.join('; ')
}

/** 浏览器 cookie：通过 document.cookie 读写 */
export function createBrowserCookieClient(): CookieClient {
  return {
    get(name) {
      if (typeof document === 'undefined') return null
      for (const pair of document.cookie.split(';')) {
        const index = pair.indexOf('=')
        if (index < 0) continue
        if (pair.slice(0, index).trim() === name) return pair.slice(index + 1).trim()
      }
      return null
    },
    set(name, value, options = {}) {
      if (typeof document === 'undefined') return
      const attributes = cookieHeader(options)
      document.cookie = attributes === '' ? `${name}=${value}` : `${name}=${value}; ${attributes}`
    },
    remove(name, options = {}) {
      this.set(name, '', { ...options, maxAge: 0, expires: new Date(0) })
    },
  }
}

/** 浏览器实现；所有副作用都带 `document` / `window` 存在性判断 */
export function createBrowserPlatform(): Platform {
  return {
    storage: {
      local: localStorageStore,
      session: sessionStorageStore,
      cookie: createBrowserCookieClient(),
    },
    fetch(input, init) {
      if (typeof window === 'undefined' || typeof window.fetch !== 'function') {
        return Promise.reject(new Error('[web] 浏览器平台没有可用的 fetch'))
      }
      return window.fetch(input as RequestInfo, init)
    },
    // 与内核共用同一个日志器：业务日志同样进入内存记录，可随错误日志下载
    logger: logger,
  }
}

/** 默认的浏览器平台；直接在浏览器里运行时使用 */
export const browserPlatform: Platform = createBrowserPlatform()
