import type { WebRouteHead } from '../../design/router/route.js'
import type { WebResolvedTheme } from '../theme/index.js'

/**
 * 内核的浏览器专属副作用。
 *
 * 平台契约只保留换宿主时真正需要替换的原语（storage / fetch / logger）；文档语言、
 * 主题 class、路由 head、系统外观、全局错误、下载、新窗口与环境信息属于浏览器行为，
 * 不进平台。所有函数在没有 `document` / `window` 的环境里都是空操作，SSR 可以直接
 * 调用。
 */

export type WebGlobalErrorKind = 'error' | 'rejection'

const ROUTE_HEAD_ATTRIBUTE = 'data-web-route-head'

function hasWindow(): boolean {
  return typeof window !== 'undefined'
}

function hasDocument(): boolean {
  return typeof document !== 'undefined'
}

/** 接管前的页面标题；第一次写 head 时记录，head 变为 undefined 时恢复 */
let previousTitle: string | undefined

export function applyDocumentLang(lang: string): void {
  if (hasDocument()) document.documentElement.lang = lang
}

export function applyDocumentTheme(theme: WebResolvedTheme, darkClassName: string): void {
  if (!hasDocument()) return
  const root = document.documentElement
  root.classList.toggle(darkClassName, theme === 'dark')
  root.style.colorScheme = theme
}

export function prefersDark(): boolean {
  if (!hasWindow() || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function subscribePrefersDark(listener: (prefersDark: boolean) => void): () => void {
  if (!hasWindow() || typeof window.matchMedia !== 'function') return () => {}
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  const onChange = (): void => listener(media.matches)
  media.addEventListener('change', onChange)
  return () => { media.removeEventListener('change', onChange) }
}

/**
 * 把当前命中的 head 写进宿主：`undefined` 表示没有命中页面，恢复接管前的标题并清空
 * 上一次写入的 meta。写入方负责清理，导航、重定向与 404 不会留下残留。
 */
export function applyRouteHead(head: WebRouteHead | undefined): void {
  if (!hasDocument()) return

  if (head === undefined) {
    for (const element of document.querySelectorAll(`meta[${ROUTE_HEAD_ATTRIBUTE}]`)) element.remove()
    if (previousTitle !== undefined) document.title = previousTitle
    previousTitle = undefined
    return
  }

  if (head.title !== undefined) {
    previousTitle ??= document.title
    document.title = head.title
  }
  for (const element of document.querySelectorAll(`meta[${ROUTE_HEAD_ATTRIBUTE}]`)) element.remove()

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
}

interface HeadMetaEntry {
  readonly name?: string
  readonly property?: string
  readonly content: string
}

/** 全局浮层的挂载点（错误日志入口）；没有 DOM 时返回 null */
export function portalTarget(): Element | null {
  return hasDocument() ? document.body : null
}

export function subscribeGlobalErrors(
  listener: (error: unknown, kind: WebGlobalErrorKind) => void,
): () => void {
  if (!hasWindow()) return () => {}
  const onError = (event: ErrorEvent): void => { listener(event.error ?? event.message, 'error') }
  const onRejection = (event: PromiseRejectionEvent): void => { listener(event.reason, 'rejection') }
  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onRejection)
  return () => {
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onRejection)
  }
}

/** 把文本作为文件下载（错误日志）；没有 DOM 时静默 */
export function downloadText(content: string, filename: string): void {
  if (!hasDocument()) return
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  setTimeout(() => { URL.revokeObjectURL(url) }, 0)
}

/** 新窗口打开链接（第三方登录）；没有 window 时静默 */
export function openExternal(url: string): void {
  if (hasWindow()) window.open(url, '_blank')
}

/** 错误日志头部的环境信息；拿不到的条目直接省略 */
export function environmentLines(): readonly string[] {
  if (!hasWindow()) return []
  return [
    `URL: ${window.location.href}`,
    `User-Agent: ${navigator.userAgent}`,
    `语言: ${hasDocument() ? document.documentElement.lang || navigator.language : navigator.language}`,
    `视口: ${window.innerWidth}x${window.innerHeight}`,
    `时间: ${new Date().toISOString()}`,
  ]
}
