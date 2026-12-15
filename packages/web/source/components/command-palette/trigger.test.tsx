import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { CommandPaletteProvider, useCommandPalette } from './provider.js'
import { CommandPaletteTrigger } from './trigger.js'

function PaletteState() {
  const { isOpen } = useCommandPalette()
  return <output>{isOpen ? 'open' : 'closed'}</output>
}

describe('CommandPaletteTrigger', () => {
  it('opens the provider palette and reflects its state', () => {
    render(
      <CommandPaletteProvider>
        <CommandPaletteTrigger />
        <PaletteState />
      </CommandPaletteProvider>,
    )

    const trigger = screen.getByRole('button', { name: /快速搜索/ })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('open')).toBeInTheDocument()
  })
})
