import { afterEach, describe, expect, it, vi } from 'vitest'

import { attachSignalHandlers } from './signal.js'

import type { LoggerLike } from '../../unit/types.js'
import type { FastifyInstance } from 'fastify'

const log: LoggerLike = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
}

const EVENTS = ['SIGTERM', 'SIGINT', 'uncaughtException', 'unhandledRejection'] as const

function listenerOf(event: (typeof EVENTS)[number]): (...args: unknown[]) => void {
  return process.listeners(event as 'SIGTERM').at(-1) as unknown as (...args: unknown[]) => void
}

describe('attachSignalHandlers', () => {
  const cleanups: (() => void)[] = []

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()!()
    }
    vi.restoreAllMocks()
  })

  function attach(close = vi.fn(async () => undefined)) {
    const app = { close } as unknown as FastifyInstance
    cleanups.push(attachSignalHandlers(app, log))
    return { close }
  }

  function mockExit() {
    return vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
  }

  it('SIGTERM 关闭实例并以 0 退出，重复信号只关一次', async () => {
    const exit = mockExit()
    const { close } = attach()
    const shutdown = listenerOf('SIGTERM')

    shutdown()
    shutdown()

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0))
    expect(close).toHaveBeenCalledTimes(1)
    expect(exit).toHaveBeenCalledTimes(1)
  })

  it('SIGINT 同样以 0 退出', async () => {
    const exit = mockExit()
    const { close } = attach()
    const shutdown = listenerOf('SIGINT')

    shutdown()

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0))
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('关闭失败以 1 退出', async () => {
    const exit = mockExit()
    const close = vi.fn(async () => {
      throw new Error('boom')
    })
    attach(close)
    const shutdown = listenerOf('SIGTERM')

    shutdown()

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1))
  })

  it('uncaughtException / unhandledRejection 以 1 退出', async () => {
    for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
      const exit = mockExit()
      const { close } = attach()
      const handler = listenerOf(event)

      handler(new Error('boom'))

      await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1))
      expect(close).toHaveBeenCalledTimes(1)
      exit.mockRestore()
      cleanups.pop()!()
    }
  })

  it('detach 移除本次注册的全部监听器', () => {
    const before = Object.fromEntries(EVENTS.map((event) => [event, process.listenerCount(event)]))
    attach()

    for (const event of EVENTS) {
      expect(process.listenerCount(event)).toBe(before[event]! + 1)
    }

    const detach = cleanups.pop()!
    detach()

    for (const event of EVENTS) {
      expect(process.listenerCount(event)).toBe(before[event])
    }
  })
})
