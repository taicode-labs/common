import { afterEach, describe, expect, it, vi } from 'vitest'

import { logger } from '../logger/index.js'
import { createConsoleLogSink, createMemoryPlatform, createBrowserPlatform } from './index.js'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  for (const pair of document.cookie.split(';')) {
    const name = pair.split('=')[0]?.trim()
    if (name !== undefined && name !== '') document.cookie = `${name}=; max-age=0; path=/`
  }
})

describe('createMemoryPlatform', () => {
  it('内存存储与 cookie 可用', () => {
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
  })

  it('fetch 可以换成宿主实现', async () => {
    const platform = createMemoryPlatform({
      fetch: async (input) => new Response(String(input)),
    })

    const response = await platform.fetch('https://example.com/data')
    expect(await response.text()).toBe('https://example.com/data')
  })

  it('logger 可以换成宿主实现', () => {
    const sink = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    const platform = createMemoryPlatform({ logger: sink })

    platform.logger.info('已加载', { path: '/todos' })

    expect(sink.info).toHaveBeenCalledWith('已加载', { path: '/todos' })
  })
})

describe('createConsoleLogSink', () => {
  it('按级别转发到对应 console 方法', () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {})
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const sink = createConsoleLogSink()

    sink.debug('d', 1)
    sink.info('i')
    sink.warn('w')
    sink.error('e')

    expect(debug).toHaveBeenCalledWith('d', 1)
    expect(info).toHaveBeenCalledWith('i')
    expect(warn).toHaveBeenCalledWith('w')
    expect(error).toHaveBeenCalledWith('e')
  })
})

describe('createBrowserPlatform', () => {
  it('cookie 通过 document.cookie 读写并支持删除', () => {
    const platform = createBrowserPlatform()

    platform.storage.cookie.set('web-test', 'value', { path: '/' })
    expect(platform.storage.cookie.get('web-test')).toBe('value')

    platform.storage.cookie.remove('web-test', { path: '/' })
    expect(platform.storage.cookie.get('web-test')).toBeNull()
  })

  it('fetch 转发到宿主的全局 fetch', async () => {
    const fetchMock = vi.fn(async () => new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)
    const platform = createBrowserPlatform()

    const response = await platform.fetch('https://example.com', { method: 'POST' })

    expect(await response.text()).toBe('ok')
    expect(fetchMock).toHaveBeenCalledWith('https://example.com', { method: 'POST' })
  })

  it('logger 与内核日志器是同一个实例', () => {
    expect(createBrowserPlatform().logger).toBe(logger)
  })
})
