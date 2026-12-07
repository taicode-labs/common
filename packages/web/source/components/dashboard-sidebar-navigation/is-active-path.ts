import { normalizePath } from '../../core/design/router/url.js'

/** 五个 console 应用共用的 locale 前缀；两个语言之外的路径原样保留 */
const LOCALE_PREFIX = /^\/(?:zh-CN|en-US)(?=\/|$)/

/**
 * 高亮判定用的路径归一：去掉 locale 前缀，再补前导斜杠、去末尾斜杠。
 *
 * 末尾斜杠与前导斜杠交给 `core/url` 的 `normalizePath`，这里只多做一步剥前缀。
 * 调用方传 `activePath` 时也应该先过一遍。
 */
export function normalizeActivePath(path: string): string {
  return normalizePath(path.replace(LOCALE_PREFIX, ''))
}

/**
 * 条目是否高亮。
 *
 * `/` 只精确匹配（否则它是所有路径的父项，导航会一直亮着）；
 * 其余按路径段做前缀匹配，所以 `/manage/products` 下 `/manage` 仍然高亮，
 * 而 `/management` 不会被 `/manage` 误伤。`exact` 可以关掉前缀匹配。
 *
 * 侧栏 `DashboardSidebarNavigation` 与顶栏 `WorkspaceLayout` 共用这一份判定，
 * 两处口径不会漂移。
 */
export function isActivePath(target: string, activePath: string, exact = false): boolean {
  const normalizedTarget = normalizeActivePath(target)
  const normalizedActive = normalizeActivePath(activePath)
  if (normalizedTarget === '/' || exact) return normalizedActive === normalizedTarget
  return normalizedActive === normalizedTarget || normalizedActive.startsWith(`${normalizedTarget}/`)
}
