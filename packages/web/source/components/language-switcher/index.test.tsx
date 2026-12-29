import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'

import { LanguageSwitcher } from './index.js'
import type { LanguageSwitcherOption } from './index.js'

const locales: readonly LanguageSwitcherOption[] = [
  { code: 'zh-CN', label: '简体中文', shortLabel: '中文', mark: '中' },
  { code: 'en-US', label: 'English', shortLabel: 'EN', mark: 'EN' },
]

beforeAll(() => {
  // Radix 的菜单在 jsdom 下需要这几个 Pointer Events API，jsdom 没有实现
  for (const [name, value] of [
    ['hasPointerCapture', () => false],
    ['setPointerCapture', () => {}],
    ['releasePointerCapture', () => {}],
    ['scrollIntoView', () => {}],
  ] as const) {
    if (!(name in Element.prototype)) {
      Object.defineProperty(Element.prototype, name, { configurable: true, writable: true, value })
    }
  }
})

/** 打开下拉：Radix 的触发器在 Enter 键按下时展开菜单并把焦点移到第一项 */
function openMenu(trigger: HTMLElement) {
  fireEvent.keyDown(trigger, { key: 'Enter' })
}

describe('LanguageSwitcher', () => {
  it('默认触发器显示当前语言的标记位', () => {
    render(<LanguageSwitcher locales={locales} value="en-US" onChange={() => {}} />)

    const trigger = screen.getByRole('button', { name: '切换语言' })
    // 可见内容只是标记位，当前语言的短名进读屏
    expect(trigger.querySelector('[aria-hidden="true"]')).toHaveTextContent('EN')
    expect(trigger.querySelector('.sr-only')).toHaveTextContent('EN')
  })

  it('点击某项触发 onChange(code)', () => {
    const onChange = vi.fn()
    render(<LanguageSwitcher locales={locales} value="zh-CN" onChange={onChange} />)

    openMenu(screen.getByRole('button', { name: '切换语言' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /English/ }))

    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith('en-US')
  })

  it('renderTrigger 生效并拿到当前项', () => {
    const renderTrigger = vi.fn((current: LanguageSwitcherOption | undefined): ReactNode => (
      <button type="button" data-testid="custom-trigger">{current?.shortLabel ?? '未匹配'}</button>
    ))

    render(
      <LanguageSwitcher
        locales={locales}
        value="en-US"
        onChange={() => {}}
        renderTrigger={renderTrigger}
      />,
    )

    expect(renderTrigger).toHaveBeenCalled()
    expect(renderTrigger.mock.calls.at(-1)?.[0]).toBe(locales[1])
    expect(screen.getByTestId('custom-trigger').textContent).toBe('EN')
  })

  it('value 不在 locales 里时不崩，触发器退回图标形态', () => {
    const renderTrigger = vi.fn((current: LanguageSwitcherOption | undefined): ReactNode => (
      <button type="button" data-testid="custom-trigger">{current?.shortLabel ?? '未匹配'}</button>
    ))

    const { rerender } = render(
      <LanguageSwitcher locales={locales} value="fr-FR" onChange={() => {}} ariaLabel="Switch" />,
    )

    expect(screen.getByRole('button', { name: 'Switch' })).toBeInTheDocument()

    rerender(
      <LanguageSwitcher
        locales={locales}
        value="fr-FR"
        onChange={() => {}}
        renderTrigger={renderTrigger}
      />,
    )

    expect(renderTrigger.mock.calls.at(-1)?.[0]).toBeUndefined()
    expect(screen.getByTestId('custom-trigger').textContent).toBe('未匹配')
  })
})
