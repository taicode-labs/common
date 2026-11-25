import type { WebSearchInput } from './search.js'

/**
 * URL 契约（设计文档 5.6）：history / hash 两种模式暴露同一组 path / search / hash。
 *
 * 这里只做「地址栏 ⇄ 结构化位置」的转换，不参与路由匹配；匹配由引擎负责，内核不重复
 * 解码路径。所有函数都不读全局状态，浏览器入口单独收在 `readBrowserLocation` /
 * `subscribeBrowserLocation`。
 */
export type WebRouterMode = 'history' | 'hash'

export interface WebLocation {
  /** 已去掉 basename 与末尾 `/` 的路径，始终以 `/` 开头 */
  readonly path: string
  /** 不含 `?` 的原始 query，保留原始顺序与编码 */
  readonly search: string
  /** 已解码、不含 `#` 的锚点；没有时为 '' */
  readonly hash: string
}

export interface WebLocationTarget {
  readonly path: string
  /** 不含 `?` 的 query；省略表示不带 query */
  readonly search?: string
  /** 不含 `#` 的锚点；省略表示不带锚点 */
  readonly hash?: string
}

const EMPTY_LOCATION: WebLocation = { path: '/', search: '', hash: '' }

/** 统一成「以 / 开头、去掉末尾 /」的路径；空串与重复斜杠不会留下尾部 */
export function normalizePath(path: string): string {
  if (path === '') return '/'
  const leading = path.startsWith('/') ? path : `/${path}`
  const trimmed = leading.replace(/\/+$/, '')
  return trimmed === '' ? '/' : trimmed
}

/** basename 只接受路径形态；`/` 视同没有 basename */
export function normalizeBasename(basename?: string): string {
  if (basename === undefined) return ''
  const normalized = normalizePath(basename)
  return normalized === '/' ? '' : normalized
}

/** 去掉 basename；pathname 不在 basename 下时原样返回，交给引擎判未找到 */
export function stripBasename(path: string, basename?: string): string {
  const base = normalizeBasename(basename)
  if (base === '') return normalizePath(path)
  if (path === base) return '/'
  if (path.startsWith(`${base}/`)) return normalizePath(path.slice(base.length))
  return normalizePath(path)
}

/** 同名键出现多次时收成数组；只出现一次时保持字符串，顺序不变 */
export function parseQuery(input: string | URLSearchParams): Record<string, string | string[]> {
  const params = typeof input === 'string' ? new URLSearchParams(input) : input
  const result: Record<string, string | string[]> = {}

  for (const [key, value] of params) {
    const existing = result[key]
    if (existing === undefined) {
      result[key] = value
    } else if (Array.isArray(existing)) {
      existing.push(value)
    } else {
      result[key] = [existing, value]
    }
  }

  return result
}

/** 通用序列化：undefined / null 跳过，数组重复同名键，其余类型要求显式转字符串 */
export function serializeQuery(search: WebSearchInput): string {
  const params = new URLSearchParams()

  for (const [key, value] of Object.entries(search)) {
    if (value === undefined || value === null) continue
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item)
      continue
    }
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      params.append(key, String(value))
      continue
    }
    throw new Error(`[web] search 字段 "${key}" 的值不能直接写入 URL，请先转成字符串`)
  }

  return params.toString()
}

/** 锚点只解码一次；非法百分号编码保留原文，不让地址栏把应用带崩 */
export function decodeHash(hash: string): string {
  if (hash === '') return ''
  try {
    return decodeURIComponent(hash)
  } catch {
    return hash
  }
}

/** history 模式：`<basename>/manage/users?page=2#profile` */
export function parseHistoryLocation(href: string, basename?: string): WebLocation {
  const url = new URL(href, 'http://localhost')
  return {
    path: stripBasename(url.pathname, basename),
    search: url.search.startsWith('?') ? url.search.slice(1) : url.search,
    hash: decodeHash(url.hash.startsWith('#') ? url.hash.slice(1) : url.hash),
  }
}

/**
 * hash 模式：`#<basename>/manage/users?page=2#profile`。
 *
 * `#` 之后的第一个 `#` 才是锚点分隔符：路由部分是第一个，锚点部分是第二个之后。
 */
export function parseHashLocation(hash: string, basename?: string): WebLocation {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash
  if (raw === '') return EMPTY_LOCATION

  const anchorIndex = raw.indexOf('#')
  const routePart = anchorIndex === -1 ? raw : raw.slice(0, anchorIndex)
  const anchor = anchorIndex === -1 ? '' : raw.slice(anchorIndex + 1)
  const queryIndex = routePart.indexOf('?')
  const path = queryIndex === -1 ? routePart : routePart.slice(0, queryIndex)
  const search = queryIndex === -1 ? '' : routePart.slice(queryIndex + 1)

  return {
    path: stripBasename(path, basename),
    search,
    hash: decodeHash(anchor),
  }
}

export function parseLocation(mode: WebRouterMode, href: string, basename?: string): WebLocation {
  return mode === 'hash' ? parseHashLocation(href, basename) : parseHistoryLocation(href, basename)
}

/** 生成写回地址栏的 href；query 与锚点由调用方保证已序列化 / 未编码 */
export function buildHref(mode: WebRouterMode, target: WebLocationTarget, basename?: string): string {
  const base = normalizeBasename(basename)
  const path = normalizePath(target.path)
  const route = path === '/' ? (base === '' ? '/' : base) : `${base}${path}`
  const search = target.search === undefined || target.search === '' ? '' : `?${target.search}`
  const hash = target.hash === undefined || target.hash === '' ? '' : `#${encodeURIComponent(target.hash)}`
  const href = `${route}${search}${hash}`
  return mode === 'hash' ? `#${href}` : href
}

/** 浏览器当前地址；SSR / 非浏览器环境返回根位置 */
export function readBrowserLocation(mode: WebRouterMode, basename?: string): WebLocation {
  if (typeof window === 'undefined') return EMPTY_LOCATION
  return mode === 'hash'
    ? parseHashLocation(window.location.hash, basename)
    : parseHistoryLocation(window.location.href, basename)
}

/**
 * 同模式 + 同 basename 只挂一个监听器；router 实例只登记回调，HMR 重建不会累积。
 *
 * `history` 监听 `popstate`，`hash` 监听 `hashchange`，两种模式的 API 完全一致。
 */
const listeners = new Map<string, Set<() => void>>()
const installed = new Set<string>()

export function subscribeBrowserLocation(mode: WebRouterMode, basename: string | undefined, listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {}

  const key = `${mode}:${normalizeBasename(basename)}`
  let group = listeners.get(key)
  if (group === undefined) {
    group = new Set()
    listeners.set(key, group)
  }
  group.add(listener)

  if (!installed.has(key)) {
    installed.add(key)
    const groupKey = key
    window.addEventListener(mode === 'hash' ? 'hashchange' : 'popstate', () => {
      for (const item of listeners.get(groupKey) ?? []) item()
    })
  }

  return () => { group?.delete(listener) }
}
