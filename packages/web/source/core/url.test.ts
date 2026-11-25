import { afterEach, describe, expect, it } from 'vitest'

import {
  buildHref,
  decodeHash,
  normalizeBasename,
  normalizePath,
  parseHashLocation,
  parseHistoryLocation,
  parseLocation,
  parseQuery,
  readBrowserLocation,
  serializeQuery,
  stripBasename,
  subscribeBrowserLocation,
} from './url.js'

describe('normalizePath', () => {
  it('统一成以 / 开头、去掉末尾 /', () => {
    expect(normalizePath('')).toBe('/')
    expect(normalizePath('/')).toBe('/')
    expect(normalizePath('manage')).toBe('/manage')
    expect(normalizePath('/manage/')).toBe('/manage')
    expect(normalizePath('/manage/users//')).toBe('/manage/users')
  })

  it('保留路径内部的编码，不提前解码', () => {
    expect(normalizePath('/a%2Fb/')).toBe('/a%2Fb')
  })
})

describe('basename', () => {
  it('normalizeBasename 视 / 为没有 basename', () => {
    expect(normalizeBasename(undefined)).toBe('')
    expect(normalizeBasename('/')).toBe('')
    expect(normalizeBasename('/console/')).toBe('/console')
    expect(normalizeBasename('console')).toBe('/console')
  })

  it('stripBasename 只剥离开头匹配的段', () => {
    expect(stripBasename('/console', '/console')).toBe('/')
    expect(stripBasename('/console/manage', '/console')).toBe('/manage')
    expect(stripBasename('/console/manage/', '/console')).toBe('/manage')
    expect(stripBasename('/consoles', '/console')).toBe('/consoles')
    expect(stripBasename('/other/manage', '/console')).toBe('/other/manage')
    expect(stripBasename('/manage', undefined)).toBe('/manage')
  })
})

describe('query', () => {
  it('同名键收成数组，单值保持字符串，顺序不变', () => {
    expect(parseQuery('page=2&tag=a&tag=b&keyword=x')).toEqual({
      page: '2',
      tag: ['a', 'b'],
      keyword: 'x',
    })
  })

  it('按 URLSearchParams 规则解码 + 与百分号编码', () => {
    expect(parseQuery('q=a+b&name=%E4%B8%AD')).toEqual({ q: 'a b', name: '中' })
    expect(parseQuery('empty=')).toEqual({ empty: '' })
  })

  it('序列化跳过 null / undefined，数组重复同名键', () => {
    expect(serializeQuery({
      page: 2,
      keyword: 'a b',
      active: true,
      tag: ['a', 'b'],
      skip: undefined,
      none: null,
    })).toBe('page=2&keyword=a+b&active=true&tag=a&tag=b')
  })

  it('序列化顺序按对象字段顺序，结果是稳定的', () => {
    const first = serializeQuery({ b: '2', a: '1' })
    const second = serializeQuery({ b: '2', a: '1' })
    expect(first).toBe('b=2&a=1')
    expect(second).toBe(first)
  })

  it('不能直接写入 URL 的类型显式报错', () => {
    expect(() => serializeQuery({ bad: { nested: true } as unknown as string }))
      .toThrow('search 字段 "bad" 的值不能直接写入 URL')
  })
})

describe('history 模式', () => {
  const href = 'https://example.com/console/manage/users?page=2&tag=a&tag=b#profile'

  it('解析 pathname / query / 锚点并剥掉 basename', () => {
    expect(parseHistoryLocation(href, '/console')).toEqual({
      path: '/manage/users',
      search: 'page=2&tag=a&tag=b',
      hash: 'profile',
    })
  })

  it('没有 basename 时保留完整路径', () => {
    expect(parseHistoryLocation(href).path).toBe('/console/manage/users')
  })

  it('锚点解码一次', () => {
    expect(parseHistoryLocation('https://example.com/a#%E4%B8%AD%E6%96%87').hash).toBe('中文')
  })
})

