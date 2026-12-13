import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'

import { SearchableMultiSelect } from './index.js'

function TestSelect() {
  const [value, setValue] = useState(['account'])

  return (
    <SearchableMultiSelect
      value={value}
      options={['account', 'notice', 'observai']}
      onChange={setValue}
      placeholder="添加服务"
      itemDescription={item => item === 'observai' ? 'v3.0.0-beta.24 · 86 个接口' : undefined}
      clearLabel="全部服务"
      summaryText={count => `已选择 ${count} 个服务`}
      doneText="完成"
    />
  )
}

describe('SearchableMultiSelect', () => {
  it('把已选项渲染为输入框内 token，并支持点选与移除', () => {
    const { container } = render(<TestSelect />)
    const field = container.querySelector('[data-slot="searchable-multi-select-field"]')
    expect(field).not.toBeNull()
    expect(within(field as HTMLElement).getByText('account')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'obs' } })
    expect(screen.getByText('v3.0.0-beta.24 · 86 个接口')).toBeInTheDocument()
    fireEvent.click(screen.getByText('observai'))

    expect(within(field as HTMLElement).getByText('observai')).toBeInTheDocument()
    expect(screen.getByText('已选择 2 个服务')).toBeInTheDocument()

    fireEvent.click(within(field as HTMLElement).getByRole('button', { name: '移除 account' }))
    expect(within(field as HTMLElement).queryByText('account')).not.toBeInTheDocument()
  })

  it('空输入时按退格删除最后一个 token', () => {
    const { container } = render(<TestSelect />)
    const field = container.querySelector('[data-slot="searchable-multi-select-field"]')

    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Backspace' })

    expect(within(field as HTMLElement).queryByText('account')).not.toBeInTheDocument()
  })
})
