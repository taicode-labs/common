import { describe, expect, it } from 'vitest'

import {
  formatBytes,
  formatDuration,
  formatMs,
  formatNumber,
  formatPercent,
} from './index.js'

describe('number formatting', () => {
  it('formats common numeric values consistently', () => {
    expect(formatNumber(12.345, 2)).toBe('12.35')
    expect(formatPercent(0.1234)).toBe('12.3%')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatMs(1500)).toBe('1.50s')
    expect(formatDuration(90_000)).toBe('1m 30s')
  })

  it('renders missing and non-finite values as a dash', () => {
    expect(formatNumber(Number.NaN)).toBe('-')
    expect(formatPercent(null)).toBe('-')
    expect(formatBytes(undefined)).toBe('-')
    expect(formatMs(Number.POSITIVE_INFINITY)).toBe('-')
    expect(formatDuration(null)).toBe('-')
  })
})
