import { describe, expect, it } from 'vitest'

import { summarizeJsonValue } from './index.js'

describe('summarizeJsonValue', () => {
  it('对象展示真实 JSON 开头，不伪造 xxxxxx 占位', () => {
    expect(summarizeJsonValue({ enabled: true })).toBe('{"enabled":true}')
  })

  it('数组展示真实 JSON 开头', () => {
    expect(summarizeJsonValue(['export-case'])).toBe('["export-case"]')
  })

  it('长对象截断后仍保留真实字段内容', () => {
    const value = { '哈啰贷后': { features: ['export-case'], whitelist: null } }
    const summary = summarizeJsonValue(value, 16)
    expect(summary).toBe('{"哈啰贷后":{"featur…')
  })

  it('长字符串仍截断展示并保留完整读取入口', () => {
    const value = 'default_template_xxx'
    const summary = summarizeJsonValue(value, 10)
    expect(summary.endsWith('…')).toBe(true)
    expect(summary.length).toBe(11)
    expect(summary.startsWith('default_te')).toBe(true)
  })

  it('短字符串不使用 JSON 引号，避免标签看起来像源码片段', () => {
    expect(summarizeJsonValue('debt-collection-box')).toBe('debt-collection-box')
  })
})
