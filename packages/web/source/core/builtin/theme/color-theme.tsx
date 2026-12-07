import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

import { browserPlatform } from '../platform/index.js'

import type { ReactElement, ReactNode } from 'react'
import type { Platform } from '../platform/index.js'

export type WebColorTheme = 'cloudflare' | 'neutral'

export interface WebColorThemeOption {
  readonly id: WebColorTheme
  readonly name: string
  readonly description: string
  /** The representative light-mode action color shown in palette pickers. */
  readonly primary: string
  /** The brand accent paired with `primary`. */
  readonly brand: string
}

/**
 * Built-in product palettes. The values are presentation metadata only; runtime
 * colors remain CSS tokens in `styles.css` under `html[data-palette="..."]`.
 */
export const WEB_COLOR_THEMES: readonly WebColorThemeOption[] = Object.freeze([
  {
    id: 'neutral',
    name: 'Neutral Graphite',
    description: 'Near-black actions and graphite accents keep operational data quiet and neutral.',
    primary: '#1f1f1f',
    brand: '#525252',
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare Blue',
    description: 'Cloudflare blue for actions, with orange reserved for brand emphasis.',
    primary: '#619eff',
    brand: '#f6821f',
  },
])

export const DEFAULT_WEB_COLOR_THEME: WebColorTheme = 'neutral'

export interface WebColorThemeConfig {
  readonly defaultColorTheme?: WebColorTheme
  /** Storage key (`platform.storage.local`); pass false to disable persistence. */
  readonly storageKey?: string | false
}

export interface WebColorThemeState {
  readonly colorTheme: WebColorTheme
  setColorTheme(colorTheme: WebColorTheme): void
  resetColorTheme(): void
}

interface WebColorThemeProviderProps {
  readonly config?: WebColorThemeConfig
  readonly platform?: Platform
  readonly children: ReactNode
}

const DEFAULT_STORAGE_KEY = 'web-color-theme'
const ROOT_ATTRIBUTE = 'data-palette'
const ColorThemeContext = createContext<WebColorThemeState | null>(null)

function isColorTheme(value: unknown): value is WebColorTheme {
  return WEB_COLOR_THEMES.some(option => option.id === value)
}

function readStored(platform: Platform, storageKey: string | false): WebColorTheme | undefined {
  if (storageKey === false) return undefined
  const value = platform.storage.local.get(storageKey)
  return isColorTheme(value) ? value : undefined
}

function applyDocumentColorTheme(colorTheme: WebColorTheme): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.palette = colorTheme
  }
}

/**
 * Installs the color-palette context and keeps `<html data-palette="...">` in sync.
 * The kernel mounts this automatically; applications only consume `useColorTheme()`.
 */
export function WebColorThemeProvider(
  props: WebColorThemeProviderProps,
): ReactElement {
  const platform = props.platform ?? browserPlatform
  const defaultColorTheme = props.config?.defaultColorTheme ?? DEFAULT_WEB_COLOR_THEME
  const storageKey = props.config?.storageKey ?? DEFAULT_STORAGE_KEY
  const [colorTheme, setColorThemeState] = useState<WebColorTheme>(
    () => readStored(platform, storageKey) ?? defaultColorTheme,
  )

  useEffect(() => {
    applyDocumentColorTheme(colorTheme)
  }, [colorTheme])

  const setColorTheme = useCallback((next: WebColorTheme): void => {
    setColorThemeState(next)
    if (storageKey !== false) platform.storage.local.set(storageKey, next)
  }, [platform, storageKey])

  const resetColorTheme = useCallback((): void => {
    setColorThemeState(defaultColorTheme)
    if (storageKey !== false) platform.storage.local.remove(storageKey)
  }, [defaultColorTheme, platform, storageKey])

  const value = useMemo<WebColorThemeState>(
    () => ({ colorTheme, resetColorTheme, setColorTheme }),
    [colorTheme, resetColorTheme, setColorTheme],
  )

  return <ColorThemeContext.Provider value={value}>{props.children}</ColorThemeContext.Provider>
}

/** Read or switch the product palette; the kernel mounts its provider automatically. */
export function useColorTheme(): WebColorThemeState {
  const state = useContext(ColorThemeContext)
  if (state === null) {
    throw new Error('[web] useColorTheme 只能在 web 应用内使用')
  }
  return state
}

/** Exposed for tests and non-React integrations that need the same root attribute. */
export const WEB_COLOR_THEME_ATTRIBUTE = ROOT_ATTRIBUTE
