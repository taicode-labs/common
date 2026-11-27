import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  applyDocumentLang,
  applyDocumentTheme,
  applyRouteHead,
  downloadText,
  environmentLines,
  openExternal,
  portalTarget,
  prefersDark,
  subscribeGlobalErrors,
  subscribePrefersDark,
} from './host.js'

const originalMatchMedia = window.matchMedia

afterEach(() => {
  vi.restoreAllMocks()
  applyRouteHead(undefined)
  document.title = ''
  document.documentElement.lang = ''
  document.documentElement.classList.remove('dark')
  document.documentElement.style.colorScheme = ''
  document.head.querySelectorAll('meta[data-web-route-head]').forEach((element) => { element.remove() })
  window.matchMedia = originalMatchMedia
})

function installMatchMedia(initial: boolean) {
  let listener: ((event: MediaQueryListEvent) => void) | undefined
  const media = {
    matches: initial,
    addEventListener: (_: string, callback: (event: MediaQueryListEvent) => void) => { listener = callback },
    removeEventListener: vi.fn(),
  }
  window.matchMedia = (() => media) as unknown as typeof window.matchMedia
  return {
    media,
    emit(matches: boolean) {
      media.matches = matches
      listener?.({ matches } as MediaQueryListEvent)
    },
  }
}

describe('文档副作用', () => {
  it('语言写到 documentElement', () => {
    applyDocumentLang('en')
    expect(document.documentElement.lang).toBe('en')
  })

  it('主题写到根节点', () => {
    applyDocumentTheme('dark', 'dark')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(document.documentElement.style.colorScheme).toBe('dark')

    applyDocumentTheme('light', 'dark')
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(document.documentElement.style.colorScheme).toBe('light')
  })

  it('浮层挂载点是 body', () => {
    expect(portalTarget()).toBe(document.body)
  })

  it('head 写入 title / description / meta，并在没有页面时恢复接管前的标题', () => {
    document.title = '原始标题'

    applyRouteHead({
      title: '页面标题',
      description: '页面描述',
      meta: [{ property: 'og:title', content: '分享标题' }],
    })

    expect(document.title).toBe('页面标题')
    const metas = [...document.head.querySelectorAll<HTMLMetaElement>('meta[data-web-route-head]')]
    expect(metas).toHaveLength(2)
    expect(metas.some((element) => element.getAttribute('name') === 'description' && element.content === '页面描述')).toBe(true)
    expect(metas.some((element) => element.getAttribute('property') === 'og:title' && element.content === '分享标题')).toBe(true)

    applyRouteHead(undefined)
    expect(document.title).toBe('原始标题')
    expect(document.head.querySelectorAll('meta[data-web-route-head]')).toHaveLength(0)
  })

  it('媒体偏好读取系统设置并通知变化', () => {
    const media = installMatchMedia(true)
    const listener = vi.fn()

    expect(prefersDark()).toBe(true)
    const unsubscribe = subscribePrefersDark(listener)
    media.emit(false)
    expect(listener).toHaveBeenCalledWith(false)
    unsubscribe()
    expect(media.media.removeEventListener).toHaveBeenCalled()
  })

  it('没有 matchMedia 时按浅色处理', () => {
    window.matchMedia = undefined as unknown as typeof window.matchMedia

    expect(prefersDark()).toBe(false)
    expect(subscribePrefersDark(() => {})()).toBeUndefined()
  })

  it('全局错误订阅同时覆盖 error 与 unhandledrejection', () => {
    const listener = vi.fn()

    const unsubscribe = subscribeGlobalErrors(listener)
    const error = new Error('boom')
    window.dispatchEvent(new ErrorEvent('error', { error, message: 'boom' }))
    const rejection = Object.assign(new Event('unhandledrejection'), { reason: 'nope' })
    window.dispatchEvent(rejection)

    expect(listener).toHaveBeenNthCalledWith(1, error, 'error')
    expect(listener).toHaveBeenNthCalledWith(2, 'nope', 'rejection')
    unsubscribe()
  })

  it('downloadText 用 Blob 触发下载链接', () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    downloadText('日志内容', 'error-log.txt')

    expect(click).toHaveBeenCalledTimes(1)
    expect((click.mock.instances[0] as HTMLAnchorElement).download).toBe('error-log.txt')
  })

  it('openExternal 在新窗口打开', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)

    openExternal('https://example.com/login')

    expect(open).toHaveBeenCalledWith('https://example.com/login', '_blank')
  })

  it('environmentLines 带上运行环境', () => {
    const lines = environmentLines()

    expect(lines.some((line) => line.startsWith('URL: '))).toBe(true)
    expect(lines.some((line) => line.startsWith('User-Agent: '))).toBe(true)
    expect(lines.some((line) => line.startsWith('视口: '))).toBe(true)
  })
})
