import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { mergeClassNames } from '../../utils/merge-class-names/index.js'

export interface HtmlContentProps {
  /** 待渲染的 HTML 片段或完整文档 */
  html: string
  /** 外层容器样式 */
  className?: string
  /** 内容最大高度，超出后在 iframe 内部滚动 */
  maxHeight?: number
  /** 内容为空时的最小高度 */
  minHeight?: number
}

/**
 * 判断一段消息正文是否应当按 HTML 渲染。
 *
 * 只识别「以常见 HTML 标签开头」的内容：历史纯文本消息保持原来的
 * `whitespace-pre-wrap` 展示，不会因为正文里出现一个 `<` 就被误判。
 */
export function isHtmlContent(value: string | null | undefined): boolean {
  if (!value) return false

  const head = value.trimStart()
  if (!head.startsWith('<')) return false

  return /^<(?:!doctype\s+html|html|head|body|style|link|meta|a|article|aside|blockquote|br|div|dl|dt|dd|figure|figcaption|footer|h[1-6]|header|hr|img|li|main|ol|p|pre|section|small|span|strong|table|tbody|td|th|thead|tr|ul|svg)\b/i.test(head)
}

const BASE_STYLES = `
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: transparent; }
html { color-scheme: light; }
html[data-theme="dark"] { color-scheme: dark; }
body {
  min-height: 0;
  font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans SC", sans-serif;
  font-size: 14px;
  line-height: 1.55;
  color: #0f172a;
  overflow-wrap: anywhere;
  -webkit-font-smoothing: antialiased;
}
html[data-theme="dark"] body { color: #e5e7eb; }
img, video, svg { max-width: 100%; }
table { border-collapse: collapse; }
a { color: #2563eb; }
html[data-theme="dark"] a { color: #7dd3fc; }
`

function buildDocument(html: string, dark: boolean): string {
  const theme = dark ? 'dark' : 'light'
  const meta = `<meta charset="utf-8"><meta name="color-scheme" content="${theme}">`
  const styles = `<style>${BASE_STYLES}</style>`

  if (/<html[\s>]/i.test(html)) {
    let document = html
    if (/<head[^>]*>/i.test(document)) {
      document = document.replace(/<head([^>]*)>/i, `<head$1>${meta}${styles}`)
    } else {
      document = document.replace(/<html([^>]*)>/i, `<html$1><head>${meta}${styles}</head>`)
    }
    return document.replace(/<html([^>]*)>/i, `<html$1 data-theme="${theme}">`)
  }

  return `<!doctype html><html data-theme="${theme}"><head>${meta}${styles}</head><body>${html}</body></html>`
}

function isSafeHttpUrl(value: string | null | undefined): value is string {
  if (!value) return false
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * 渲染来自模板 / 站内信的富文本正文。
 *
 * 通过 `sandbox="allow-same-origin"` 的 iframe 隔离样式与脚本：
 * - 模板 `<style>` 不会污染宿主应用；
 * - 不允许脚本执行、表单提交或顶层跳转；
 * - 父级通过同源文档测量高度，并接管链接点击，统一在新标签页打开。
 */
export function HtmlContent(props: HtmlContentProps) {
  const { html, className, maxHeight, minHeight } = props
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const cleanupRef = useRef<(() => void) | null>(null)
  const [height, setHeight] = useState(minHeight ?? 0)
  const [dark, setDark] = useState(false)

  useEffect(() => {
    const root = document.documentElement
    const syncTheme = () => setDark(root.classList.contains('dark'))
    syncTheme()

    const observer = new MutationObserver(syncTheme)
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  const srcDoc = useMemo(() => buildDocument(html, dark), [html, dark])

  const syncFrame = useCallback(() => {
    cleanupRef.current?.()
    cleanupRef.current = null

    const iframe = iframeRef.current
    const frameDocument = iframe?.contentDocument
    if (!iframe || !frameDocument) return

    const measure = () => {
      const contentHeight = Math.max(
        frameDocument.documentElement?.scrollHeight ?? 0,
        frameDocument.body?.scrollHeight ?? 0,
      )
      const next = Math.max(contentHeight, minHeight ?? 0)
      setHeight(maxHeight == null ? next : Math.min(next, maxHeight))
    }

    // 图片、字体、表格等加载完成后高度会继续变化
    const resizeObserver = new ResizeObserver(measure)
    resizeObserver.observe(frameDocument.documentElement)
    if (frameDocument.body) resizeObserver.observe(frameDocument.body)

    const handleClick = (event: MouseEvent) => {
      const target = event.target
      const frameWindow = frameDocument.defaultView
      if (!frameWindow || !(target instanceof frameWindow.Element)) return

      const anchor = target.closest('a')
      if (!(anchor instanceof frameWindow.HTMLAnchorElement)) return

      event.preventDefault()
      if (isSafeHttpUrl(anchor.href)) {
        window.open(anchor.href, '_blank', 'noopener,noreferrer')
      }
    }

    frameDocument.addEventListener('click', handleClick)
    window.addEventListener('resize', measure)
    requestAnimationFrame(measure)

    cleanupRef.current = () => {
      resizeObserver.disconnect()
      frameDocument.removeEventListener('click', handleClick)
      window.removeEventListener('resize', measure)
    }
  }, [maxHeight, minHeight])

  useEffect(() => () => cleanupRef.current?.(), [])

  return (
    <iframe
      ref={iframeRef}
      title="HTML content"
      sandbox="allow-same-origin"
      srcDoc={srcDoc}
      className={mergeClassNames('block w-full border-0 bg-transparent', className)}
      style={{ height }}
      onLoad={syncFrame}
    />
  )
}
