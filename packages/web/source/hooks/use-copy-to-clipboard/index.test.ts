import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useCopyToClipboard } from './index.js'

const writeText = vi.fn<(value: string) => Promise<void>>()

beforeEach(() => {
  vi.useFakeTimers()
  writeText.mockReset()
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useCopyToClipboard', () => {
  it('writes the value and resets the copied state after the timeout', async () => {
    writeText.mockResolvedValue(undefined)
    const { result } = renderHook(() => useCopyToClipboard())

    await act(async () => {
      await expect(result.current.copy('value')).resolves.toBe(true)
    })

    expect(writeText).toHaveBeenCalledWith('value')
    expect(result.current.copied).toBe(true)

    act(() => vi.advanceTimersByTime(1600))
    expect(result.current.copied).toBe(false)
  })

  it('stays false when the clipboard rejects', async () => {
    writeText.mockRejectedValue(new Error('denied'))
    const { result } = renderHook(() => useCopyToClipboard())

    await act(async () => {
      await expect(result.current.copy('value')).resolves.toBe(false)
    })

    expect(result.current.copied).toBe(false)
  })
})
