import { describe, expect, it, vi } from 'vitest'

import { boot, createBootScope, defineModule, defineStage } from './index.js'

import type { BootDefinition } from './types.js'

function definitionOf(stages: BootDefinition['stages']): BootDefinition {
  return { stages }
}

describe('boot 内核', () => {
  it('按阶段与声明序创建 / init，并可通过 token 取值', async () => {
    const order: string[] = []
    const definition = definitionOf([
      defineStage('stores', [
        defineModule('database', () => ({ name: 'db' }), {
          init: () => { order.push('init:database') },
        }),
      ]),
      defineStage('services', [
        defineModule('user', ctx => ({ database: ctx.get<{ name: string }>('database'), name: 'user' }), {
          init: () => { order.push('init:user') },
        }),
      ]),
    ])

    const scope = await boot(definition)

    expect(scope.state).toBe('initialized')
    expect(scope.get<{ name: string }>('user')).toMatchObject({ name: 'user', database: { name: 'db' } })
    expect(order).toEqual(['init:database', 'init:user'])
  })

  it('动态阶段在前序模块初始化后产出模块', async () => {
    const scope = await boot(definitionOf([
      defineStage('stores', [defineModule('database', () => ({ name: 'db' }))]),
      defineStage('services', ctx => [
        defineModule('user', () => ({ database: ctx.get<{ name: string }>('database') })),
      ]),
    ]))

    expect(scope.get('user')).toEqual({ database: { name: 'db' } })
    expect(scope.state).toBe('initialized')
  })

  it('动态阶段产出重复 token 时在 init 期报错，并回滚已初始化模块', async () => {
    const events: string[] = []
    const definition = definitionOf([
      defineStage('stores', [defineModule('a', () => 'a', { dispose: () => { events.push('dispose:a') } })]),
      defineStage('services', () => [defineModule('a', () => 'dup')]),
    ])

    const scope = createBootScope(definition)
    await expect(scope.init()).rejects.toThrow(/重复的 module token/)
    expect(events).toEqual(['dispose:a'])
    expect(scope.state).toBe('disposed')
  })

  it('clean 按声明序、dispose 按逆序执行', async () => {
    const events: string[] = []
    const make = (name: string) => defineModule(name, () => name, {
      init: () => { events.push(`init:${name}`) },
      clean: () => { events.push(`clean:${name}`) },
      dispose: () => { events.push(`dispose:${name}`) },
    })
    const definition = definitionOf([
      defineStage('stores', [make('a'), make('b')]),
      defineStage('services', [make('c')]),
    ])

    const scope = await boot(definition)
    events.length = 0

    await scope.clean()
    expect(events).toEqual(['clean:a', 'clean:b', 'clean:c'])

    events.length = 0
    await scope.dispose()
    expect(events).toEqual(['dispose:c', 'dispose:b', 'dispose:a'])
  })

  it('init 失败时按逆序释放已初始化模块，并拒绝', async () => {
    const events: string[] = []
    const definition = definitionOf([
      defineStage('stores', [
        defineModule('a', () => 'a', {
          init: () => { events.push('init:a') },
          dispose: () => { events.push('dispose:a') },
        }),
        defineModule('b', () => 'b', {
          init: () => {
            events.push('init:b')
            throw new Error('boom')
          },
          dispose: () => { events.push('dispose:b') },
        }),
      ]),
    ])

    const scope = createBootScope(definition)
    await expect(scope.init()).rejects.toThrow('boom')
    expect(scope.state).toBe('disposed')
    expect(events).toEqual(['init:a', 'init:b', 'dispose:b', 'dispose:a'])
  })

  it('dispose 单模块失败只记日志、不阻断后续', async () => {
    const log = { debug: vi.fn(), error: vi.fn() }
    const events: string[] = []
    const definition = definitionOf([
      defineStage('stores', [
        defineModule('a', () => 'a', { dispose: () => { events.push('dispose:a') } }),
        defineModule('b', () => 'b', { dispose: () => { throw new Error('boom') } }),
      ]),
    ])

    const scope = await boot(definition, { log })
    await scope.dispose()

    expect(events).toEqual(['dispose:a'])
    expect(log.error).toHaveBeenCalledTimes(1)
  })

  it('子作用域优先查自己，再回落到父级；override 不触发生命周期', async () => {
    const parentInit = vi.fn()
    const parent = await boot(definitionOf([
      defineStage('base', [
        defineModule('database', () => ({ name: 'parent-db' }), { init: parentInit }),
      ]),
    ]))

    const overridden = { name: 'local-db' }
    const child = createBootScope(definitionOf([
      defineStage('base', [defineModule('database', () => ({ name: 'child-db' }))]),
      defineStage('services', [defineModule('user', ctx => ({ database: ctx.get('database') }))]),
    ]), { parent })
    child.override('database', overridden)
    await child.init()

    expect(child.get('database')).toBe(overridden)
    expect(child.get<{ database: unknown }>('user').database).toBe(overridden)
    // 父级模块仍可被访问
    expect(parent.get('database')).toEqual({ name: 'parent-db' })
    expect(parentInit).toHaveBeenCalledTimes(1)
  })

  it('get 在 init 前抛错，重复 token 在构造期报错', () => {
    const definition = definitionOf([
      defineStage('stores', [defineModule('a', () => 'a')]),
    ])
    const scope = createBootScope(definition)
    expect(() => scope.get('a')).toThrow(/尚未初始化/)

    expect(() => createBootScope(definitionOf([
      defineStage('stores', [defineModule('a', () => 'a'), defineModule('a', () => 'b')]),
    ]))).toThrow(/重复的 module token/)
  })

  it('clean 失败冒泡', async () => {
    const definition = definitionOf([
      defineStage('stores', [defineModule('a', () => 'a', { clean: () => { throw new Error('clean-boom') } })]),
    ])
    const scope = await boot(definition)
    await expect(scope.clean()).rejects.toThrow('clean-boom')
  })
})
