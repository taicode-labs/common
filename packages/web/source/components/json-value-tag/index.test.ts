import { describe, expect, it } from 'vitest'

import { summarizeJsonValue } from './index.js'

describe('summarizeJsonValue', () => {
  it('对象只展示结构占位，完整内容由浮层承载', () => {
    expect(summarizeJsonValue({ enabled: true })).toBe('{xxxxxx....}')
  })

  it('数组使用对应结构占位', () => {
    expect(summarizeJsonValue(['export-case'])).toBe('[xxxxxx....]')
  })

  it('长字符串仍截断展示并保留完整读取入口', () => {
    const value = 'default_template_xxx'
    const summary = summarizeJsonValue(value, 10)
    expect(summary.endsWith('…')).toBe(true)
    expect(summary.length).toBe(11)
    expect(summary.startsWith('"default_t')).toBe(true)
  })
})
