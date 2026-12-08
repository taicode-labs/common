import { describe, expect, it } from 'vitest'

import { StatefulService } from './index.js'

function createSource(initial: number) {
  let value = initial
  const listeners = new Set<() => void>()

  return {
    get listening(): number { return listeners.size },
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    snapshot: (): number => value,
    set(next: number): void {
      value = next
      for (const listener of listeners) listener()
    },
  }
}

class Counter extends StatefulService<{ readonly count: number; readonly doubled: number }> {
  builds = 0
  count = 0

  protected build(): { readonly count: number; readonly doubled: number } {
    this.builds += 1
    return { count: this.count, doubled: this.count * 2 }
  }

  increase(): void {
    this.count += 1
    this.emit()
  }
}

class Wrapper extends StatefulService<{ readonly remote: number; readonly local: number }> {
  readonly source = createSource(1)
  local = 0

  constructor() {
    super()
    this.follow(this.source)
  }

  protected build(): { readonly remote: number; readonly local: number } {
    return { remote: this.source.snapshot(), local: this.local }
  }

  setLocal(next: number): void {
    this.local = next
    this.emit()
  }

  followAgain(): void {
    this.follow(this.source)
  }
}

describe('StatefulService', () => {
  it('快照在两次 emit 之间保持同一引用，emit 之后重建', () => {
    const counter = new Counter()
    const first = counter.snapshot()

    expect(counter.snapshot()).toBe(first)
    expect(counter.builds).toBe(1)

    counter.increase()

    const next = counter.snapshot()
    expect(next).not.toBe(first)
    expect(next).toEqual({ count: 1, doubled: 2 })
    expect(counter.builds).toBe(2)
  })

  it('只读快照不会重建；emit 时才作废', () => {
    const counter = new Counter()
    counter.count = 5
    expect(counter.snapshot()).toEqual({ count: 5, doubled: 10 })
  })

  it('subscribe 在 emit 时收到通知，退订后不再收到', () => {
    const counter = new Counter()
    let calls = 0
    const unsubscribe = counter.subscribe(() => { calls += 1 })

    counter.increase()
    expect(calls).toBe(1)

    unsubscribe()
    counter.increase()
    expect(calls).toBe(1)
  })

  it('follow 把来源变化转发成自己的通知与新快照', () => {
    const wrapper = new Wrapper()
    let calls = 0
    wrapper.subscribe(() => { calls += 1 })

    expect(wrapper.snapshot()).toEqual({ remote: 1, local: 0 })

    wrapper.source.set(7)

    expect(calls).toBe(1)
    expect(wrapper.snapshot()).toEqual({ remote: 7, local: 0 })
  })

  it('同一来源重复 follow 只订阅一次', () => {
    const wrapper = new Wrapper()
    wrapper.followAgain()

    expect(wrapper.source.listening).toBe(1)
  })

  it('dispose 解绑来源并清空订阅者', () => {
    const wrapper = new Wrapper()
    let calls = 0
    wrapper.subscribe(() => { calls += 1 })

    expect(wrapper.source.listening).toBe(1)

    wrapper.dispose()

    expect(wrapper.source.listening).toBe(0)

    wrapper.source.set(7)
    expect(calls).toBe(0)

    // dispose 之后再 subscribe 返回空操作
    const unsubscribe = wrapper.subscribe(() => { calls += 1 })
    expect(() => { unsubscribe() }).not.toThrow()
    wrapper.source.set(8)
    expect(calls).toBe(0)
  })

  it('dispose 可重复调用', () => {
    const wrapper = new Wrapper()
    expect(() => {
      wrapper.dispose()
      wrapper.dispose()
    }).not.toThrow()
    expect(wrapper.source.listening).toBe(0)
  })
})