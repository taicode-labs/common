import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { useConfigEditor } from './use-config-editor.js'

describe('useConfigEditor', () => {
  it('tracks dirty state and submits the edited draft', async () => {
    const submit = vi.fn(async () => {})
    const { result } = renderHook(() => useConfigEditor({
      value: { public: { serviceUrl: 'https://old.example.com' } },
      submit,
    }))

    act(() => result.current.setPath(['public', 'serviceUrl'], 'https://new.example.com'))
    expect(result.current.dirty).toBe(true)

    let saved = false
    await act(async () => {
      saved = await result.current.save()
    })

    expect(saved).toBe(true)
    expect(submit).toHaveBeenCalledWith({
      public: { serviceUrl: 'https://new.example.com' },
    })
    expect(result.current.dirty).toBe(false)
  })

  it('shows validation errors and does not submit', async () => {
    const submit = vi.fn()
    const { result } = renderHook(() => useConfigEditor({
      value: { serverUrl: '' },
      submit,
      validate: value => value.serverUrl === '' ? '服务地址不能为空' : undefined,
    }))

    let saved = true
    await act(async () => {
      saved = await result.current.save()
    })

    expect(saved).toBe(false)
    expect(submit).not.toHaveBeenCalled()
    expect(result.current.error).toBeInstanceOf(Error)
    expect((result.current.error as Error).message).toBe('服务地址不能为空')
  })

  it('switches between structured and JSON modes', async () => {
    const { result } = renderHook(() => useConfigEditor({
      value: { enabled: true },
      submit: vi.fn(),
    }))

    act(() => result.current.setMode('json'))
    expect(result.current.mode).toBe('json')
    expect(result.current.jsonText).toContain('"enabled": true')

    act(() => result.current.setJsonText('{ "enabled": false }'))
    act(() => result.current.setMode('structured'))

    expect(result.current.mode).toBe('structured')
    expect(result.current.draft).toEqual({ enabled: false })
  })

  it('resets to the latest server value when it changes', () => {
    const { result, rerender } = renderHook(
      ({ value }) => useConfigEditor({ value, submit: vi.fn() }),
      { initialProps: { value: { enabled: true } as { enabled: boolean; updated?: number } } },
    )

    act(() => result.current.setPath(['enabled'], false))
    expect(result.current.draft).toEqual({ enabled: false })

    rerender({ value: { enabled: true, updated: 1 } })
    expect(result.current.draft).toEqual({ enabled: true, updated: 1 })
    expect(result.current.dirty).toBe(false)
  })
})
