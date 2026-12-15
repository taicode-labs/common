import { describe, expect, it } from 'vitest'

import { delay } from './index.js'

describe('delay', () => {
  it('resolves after the requested delay', async () => {
    await expect(delay(0)).resolves.toBeUndefined()
  })
})
