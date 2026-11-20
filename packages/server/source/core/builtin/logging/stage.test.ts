import { describe, expect, it, vi } from 'vitest'

import { runBootStage, withFailureUnit } from './stage.js'

function createLogger() {
  return {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }
}

describe('runBootStage', () => {
  it('成功时打一条 [boot] <stage>，带 elapsedMs 与计数', async () => {
    const log = createLogger()

    const result = await runBootStage(log, 'stores', () => 2, (units) => ({ units }))

    expect(result).toBe(2)
    expect(log.info).toHaveBeenCalledTimes(1)
    expect(log.info).toHaveBeenCalledWith({ stage: 'stores', units: 2, elapsedMs: expect.any(Number) }, '[boot] stores')
    expect(log.error).not.toHaveBeenCalled()
  })

  it('失败时只打一条 [boot] failed（stage + unit + err），然后原样抛出', async () => {
    const log = createLogger()
    const failure = new Error('boom')

    await expect(
      runBootStage(log, 'services', () => {
        throw withFailureUnit(failure, 'service:todo')
      }),
    ).rejects.toBe(failure)

    expect(log.info).not.toHaveBeenCalled()
    expect(log.error).toHaveBeenCalledTimes(1)
    expect(log.error).toHaveBeenCalledWith({ stage: 'services', unit: 'service:todo', err: failure }, '[boot] failed')
  })

  it('没有单元归属时不写 unit 字段', async () => {
    const log = createLogger()
    const failure = new Error('no unit')

    await expect(
      runBootStage(log, 'core', () => {
        throw failure
      }),
    ).rejects.toBe(failure)

    expect(log.error).toHaveBeenCalledWith({ stage: 'core', err: failure }, '[boot] failed')
  })
})

describe('withFailureUnit', () => {
  it('给错误对象打上非枚举的 unit 标签，不改变它的 JSON 形态', () => {
    const failure = withFailureUnit(new Error('boom'), 'store:database') as Error & { unit?: string }

    expect(failure.unit).toBe('store:database')
    expect(Object.keys(failure)).not.toContain('unit')
    expect(failure.message).toBe('boom')
  })

  it('已有单元的优先（只标一次）', () => {
    const failure = withFailureUnit(withFailureUnit(new Error('boom'), 'config:settings'), 'client:profile') as Error & { unit?: string }

    expect(failure.unit).toBe('config:settings')
  })

  it('非 Error 原样返回', () => {
    const thrown = { reason: 'not-an-error' }

    expect(withFailureUnit(thrown, 'seed:baseline')).toBe(thrown)
  })
})