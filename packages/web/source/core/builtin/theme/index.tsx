import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

import { applyDocumentTheme, prefersDark, subscribePrefersDark } from '../platform/host.js'
import { browserPlatform } from '../platform/index.js'

import type { ReactElement, ReactNode } from 'react'
import type { Platform } from '../platform/index.js'

export type Theme = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

/**
 * 内核负责把解析后的主题写到宿主根节点（浏览器里是 `<html>` 的 `class="dark"` 与
 * `color-scheme`）、跟随系统偏好并持久化；应用只通过 `useTheme()` 读写。
 */
export interface ThemeConfig {
  readonly defaultTheme?: Theme
  /** 存储键（`platform.storage.local`）；传 false 不持久化 */
  readonly storageKey?: string | false
  /** 暗色时给 `<html>` 加的 class，默认 `'dark'` */
  readonly darkClassName?: string
}

export interface ThemeState {
  /** 用户选择的主题（可能是 system） */
  readonly theme: Theme
  /** 实际生效的主题：system 会解析成 light / dark */
  readonly resolvedTheme: ResolvedTheme
  setTheme(theme: Theme): void
  /** 在 light / dark 之间切换；之后不再跟随系统，直到再次 setTheme('system') */
  toggle(): void
}

const DEFAULT_STORAGE_KEY = 'web-theme'
const ThemeContext = createContext<ThemeState | null>(null)

function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark' || value === 'system'
}

function readStored(platform: Platform, storageKey: string | false): Theme | undefined {
  if (storageKey === false) return undefined
  const value = platform.storage.local.get(storageKey)
  return isTheme(value) ? value : undefined
}

/** 内核自动挂载的主题 Provider；应用不需要自己包 */
export function ThemeProvider(
  props: { readonly config?: ThemeConfig; readonly platform?: Platform; readonly children: ReactNode },
): ReactElement {
  const { config, children } = props
  const platform = props.platform ?? browserPlatform
  const storageKey = config?.storageKey ?? DEFAULT_STORAGE_KEY
  const darkClassName = config?.darkClassName ?? 'dark'
  const [theme, setThemeState] = useState<Theme>(
    () => readStored(platform, storageKey) ?? config?.defaultTheme ?? 'system',
  )
  const [system, setSystem] = useState<ResolvedTheme>(() => (prefersDark() ? 'dark' : 'light'))

  useEffect(() => subscribePrefersDark((dark) => {
    setSystem(dark ? 'dark' : 'light')
  }), [])

  const resolvedTheme: ResolvedTheme = theme === 'system' ? system : theme

  useEffect(() => {
    applyDocumentTheme(resolvedTheme, darkClassName)
  }, [darkClassName, resolvedTheme])

  const setTheme = useCallback((next: Theme): void => {
    setThemeState(next)
    if (storageKey === false) return
    platform.storage.local.set(storageKey, next)
  }, [platform, storageKey])

  const toggle = useCallback((): void => {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
  }, [resolvedTheme, setTheme])

  const value = useMemo<ThemeState>(
    () => ({ theme, resolvedTheme, setTheme, toggle }),
    [resolvedTheme, setTheme, theme, toggle],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

/** 读取 / 切换主题；主题 Provider 由内核自动挂载 */
export function useTheme(): ThemeState {
  const state = useContext(ThemeContext)
  if (state === null) {
    throw new Error('[web] useTheme 只能在 web 应用内使用')
  }
  return state
}
