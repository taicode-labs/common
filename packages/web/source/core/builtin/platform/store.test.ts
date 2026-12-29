import { afterEach, describe, expect, it, vi } from 'vitest'

import { createMemoryPlatform, createBrowserPlatform } from './index.js'
import { CookieStore, LocalStore, SessionStore, createMemoryKeyValueStore, createSessionStorageStore, createLocalStorageStore } from './store.js'

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  window.localStorage.clear()
  window.sessionStorage.clear()
  for (const pair of document.cookie.split(';')) {
    const name = pair.split('=')[0]?.trim()
    if (name !== undefined && name !== '') document.cookie = `${name}=; max-age=0; path=/`
  }
})

describe('createMemoryKeyValueStore', () => {
  it('读写与删除，初始值可预置', () => {
    const store = createMemoryKeyValueStore({ a: '1' })

    expect(store.get('a')).toBe('1')
    expect(store.get('missing')).toBeNull()

    store.set('b', '2')
    expect(store.get('b')).toBe('2')

    store.remove('a')
    expect(store.get('a')).toBeNull()
  })
})

describe('createLocalStorageStore', () => {
  it('默认落到 localStorage', () => {
    const store = createLocalStorageStore()

    store.set('key', 'value')
    expect(window.localStorage.getItem('key')).toBe('value')
    expect(store.get('key')).toBe('value')

    store.remove('key')
    expect(window.localStorage.getItem('key')).toBeNull()
  })

  it('localStorage 抛错时降级到内存，读写仍可用', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked') })

    const store = createLocalStorageStore()
    store.set('key', 'value')

    expect(store.get('key')).toBe('value')

    store.remove('key')
    expect(store.get('key')).toBeNull()
  })
})

describe('createSessionStorageStore', () => {
  it('默认落到 sessionStorage', () => {
    const store = createSessionStorageStore()

    store.set('key', 'value')
    expect(window.sessionStorage.getItem('key')).toBe('value')
    expect(store.get('key')).toBe('value')

    store.remove('key')
    expect(window.sessionStorage.getItem('key')).toBeNull()
  })
})

describe('LocalStore / SessionStore', () => {
  it('落到平台的对应存储，前缀只影响自己实例', () => {
    const platform = createMemoryPlatform()
    const local = new LocalStore(platform, { prefix: 'app:' })
    const session = new SessionStore(platform, { prefix: 'app:' })

    local.set('a', '1')
    session.set('a', '2')

    expect(platform.storage.local.get('app:a')).toBe('1')
    expect(platform.storage.session.get('app:a')).toBe('2')
    expect(local.get('a')).toBe('1')
    expect(session.get('a')).toBe('2')

    local.remove('a')
    expect(local.get('a')).toBeNull()
    expect(session.get('a')).toBe('2')
  })
})

describe('store TTL', () => {
  function useClock(iso: string): void {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(iso))
  }

  it('LocalStore 到期后读不到，并清掉底层键', () => {
    useClock('2026-01-01T00:00:00Z')
    const platform = createMemoryPlatform()
    const store = new LocalStore(platform, { prefix: 't:', ttl: 1000 })

    store.set('a', '1')
    expect(store.get('a')).toBe('1')
    expect(platform.storage.local.get('t:a')).not.toBe('1')

    vi.setSystemTime(new Date('2026-01-01T00:00:00.999Z'))
    expect(store.get('a')).toBe('1')

    vi.setSystemTime(new Date('2026-01-01T00:00:01.001Z'))
    expect(store.get('a')).toBeNull()
    expect(platform.storage.local.get('t:a')).toBeNull()
  })

  it('按次 ttl 覆盖实例默认值；没配 ttl 的写入永久有效', () => {
    useClock('2026-01-01T00:00:00Z')
    const platform = createMemoryPlatform()
    const store = new LocalStore(platform, { ttl: 1000 })

    store.set('short', '1')
    store.set('long', '2', { ttl: 10_000 })

    vi.setSystemTime(new Date('2026-01-01T00:00:02Z'))
    expect(store.get('short')).toBeNull()
    expect(store.get('long')).toBe('2')

    const session = new SessionStore(platform)
    session.set('a', '1')
    vi.setSystemTime(new Date('2027-01-01T00:00:00Z'))
    expect(session.get('a')).toBe('1')
  })

  it('按次 ttl 为 0 表示立即过期', () => {
    useClock('2026-01-01T00:00:00Z')
    const store = new LocalStore(createMemoryPlatform())

    store.set('a', '1', { ttl: 0 })

    expect(store.get('a')).toBeNull()
  })

  it('宿主里已有的原始字符串照常读取', () => {
    const platform = createMemoryPlatform()
    const store = new LocalStore(platform, { prefix: 't:' })
    platform.storage.local.set('t:a', 'plain')

    expect(store.get('a')).toBe('plain')
  })
})

