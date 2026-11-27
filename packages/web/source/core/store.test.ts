import { afterEach, describe, expect, it, vi } from 'vitest'

import { createMemoryStore, createWebStore } from './store.js'

afterEach(() => {
  vi.restoreAllMocks()
  window.localStorage.clear()
})

describe('createMemoryStore', () => {
  it('读写与删除，初始值可预置', () => {
    const store = createMemoryStore({ a: '1' })

    expect(store.get('a')).toBe('1')
    expect(store.get('missing')).toBeNull()

    store.set('b', '2')
    expect(store.get('b')).toBe('2')

    store.remove('a')
    expect(store.get('a')).toBeNull()
  })
})

describe('createWebStore', () => {
  it('默认落到 localStorage', () => {
    const store = createWebStore()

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

    const store = createWebStore()
    store.set('key', 'value')

    expect(store.get('key')).toBe('value')

    store.remove('key')
    expect(store.get('key')).toBeNull()
  })
})
