import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

import type { ReactElement, ReactNode } from 'react'

export type WebTheme = 'light' | 'dark' | 'system'
export type WebResolvedTheme = 'light' | 'dark'

/**
 * 主题配置：由 `defineWeb({ ui: { theme } })` 传入。
 *
 * 内核负责把解析后的主题写到 `<html>`（`class="dark"` 与 `color-scheme`）、跟随系统
 * 偏好并持久化；应用只通过 `useTheme()` 读写。
 */
export interface WebThemeConfig {
  readonly defaultTheme?: WebTheme
  /** localStorage 键；传 false 不持久化 */
  readonly storageKey?: string | false
  /** 暗色时给 `<html>` 加的 class，默认 `'dark'` */
  readonly darkClassName?: string
}

export interface WebThemeState {
  /** 用户选择的主题（可能是 system） */
  readonly theme: WebTheme
  /** 实际生效的主题：system 会解析成 light / dark */
  readonly resolvedTheme: WebResolvedTheme
  setTheme(theme: WebTheme): void
  /** 在 light / dark 之间切换；之后不再跟随系统，直到再次 setTheme('system') */
  toggle(): void
}

const DEFAULT_STORAGE_KEY = 'web-theme'
const ThemeContext = createContext<WebThemeState | null>(null)

function isTheme(value: unknown): value is WebTheme {
  return value === 'light' || value === 'dark' || value === 'system'
}

function readStored(storageKey: string | false): WebTheme | undefined {
  if (storageKey === false || typeof window === 'undefined') return undefined
  try {
    const value = window.localStorage.getItem(storageKey)
    return isTheme(value) ? value : undefined
  } catch {
    return undefined
  }
}

function systemTheme(): WebResolvedTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/** 内核自动挂载的主题 Provider；应用不需要自己包 */
export function WebThemeProvider(props: { readonly config?: WebThemeConfig; readonly children: ReactNode }): ReactElement {
  const { config, children } = props
  const storageKey = config?.storageKey ?? DEFAULT_STORAGE_KEY
  const darkClassName = config?.darkClassName ?? 'dark'
  const [theme, setThemeState] = useState<WebTheme>(
    () => readStored(storageKey) ?? config?.defaultTheme ?? 'system',
  )
  const [system, setSystem] = useState<WebResolvedTheme>(systemTheme)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (): void => { setSystem(media.matches ? 'dark' : 'light') }
    onChange()
    media.addEventListener('change', onChange)
    return () => { media.removeEventListener('change', onChange) }
  }, [])

  const resolvedTheme: WebResolvedTheme = theme === 'system' ? system : theme

  useEffect(() => {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    root.classList.toggle(darkClassName, resolvedTheme === 'dark')
    root.style.colorScheme = resolvedTheme
  }, [darkClassName, resolvedTheme])

  const setTheme = useCallback((next: WebTheme): void => {
    setThemeState(next)
    if (storageKey === false || typeof window === 'undefined') return
    try {
      window.localStorage.setItem(storageKey, next)
    } catch {
      // 隐私模式等场景写不进去；内存里的选择仍然生效
    }
  }, [storageKey])

  const toggle = useCallback((): void => {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
  }, [resolvedTheme, setTheme])

  const value = useMemo<WebThemeState>(
    () => ({ theme, resolvedTheme, setTheme, toggle }),
    [resolvedTheme, setTheme, theme, toggle],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

/** 读取 / 切换主题；主题 Provider 由内核自动挂载 */
export function useTheme(): WebThemeState {
  const state = useContext(ThemeContext)
  if (state === null) {
    throw new Error('[web] useTheme 只能在 web 应用内使用')
  }
  return state
}