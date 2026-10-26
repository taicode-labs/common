import { describe, expect, it } from 'vitest'

import { mergeClassNames } from './index.js'

describe('mergeClassNames', () => {
  it('merges conditional and conflicting Tailwind classes', () => {
    const disabled = false as boolean
  expect(mergeClassNames('px-2', disabled && 'text-muted-foreground', 'px-4')).toBe('px-4')
  })
})
