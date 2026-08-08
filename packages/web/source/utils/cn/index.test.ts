import { describe, expect, it } from 'vitest'

import { cn } from './index.js'

describe('cn', () => {
  it('merges conditional and conflicting Tailwind classes', () => {
    expect(cn('px-2', false && 'text-muted-foreground', 'px-4')).toBe('px-4')
  })
})
