import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import {
  WEB_COLOR_THEME_ATTRIBUTE,
  WebColorThemeProvider,
} from '../core/builtin/theme/color-theme.js'
import { ColorThemeSwitcher } from './color-theme-switcher.js'

afterEach(() => {
  document.documentElement.removeAttribute(WEB_COLOR_THEME_ATTRIBUTE)
  window.localStorage.clear()
})

describe('ColorThemeSwitcher', () => {
  it('uses concise palette names and keeps reset at the bottom', () => {
    render(
      <WebColorThemeProvider config={{ storageKey: false }}>
        <ColorThemeSwitcher />
      </WebColorThemeProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: '切换主题色' }))

    const neutral = screen.getByRole('radio', { name: 'Neutral' })
    const blue = screen.getByRole('radio', { name: 'Blue' })
    expect(neutral).toHaveAttribute('aria-checked', 'true')
    expect(screen.queryByRole('button', { name: '恢复默认' })).not.toBeInTheDocument()

    fireEvent.click(blue)
    expect(blue).toHaveAttribute('aria-checked', 'true')

    const reset = screen.getByRole('button', { name: '恢复默认' })
    expect(reset.closest('.border-t')).not.toBeNull()
    fireEvent.click(reset)
    expect(neutral).toHaveAttribute('aria-checked', 'true')
  })
})
