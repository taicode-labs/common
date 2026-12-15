import { describe, expect, it } from 'vitest'

import { getErrorMessage } from './message.js'

describe('getErrorMessage', () => {
  it('prefers an Error message', () => {
    expect(getErrorMessage(new Error('请求失败'))).toBe('请求失败')
  })

  it('handles strings, empty values and a fallback', () => {
    expect(getErrorMessage('网络不可用')).toBe('网络不可用')
    expect(getErrorMessage(new Error(''), '加载失败')).toBe('加载失败')
    expect(getErrorMessage(null, '加载失败')).toBe('加载失败')
  })

  it('stringifies other thrown values', () => {
    expect(getErrorMessage({ code: 'E_FAIL' })).toBe('[object Object]')
  })
})
