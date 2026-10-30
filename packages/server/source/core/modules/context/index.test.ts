import { describe, expect, it } from 'vitest'

import { createContext } from './index.js'

describe('createContext', () => {
  it('uses the request logger when one is available', () => {
    const log = { info: () => {} }
    const context = createContext({ log } as never)

    expect(context.log).toBe(log)
  })

  it('provides a fallback logger for lightweight test requests', () => {
    const context = createContext({ log: undefined } as never)

    expect(context.log.level).toBe('info')
    expect(() => context.log.info('message')).not.toThrow()
  })
})
