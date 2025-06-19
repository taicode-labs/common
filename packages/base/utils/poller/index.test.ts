import { describe, it, expect, vi, beforeEach, afterEach, MockedFunction } from 'vitest'
import { Poller } from './'

describe('Poller', () => {
  let poller: Poller
  let task: MockedFunction<() => Promise<void> | void>
  const interval = 100 // 100ms 的间隔

  beforeEach(() => {
    task = vi.fn()
    poller = new Poller(task, interval)
  })

  afterEach(() => {
    poller.stop() // 确保每次测试后停止轮询
  })

  it('should start and stop the poller', async () => {
    poller.start()
    expect(poller['isRunning']).toBe(true)

    poller.stop()
    expect(poller['isRunning']).toBe(false)
  })

  it('should execute the task at the specified interval', async () => {
    poller.start()
    await new Promise((resolve) => setTimeout(resolve, interval * 2)) // 等待两个间隔

    expect(task).toHaveBeenCalledTimes(2) // 任务应该被执行两次
  })

  it('should stop the poller and clear the timeout', async () => {
    poller.start()
    await new Promise((resolve) => setTimeout(resolve, interval / 2)) // 等待半个间隔
    poller.stop()

    expect(poller['timeoutId']).toBeUndefined() // 定时器应该被清除
    expect(poller['resolveCurrentWait']).toBeUndefined() // resolve 函数应该被清除
  })

  it('should handle task errors and continue polling', async () => {
    const error = new Error('Task failed')
    task.mockRejectedValueOnce(error) // 模拟任务第一次执行时出错

    const consoleSpy = vi.spyOn(console, 'error') // 捕获 console.error 调用

    poller.start()
    await new Promise((resolve) => setTimeout(resolve, interval * 2)) // 等待两个间隔

    expect(consoleSpy).toHaveBeenCalledWith('Task execution error:', error) // 应该捕获到错误
    expect(task).toHaveBeenCalledTimes(2) // 任务应该被执行两次，即使第一次出错
  })

  it('should stop the poller immediately when stop is called', async () => {
    poller.start()
    await new Promise((resolve) => setTimeout(resolve, interval / 2)) // 等待半个间隔
    poller.stop()

    expect(task).toHaveBeenCalledTimes(1) // 任务应该只被执行一次
  })
})
