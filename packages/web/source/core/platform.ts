import { createMemoryStore, webSessionStore, webStore } from './store.js'

import type { WebStore } from './store.js'
import type { WebRouteHead } from './route.js'
import type { WebResolvedTheme } from './theme.js'

/**
 * 宿主平台抽象。
 *
 * 内核（client / service / router / 主题 / i18n / 日志）只通过这个接口访问宿主能力，
 * 不直接读 `window`、`document`、`localStorage` 或全局 `fetch`。默认实现是浏览器，
 * 迁移到小程序、原生壳或其他 web 容器时，实现同一组接口并作为 `defineWeb` 的第一个
 * 参数传入即可。
 */
export interface WebPlatform {
  /** 键值存储与 cookie：local 持久化、session 会话级、cookie 随请求发送 */
  readonly storage: WebStorage
  /**
   * HTTP 请求：浏览器默认是全局 `fetch`；非 web 宿主可以用自己的实现处理 cookie、
   * 证书或鉴权头，业务 client 只依赖这里。
   */
  readonly fetch: WebFetch
  readonly document: WebDocumentClient
  readonly media: WebMediaClient
  readonly events: WebEventsClient
  /** 把文本作为文件下载（错误日志） */
  download(content: string, filename: string): void
  /** 新窗口打开链接（例如第三方登录） */
  open(url: string): void
  /** 错误日志头部的环境信息；拿不到的条目直接省略 */
  environment(): readonly string[]
}

export interface WebStorage {
  /** 持久化存储；浏览器是 localStorage，不可用时退回内存 */
  readonly local: WebStore
  /** 会话级存储；浏览器是 sessionStorage，不可用时退回内存 */
  readonly session: WebStore
  /** cookie 读写；浏览器走 document.cookie，非 web 宿主实现自己的 cookie jar */
  readonly cookie: WebCookieClient
}

export type WebFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

export interface WebCookieOptions {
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
export interface WebCookieClient {
  /** 原始值（未解码）；不存在返回 null */
  get(name: string): string | null
  set(name: string, value: string, options?: WebCookieOptions): void
  remove(name: string, options?: Pick<WebCookieOptions, 'path' | 'domain'>): void
}

/** 文档级副作用：语言、head、主题都写在宿主根节点上 */
export interface WebDocumentClient {
  setLang(lang: string): void
  /** 同步当前路由的 head；`undefined` 表示没有命中页面，恢复接管前的标题 */
  applyHead(head: WebRouteHead | undefined): void
  /** 把解析后的主题写到宿主根节点 */
  applyTheme(theme: WebResolvedTheme, darkClassName: string): void
  /** 全局浮层（如错误日志入口）的挂载点；没有 DOM 的宿主返回 null */
  portalTarget(): Element | null
}

/** 系统外观偏好 */
export interface WebMediaClient {
  prefersDark(): boolean
  subscribe(listener: (prefersDark: boolean) => void): () => void
}

export type WebGlobalErrorKind = 'error' | 'rejection'

/** 全局错误（window error / unhandledrejection），供错误日志捕获 */
export interface WebEventsClient {
  subscribe(listener: (error: unknown, kind: WebGlobalErrorKind) => void): () => void
}

export interface WebMemoryPlatformOptions {
  readonly local?: WebStore
  readonly session?: WebStore
  readonly cookie?: WebCookieClient
  readonly fetch?: WebFetch
}

function globalFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  if (typeof globalThis.fetch !== 'function') {
    return Promise.reject(new Error('[web] 当前运行环境没有 fetch：请在平台的 fetch 里提供实现'))
  }
  return globalThis.fetch(input as RequestInfo, init)
}

