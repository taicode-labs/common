import { describe, expect, it, vi } from 'vitest'

import { boot, defineCore, planCore } from './core.js'
import { defineLayers } from './layers.js'
import { defineModule, defineValueModule } from './module.js'

import type { AnyModule } from './types.js'

const testLayers = defineLayers({
  store: { dependsOn: [], inputs: ['log'] },
  config: { dependsOn: ['store'], inputs: ['log'] },
  client: { dependsOn: ['store', 'config'], inputs: ['log'] },
  service: { dependsOn: ['store', 'config', 'client', 'service'], inputs: ['log'] },
})

function asModule(module: unknown): AnyModule {
  return module as AnyModule
}

describe('defineCore + boot', () => {
  it('按依赖拓扑执行 setup / init，数组顺序只做 tie-break', async () => {
    const events: string[] = []

    const database = defineModule(testLayers, 'store', {
      name: 'database',
      dependencies: [],
      setup: ctx => {
        expect(ctx.log).toBeDefined()
        return {
          value: { name: 'database' },
          init: () => { events.push('init:database') },
        }
      },
    })

    const config = defineModule(testLayers, 'config', {
      name: 'config',
      dependencies: [database],
      setup: ({ deps }) => ({
        value: { database: deps.database, domain: 'localhost' },
        init: () => { events.push('init:config') },
      }),
    })

    const upstream = defineModule(testLayers, 'client', {
      name: 'upstream',
      dependencies: [config],
      setup: ctx => {
        expect('env' in ctx).toBe(false)
        return {
          value: { baseUrl: ctx.deps.config.domain },
          init: () => { events.push('init:upstream') },
        }
      },
    })

    const user = defineModule(testLayers, 'service', {
      name: 'user',
      dependencies: [database, config, upstream],
      setup: ctx => {
        expect('env' in ctx).toBe(false)
        return {
          value: { upstream: ctx.deps.upstream, database: ctx.deps.database },
          init: () => { events.push('init:user') },
        }
      },
    })

    const core = defineCore(testLayers, [user, upstream, config, database])
    const handle = await boot(core, {
      log: { debug: vi.fn(), error: vi.fn() },
    })

    expect(events).toEqual(['init:database', 'init:config', 'init:upstream', 'init:user'])
    expect(handle.values.user).toMatchObject({ database: { name: 'database' } })
    expect(handle.values.upstream).toEqual({ baseUrl: 'localhost' })
  })

  it('无依赖模块同批并行，依赖 ready 后才进入下一批', async () => {
    const events: string[] = []
    let releaseA: (() => void) | undefined
    let releaseB: (() => void) | undefined
    const gateA = new Promise<void>(resolve => { releaseA = resolve })
    const gateB = new Promise<void>(resolve => { releaseB = resolve })

    const a = defineModule(testLayers, 'store', {
      name: 'a',
      dependencies: [],
      setup: async () => {
        events.push('a:setup:start')
        await gateA
        events.push('a:setup:end')
        return { value: 'a', init: () => { events.push('a:init') } }
      },
    })

    const b = defineModule(testLayers, 'store', {
      name: 'b',
      dependencies: [],
      setup: async () => {
        events.push('b:setup:start')
        await gateB
        events.push('b:setup:end')
        return { value: 'b', init: () => { events.push('b:init') } }
      },
    })

    const c = defineModule(testLayers, 'config', {
      name: 'c',
      dependencies: [a, b],
      setup: () => ({
        value: 'c',
        init: () => { events.push('c:init') },
      }),
    })

    const promise = boot(defineCore(testLayers, [c, a, b]))

    // 第一批（a/b）已经同时开始；c 依赖它们，不能开始
    expect(events).toEqual(['a:setup:start', 'b:setup:start'])
    expect(events).not.toContain('c:init')

    releaseA?.()
    releaseB?.()
    await promise

    expect(events.indexOf('c:init')).toBeGreaterThan(events.indexOf('a:init'))
    expect(events.indexOf('c:init')).toBeGreaterThan(events.indexOf('b:init'))
  })

  it('planCore 在 boot 前给出批次与结构', () => {
    const a = defineValueModule(testLayers, 'store', { name: 'a', dependencies: [], value: 'a' })
    const b = defineValueModule(testLayers, 'store', { name: 'b', dependencies: [], value: 'b' })
    const c = defineValueModule(testLayers, 'config', { name: 'c', dependencies: [a, b], value: 'c' })
    const d = defineValueModule(testLayers, 'service', { name: 'd', dependencies: [c], value: 'd' })

    const plan = planCore(defineCore(testLayers, [d, c, b, a]))

    expect(plan.levels.map(level => level.map(module => module.name))).toEqual([
      ['b', 'a'],
      ['c'],
      ['d'],
    ])
  })

  it('同批中一个 setup 失败时，已初始化的同批模块也会被释放', async () => {
    const events: string[] = []

    const a = defineModule(testLayers, 'store', {
      name: 'a',
      dependencies: [],
      setup: () => ({
        value: 'a',
        init: () => { events.push('init:a') },
        dispose: () => { events.push('dispose:a') },
      }),
    })

    const b = defineModule(testLayers, 'store', {
      name: 'b',
      dependencies: [],
      setup: () => {
        throw new Error('b-boom')
      },
    })

    await expect(boot(defineCore(testLayers, [a, b]))).rejects.toThrow('b-boom')
    expect(events).toContain('init:a')
    expect(events).toContain('dispose:a')
  })

  it('clean 按拓扑序、dispose 按逆序执行', async () => {
    const events: string[] = []

    const make = (name: string, dependencies: AnyModule[] = []) =>
      defineModule(testLayers, 'store', {
        name,
        dependencies: dependencies as never,
        setup: () => ({
          value: name,
          clean: () => { events.push(`clean:${name}`) },
          dispose: () => { events.push(`dispose:${name}`) },
        }),
      })

    const a = make('a')
    const b = make('b')

    const core = defineCore(testLayers, [a, b])
    const handle = await boot(core)
    events.length = 0

    await handle.clean()
    expect(events).toEqual(['clean:a', 'clean:b'])

    events.length = 0
    await handle.dispose()
    expect(events).toEqual(['dispose:b', 'dispose:a'])
  })

  it('init 失败时逆序释放已初始化模块', async () => {
    const events: string[] = []

    const database = defineModule(testLayers, 'store', {
      name: 'database',
      dependencies: [],
      setup: () => ({
        value: 'database',
        init: () => { events.push('init:database') },
        dispose: () => { events.push('dispose:database') },
      }),
    })

    const config = defineModule(testLayers, 'config', {
      name: 'config',
      dependencies: [database],
      setup: () => ({
        value: 'config',
        init: () => {
          events.push('init:config')
          throw new Error('config-boom')
        },
        dispose: () => { events.push('dispose:config') },
      }),
    })

    const core = defineCore(testLayers, [database, config])
    await expect(boot(core)).rejects.toThrow('config-boom')
    expect(events).toEqual(['init:database', 'init:config', 'dispose:config', 'dispose:database'])
  })

  it('收集 module 的 classifyError', async () => {
    const database = defineModule(testLayers, 'store', {
      name: 'database',
      dependencies: [],
      setup: () => ({
        value: 'database',
        classifyError: (error: unknown) => error instanceof Error ? 'DB_ERROR' : null,
      }),
    })

    const core = defineCore(testLayers, [database])
    const handle = await boot(core)

    expect(handle.classifiers.database?.(new Error('x'))).toBe('DB_ERROR')
    expect(handle.classifiers.database?.('x')).toBeNull()
  })

  it('类型层拒绝跨 layer 依赖；运行期也拒绝被 as 绕过的模块', () => {
    const service = defineValueModule(testLayers, 'service', {
      name: 'service',
      dependencies: [],
      value: 'service',
    })

    const badClient = defineModule(testLayers, 'client', {
      name: 'bad-client',
      dependencies: [service],
      setup: () => ({ value: 'bad' }),
    })

    const typeCheck = (): void => {
      // @ts-expect-error client 不能依赖 service
      defineCore(testLayers, [service, badClient])
    }
    void typeCheck

    // 运行期校验：用类型断言绕过上面的编译期闸门
    expect(() => defineCore(testLayers, [service, badClient] as never)).toThrow(/不能依赖/)
  })

  it('支持自定义 inputs；缺失输入启动失败；无权限的层看不到 input', async () => {
    const log = { debug: vi.fn(), error: vi.fn() }
    const layers = defineLayers<{ app: { name: string } }>()({
      core: { dependsOn: [], inputs: ['app', 'log'] },
      service: { dependsOn: ['core'], inputs: ['log'] },
    })

    const meta = defineModule(layers, 'core', {
      name: 'meta',
      dependencies: [],
      setup: ({ app, log: moduleLog }) => {
        moduleLog.debug({ app: app.name }, 'meta')
        return { value: app.name }
      },
    })

    const service = defineModule(layers, 'service', {
      name: 'service',
      dependencies: [meta],
      setup: ({ deps }) => ({ value: deps.meta }),
    })

    const typeCheck = (): void => {
      defineModule(layers, 'service', {
        name: 'invalid-service',
        dependencies: [],
        setup: ctx => {
          // @ts-expect-error service 层没有 app input
          void ctx.app
          return { value: 'invalid' }
        },
      })
    }
    void typeCheck

    const core = defineCore(layers, [service, meta])
    const handle = await boot(core, { log, inputs: { app: { name: 'account' } } })
    expect(handle.values.meta).toBe('account')
    expect(handle.values.service).toBe('account')

    await expect(boot(core, { log })).rejects.toThrow(/缺少输入/)
  })

  it('拒绝缺失依赖、重复名字和环', () => {
    const database = defineValueModule(testLayers, 'store', {
      name: 'database',
      dependencies: [],
      value: 'database',
    })

    const missing = asModule({
      layer: 'config',
      name: 'config',
      dependencies: [asModule({ layer: 'store', name: 'missing', dependencies: [], setup: () => ({ value: 1 }) })],
      setup: () => ({ value: 'config' }),
    })
    expect(() => defineCore(testLayers, [database, missing])).toThrow(/未提供/)

    const duplicate = defineValueModule(testLayers, 'store', {
      name: 'database',
      dependencies: [],
      value: 'duplicate',
    })
    expect(() => defineCore(testLayers, [database, duplicate])).toThrow(/名字重复/)

    const a = asModule({ layer: 'service', name: 'a', dependencies: [], setup: () => ({ value: 'a' }) })
    const b = asModule({ layer: 'service', name: 'b', dependencies: [a], setup: () => ({ value: 'b' }) })
    ;(a as unknown as { dependencies: AnyModule[] }).dependencies = [b]
    expect(() => defineCore(testLayers, [a, b])).toThrow(/环/)
  })
})
