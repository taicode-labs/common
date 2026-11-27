import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { WebI18nProvider, useI18n } from './i18n.js'

import type { WebI18nConfig } from './i18n.js'
import type { ReactNode } from 'react'

function wrapperOf(config?: WebI18nConfig) {
  return function Wrapper({ children }: { readonly children: ReactNode }): ReactNode {
    return <WebI18nProvider config={config}>{children}</WebI18nProvider>
  }
}

const config: WebI18nConfig = {
  defaultLocale: 'zh-CN',
  fallbackLocale: 'zh-CN',
  storageKey: 'locale-test',
  locales: {
    'zh-CN': {
      greet: '你好 {name}',
      onlyZh: '只有中文',
    },
    en: {
      greet: 'Hello {name}',
    },
  },
}

afterEach(() => {
  window.localStorage.clear()
  document.documentElement.lang = ''
})

describe('WebI18nProvider', () => {
  it('t 查找当前语言并替换 {name}', () => {
    const { result } = renderHook(() => useI18n(), { wrapper: wrapperOf(config) })

    expect(result.current.locale).toBe('zh-CN')
    expect(result.current.t('greet', { name: '内核' })).toBe('你好 内核')
    expect(result.current.locales).toEqual(['zh-CN', 'en'])
  })

  it('缺 key 时回退到 fallbackLocale，再缺就返回 key', () => {
    window.localStorage.setItem('locale-test', 'en')
    const { result } = renderHook(() => useI18n(), { wrapper: wrapperOf(config) })

    expect(result.current.locale).toBe('en')
    expect(result.current.t('onlyZh')).toBe('只有中文')
    expect(result.current.t('missing.key')).toBe('missing.key')
  })

  it('setLocale 切换语言、同步 <html lang> 并持久化', () => {
    const { result } = renderHook(() => useI18n(), { wrapper: wrapperOf(config) })

    act(() => { result.current.setLocale('en') })

    expect(result.current.locale).toBe('en')
    expect(result.current.t('greet', { name: 'web' })).toBe('Hello web')
    expect(document.documentElement.lang).toBe('en')
    expect(window.localStorage.getItem('locale-test')).toBe('en')
  })

  it('没有配置时保持可用来宾模式：t 原样返回 key', () => {
    const { result } = renderHook(() => useI18n(), { wrapper: wrapperOf() })

    expect(result.current.locale).toBe('zh-CN')
    expect(result.current.t('anything')).toBe('anything')
  })

  it('已保存的语言不在配置里时回到默认语言', () => {
    window.localStorage.setItem('locale-test', 'fr')
    const { result } = renderHook(() => useI18n(), { wrapper: wrapperOf(config) })

    expect(result.current.locale).toBe('zh-CN')
  })

  it('providers 之外调用 useI18n 会报错', () => {
    expect(() => renderHook(() => useI18n())).toThrow('[web] useI18n')
  })
})