/** 内存 cookie jar：属性与过期只影响当前实例，不做持久化 */
export function createMemoryCookieClient(): WebCookieClient {
  const values = new Map<string, string>()
  const expired = (options: WebCookieOptions | undefined): boolean =>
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

/** 非浏览器兜底：内存存储、无副作用；SSR、测试与没有对应能力的宿主都可以直接用 */
export function createMemoryPlatform(options: WebMemoryPlatformOptions = {}): WebPlatform {
  return {
    storage: {
      local: options.local ?? createMemoryStore(),
      session: options.session ?? createMemoryStore(),
      cookie: options.cookie ?? createMemoryCookieClient(),
    },
    fetch: options.fetch ?? globalFetch,
    document: {
      setLang: () => {},
      applyHead: () => {},
      applyTheme: () => {},
      portalTarget: () => null,
    },
    media: {
      prefersDark: () => false,
      subscribe: () => () => {},
    },
    events: {
      subscribe: () => () => {},
    },
    download: () => {},
    open: () => {},
    environment: () => [],
  }
}

const ROUTE_HEAD_ATTRIBUTE = 'data-web-route-head'

interface HeadMetaEntry {
  readonly name?: string
  readonly property?: string
  readonly content: string
}

function cookieHeader(options: WebCookieOptions): string {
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
export function createWebCookieClient(): WebCookieClient {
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
export function createWebPlatform(): WebPlatform {
  const hasWindow = (): boolean => typeof window !== 'undefined'
  const hasDocument = (): boolean => typeof document !== 'undefined'
  // 模块加载时取：HTML 已解析完，拿到的是页面原本声明的标题
  const initialTitle = hasDocument() ? document.title : ''

  return {
    storage: {
      local: webStore,
      session: webSessionStore,
      cookie: createWebCookieClient(),
    },
    fetch(input, init) {
      if (!hasWindow() || typeof window.fetch !== 'function') {
        return Promise.reject(new Error('[web] 浏览器平台没有可用的 fetch'))
      }
      return window.fetch(input as RequestInfo, init)
    },
    document: {
      setLang(lang) {
        if (hasDocument()) document.documentElement.lang = lang
      },
      applyTheme(theme, darkClassName) {
        if (!hasDocument()) return
        const root = document.documentElement
        root.classList.toggle(darkClassName, theme === 'dark')
        root.style.colorScheme = theme
      },
      portalTarget() {
        return hasDocument() ? document.body : null
      },
      applyHead(head) {
        if (!hasDocument()) return

        document.title = head?.title ?? initialTitle
        for (const element of document.querySelectorAll(`meta[${ROUTE_HEAD_ATTRIBUTE}]`)) element.remove()
        if (head === undefined) return

        const entries: HeadMetaEntry[] = head.description === undefined
          ? [...(head.meta ?? [])]
          : [{ name: 'description', content: head.description }, ...(head.meta ?? [])]
        for (const entry of entries) {
          const element = document.createElement('meta')
          element.setAttribute(ROUTE_HEAD_ATTRIBUTE, '')
          if (entry.name !== undefined) element.setAttribute('name', entry.name)
          if (entry.property !== undefined) element.setAttribute('property', entry.property)
          element.setAttribute('content', entry.content)
          document.head.appendChild(element)
        }
      },
    },
    media: {
      prefersDark() {
        if (!hasWindow() || typeof window.matchMedia !== 'function') return false
        return window.matchMedia('(prefers-color-scheme: dark)').matches
      },
      subscribe(listener) {
        if (!hasWindow() || typeof window.matchMedia !== 'function') return () => {}
        const media = window.matchMedia('(prefers-color-scheme: dark)')
        const onChange = (): void => listener(media.matches)
        media.addEventListener('change', onChange)
        return () => { media.removeEventListener('change', onChange) }
      },
    },
    events: {
      subscribe(listener) {
        if (!hasWindow()) return () => {}
        const onError = (event: ErrorEvent): void => { listener(event.error ?? event.message, 'error') }
        const onRejection = (event: PromiseRejectionEvent): void => { listener(event.reason, 'rejection') }
        window.addEventListener('error', onError)
        window.addEventListener('unhandledrejection', onRejection)
        return () => {
          window.removeEventListener('error', onError)
          window.removeEventListener('unhandledrejection', onRejection)
        }
      },
    },
    download(content, filename) {
      if (!hasDocument()) return
      const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      anchor.click()
      setTimeout(() => { URL.revokeObjectURL(url) }, 0)
    },
    open(url) {
      if (!hasWindow()) return
      window.open(url, '_blank')
    },
    environment() {
      if (!hasWindow()) return []
      const lines = [
        `URL: ${window.location.href}`,
        `User-Agent: ${navigator.userAgent}`,
        `语言: ${hasDocument() ? document.documentElement.lang || navigator.language : navigator.language}`,
        `视口: ${window.innerWidth}x${window.innerHeight}`,
        `时间: ${new Date().toISOString()}`,
      ]
      return lines
    },
  }
}

/** 默认的浏览器平台；直接在浏览器里运行时使用 */
export const webPlatform: WebPlatform = createWebPlatform()
