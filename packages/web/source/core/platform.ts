import { createMemoryStore, webStore } from './store.js'

import type { WebStore } from './store.js'
import type { WebRouteHead } from './route.js'
import type { WebResolvedTheme } from './theme.js'

/**
 * 宿主平台抽象。
 *
 * 内核（client / service / router / 主题 / i18n / 日志）只通过这个接口访问浏览器能力，
 * 不直接读 `window`、`document` 或 `localStorage`。默认实现是浏览器，迁移到小程序、
 * 原生壳或其他 web 容器时，实现同一组接口并通过 `defineWeb({ platform })` 注入即可。
 */
export interface WebPlatform {
  /** 持久化存储；浏览器默认 localStorage，没有则内存 */
  readonly store: WebStore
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

/** 非浏览器兜底：内存存储、无副作用；SSR、测试与没有对应能力的宿主都可以直接用 */
export function createMemoryPlatform(options: { readonly store?: WebStore } = {}): WebPlatform {
  return {
    store: options.store ?? createMemoryStore(),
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

/** 浏览器实现；所有副作用都带 `document` / `window` 存在性判断 */
export function createWebPlatform(): WebPlatform {
  const hasWindow = (): boolean => typeof window !== 'undefined'
  const hasDocument = (): boolean => typeof document !== 'undefined'
  // 模块加载时取：HTML 已解析完，拿到的是页面原本声明的标题
  const initialTitle = hasDocument() ? document.title : ''

  return {
    store: webStore,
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

/** 默认的浏览器平台；`defineWeb` 没传 `platform` 时使用 */
export const webPlatform: WebPlatform = createWebPlatform()
