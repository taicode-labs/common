import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { SearchableSelect } from './index.js'

if (typeof ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as typeof ResizeObserver
}

if (typeof Element.prototype.scrollIntoView === 'undefined') {
  Element.prototype.scrollIntoView = () => {}
}

describe('SearchableSelect', () => {
  it('caps rendered options and reports the hidden count', () => {
    const options = Array.from({ length: 40 }, (_, index) => `model-${index}`)

    render(
      <SearchableSelect
        value=""
        options={options}
        onChange={() => {}}
        displayValue={item => item}
        placeholder="搜索模型"
        maxVisibleOptions={10}
        moreText={count => `还有 ${count} 项`}
      />,
    )

    fireEvent.focus(screen.getByRole('textbox'))

    expect(screen.getAllByRole('option')).toHaveLength(10)
    expect(screen.getByText('还有 30 项')).toBeInTheDocument()
  })
})
