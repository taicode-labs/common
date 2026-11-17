import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

import { SystemError, UserError } from '../error/index.js'

import { start, defineApp, planApp } from './app.js'
import { defineLayers } from './layers.js'
import { bindLayers } from './module.js'
import * as appPublic from './index.js'

import type { AnyModule } from './types.js'

const testLayers = defineLayers({
  store: { dependsOn: [], inputs: ['log'] },
  config: { dependsOn: ['store'], inputs: ['log'] },
  client: { dependsOn: ['store', 'config'], inputs: ['log'] },
  service: { dependsOn: ['store', 'config', 'client', 'service'], inputs: ['log'] },
})

const test = bindLayers(testLayers)

function asModule(module: unknown): AnyModule {
  return module as AnyModule
}

describe('defineApp + start', () => {
  it('按依赖拓扑执行 setup / init，数组顺序只做 tie-break', async () => {
    const events: string[] = []

    const database = test.defineModule('store', {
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

    const config = test.defineModule('config', {
      name: 'config',
      dependencies: [database],
      setup: ({ deps }) => ({
        value: { database: deps.database, domain: 'localhost' },
        init: () => { events.push('init:config') },
      }),
    })

    const upstream = test.defineModule('client', {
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

    const user = test.defineModule('service', {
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

    // 只传根模块：closure 按后序 DFS 展开成 database → config → upstream → user
    const app = defineApp(testLayers, [user])
    expect(app.roots).toEqual([user])
    expect(app.modules.map(module => module.name)).toEqual(['database', 'config', 'upstream', 'user'])

    const handle = await start(app, {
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

    const a = test.defineModule('store', {
      name: 'a',
      dependencies: [],
      setup: async () => {
        events.push('a:setup:start')
        await gateA
        events.push('a:setup:end')
        return { value: 'a', init: () => { events.push('a:init') } }
      },
    })

    const b = test.defineModule('store', {
      name: 'b',
      dependencies: [],
      setup: async () => {
        events.push('b:setup:start')
        await gateB
        events.push('b:setup:end')
        return { value: 'b', init: () => { events.push('b:init') } }
      },
    })

    const c = test.defineModule('config', {
      name: 'c',
      dependencies: [a, b],
      setup: () => ({
        value: 'c',
        init: () => { events.push('c:init') },
      }),
    })

    const promise = start(defineApp(testLayers, [c]))

    // 第一批（a/b）已经同时开始；c 依赖它们，不能开始
    expect(events).toEqual(['a:setup:start', 'b:setup:start'])
    expect(events).not.toContain('c:init')

    releaseA?.()
    releaseB?.()
    await promise

    expect(events.indexOf('c:init')).toBeGreaterThan(events.indexOf('a:init'))
    expect(events.indexOf('c:init')).toBeGreaterThan(events.indexOf('b:init'))
  })

  it('planApp 在 start 前给出批次与结构', () => {
    const a = test.defineValueModule('store', { name: 'a', dependencies: [], value: 'a' })
    const b = test.defineValueModule('store', { name: 'b', dependencies: [], value: 'b' })
    const c = test.defineValueModule('config', { name: 'c', dependencies: [a, b], value: 'c' })
    const d = test.defineValueModule('service', { name: 'd', dependencies: [c], value: 'd' })

    const app = defineApp(testLayers, [d])
    expect(app.modules.map(module => module.name)).toEqual(['a', 'b', 'c', 'd'])

    const plan = planApp(app)

    expect(plan.levels.map(level => level.map(module => module.name))).toEqual([
      ['a', 'b'],
      ['c'],
      ['d'],
    ])
  })

  it('同批中一个 setup 失败时，已初始化的同批模块也会被释放', async () => {
    const events: string[] = []

    const a = test.defineModule('store', {
      name: 'a',
      dependencies: [],
      setup: () => ({
        value: 'a',
        init: () => { events.push('init:a') },
        dispose: () => { events.push('dispose:a') },
      }),
    })

    const b = test.defineModule('store', {
      name: 'b',
      dependencies: [],
      setup: () => {
        throw new Error('b-boom')
      },
    })

    await expect(start(defineApp(testLayers, [a, b]))).rejects.toThrow('b-boom')
    expect(events).toContain('init:a')
    expect(events).toContain('dispose:a')
  })

  it('clean 按拓扑序、dispose 按逆序执行', async () => {
    const events: string[] = []

    const make = (name: string, dependencies: AnyModule[] = []) =>
      test.defineModule('store', {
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

    const app = defineApp(testLayers, [a, b])
    const handle = await start(app)
    events.length = 0

    await handle.clean()
    expect(events).toEqual(['clean:a', 'clean:b'])

    events.length = 0
    await handle.dispose()
    expect(events).toEqual(['dispose:b', 'dispose:a'])
  })

  it('init 失败时逆序释放已初始化模块', async () => {
    const events: string[] = []

    const database = test.defineModule('store', {
      name: 'database',
      dependencies: [],
      setup: () => ({
        value: 'database',
        init: () => { events.push('init:database') },
        dispose: () => { events.push('dispose:database') },
      }),
    })

    const config = test.defineModule('config', {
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

    const app = defineApp(testLayers, [database, config])
    await expect(start(app)).rejects.toThrow('config-boom')
    expect(events).toEqual(['init:database', 'init:config', 'dispose:config', 'dispose:database'])
  })

  it('收集 module 的 classifyError', async () => {
    const database = test.defineModule('store', {
      name: 'database',
      dependencies: [],
      setup: () => ({
        value: 'database',
        classifyError: (error: unknown) => (error instanceof Error ? new SystemError('DB_ERROR') : null),
      }),
    })

    const app = defineApp(testLayers, [database])
    const handle = await start(app)

    expect(handle.classifiers.database?.(new Error('x'))).toMatchObject({ name: 'SystemError', type: 'DB_ERROR' })
    expect(handle.classifiers.database?.('x')).toBeNull()
  })

  it('定义期拒绝跨 layer 依赖；运行期也拒绝被 as 绕过的模块', () => {
    const service = test.defineValueModule('service', {
      name: 'service',
      dependencies: [],
      value: 'service',
    })

    const badClient = test.defineModule('client', {
      name: 'bad-client',
      // @ts-expect-error client 不能依赖 service
      dependencies: [service],
      setup: () => ({ value: 'bad' }),
    })

    // 运行期校验：用类型断言绕过上面的编译期闸门
    expect(() => defineApp(testLayers, [badClient] as never)).toThrow(/不能依赖/)
  })

  it('支持自定义 inputs；缺失输入启动失败；无权限的层看不到 input', async () => {
    const log = { debug: vi.fn(), error: vi.fn() }
    const layers = defineLayers<{ app: { name: string } }>()({
      meta: { dependsOn: [], inputs: ['app', 'log'] },
      service: { dependsOn: ['meta'], inputs: ['log'] },
    })
    const local = bindLayers(layers)

    const meta = local.defineModule('meta', {
      name: 'meta',
      dependencies: [],
      setup: ({ app, log: moduleLog }) => {
        moduleLog.debug({ app: app.name }, 'meta')
        return { value: app.name }
      },
    })

    const service = local.defineModule('service', {
      name: 'service',
      dependencies: [meta],
      setup: ({ deps }) => ({ value: deps.meta }),
    })

    const typeCheck = (): void => {
      local.defineModule('service', {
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

    const app = defineApp(layers, [service, meta])
    const handle = await start(app, { log, inputs: { app: { name: 'account' } } })
    expect(handle.values.meta).toBe('account')
    expect(handle.values.service).toBe('account')

    await expect(start(app, { log })).rejects.toThrow(/缺少输入/)
  })

  it('共享依赖只进入闭包一次、只 setup 一次', async () => {
    const setup = vi.fn()

    const database = test.defineModule('store', {
      name: 'database',
      dependencies: [],
      setup: () => {
        setup()
        return { value: 'database' }
      },
    })
    const userRepo = test.defineModule('config', {
      name: 'userRepo',
      dependencies: [database],
      setup: ({ deps }) => ({ value: `user:${deps.database}` }),
    })
    const orderRepo = test.defineModule('config', {
      name: 'orderRepo',
      dependencies: [database],
      setup: ({ deps }) => ({ value: `order:${deps.database}` }),
    })

    const app = defineApp(testLayers, [userRepo, orderRepo])
    expect(app.modules.map(module => module.name)).toEqual(['database', 'userRepo', 'orderRepo'])

    const handle = await start(app)
    expect(setup).toHaveBeenCalledTimes(1)
    expect(handle.values).toMatchObject({ userRepo: 'user:database', orderRepo: 'order:database' })
  })

  it('拒绝重复名字和环', () => {
    const database = test.defineValueModule('store', {
      name: 'database',
      dependencies: [],
      value: 'database',
    })

    const duplicate = test.defineValueModule('store', {
      name: 'database',
      dependencies: [],
      value: 'duplicate',
    })
    expect(() => defineApp(testLayers, [database, duplicate])).toThrow(/名字重复/)

    const a = asModule({ layer: 'service', name: 'a', dependencies: [], setup: () => ({ value: 'a' }) })
    const b = asModule({ layer: 'service', name: 'b', dependencies: [a], setup: () => ({ value: 'b' }) })
    ;(a as unknown as { dependencies: AnyModule[] }).dependencies = [b]
    expect(() => defineApp(testLayers, [a])).toThrow(/环/)
  })

  it('planApp 与 start 都会重新校验绕过 defineApp 的装配', async () => {
    const unknownLayer = asModule({ layer: 'unknown', name: 'bad', dependencies: [], setup: () => ({ value: 'bad' }) })
    expect(() => planApp({ layers: testLayers, modules: [unknownLayer] } as never)).toThrow(/未知 layer/)

    const missingDependency = asModule({
      layer: 'config',
      name: 'config',
      dependencies: [asModule({ layer: 'store', name: 'missing', dependencies: [], setup: () => ({ value: 1 }) })],
      setup: () => ({ value: 'config' }),
    })
    expect(() => planApp({ layers: testLayers, modules: [missingDependency] } as never)).toThrow(/未提供/)

    const service = test.defineValueModule('service', { name: 'service', dependencies: [], value: 'service' })
    const badClient = asModule({ layer: 'client', name: 'bad-client', dependencies: [service], setup: () => ({ value: 'bad' }) })
    await expect(start({ layers: testLayers, modules: [service, badClient] } as never)).rejects.toThrow(/不能依赖/)
  })

  it('service 允许依赖同层 service，并按依赖分层执行', async () => {
    const base = test.defineValueModule('service', {
      name: 'base',
      dependencies: [],
      value: 'base',
    })
    const aggregate = test.defineModule('service', {
      name: 'aggregate',
      dependencies: [base],
      setup: ({ deps }) => ({ value: `aggregate:${deps.base}` }),
    })

    const app = defineApp(testLayers, [aggregate, base])
    expect(planApp(app).levels.map(level => level.map(module => module.name))).toEqual([['base'], ['aggregate']])

    const handle = await start(app)
    expect(handle.values.aggregate).toBe('aggregate:base')
  })
})

describe('start 生命周期', () => {
  it('clean 跨层按拓扑序、dispose 跨层按逆序', async () => {
    const events: string[] = []
    const lifecycle = (name: string) => ({
      clean: () => { events.push(`clean:${name}`) },
      dispose: () => { events.push(`dispose:${name}`) },
    })

    const a = test.defineModule('store', {
      name: 'a',
      dependencies: [],
      setup: () => ({ value: 'a', ...lifecycle('a') }),
    })
    const b = test.defineModule('config', {
      name: 'b',
      dependencies: [a],
      setup: () => ({ value: 'b', ...lifecycle('b') }),
    })
    const c = test.defineModule('client', {
      name: 'c',
      dependencies: [b],
      setup: () => ({ value: 'c', ...lifecycle('c') }),
    })

    const handle = await start(defineApp(testLayers, [a, b, c]))
    await handle.clean()
    expect(events).toEqual(['clean:a', 'clean:b', 'clean:c'])

    events.length = 0
    await handle.dispose()
    expect(events).toEqual(['dispose:c', 'dispose:b', 'dispose:a'])
  })

  it('dispose 可重复调用，只释放一次', async () => {
    const dispose = vi.fn()
    const module = test.defineModule('store', {
      name: 'a',
      dependencies: [],
      setup: () => ({ value: 'a', dispose }),
    })

    const handle = await start(defineApp(testLayers, [module]))
    await handle.dispose()
    await handle.dispose()

    expect(dispose).toHaveBeenCalledTimes(1)
  })

  it('单个 dispose 失败只记录错误，不阻断其它模块', async () => {
    const events: string[] = []
    const log = { debug: vi.fn(), error: vi.fn() }

    const broken = test.defineModule('store', {
      name: 'broken',
      dependencies: [],
      setup: () => ({
        value: 'broken',
        dispose: () => { throw new Error('dispose-boom') },
      }),
    })
    const healthy = test.defineModule('store', {
      name: 'healthy',
      dependencies: [],
      setup: () => ({
        value: 'healthy',
        dispose: () => { events.push('dispose:healthy') },
      }),
    })

    const handle = await start(defineApp(testLayers, [broken, healthy]), { log })
    await handle.dispose()

    expect(events).toEqual(['dispose:healthy'])
    expect(log.error).toHaveBeenCalledTimes(1)
    expect(log.error.mock.calls[0]?.[0]).toMatchObject({ module: 'broken' })
    expect(log.error.mock.calls[0]?.[1]).toMatch(/dispose "broken" failed/)
  })

  it('classifyError 绑定在模块实例上，并接受 UserError / SystemError', async () => {
    const database = test.defineModule('store', {
      name: 'database',
      dependencies: [],
      setup: () => {
        const instance = {
          value: 'database',
          state: 'DB_STATE',
          classifyError(error: unknown): SystemError | UserError {
            return error instanceof Error ? new SystemError(this.state) : new UserError(this.state)
          },
        }
        return instance
      },
    })

    const handle = await start(defineApp(testLayers, [database]))
    const classified = handle.classifiers.database?.(new Error('x'))
    expect(classified).toBeInstanceOf(SystemError)
    expect(classified).toMatchObject({ type: 'DB_STATE' })
    expect(handle.classifiers.database?.('x')).toBeInstanceOf(UserError)
  })

  it('没有 classifyError 的模块在 classifiers 中为 undefined', async () => {
    const value = test.defineValueModule('store', {
      name: 'value',
      dependencies: [],
      value: 'value',
    })

    const handle = await start(defineApp(testLayers, [value]))
    expect(handle.classifiers.value).toBeUndefined()
  })
})

describe('输入可见性', () => {
  it('没有声明 log 的层拿不到 log', async () => {
    const layers = defineLayers({
      env: { dependsOn: [], inputs: [] },
    })
    const local = bindLayers(layers)

    let received: boolean | undefined
    const env = local.defineModule('env', {
      name: 'env',
      dependencies: [],
      setup: ctx => {
        received = 'log' in ctx
        return { value: 'env' }
      },
    })

    await start(defineApp(layers, [env]))
    expect(received).toBe(false)
  })

  it('缺少多个输入时一次列出全部', async () => {
    const layers = defineLayers<{ a: string, b: string }>()({
      meta: { dependsOn: [], inputs: ['log', 'a', 'b'] },
    })
    const local = bindLayers(layers)
    const meta = local.defineModule('meta', {
      name: 'meta',
      dependencies: [],
      setup: ({ a, b }) => ({ value: `${a}:${b}` }),
    })

    await expect(start(defineApp(layers, [meta]))).rejects.toThrow('缺少输入：a, b')
  })
})

describe('公开入口', () => {
  it('导出定义、规划与执行 API', () => {
    expect(typeof appPublic.defineApp).toBe('function')
    expect(typeof appPublic.planApp).toBe('function')
    expect(typeof appPublic.start).toBe('function')
    expect(typeof appPublic.defineLayers).toBe('function')
    expect(typeof appPublic.bindLayers).toBe('function')
  })
})

/**
 * `base/app` 的**环境无关闸门**：内核不得依赖 Node / React / MobX / Fastify / dotenv。
 *
 * 这些依赖只能出现在 adapter 里（server 的 env/HTTP、web 的 React/MobX）。
 * 后续任何往内核里塞环境依赖的改动都会让这条测试失败。
 */
const APP_DIR = dirname(fileURLToPath(import.meta.url))
const SPECIFIER_PATTERN = /(?:from\s*|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g

function listTypeScriptFiles(directory: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      files.push(...listTypeScriptFiles(path))
      continue
    }
    if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      files.push(path)
    }
  }
  return files
}

describe('base/app 环境边界', () => {
  it('内核只使用相对导入，不引入任何环境依赖', () => {
    const files = listTypeScriptFiles(APP_DIR)
    expect(files.length).toBeGreaterThan(0)

    const violations: string[] = []
    for (const file of files) {
      const label = relative(APP_DIR, file)
      const source = readFileSync(file, 'utf8')

      for (const match of source.matchAll(SPECIFIER_PATTERN)) {
        const specifier = match[1]
        if (!specifier.startsWith('.')) {
          violations.push(`${label} -> ${specifier}：内核不得引入外部依赖`)
        }
      }

      if (/\bprocess\./.test(source)) {
        violations.push(`${label}：内核不得读取 process`)
      }
    }

    expect(violations).toEqual([])
  })
})
