import { afterEach, describe, expect, it, vi } from 'vitest'

import { createMemoryPlatform, createWebPlatform } from './platform.js'

const originalMatchMedia = window.matchMedia

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  for (const pair of document.cookie.split(';')) {
    const name = pair.split('=')[0]?.trim()
    if (name !== undefined && name !== '') document.cookie = `${name}=; max-age=0; path=/`
  }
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

describe('createMemoryPlatform', () => {
  it('内存存储与 cookie 可用，其余能力是安全的空实现', () => {
    const platform = createMemoryPlatform()

    platform.storage.local.set('key', 'value')
    expect(platform.storage.local.get('key')).toBe('value')
    expect(platform.storage.local.get('missing')).toBeNull()

    platform.storage.session.set('key', 'session')
    expect(platform.storage.session.get('key')).toBe('session')
    expect(platform.storage.local.get('key')).toBe('value')

    platform.storage.cookie.set('token', 'abc')
    expect(platform.storage.cookie.get('token')).toBe('abc')
    platform.storage.cookie.set('token', 'abc', { maxAge: 0 })
    expect(platform.storage.cookie.get('token')).toBeNull()

    expect(() => {
      platform.document.setLang('en')
      platform.document.applyHead({ title: 'x' })
      platform.document.applyTheme('dark', 'dark')
      platform.download('content', 'file.txt')
      platform.open('https://example.com')
    }).not.toThrow()

    expect(platform.media.prefersDark()).toBe(false)
    expect(platform.document.portalTarget()).toBeNull()
    expect(platform.environment()).toEqual([])
    expect(platform.media.subscribe(() => {})()).toBeUndefined()
    expect(platform.events.subscribe(() => {})()).toBeUndefined()
  })

  it('fetch 可以换成宿主实现', async () => {
    const platform = createMemoryPlatform({
      fetch: async (input) => new Response(String(input)),
    })

    const response = await platform.fetch('https://example.com/data')
    expect(await response.text()).toBe('https://example.com/data')
  })
})

describe('createWebPlatform', () => {
  it('语言与主题写到 documentElement', () => {
    const platform = createWebPlatform()

    platform.document.setLang('en')
    expect(document.documentElement.lang).toBe('en')

    platform.document.applyTheme('dark', 'dark')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(document.documentElement.style.colorScheme).toBe('dark')

    platform.document.applyTheme('light', 'dark')
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(document.documentElement.style.colorScheme).toBe('light')

    expect(platform.document.portalTarget()).toBe(document.body)
  })

  it('applyHead 写入 title / description / meta，并恢复接管前的标题', () => {
    document.title = '原始标题'
    const platform = createWebPlatform()

    platform.document.applyHead({
      title: '页面标题',
      description: '页面描述',
      meta: [{ property: 'og:title', content: '分享标题' }],
    })

    expect(document.title).toBe('页面标题')
    const metas = [...document.head.querySelectorAll<HTMLMetaElement>('meta[data-web-route-head]')]
    expect(metas).toHaveLength(2)
    expect(metas.some((element) => element.getAttribute('name') === 'description' && element.content === '页面描述')).toBe(true)
    expect(metas.some((element) => element.getAttribute('property') === 'og:title' && element.content === '分享标题')).toBe(true)

    platform.document.applyHead(undefined)
    expect(document.title).toBe('原始标题')
    expect(document.head.querySelectorAll('meta[data-web-route-head]')).toHaveLength(0)
  })

  it('媒体偏好读取系统设置并通知变化', () => {
    const media = installMatchMedia(true)
    const platform = createWebPlatform()
    const listener = vi.fn()

    expect(platform.media.prefersDark()).toBe(true)
    const unsubscribe = platform.media.subscribe(listener)
    media.emit(false)
    expect(listener).toHaveBeenCalledWith(false)
    unsubscribe()
    expect(media.media.removeEventListener).toHaveBeenCalled()
  })

  it('全局错误订阅同时覆盖 error 与 unhandledrejection', () => {
    const platform = createWebPlatform()
    const listener = vi.fn()

    const unsubscribe = platform.events.subscribe(listener)
    const error = new Error('boom')
    window.dispatchEvent(new ErrorEvent('error', { error, message: 'boom' }))
    const rejection = Object.assign(new Event('unhandledrejection'), { reason: 'nope' })
    window.dispatchEvent(rejection)

    expect(listener).toHaveBeenNthCalledWith(1, error, 'error')
    expect(listener).toHaveBeenNthCalledWith(2, 'nope', 'rejection')
    unsubscribe()
  })

  it('download 用 Blob 触发下载链接', () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const platform = createWebPlatform()

    platform.download('日志内容', 'error-log.txt')

    expect(click).toHaveBeenCalledTimes(1)
    expect((click.mock.instances[0] as HTMLAnchorElement).download).toBe('error-log.txt')
  })

  it('cookie 通过 document.cookie 读写并支持删除', () => {
    const platform = createWebPlatform()

    platform.storage.cookie.set('web-test', 'value', { path: '/' })
    expect(platform.storage.cookie.get('web-test')).toBe('value')

    platform.storage.cookie.remove('web-test', { path: '/' })
    expect(platform.storage.cookie.get('web-test')).toBeNull()
  })

  it('fetch 转发到宿主的全局 fetch', async () => {
    const fetchMock = vi.fn(async () => new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)
    const platform = createWebPlatform()

    const response = await platform.fetch('https://example.com', { method: 'POST' })

    expect(await response.text()).toBe('ok')
    expect(fetchMock).toHaveBeenCalledWith('https://example.com', { method: 'POST' })
  })

  it('open 在新窗口打开，environment 带上运行环境', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const platform = createWebPlatform()

    platform.open('https://example.com/login')
    expect(open).toHaveBeenCalledWith('https://example.com/login', '_blank')

    const lines = platform.environment()
    expect(lines.some((line) => line.startsWith('URL: '))).toBe(true)
    expect(lines.some((line) => line.startsWith('User-Agent: '))).toBe(true)
    expect(lines.some((line) => line.startsWith('视口: '))).toBe(true)
  })
})
