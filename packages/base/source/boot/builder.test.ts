import { describe, expect, it, vi } from 'vitest'

import { createBoot } from './builder.js'

describe('createBoot（无 DI builder）', () => {
  it('stage 按调用顺序执行，value 可直接被后续 stage 引用', async () => {
    const events: string[] = []
    const boot = createBoot()

    const first = await boot.stage('first', () => 1, {
      init: value => { events.push(`init:first:${value}`) },
    })
    const second = await boot.stage('second', () => first.value + 1, {
      init: value => { events.push(`init:second:${value}`) },
    })

    expect(first.value).toBe(1)
    expect(second.value).toBe(2)
    expect(events).toEqual(['init:first:1', 'init:second:2'])
    expect(boot.state).toBe('ready')
  })

  it('clean 按创建顺序执行；非 ready 状态是 no-op', async () => {
    const events: string[] = []
    const boot = createBoot()

    await boot.clean()
    expect(events).toEqual([])

    await boot.stage('a', () => 'a', { clean: value => { events.push(`clean:${value}`) } })
    await boot.stage('b', () => 'b', { clean: value => { events.push(`clean:${value}`) } })

    await boot.clean()
    expect(events).toEqual(['clean:a', 'clean:b'])
  })

  it('beforeDispose 按 LIFO 先于逆序 dispose 执行', async () => {
    const events: string[] = []
    const boot = createBoot()

    boot.beforeDispose(() => { events.push('before:1') })
    boot.beforeDispose(() => { events.push('before:2') })

    await boot.stage('a', () => 'a', { dispose: () => { events.push('dispose:a') } })
    await boot.stage('b', () => 'b', { dispose: () => { events.push('dispose:b') } })

    await boot.dispose()
    expect(events).toEqual(['before:2', 'before:1', 'dispose:b', 'dispose:a'])
    expect(boot.state).toBe('disposed')
  })

  it('init 失败时逆序释放已创建 stage（含当前 stage），并进入 disposed', async () => {
    const events: string[] = []
    const boot = createBoot()
    boot.beforeDispose(() => { events.push('before') })

    await boot.stage('a', () => 'a', {
      init: () => { events.push('init:a') },
      dispose: () => { events.push('dispose:a') },
    })

    await expect(boot.stage('b', () => 'b', {
      init: () => {
        events.push('init:b')
        throw new Error('init-boom')
      },
      dispose: () => { events.push('dispose:b') },
    })).rejects.toThrow('init-boom')

    expect(events).toEqual(['init:a', 'init:b', 'before', 'dispose:b', 'dispose:a'])
    expect(boot.state).toBe('disposed')
    await expect(boot.stage('c', () => 'c')).rejects.toThrow(/已释放/)
  })

  it('run 失败时只释放已完成的 stage', async () => {
    const events: string[] = []
    const boot = createBoot()

    await boot.stage('a', () => 'a', { dispose: () => { events.push('dispose:a') } })

    await expect(boot.stage('b', () => {
      throw new Error('run-boom')
    })).rejects.toThrow('run-boom')

    expect(events).toEqual(['dispose:a'])
    expect(boot.state).toBe('disposed')
  })

  it('dispose 可重复调用；单条失败只记日志、不阻断后续', async () => {
    const log = { debug: vi.fn(), error: vi.fn() }
    const events: string[] = []
    const boot = createBoot({ log })

    await boot.stage('a', () => 'a', { dispose: () => { events.push('dispose:a') } })
    await boot.stage('b', () => 'b', { dispose: () => { throw new Error('dispose-boom') } })

    await boot.dispose()
    await boot.dispose()

    expect(events).toEqual(['dispose:a'])
    expect(log.error).toHaveBeenCalledTimes(1)
  })

  it('clean 失败冒泡', async () => {
    const boot = createBoot()
    await boot.stage('a', () => 'a', { clean: () => { throw new Error('clean-boom') } })

    await expect(boot.clean()).rejects.toThrow('clean-boom')
  })

  it('stage 不允许并发执行', async () => {
    let release: (() => void) | undefined
    const gate = new Promise<void>(resolve => { release = resolve })
    const boot = createBoot()

    const pending = boot.stage('a', async () => {
      await gate
      return 'a'
    })

    await expect(boot.stage('b', () => 'b')).rejects.toThrow(/顺序执行/)
    release?.()
    await expect(pending).resolves.toEqual({ name: 'a', value: 'a' })
  })
})
