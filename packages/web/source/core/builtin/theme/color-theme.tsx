import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

import { browserPlatform } from '../platform/index.js'

import type { ReactElement, ReactNode } from 'react'
import type { Platform } from '../platform/index.js'

export type ColorTheme = 'cloudflare' | 'neutral'

export interface ColorThemeOption {
  readonly id: ColorTheme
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
export const COLOR_THEMES: readonly ColorThemeOption[] = Object.freeze([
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

export const DEFAULT_COLOR_THEME: ColorTheme = 'neutral'

export interface ColorThemeConfig {
  readonly defaultColorTheme?: ColorTheme
  /** Storage key (`platform.storage.local`); pass false to disable persistence. */
  readonly storageKey?: string | false
}

export interface ColorThemeState {
  readonly colorTheme: ColorTheme
  setColorTheme(colorTheme: ColorTheme): void
  resetColorTheme(): void
}

interface ColorThemeProviderProps {
  readonly config?: ColorThemeConfig
  readonly platform?: Platform
  readonly children: ReactNode
}

const DEFAULT_STORAGE_KEY = 'web-color-theme'
const ROOT_ATTRIBUTE = 'data-palette'
const ColorThemeContext = createContext<ColorThemeState | null>(null)

function isColorTheme(value: unknown): value is ColorTheme {
  return COLOR_THEMES.some(option => option.id === value)
}

function readStored(platform: Platform, storageKey: string | false): ColorTheme | undefined {
  if (storageKey === false) return undefined
  const value = platform.storage.local.get(storageKey)
  return isColorTheme(value) ? value : undefined
}

function applyDocumentColorTheme(colorTheme: ColorTheme): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.palette = colorTheme
  }
}

/**
 * Installs the color-palette context and keeps `<html data-palette="...">` in sync.
 * The kernel mounts this automatically; applications only consume `useColorTheme()`.
 */
export function ColorThemeProvider(
  props: ColorThemeProviderProps,
): ReactElement {
  const platform = props.platform ?? browserPlatform
  const defaultColorTheme = props.config?.defaultColorTheme ?? DEFAULT_COLOR_THEME
  const storageKey = props.config?.storageKey ?? DEFAULT_STORAGE_KEY
  const [colorTheme, setColorThemeState] = useState<ColorTheme>(
    () => readStored(platform, storageKey) ?? defaultColorTheme,
  )

  useEffect(() => {
    applyDocumentColorTheme(colorTheme)
  }, [colorTheme])

  const setColorTheme = useCallback((next: ColorTheme): void => {
    setColorThemeState(next)
    if (storageKey !== false) platform.storage.local.set(storageKey, next)
  }, [platform, storageKey])

  const resetColorTheme = useCallback((): void => {
    setColorThemeState(defaultColorTheme)
    if (storageKey !== false) platform.storage.local.remove(storageKey)
  }, [defaultColorTheme, platform, storageKey])

  const value = useMemo<ColorThemeState>(
    () => ({ colorTheme, resetColorTheme, setColorTheme }),
    [colorTheme, resetColorTheme, setColorTheme],
  )

  return <ColorThemeContext.Provider value={value}>{props.children}</ColorThemeContext.Provider>
}

/** Read or switch the product palette; the kernel mounts its provider automatically. */
export function useColorTheme(): ColorThemeState {
  const state = useContext(ColorThemeContext)
  if (state === null) {
    throw new Error('[web] useColorTheme 只能在 web 应用内使用')
  }
  return state
}

/** Exposed for tests and non-React integrations that need the same root attribute. */
export const COLOR_THEME_ATTRIBUTE = ROOT_ATTRIBUTE
