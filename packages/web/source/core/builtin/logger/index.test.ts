import { afterEach, describe, expect, it, vi } from 'vitest'

import { WebLogger, errorLogFilename } from '../logger/index.js'

import type { LogTransport } from '@taicode/common-base'

afterEach(() => {
  vi.restoreAllMocks()
})

function silentLogger(options: ConstructorParameters<typeof WebLogger>[0] = {}): WebLogger {
  vi.spyOn(console, 'debug').mockImplementation(() => {})
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  return new WebLogger(options)
}

describe('WebLogger', () => {
  it('按级别过滤，只记录不低于 level 的日志', () => {
    const logger = silentLogger({ level: 'warn' })

    logger.debug('跳过')
    logger.info('跳过')
    logger.warn('保留')
    logger.error('保留')

    expect(logger.getEntries().map((entry) => entry.level)).toEqual(['warn', 'error'])
  })

  it('把额外参数记录到 detail，Error 保留堆栈', () => {
    const logger = silentLogger()

    logger.error('页面渲染失败', new Error('boom'))

    const [entry] = logger.getEntries()
    expect(entry.message).toBe('页面渲染失败')
    expect(entry.detail).toContain('Error: boom')
  })

  it('订阅在写入时触发，取消后不再触发', () => {
    const logger = silentLogger()
    const listener = vi.fn()

    const unsubscribe = logger.subscribe(listener)
    logger.info('a')
    expect(listener).toHaveBeenCalledTimes(1)

    unsubscribe()
    logger.info('b')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('hasErrors 只认 error / fatal，clear 清空记录', () => {
    const logger = silentLogger()

    logger.info('普通')
    expect(logger.hasErrors()).toBe(false)

    logger.fatal('致命')
    expect(logger.hasErrors()).toBe(true)

    logger.clear()
    expect(logger.getEntries()).toEqual([])
    expect(logger.hasErrors()).toBe(false)
  })

  it('maxEntries 只保留最近的记录', () => {
    const logger = silentLogger({ maxEntries: 2 })

    logger.info('a')
    logger.info('b')
    logger.info('c')

    expect(logger.getEntries().map((entry) => entry.message)).toEqual(['b', 'c'])
  })

  it('额外 transport 与内存记录并行', () => {
    const transport: LogTransport = { name: 'test', log: vi.fn() }
    const logger = silentLogger({ transports: [transport] })

    logger.error('上报')

    expect(transport.log).toHaveBeenCalledTimes(1)
    expect(logger.getEntries()).toHaveLength(1)
  })

  it('export 带平台提供的环境信息与每条日志', () => {
    const logger = silentLogger()

    logger.warn('注意')

    const text = logger.export(['URL: https://example.com'])
    expect(text).toContain('# @taicode/common-web 错误日志')
    expect(text).toContain('# URL: https://example.com')
    expect(text).toContain('[WARN] 注意')
  })

  it('没有环境信息时只导出日志', () => {
    const logger = silentLogger()

    logger.warn('注意')

    expect(logger.export()).not.toContain('# URL')
  })
})

describe('错误日志文件名', () => {
  it('带时间戳且不含非法字符', () => {
    expect(errorLogFilename(new Date('2026-01-02T03:04:05.678Z'))).toBe('error-log-2026-01-02T03-04-05-678Z.txt')
  })
})