describe('hash 模式', () => {
  it('第一个 # 后是路由，第二个 # 后是锚点', () => {
    expect(parseHashLocation('#/console/manage/users?page=2#profile', '/console')).toEqual({
      path: '/manage/users',
      search: 'page=2',
      hash: 'profile',
    })
  })

  it('没有锚点 / query 时给出空串', () => {
    expect(parseHashLocation('#/manage')).toEqual({ path: '/manage', search: '', hash: '' })
    expect(parseHashLocation('')).toEqual({ path: '/', search: '', hash: '' })
    expect(parseHashLocation('#')).toEqual({ path: '/', search: '', hash: '' })
  })

  it('锚点里的百分号编码解码一次', () => {
    expect(parseHashLocation('#/manage?x=1#%E4%B8%AD%E6%96%87').hash).toBe('中文')
  })

  it('路径不以 / 开头时也规范化', () => {
    expect(parseHashLocation('#manage?x=1')).toEqual({ path: '/manage', search: 'x=1', hash: '' })
  })
})

describe('parseLocation', () => {
  it('按模式分派', () => {
    expect(parseLocation('history', 'https://example.com/a?x=1#h', '/')).toEqual({ path: '/a', search: 'x=1', hash: 'h' })
    expect(parseLocation('hash', '#/a?x=1#h', '/')).toEqual({ path: '/a', search: 'x=1', hash: 'h' })
  })
})

describe('buildHref', () => {
  it('history 模式拼出完整路径', () => {
    expect(buildHref('history', { path: '/manage', search: 'page=2', hash: 'profile' }, '/console'))
      .toBe('/console/manage?page=2#profile')
  })

  it('根路径带 basename 时不再补尾斜杠', () => {
    expect(buildHref('history', { path: '/' }, '/console')).toBe('/console')
    expect(buildHref('history', { path: '/' })).toBe('/')
    expect(buildHref('history', { path: '/manage/' }, '/console')).toBe('/console/manage')
  })

  it('hash 模式在整段前面加 #，锚点编码后放第二个 #', () => {
    expect(buildHref('hash', { path: '/manage', search: 'page=2', hash: '中 文' }, '/console'))
      .toBe('#/console/manage?page=2#%E4%B8%AD%20%E6%96%87')
    expect(buildHref('hash', { path: '/' })).toBe('#/')
  })

  it('与解析互为逆运算', () => {
    const target = { path: '/manage/users', search: 'page=2&tag=a&tag=b', hash: '中 文' }
    expect(parseHistoryLocation(buildHref('history', target, '/console'), '/console')).toEqual(target)
    expect(parseHashLocation(buildHref('hash', target, '/console'), '/console')).toEqual(target)
  })
})

describe('decodeHash', () => {
  it('非法百分号编码保留原文', () => {
    expect(decodeHash('%E4%B8%AD')).toBe('中')
    expect(decodeHash('%')).toBe('%')
    expect(decodeHash('')).toBe('')
  })
})

describe('浏览器入口', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/')
  })

  it('readBrowserLocation 读取当前地址', () => {
    window.history.replaceState({}, '', '/console/manage?page=2#profile')
    expect(readBrowserLocation('history', '/console')).toEqual({ path: '/manage', search: 'page=2', hash: 'profile' })
  })

  it('同 key 的订阅共享监听，退订后不再触发', () => {
    const first: string[] = []
    const second: string[] = []
    const unsubscribeFirst = subscribeBrowserLocation('history', '/console', () => { first.push('first') })
    const unsubscribeSecond = subscribeBrowserLocation('history', '/console', () => { second.push('second') })

    window.dispatchEvent(new Event('popstate'))
    unsubscribeFirst()
    window.dispatchEvent(new Event('popstate'))
    unsubscribeSecond()

    expect(first).toEqual(['first'])
    expect(second).toEqual(['second', 'second'])
  })

  it('hash 模式监听 hashchange', () => {
    let calls = 0
    const unsubscribe = subscribeBrowserLocation('hash', undefined, () => { calls += 1 })
    window.dispatchEvent(new Event('hashchange'))
    unsubscribe()
    expect(calls).toBe(1)
  })
})
