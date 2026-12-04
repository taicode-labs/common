import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { PlusIcon } from 'lucide-react'
import { describe, expect, it, vi } from 'vitest'

import { ResponsiveActionButton } from './index.js'

describe('ResponsiveActionButton', () => {
  it('在桌面展示文案，窄屏收起为等宽图标按钮', () => {
    const onClick = vi.fn()
    render(
      <ResponsiveActionButton
        icon={<PlusIcon />}
        label="新建用户"
        onClick={onClick}
      />
    )

    const button = screen.getByRole('button', { name: '新建用户' })
    expect(button).toHaveClass(
      'w-(--control-sm)',
      'px-0',
      'md:w-auto',
      'md:px-2.5',
    )
    expect(screen.getByText('新建用户')).toHaveClass('sr-only', 'md:not-sr-only')

    button.click()
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})
