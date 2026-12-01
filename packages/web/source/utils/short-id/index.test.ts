import { describe, expect, it } from 'vitest'

import { toShortId } from './index.js'

describe('toShortId', () => {
  it('keeps short values intact', () => {
    expect(toShortId('seed-0001')).toBe('seed-0001')
  })

  it('keeps head and tail for long ids', () => {
    expect(toShortId('b4299cf8-e4e1-4c23-a976-c7afc6194076')).toBe('b4299cf8…4076')
  })

  it('supports custom segment lengths', () => {
    expect(toShortId('1234567890abcdef', 4, 2)).toBe('1234…ef')
  })
})
