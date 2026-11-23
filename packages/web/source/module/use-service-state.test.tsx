import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { useServiceState } from './use-service-state.js'

function createService(initial: number) {
  let state = initial
  const listeners = new Set<() => void>()

  return {
    get listenerCount(): number { return listeners.size },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    snapshot: () => state,
    set(next: number): void {
      state = next
      for (const listener of listeners) listener()
    },
  }
}

describe('useServiceState', () => {
  it('返回快照并在 notify 后重渲染', () => {
    const service = createService(1)
    const { result } = renderHook(() => useServiceState(service))

    expect(result.current).toBe(1)

    act(() => { service.set(2) })

    expect(result.current).toBe(2)
  })

  it('卸载时退订', () => {
    const service = createService(1)
    const { unmount } = renderHook(() => useServiceState(service))

    expect(service.listenerCount).toBe(1)

    unmount()

    expect(service.listenerCount).toBe(0)
  })
})
