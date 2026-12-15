import { describe, expect, it } from 'vitest'

import { formatDate, formatDateTime } from './index.js'

describe('datetime formatting', () => {
  it('renders invalid and missing values as a dash', () => {
    expect(formatDate(null)).toBe('-')
    expect(formatDateTime('not-a-date')).toBe('-')
  })

  it('uses UTC dates when a time zone is provided', () => {
    const value = new Date('2026-01-02T03:04:05.000Z')
    expect(formatDate(value, { locale: 'en-US', timeZone: 'UTC' })).toBe('01/02/2026')
    expect(formatDateTime(value, { locale: 'en-US', timeZone: 'UTC' })).toBe('01/02/2026, 03:04:05')
  })
})
