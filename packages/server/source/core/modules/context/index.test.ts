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

    // 契约是 `LoggerLike`（四个方法），不是 pino 的完整 API：断言用得到的能力，
    // 而不是 `level` 这类骨架从未声明的属性。
    expect(() => context.log.info({}, 'message')).not.toThrow()
    expect(() => context.log.warn({}, 'message')).not.toThrow()
    expect(() => context.log.error({}, 'message')).not.toThrow()
    expect(() => context.log.debug({}, 'message')).not.toThrow()
  })
})
