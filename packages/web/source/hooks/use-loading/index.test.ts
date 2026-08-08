// @vitest-environment jsdom
import { renderHook, act } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { useLoading } from './index.js'

describe('useLoading', () => {
  it('tracks an async operation until it settles', async () => {
    let resolveOperation!: (value: string) => void
    const operation = new Promise<string>((resolve) => {
      resolveOperation = resolve
    })
    const { result } = renderHook(() => useLoading())

    let pendingResult: Promise<string> | undefined
    act(() => {
      pendingResult = result.current.withLoading(() => operation)
    })

    expect(result.current.loading).toBe(true)

    await act(async () => {
      resolveOperation('done')
      await pendingResult
    })

    expect(result.current.loading).toBe(false)
    await expect(pendingResult).resolves.toBe('done')
  })
})
