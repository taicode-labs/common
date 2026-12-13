import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { useSystemConfigCatalog } from './use-system-config-catalog.js'

describe('useSystemConfigCatalog', () => {
  it('loads configs and indexes them by key', async () => {
    const load = vi.fn(async () => [
      { key: 'server', value: { serverUrl: 'https://example.com' } },
      { key: 'account', value: { enabled: true } },
    ])
    const { result } = renderHook(() => useSystemConfigCatalog({ load }))

    await waitFor(() => expect(result.current.loading).toBe(false))

    expect(result.current.configs).toHaveLength(2)
    expect(result.current.byKey.get('server')?.value).toEqual({ serverUrl: 'https://example.com' })
    expect(result.current.loaded).toBe(true)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('keeps the previous data when refresh fails', async () => {
    const load = vi.fn()
      .mockResolvedValueOnce([{ key: 'server', value: {} }])
      .mockRejectedValueOnce(new Error('offline'))
    const { result } = renderHook(() => useSystemConfigCatalog({ load }))

    await waitFor(() => expect(result.current.loaded).toBe(true))

    await act(async () => {
      await expect(result.current.refresh()).rejects.toThrow('offline')
    })

    expect(result.current.configs).toHaveLength(1)
    expect(result.current.error).toBeInstanceOf(Error)
  })

  it('clears data on failure when configured', async () => {
    const load = vi.fn()
      .mockResolvedValueOnce([{ key: 'server', value: {} }])
      .mockRejectedValueOnce(new Error('offline'))
    const { result } = renderHook(() => useSystemConfigCatalog({ load, clearOnError: true }))

    await waitFor(() => expect(result.current.loaded).toBe(true))

    await act(async () => {
      await expect(result.current.refresh()).rejects.toThrow('offline')
    })

    expect(result.current.configs).toEqual([])
  })
})
