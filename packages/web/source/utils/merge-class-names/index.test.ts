import { describe, expect, it } from 'vitest'

import { mergeClassNames } from './index.js'

describe('mergeClassNames', () => {
  it('merges conditional and conflicting Tailwind classes', () => {
    expect(mergeClassNames('px-2', false && 'text-muted-foreground', 'px-4')).toBe('px-4')
  })
})