describe('CookieStore', () => {
  it('写入前按 URI 编码，删除后读不到', () => {
    const platform = createMemoryPlatform()
    const store = new CookieStore(platform, { prefix: 't:' })

    store.set('name', '中 文')
    expect(store.get('name')).toBe('中 文')
    expect(platform.storage.cookie.get('t:name')).toBe(encodeURIComponent('中 文'))

    store.remove('name')
    expect(store.get('name')).toBeNull()
  })

  it('每次写入可以按 key 覆盖实例的过期属性', () => {
    const platform = createMemoryPlatform()
    const set = vi.spyOn(platform.storage.cookie, 'set')
    const store = new CookieStore(platform, { maxAge: 3600, sameSite: 'Lax' })

    store.set('a', '1')
    expect(set).toHaveBeenLastCalledWith('a', '1', { path: '/', sameSite: 'Lax', maxAge: 3600 })

    store.set('b', '2', { maxAge: 60 })
    expect(set).toHaveBeenLastCalledWith('b', '2', { path: '/', sameSite: 'Lax', maxAge: 60 })
  })

  it('本次指定 expires 时不带上实例默认的 maxAge', () => {
    const platform = createMemoryPlatform()
    const set = vi.spyOn(platform.storage.cookie, 'set')
    const store = new CookieStore(platform, { maxAge: 3600 })
    const expires = new Date('2030-01-01T00:00:00Z')

    store.set('a', '1', { expires })

    expect(set).toHaveBeenLastCalledWith('a', '1', { path: '/', expires })
  })

  it('ttl 换算成 maxAge 秒', () => {
    const platform = createMemoryPlatform()
    const set = vi.spyOn(platform.storage.cookie, 'set')
    const store = new CookieStore(platform, { ttl: 90_000 })

    store.set('a', '1')
    expect(set).toHaveBeenLastCalledWith('a', '1', { path: '/', maxAge: 90 })

    store.set('b', '2', { ttl: 500 })
    expect(set).toHaveBeenLastCalledWith('b', '2', { path: '/', maxAge: 1 })
  })

  it('本次指定 ttl 时不带上实例默认的 expires', () => {
    const platform = createMemoryPlatform()
    const set = vi.spyOn(platform.storage.cookie, 'set')
    const store = new CookieStore(platform, { expires: new Date('2030-01-01T00:00:00Z') })

    store.set('a', '1', { ttl: 60_000 })

    expect(set).toHaveBeenLastCalledWith('a', '1', { path: '/', maxAge: 60 })
  })

  it('删除时可以按 key 覆盖 path / domain', () => {
    const platform = createMemoryPlatform()
    const remove = vi.spyOn(platform.storage.cookie, 'remove')
    const store = new CookieStore(platform, { path: '/app' })

    store.remove('a')
    expect(remove).toHaveBeenLastCalledWith('a', { path: '/app', domain: undefined })

    store.remove('a', { path: '/', domain: 'example.com' })
    expect(remove).toHaveBeenLastCalledWith('a', { path: '/', domain: 'example.com' })
  })

  it('浏览器平台走 document.cookie', () => {
    const store = new CookieStore(createBrowserPlatform(), { prefix: 'web:' })

    store.set('a', '1')
    expect(store.get('a')).toBe('1')
    expect(document.cookie).toContain('web:a=1')

    store.remove('a')
    expect(store.get('a')).toBeNull()
  })
})
