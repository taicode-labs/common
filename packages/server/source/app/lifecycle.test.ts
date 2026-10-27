import { describe, expect, it } from 'vitest'

import { defineServer } from './define-server.js'
import { LifecycleDependencyError, LIFECYCLE_DEPENDENCY_INVALID } from './errors.js'
import {
  buildDisposeOrder,
  initLifecycleUnits,
  MIDDLEWARES_STAGE,
  SERVICES_STAGE,
  validateLifecycleDependencies,
} from './lifecycle.js'
import { startServer } from './start-server.js'

import type { MiddlewareUnit } from './types.js'

/**
 * 装配期依赖校验与生命周期（设计 §4.1 / §5.3 / D8）。
 *
 * 依赖图**只对 `services` 建**（稳定拓扑排序 + 环 / 缺目标 / 自依赖 / 重名检测）；
 * `middlewares` 顺序即数组序，声明 `dependsOn` 直接 fail-fast；
 * 有效名字退路：`services` 用对象键、`middlewares` 用 `<service>:middleware[index]`。
 */

function captureError(run: () => unknown): unknown {
  try {
    run()
    return undefined
  } catch (error) {
    return error
  }
}

function expectLifecycleError(error: unknown, stage: string): LifecycleDependencyError {
  expect(error).toBeInstanceOf(LifecycleDependencyError)
  const typed = error as LifecycleDependencyError
  expect(typed.code).toBe(LIFECYCLE_DEPENDENCY_INVALID)
  expect(typed.message).toContain('svc')
  expect(typed.message).toContain(stage)
  return typed
}

describe('validateLifecycleDependencies：services 稳定拓扑序（设计 §4.1）', () => {
  it('未声明 dependsOn 时保持声明序', () => {
    const result = validateLifecycleDependencies({
      service: 'svc',
      services: { a: {}, b: {}, c: {} },
      middlewares: [],
    })

    expect(result.serviceNames).toEqual(['a', 'b', 'c'])
    expect(result.serviceOrder).toEqual(['a', 'b', 'c'])
  })

  it('依赖先于被依赖者；同层保持声明序', () => {
    const result = validateLifecycleDependencies({
      service: 'svc',
      services: {
        a: { dependsOn: ['c'] },
        b: { dependsOn: ['c'] },
        c: {},
      },
      middlewares: [],
    })

    expect(result.serviceOrder).toEqual(['c', 'a', 'b'])
  })

  it('显式 name 只参与依赖图，对象键仍是取值键', () => {
    const result = validateLifecycleDependencies({
      service: 'svc',
      services: {
        first: { name: 'alpha', dependsOn: ['beta'] },
        second: { name: 'beta' },
      },
      middlewares: [],
    })

    expect(result.serviceNames).toEqual(['alpha', 'beta'])
    expect(result.serviceOrder).toEqual(['second', 'first'])
  })

  it('middlewares 有效名字退路为 <service>:middleware[index]', () => {
    const result = validateLifecycleDependencies({
      service: 'svc',
      services: {},
      middlewares: [{}, { name: 'named' }, {}],
    })

    expect(result.middlewareNames).toEqual(['svc:middleware[0]', 'named', 'svc:middleware[2]'])
    expect(result.middlewareOrder).toEqual([0, 1, 2])
  })
})

describe('validateLifecycleDependencies：违规 fail-fast（设计 §4.1 / §5.3）', () => {
  it('成环 → LifecycleDependencyError（附环路路径）', () => {
    const error = captureError(() =>
      validateLifecycleDependencies({
        service: 'svc',
        services: { a: { dependsOn: ['b'] }, b: { dependsOn: ['a'] } },
        middlewares: [],
      }),
    )

    expect(expectLifecycleError(error, SERVICES_STAGE).message).toContain('a \u2192 b \u2192 a')
  })

  it('缺目标 → 报出未知单元与有效名字', () => {
    const error = captureError(() =>
      validateLifecycleDependencies({
        service: 'svc',
        services: { a: { dependsOn: ['zzz'] } },
        middlewares: [],
      }),
    )

    const typed = expectLifecycleError(error, SERVICES_STAGE)
    expect(typed.message).toContain('unknown unit "zzz"')
    expect(typed.message).toContain('a')
  })

  it('自依赖 → fail-fast', () => {
    const error = captureError(() =>
      validateLifecycleDependencies({
        service: 'svc',
        services: { a: { dependsOn: ['a'] } },
        middlewares: [],
      }),
    )

    expect(expectLifecycleError(error, SERVICES_STAGE).message).toContain('depends on itself')
  })

  it('有效名字重复 → fail-fast', () => {
    const error = captureError(() =>
      validateLifecycleDependencies({
        service: 'svc',
        services: { a: { name: 'dup' }, b: { name: 'dup' } },
        middlewares: [],
      }),
    )

    expect(expectLifecycleError(error, SERVICES_STAGE).message).toContain('duplicate unit name "dup"')
  })

  it('middlewares 声明 dependsOn → fail-fast（改用数组序表达依赖）', () => {
    const error = captureError(() =>
      validateLifecycleDependencies({
        service: 'svc',
        services: {},
        middlewares: [{ name: 'm', dependsOn: ['x'] }],
      }),
    )

    const typed = expectLifecycleError(error, MIDDLEWARES_STAGE)
    expect(typed.message).toContain('must not declare "dependsOn"')
  })

  it('middlewares 有效名字重复 → fail-fast', () => {
    const error = captureError(() =>
      validateLifecycleDependencies({
        service: 'svc',
        services: {},
        middlewares: [{ name: 'm' }, { name: 'm' }],
      }),
    )

    expect(expectLifecycleError(error, MIDDLEWARES_STAGE).message).toContain('duplicate unit name "m"')
  })
})

