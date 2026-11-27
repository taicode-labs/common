import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { WebThemeProvider, useTheme } from './theme.js'

import type { WebThemeConfig } from './theme.js'
import type { ReactNode } from 'react'

function wrapperOf(config?: WebThemeConfig) {
  return function Wrapper({ children }: { readonly children: ReactNode }): ReactNode {
    return <WebThemeProvider config={config}>{children}</WebThemeProvider>
  }
}

function darkClass(): boolean {
  return document.documentElement.classList.contains('dark')
}

afterEach(() => {
  document.documentElement.classList.remove('dark')
  document.documentElement.style.colorScheme = ''
  window.localStorage.clear()
})

describe('WebThemeProvider', () => {
  it('system 主题解析成实际主题并写到 <html>', () => {
    const { result } = renderHook(() => useTheme(), { wrapper: wrapperOf({ storageKey: 'theme-test-system' }) })

    expect(result.current.theme).toBe('system')
    expect(result.current.resolvedTheme).toBe('light')
    expect(darkClass()).toBe(false)
    expect(document.documentElement.style.colorScheme).toBe('light')
  })

  it('toggle 在 light / dark 之间切换并持久化', () => {
    const { result } = renderHook(() => useTheme(), { wrapper: wrapperOf({ storageKey: 'theme-test-toggle' }) })

    act(() => { result.current.toggle() })
    expect(result.current.theme).toBe('dark')
    expect(result.current.resolvedTheme).toBe('dark')
    expect(darkClass()).toBe(true)
    expect(window.localStorage.getItem('theme-test-toggle')).toBe('dark')

    act(() => { result.current.setTheme('light') })
    expect(result.current.theme).toBe('light')
    expect(darkClass()).toBe(false)
    expect(window.localStorage.getItem('theme-test-toggle')).toBe('light')
  })

  it('启动时读取已保存的主题', () => {
    window.localStorage.setItem('theme-test-stored', 'dark')
    const { result } = renderHook(() => useTheme(), { wrapper: wrapperOf({ storageKey: 'theme-test-stored' }) })

    expect(result.current.theme).toBe('dark')
    expect(darkClass()).toBe(true)
  })

  it('storageKey: false 不写 localStorage，darkClassName 可替换', () => {
    const { result } = renderHook(() => useTheme(), {
      wrapper: wrapperOf({ storageKey: false, defaultTheme: 'dark', darkClassName: 'night' }),
    })

    expect(document.documentElement.classList.contains('night')).toBe(true)
    act(() => { result.current.setTheme('light') })
    expect(document.documentElement.classList.contains('night')).toBe(false)
    expect(window.localStorage.length).toBe(0)
  })

  it('providers 之外调用 useTheme 会报错', () => {
    expect(() => renderHook(() => useTheme())).toThrow('[web] useTheme')
  })
})