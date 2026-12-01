import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import {
  DEFAULT_WEB_COLOR_THEME,
  WEB_COLOR_THEME_ATTRIBUTE,
  WebColorThemeProvider,
  useColorTheme,
} from './color-theme.js'

import type { WebColorThemeConfig } from './color-theme.js'
import type { ReactNode } from 'react'

interface WrapperProps {
  readonly children: ReactNode
}

function wrapperOf(config?: WebColorThemeConfig) {
  return function Wrapper(props: WrapperProps): ReactNode {
    const { children } = props
    return <WebColorThemeProvider config={config}>{children}</WebColorThemeProvider>
  }
}

afterEach(() => {
  document.documentElement.removeAttribute(WEB_COLOR_THEME_ATTRIBUTE)
  window.localStorage.clear()
})

describe('WebColorThemeProvider', () => {
  it('applies the default palette and syncs the root attribute', () => {
    const { result } = renderHook(() => useColorTheme(), {
      wrapper: wrapperOf({ storageKey: 'color-theme-test-default' }),
    })

    expect(result.current.colorTheme).toBe(DEFAULT_WEB_COLOR_THEME)
    expect(document.documentElement.getAttribute(WEB_COLOR_THEME_ATTRIBUTE)).toBe(DEFAULT_WEB_COLOR_THEME)
  })

  it('persists the selected palette', () => {
    const { result } = renderHook(() => useColorTheme(), {
      wrapper: wrapperOf({ storageKey: 'color-theme-test-persist' }),
    })

    act(() => { result.current.setColorTheme('teal') })
    expect(result.current.colorTheme).toBe('teal')
    expect(document.documentElement.getAttribute(WEB_COLOR_THEME_ATTRIBUTE)).toBe('teal')
    expect(window.localStorage.getItem('color-theme-test-persist')).toBe('teal')
  })

  it('restores a stored palette and ignores invalid values', () => {
    window.localStorage.setItem('color-theme-test-stored', 'violet')
    const stored = renderHook(() => useColorTheme(), {
      wrapper: wrapperOf({ storageKey: 'color-theme-test-stored' }),
    })
    expect(stored.result.current.colorTheme).toBe('violet')

    window.localStorage.setItem('color-theme-test-invalid', 'not-a-palette')
    const invalid = renderHook(() => useColorTheme(), {
      wrapper: wrapperOf({ storageKey: 'color-theme-test-invalid' }),
    })
    expect(invalid.result.current.colorTheme).toBe(DEFAULT_WEB_COLOR_THEME)
  })

  it('resets to the configured default and removes the stored value', () => {
    window.localStorage.setItem('color-theme-test-reset', 'emerald')
    const { result } = renderHook(() => useColorTheme(), {
      wrapper: wrapperOf({ storageKey: 'color-theme-test-reset', defaultColorTheme: 'indigo' }),
    })

    act(() => { result.current.resetColorTheme() })
    expect(result.current.colorTheme).toBe('indigo')
    expect(document.documentElement.getAttribute(WEB_COLOR_THEME_ATTRIBUTE)).toBe('indigo')
    expect(window.localStorage.getItem('color-theme-test-reset')).toBeNull()
  })

  it('storageKey: false keeps palette changes in memory', () => {
    const { result } = renderHook(() => useColorTheme(), {
      wrapper: wrapperOf({ storageKey: false }),
    })

    act(() => { result.current.setColorTheme('graphite') })
    expect(result.current.colorTheme).toBe('graphite')
    expect(window.localStorage.length).toBe(0)
  })

  it('throws outside the provider', () => {
    expect(() => renderHook(() => useColorTheme())).toThrow('[web] useColorTheme')
  })
})
