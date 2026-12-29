import { describe, expect, it } from 'vitest'

import { clampDateRange, getLastNaturalDaysRange } from './index.js'

describe('date range', () => {
  it('builds inclusive natural-day ranges', () => {
    const range = getLastNaturalDaysRange(3, new Date(2026, 0, 10, 15, 30))
    expect(range.from.getDate()).toBe(8)
    expect(range.to.getDate()).toBe(10)
    expect(range.from.getHours()).toBe(0)
  })

  it('clamps the range to the configured limit', () => {
    const range = clampDateRange(
      { from: new Date(2026, 0, 1), to: new Date(2026, 0, 20) },
      { maxDays: 7, now: new Date(2026, 0, 10) },
    )
    expect(range.from.getDate()).toBe(4)
    expect(range.to.getDate()).toBe(10)
  })
})
