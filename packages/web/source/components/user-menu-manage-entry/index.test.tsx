import '@testing-library/jest-dom/vitest'
import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useManageEntryVisible } from './index.js'

const authState = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  const state = {
    hasManagePermission: false,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot() {
      return {}
    },
    notify() {
      for (const listener of listeners) listener()
    },
    reset() {
      listeners.clear()
      state.hasManagePermission = false
    },
  }
  return state
})

vi.mock('../../core/builtin/auth/context.js', () => ({
  useOptionalAuth: () => authState,
}))

function Probe() {
  return <span>{String(useManageEntryVisible())}</span>
}

describe('useManageEntryVisible', () => {
  beforeEach(() => {
    authState.reset()
  })

  it('跟随 auth 快照决定是否显示管理入口', () => {
    render(<Probe />)
    expect(screen.getByText('false')).toBeInTheDocument()

    act(() => {
      authState.hasManagePermission = true
      authState.notify()
    })

    expect(screen.getByText('true')).toBeInTheDocument()
  })
})
