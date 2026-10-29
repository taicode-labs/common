import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { attachSignalHandlers } from './signal.js'
import { createRecordingLogger } from '../tests/test-support.js'

import type { FastifyInstance } from 'fastify'

/**
 * 内置信号处理（设计 §7.1 / §7.2）。
 *
 * `SIGTERM` / `SIGINT` / `uncaughtException` / `unhandledRejection` ⇒ `app.close()` ⇒ `process.exit(0/1)`；
 * 重复信号只执行一次（`closing` 闸门）；detach 移除本次注册的全部监听器。
 */

type Handler = (...args: unknown[]) => void

interface Registration {
  event: string | symbol
  handler: Handler
}

function captureProcessHandlers(): {
  registrations: Registration[]
  removed: Registration[]
} {
  const registrations: Registration[] = []
  const removed: Registration[] = []
  vi.spyOn(process, 'on').mockImplementation(((event: string | symbol, handler: Handler) => {
    registrations.push({ event, handler })
    return process
  }) as never)
  vi.spyOn(process, 'off').mockImplementation(((event: string | symbol, handler: Handler) => {
    removed.push({ event, handler })
    return process
  }) as never)
  return { registrations, removed }
}

function createApp(close: () => Promise<void>): FastifyInstance {
  return { close } as unknown as FastifyInstance
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('attachSignalHandlers', () => {
  beforeEach(() => {
    vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('注册四个信号 / 异常监听，detach 时逐一移除', () => {
    const { registrations, removed } = captureProcessHandlers()
    const log = createRecordingLogger()

    const detach = attachSignalHandlers(createApp(async () => undefined), log)

    expect(registrations.map((item) => item.event)).toEqual([
      'SIGTERM',
      'SIGINT',
      'uncaughtException',
      'unhandledRejection',
    ])

    detach()

    expect(removed).toEqual(registrations)
  })

  it('SIGTERM → 先 close 再 exit(0)，并记录信号', async () => {
    const { registrations } = captureProcessHandlers()
    const log = createRecordingLogger()
    const close = vi.fn(async () => undefined)

    attachSignalHandlers(createApp(close), log)
    registrations.find((item) => item.event === 'SIGTERM')?.handler()
    await flush()

    expect(close).toHaveBeenCalledTimes(1)
    expect(process.exit).toHaveBeenCalledWith(0)
    expect(log.entries.some((entry) => entry.level === 'info' && (entry.obj as { signal?: string }).signal === 'SIGTERM')).toBe(true)
  })

  it('SIGINT → exit(0)', async () => {
    const { registrations } = captureProcessHandlers()

    attachSignalHandlers(createApp(async () => undefined), createRecordingLogger())
    registrations.find((item) => item.event === 'SIGINT')?.handler()
    await flush()

    expect(process.exit).toHaveBeenCalledWith(0)
  })

  it('重复信号只处理一次（closing 闸门）', async () => {
    const { registrations } = captureProcessHandlers()
    const close = vi.fn(async () => undefined)

    attachSignalHandlers(createApp(close), createRecordingLogger())
    const sigterm = registrations.find((item) => item.event === 'SIGTERM')?.handler
    const sigint = registrations.find((item) => item.event === 'SIGINT')?.handler

    sigterm?.()
    sigint?.()
    sigterm?.()
    await flush()

    expect(close).toHaveBeenCalledTimes(1)
    expect(process.exit).toHaveBeenCalledTimes(1)
  })

  it('uncaughtException → 记录 error 并 exit(1)', async () => {
    const { registrations } = captureProcessHandlers()
    const log = createRecordingLogger()

    attachSignalHandlers(createApp(async () => undefined), log)
    registrations.find((item) => item.event === 'uncaughtException')?.handler(new Error('boom'))
    await flush()

    expect(log.entries.some((entry) => entry.level === 'error')).toBe(true)
    expect(process.exit).toHaveBeenCalledWith(1)
  })

  it('unhandledRejection → 记录 reason 并 exit(1)', async () => {
    const { registrations } = captureProcessHandlers()

    attachSignalHandlers(createApp(async () => undefined), createRecordingLogger())
    registrations.find((item) => item.event === 'unhandledRejection')?.handler('reason')
    await flush()

    expect(process.exit).toHaveBeenCalledWith(1)
  })

  it('close 失败 → 记录 error 并 exit(1)', async () => {
    const { registrations } = captureProcessHandlers()
    const log = createRecordingLogger()

    attachSignalHandlers(
      createApp(async () => {
        throw new Error('close boom')
      }),
      log,
    )
    registrations.find((item) => item.event === 'SIGTERM')?.handler()
    await flush()

    expect(process.exit).toHaveBeenCalledWith(1)
    expect(log.entries.some((entry) => entry.level === 'error')).toBe(true)
  })
})
