import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { WebI18nProvider, defineI18n, useI18n } from './index.js'

import type { WebI18nConfig, WebI18nKeys } from './index.js'
import type { ReactNode } from 'react'

const english = {
  greet: 'Hello {name}',
  onlyEnglish: 'English only',
} as const

function wrapperOf(config?: WebI18nConfig) {
  return function Wrapper({ children }: { readonly children: ReactNode }): ReactNode {
    return <WebI18nProvider config={config}>{children}</WebI18nProvider>
  }
}

const config: WebI18nConfig = {
  defaultLocale: 'zh-CN',
  storageKey: 'locale-test',
  locales: {
    en: async () => english,
  },
}

afterEach(() => {
  window.localStorage.clear()
  document.documentElement.lang = ''
})

describe('WebI18nProvider', () => {
  it('默认语言直接用 t 的兜底文案，并替换 {name}', () => {
    const { result } = renderHook(() => useI18n(), { wrapper: wrapperOf(config) })

    expect(result.current.locale).toBe('zh-CN')
    expect(result.current.t('greet', '你好 {name}', { name: '内核' })).toBe('你好 内核')
    expect(result.current.locales).toEqual(['zh-CN', 'en'])
  })

  it('切到 en 后按需加载语言包', async () => {
    const load = vi.fn(async () => english)
    const { result } = renderHook(() => useI18n(), {
      wrapper: wrapperOf({ ...config, locales: { en: load } }),
    })

    await act(async () => { result.current.setLocale('en') })

    expect(result.current.locale).toBe('en')
    expect(result.current.t('greet', '你好 {name}', { name: 'web' })).toBe('Hello web')
    expect(load).toHaveBeenCalledTimes(1)

    await act(async () => { result.current.setLocale('en') })
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('语言包缺词条时回退兜底文案', async () => {
    const { result } = renderHook(() => useI18n(), { wrapper: wrapperOf(config) })

    await act(async () => { result.current.setLocale('en') })

    expect(result.current.t('onlyZh', '只有中文')).toBe('只有中文')
  })

  it('fallbackLocale 在兜底文案之前生效', async () => {
    const { result } = renderHook(() => useI18n(), {
      wrapper: wrapperOf({
        defaultLocale: 'ja',
        fallbackLocale: 'en',
        locales: { en: async () => english },
      }),
    })

    await act(async () => {})

    expect(result.current.locale).toBe('ja')
    expect(result.current.t('onlyEnglish', '只有中文')).toBe('English only')
    expect(result.current.t('missing', '缺失兜底')).toBe('缺失兜底')
  })

  it('语言包加载失败时保持兜底文案，不影响应用', async () => {
    const { result } = renderHook(() => useI18n(), {
      wrapper: wrapperOf({
        ...config,
        locales: { en: async () => { throw new Error('chunk failed') } },
      }),
    })

    await act(async () => { result.current.setLocale('en') })

    expect(result.current.locale).toBe('en')
    expect(result.current.t('greet', '你好 {name}', { name: 'web' })).toBe('你好 web')
  })

  it('setLocale 切换语言、同步 <html lang> 并持久化', async () => {
    const { result } = renderHook(() => useI18n(), { wrapper: wrapperOf(config) })

    await act(async () => { result.current.setLocale('en') })

    expect(result.current.locale).toBe('en')
    expect(result.current.t('greet', '你好 {name}', { name: 'web' })).toBe('Hello web')
    expect(document.documentElement.lang).toBe('en')
    expect(window.localStorage.getItem('locale-test')).toBe('en')
  })

  it('setLocale 拒绝配置里没有的语言', () => {
    const { result } = renderHook(() => useI18n(), { wrapper: wrapperOf(config) })

    act(() => { result.current.setLocale('fr') })

    expect(result.current.locale).toBe('zh-CN')
  })

  it('没有配置时保持可用来宾模式：t 返回兜底文案', () => {
    const { result } = renderHook(() => useI18n(), { wrapper: wrapperOf() })

    expect(result.current.locale).toBe('zh-CN')
    expect(result.current.locales).toEqual(['zh-CN'])
    expect(result.current.t('anything', '兜底')).toBe('兜底')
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

describe('defineI18n 类型推断', () => {
  it('t 的 key 来自英文语言包', () => {
    const i18n = defineI18n<typeof english>({
      defaultLocale: 'zh-CN',
      locales: { en: async () => english },
    })
    expect(i18n).toBeDefined()
    type Keys = WebI18nKeys<typeof i18n>

    const valid: Keys = 'greet'
    // @ts-expect-error 不在英文语言包里的 key
    const invalid: Keys = 'missing'

    expect(valid).toBe('greet')
    expect(invalid).toBe('missing')
  })
})
