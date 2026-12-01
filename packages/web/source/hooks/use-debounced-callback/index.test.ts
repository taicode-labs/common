// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_DEBOUNCE_MS, useDebouncedCallback } from './index.js'

describe('useDebouncedCallback', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('连续输入只提交最后一次参数', () => {
    vi.useFakeTimers()
    const callback = vi.fn()
    const { result } = renderHook(() => useDebouncedCallback(callback))

    act(() => {
      result.current.run('a')
      result.current.run('ab')
      result.current.run('abc')
    })

    expect(callback).not.toHaveBeenCalled()
    act(() => {
      vi.advanceTimersByTime(DEFAULT_DEBOUNCE_MS)
    })

    expect(callback).toHaveBeenCalledTimes(1)
    expect(callback).toHaveBeenCalledWith('abc')
  })

  it('flush 会立即提交最后一次参数并取消计时器', () => {
    vi.useFakeTimers()
    const callback = vi.fn()
    const { result, unmount } = renderHook(() => useDebouncedCallback(callback))

    act(() => {
      result.current.run('latest')
      result.current.flush()
    })

    expect(callback).toHaveBeenCalledWith('latest')
    unmount()
    act(() => {
      vi.runAllTimers()
    })
    expect(callback).toHaveBeenCalledTimes(1)
  })

  it('卸载时提交尚未触发的最后一次参数', () => {
    vi.useFakeTimers()
    const callback = vi.fn()
    const { result, unmount } = renderHook(() => useDebouncedCallback(callback))

    act(() => {
      result.current.run('unmounted')
    })
    unmount()

    expect(callback).toHaveBeenCalledWith('unmounted')
  })
})
