import { describe, expect, it } from 'vitest'

import { defineWebModule } from './define.js'
import { defineGuard } from './guard.js'

import type { WebRouteMeta } from './guard.js'

function expectType<T>(value: T): void { void value }

class Counter {
  value = 0
}

const counter = defineWebModule('service', {
  name: 'counter',
  create: () => new Counter(),
})

describe('defineGuard', () => {
  it('保留 uses / server / run，并冻结定义', () => {
    const run = (): void => {}
    const guard = defineGuard({ uses: [counter], server: 'skip', run })

    expect(guard.uses).toEqual([counter])
    expect(guard.server).toBe('skip')
    expect(guard.run).toBe(run)
    expect(Object.isFrozen(guard)).toBe(true)
  })

  it('省略 uses 时是空数组，省略 server 时不带该字段', () => {
    const guard = defineGuard({ run: () => undefined })

    expect(guard.uses).toEqual([])
    expect('server' in guard).toBe(false)
  })

  it('context 里的 services 按 uses 推导', () => {
    const guard = defineGuard({
      uses: [counter],
      run: ({ services }) => {
        expectType<Counter>(services.counter)
        expect(services.counter.value).toBe(0)
      },
    })

    expect(guard.uses).toEqual([counter])
  })

  it('run 可以返回放行、字符串、重定向对象或 Promise', () => {
    defineGuard({ run: () => undefined })
    defineGuard({ run: () => '/login' })
    defineGuard({ run: () => ({ to: '/login', search: { redirect: '/' }, replace: true }) })
    defineGuard({ run: async () => undefined })

    // @ts-expect-error 返回数字不是合法的 WebGuardResult
    defineGuard({ run: () => 1 })
  })

  it('拒绝缺 run 或非法的 server', () => {
    expect(() => defineGuard({} as never)).toThrow('需要 run 函数')
    expect(() => defineGuard({ run: () => undefined, server: 'always' } as never))
      .toThrow("server 只能是 'run' / 'skip'")
  })

  it('meta 可以被业务扩展', () => {
    const meta: WebRouteMeta = { requiresAuth: true, permission: 'record:read' }
    expectType<boolean | undefined>(meta.requiresAuth)
    expectType<string | undefined>(meta.permission)
  })
})