import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import {
  DEFAULT_COLOR_THEME,
  COLOR_THEME_ATTRIBUTE,
  ColorThemeProvider,
  useColorTheme,
} from './color-theme.js'

import type { ColorThemeConfig } from './color-theme.js'
import type { ReactNode } from 'react'

interface WrapperProps {
  readonly children: ReactNode
}

function wrapperOf(config?: ColorThemeConfig) {
  return function Wrapper(props: WrapperProps): ReactNode {
    const { children } = props
    return <ColorThemeProvider config={config}>{children}</ColorThemeProvider>
  }
}

afterEach(() => {
  document.documentElement.removeAttribute(COLOR_THEME_ATTRIBUTE)
  window.localStorage.clear()
})

describe('ColorThemeProvider', () => {
  it('applies the default palette and syncs the root attribute', () => {
    const { result } = renderHook(() => useColorTheme(), {
      wrapper: wrapperOf({ storageKey: 'color-theme-test-default' }),
    })

    expect(result.current.colorTheme).toBe(DEFAULT_COLOR_THEME)
    expect(document.documentElement.getAttribute(COLOR_THEME_ATTRIBUTE)).toBe(DEFAULT_COLOR_THEME)
  })

  it('persists the selected palette', () => {
    const { result } = renderHook(() => useColorTheme(), {
      wrapper: wrapperOf({ storageKey: 'color-theme-test-persist' }),
    })

    act(() => { result.current.setColorTheme('cloudflare') })
    expect(result.current.colorTheme).toBe('cloudflare')
    expect(document.documentElement.getAttribute(COLOR_THEME_ATTRIBUTE)).toBe('cloudflare')
    expect(window.localStorage.getItem('color-theme-test-persist')).toBe('cloudflare')
  })

  it('restores a stored palette and ignores invalid values', () => {
    window.localStorage.setItem('color-theme-test-stored', 'cloudflare')
    const stored = renderHook(() => useColorTheme(), {
      wrapper: wrapperOf({ storageKey: 'color-theme-test-stored' }),
    })
    expect(stored.result.current.colorTheme).toBe('cloudflare')

    window.localStorage.setItem('color-theme-test-invalid', 'not-a-palette')
    const invalid = renderHook(() => useColorTheme(), {
      wrapper: wrapperOf({ storageKey: 'color-theme-test-invalid' }),
    })
    expect(invalid.result.current.colorTheme).toBe(DEFAULT_COLOR_THEME)
  })

  it('resets to the configured default and removes the stored value', () => {
    window.localStorage.setItem('color-theme-test-reset', 'cloudflare')
    const { result } = renderHook(() => useColorTheme(), {
      wrapper: wrapperOf({ storageKey: 'color-theme-test-reset', defaultColorTheme: 'neutral' }),
    })

    act(() => { result.current.resetColorTheme() })
    expect(result.current.colorTheme).toBe('neutral')
    expect(document.documentElement.getAttribute(COLOR_THEME_ATTRIBUTE)).toBe('neutral')
    expect(window.localStorage.getItem('color-theme-test-reset')).toBeNull()
  })

  it('storageKey: false keeps palette changes in memory', () => {
    const { result } = renderHook(() => useColorTheme(), {
      wrapper: wrapperOf({ storageKey: false }),
    })

    act(() => { result.current.setColorTheme('cloudflare') })
    expect(result.current.colorTheme).toBe('cloudflare')
    expect(window.localStorage.length).toBe(0)
  })

  it('throws outside the provider', () => {
    expect(() => renderHook(() => useColorTheme())).toThrow('[web] useColorTheme')
  })
})