describe('init / dispose 顺序（设计 §4.1 / §7.3）', () => {
  it('init：services 拓扑序 → middlewares 数组序', async () => {
    const calls: string[] = []
    const services = {
      b: {
        dependsOn: ['a'],
        init: () => {
          calls.push('init:b')
        },
      },
      a: {
        init: () => {
          calls.push('init:a')
        },
      },
    }
    const middlewares: MiddlewareUnit[] = [
      {
        name: 'm1',
        init: () => {
          calls.push('init:m1')
        },
        handle: (_input, next) => next(),
      },
      {
        name: 'm2',
        init: () => {
          calls.push('init:m2')
        },
        handle: (_input, next) => next(),
      },
    ]
    const validation = validateLifecycleDependencies({ service: 'svc', services, middlewares })

    await initLifecycleUnits({ services, serviceOrder: validation.serviceOrder, middlewares })

    expect(calls).toEqual(['init:a', 'init:b', 'init:m1', 'init:m2'])
  })

  it('dispose：middlewares 数组逆序 → services 拓扑序逆序', async () => {
    const calls: string[] = []
    const services = {
      a: {
        dispose: () => {
          calls.push('dispose:a')
        },
      },
      b: {
        dispose: () => {
          calls.push('dispose:b')
        },
      },
    }
    const middlewares: MiddlewareUnit[] = [
      {
        name: 'm1',
        dispose: () => {
          calls.push('dispose:m1')
        },
        handle: (_input, next) => next(),
      },
      {
        name: 'm2',
        dispose: () => {
          calls.push('dispose:m2')
        },
        handle: (_input, next) => next(),
      },
    ]

    const steps = buildDisposeOrder({ services, serviceOrder: ['a', 'b'], middlewares })
    for (const step of steps) {
      await step()
    }

    expect(calls).toEqual(['dispose:m2', 'dispose:m1', 'dispose:b', 'dispose:a'])
  })
})

describe('startServer 集成：init / close 的拓扑与逆序', () => {
  it('services 拓扑序 init、中间件数组序 init；close 时统一逆序 dispose', async () => {
    const calls: string[] = []
    const server = defineServer({
      service: 'lifecycle-integration',
      title: 'Lifecycle Integration',
      description: 'lifecycle integration',
      version: '1.0.0',
      database: false,
      loadConfig: () => ({}),
      services: () => ({
        b: {
          dependsOn: ['a'],
          init: () => {
            calls.push('init:b')
          },
          dispose: () => {
            calls.push('dispose:b')
          },
        },
        a: {
          init: () => {
            calls.push('init:a')
          },
          dispose: () => {
            calls.push('dispose:a')
          },
        },
      }),
      middlewares: () => [
        {
          name: 'm1',
          init: () => {
            calls.push('init:m1')
          },
          dispose: () => {
            calls.push('dispose:m1')
          },
          handle: (_input, next) => next(),
        },
        {
          name: 'm2',
          init: () => {
            calls.push('init:m2')
          },
          dispose: () => {
            calls.push('dispose:m2')
          },
          handle: (_input, next) => next(),
        },
      ],
      routers: () => undefined,
    })

    const app = await startServer(server, { listen: false, runWorkers: false })
    expect(calls).toEqual(['init:a', 'init:b', 'init:m1', 'init:m2'])

    await app.close()
    expect(calls).toEqual([
      'init:a',
      'init:b',
      'init:m1',
      'init:m2',
      'dispose:m2',
      'dispose:m1',
      'dispose:b',
      'dispose:a',
    ])
  })

  it('中间件声明 dependsOn → startServer fail-fast（不进入 listen）', async () => {
    // 故意的类型违约：`MiddlewareUnit` 已不暴露 `dependsOn`，这里用 `as` 绕过（等于「甩 JS」），
    // 运行期守卫仍必须 fail-fast（设计 §4.2 / §5.3）。
    const misusedMiddleware = { name: 'm', dependsOn: ['x'], handle: () => Promise.resolve() }
    const server = defineServer({
      service: 'lifecycle-fail-fast',
      title: 'Lifecycle Fail Fast',
      description: 'middleware dependsOn must fail fast',
      version: '1.0.0',
      database: false,
      loadConfig: () => ({}),
      services: () => ({}),
      middlewares: () => [misusedMiddleware as unknown as MiddlewareUnit],
      routers: () => undefined,
    })

    await expect(startServer(server, { listen: false, runWorkers: false })).rejects.toThrow(
      LifecycleDependencyError,
    )
  })

  it('services 成环 → startServer fail-fast', async () => {
    const server = defineServer({
      service: 'lifecycle-cycle',
      title: 'Lifecycle Cycle',
      description: 'services cycle must fail fast',
      version: '1.0.0',
      database: false,
      loadConfig: () => ({}),
      services: () => ({
        a: { dependsOn: ['b'] },
        b: { dependsOn: ['a'] },
      }),
      routers: () => undefined,
    })

    await expect(startServer(server, { listen: false, runWorkers: false })).rejects.toThrow(
      LifecycleDependencyError,
    )
  })

  it('单元 init 抛错 → startServer 冒泡失败', async () => {
    const server = defineServer({
      service: 'lifecycle-init-error',
      title: 'Lifecycle Init Error',
      description: 'init error must reject',
      version: '1.0.0',
      database: false,
      loadConfig: () => ({}),
      services: () => ({
        broken: {
          init: () => {
            throw new Error('init boom')
          },
        },
      }),
      routers: () => undefined,
    })

    await expect(startServer(server, { listen: false, runWorkers: false })).rejects.toThrow('init boom')
  })
})
