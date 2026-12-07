import { describe, expect, it } from 'vitest'

import { defineWeb } from '../app/define.js'
import { defineWebModule } from '../unit/define.js'
import { defineGuard } from './guard.js'
import { browserPlatform } from '../../builtin/platform/index.js'
import { defineRoute } from './route.js'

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
    const multiple: WebRouteMeta = {
      permissions: ['record:read', 'record:write'],
      permissionMode: 'any',
    }
    expectType<boolean | undefined>(meta.requiresAuth)
    expectType<string | undefined>(meta.permission)
    expectType<readonly string[] | undefined>(multiple.permissions)
    expectType<'all' | 'any' | undefined>(multiple.permissionMode)
  })
})

describe('defineWeb guards', () => {
  const routes = [defineRoute({ path: '/', title: '首页', component: () => null })]

  it('接受函数形态和带 uses 的 defineGuard', () => {
    expect(() => defineWeb(browserPlatform, {
      guards: [() => undefined, defineGuard({ uses: [counter], run: () => undefined })],
      services: [counter],
      routes,
    })).not.toThrow()
  })

  it('guards 必须是数组', () => {
    expect(() => defineWeb(browserPlatform, { guards: 'nope' as never, routes }))
      .toThrow('guards 必须是数组')
  })

  it('每一项必须是函数或 defineGuard 的产物，且要有 run', () => {
    expect(() => defineWeb(browserPlatform, { guards: [42] as never, routes }))
      .toThrow('守卫必须是函数或 defineGuard 的产物，收到 number')
    expect(() => defineWeb(browserPlatform, { guards: [{}] as never, routes }))
      .toThrow('守卫缺少 run 函数')
  })

  it('uses 只接受 service 模块', () => {
    const client = { layer: 'client', name: 'http' } as never
    expect(() => defineWeb(browserPlatform, { guards: [defineGuard({ uses: [client], run: () => undefined })], routes }))
      .toThrow('守卫的 uses 只接受 service 模块，收到 client "http"')
  })

  it('server 只能是 run / skip', () => {
    expect(() => defineGuard({ run: () => undefined, server: 'always' } as never))
      .toThrow("defineGuard 的 server 只能是 'run' / 'skip'")
    expect(() => defineWeb(browserPlatform, { guards: [{ run: () => undefined, server: 'always' }] as never, routes }))
      .toThrow("守卫的 server 只能是 'run' / 'skip'")
  })
})
