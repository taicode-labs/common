import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

import type { ReactElement, ReactNode } from 'react'

/** 一个语言包：扁平 key → 文案；`{name}` 由 `t(key, params)` 替换 */
export type WebLocaleMessages = Readonly<Record<string, string>>

/**
 * i18n 配置：由 `defineWeb({ ui: { i18n } })` 传入。
 *
 * 内核负责当前语言的状态、持久化、`<html lang>` 同步与文案查找；应用只提供语言包，
 * 并可以通过 `useI18n().setLocale()` 切换。没有配置时 `t(key)` 原样返回 key。
 */
export interface WebI18nConfig {
  readonly defaultLocale: string
  readonly locales: Readonly<Record<string, WebLocaleMessages>>
  /** 当前语言缺 key 时的回退语言 */
  readonly fallbackLocale?: string
  /** localStorage 键；传 false 不持久化 */
  readonly storageKey?: string | false
}

export interface WebI18nState {
  readonly locale: string
  /** 配置里声明的语言列表，供语言切换器使用 */
  readonly locales: readonly string[]
  setLocale(locale: string): void
  /** 查文案并替换 `{name}` 占位；找不到时回退语言 → key 本身 */
  t(key: string, params?: Readonly<Record<string, string | number>>): string
}

const DEFAULT_STORAGE_KEY = 'web-locale'
const I18nContext = createContext<WebI18nState | null>(null)

function formatMessage(template: string, params?: Readonly<Record<string, string | number>>): string {
  if (params === undefined) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name]
    return value === undefined ? match : String(value)
  })
}

function readStored(storageKey: string | false): string | undefined {
  if (storageKey === false || typeof window === 'undefined') return undefined
  try {
    return window.localStorage.getItem(storageKey) ?? undefined
  } catch {
    return undefined
  }
}

/** 内核自动挂载的 i18n Provider；应用不需要自己包 */
export function WebI18nProvider(props: { readonly config?: WebI18nConfig; readonly children: ReactNode }): ReactElement {
  const { config, children } = props
  const storageKey = config?.storageKey ?? DEFAULT_STORAGE_KEY
  const defaultLocale = config?.defaultLocale ?? 'zh-CN'
  const languages = useMemo(() => Object.keys(config?.locales ?? {}), [config])
  const [locale, setLocaleState] = useState<string>(() => {
    const stored = readStored(storageKey)
    if (stored === undefined) return defaultLocale
    return languages.length === 0 || languages.includes(stored) ? stored : defaultLocale
  })

  useEffect(() => {
    if (typeof document !== 'undefined') document.documentElement.lang = locale
  }, [locale])

  const setLocale = useCallback((next: string): void => {
    setLocaleState(next)
    if (storageKey === false || typeof window === 'undefined') return
    try {
      window.localStorage.setItem(storageKey, next)
    } catch {
      // 隐私模式等场景写不进去；内存里的选择仍然生效
    }
  }, [storageKey])

  const t = useCallback((key: string, params?: Readonly<Record<string, string | number>>): string => {
    const current = config?.locales[locale]
    const fallback = config?.fallbackLocale === undefined ? undefined : config.locales[config.fallbackLocale]
    return formatMessage(current?.[key] ?? fallback?.[key] ?? key, params)
  }, [config, locale])

  const value = useMemo<WebI18nState>(
    () => ({ locale, locales: languages, setLocale, t }),
    [languages, locale, setLocale, t],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

/** 读取当前语言与 `t`；Provider 由内核自动挂载 */
export function useI18n(): WebI18nState {
  const state = useContext(I18nContext)
  if (state === null) {
    throw new Error('[web] useI18n 只能在 web 应用内使用')
  }
  return state
}