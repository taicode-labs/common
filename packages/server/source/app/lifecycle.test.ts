import { describe, expect, it } from 'vitest'

import { defineServer, startServer } from './entries.js'
import { SERVICE_DEPENDENCY_NOT_ALLOWED, SystemError } from './errors.js'
import {
  assertNoUnitDependencies,
  buildDisposeOrder,
  initLifecycleUnits,
  MIDDLEWARES_STAGE,
  middlewareUnitName,
  SERVICES_STAGE,
  serviceUnitName,
} from './lifecycle.js'

import type { MiddlewareUnit } from './types.js'

/**
 * 装配期守卫与生命周期（设计 §4.1 / §5.3 / D8）。
 *
 * - **`services` 之间不得相互依赖**：`dependsOn` 已移除，顺序语义只有「对象声明序 / 数组序」。
 * - **守卫** `assertNoUnitDependencies`：`services` 与 `middlewares` 同为一条规则，任一单元带
 *   非空 `dependsOn` 即 fail-fast（抛 `SystemError('SERVICE_DEPENDENCY_NOT_ALLOWED')`）。
 * - 有效名字退路：`services` 用对象键、`middlewares` 用 `<service>:middleware[index]`。
 */

function captureError(run: () => unknown): unknown {
  try {
    run()
    return undefined
  } catch (error) {
    return error
  }
}

async function captureErrorAsync(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run()
    return undefined
  } catch (error) {
    return error
  }
}

/** 断言抛出的确为装配期守卫错误（`SystemError`）且提示语直白 */
function expectDependencyNotAllowed(error: unknown): SystemError {
  expect(SystemError.is(error)).toBe(true)
  const typed = error as SystemError
  expect(typed.type).toBe(SERVICE_DEPENDENCY_NOT_ALLOWED)
  expect(typed.message).toContain('不允许相互依赖')
  return typed
}

describe('装配期守卫：单元不得声明 dependsOn（设计 §5.1 / §5.3）', () => {
  it('services 单元带 dependsOn → fail-fast（甩 JS / as any）', () => {
    const error = captureError(() =>
      assertNoUnitDependencies({
        service: 'svc',
        stage: SERVICES_STAGE,
        units: [{ name: 'ledger', unit: { dependsOn: ['repository'] } }],
      }),
    )

    const typed = expectDependencyNotAllowed(error)
    expect(typed.message).toContain('svc')
    expect(typed.message).toContain(SERVICES_STAGE)
    expect(typed.message).toContain('ledger')
  })

  it('middlewares 单元带 dependsOn → fail-fast（同一条规则、同一个实现）', () => {
    const error = captureError(() =>
      assertNoUnitDependencies({
        service: 'svc',
        stage: MIDDLEWARES_STAGE,
        units: [{ name: 'm', unit: { dependsOn: ['x'] } }],
      }),
    )

    const typed = expectDependencyNotAllowed(error)
    expect(typed.message).toContain(MIDDLEWARES_STAGE)
    expect(typed.message).toContain('m')
  })

  it('未声明 dependsOn 的单元通过守卫（空数组同样放行）', () => {
    expect(() =>
      assertNoUnitDependencies({
        service: 'svc',
        stage: SERVICES_STAGE,
        units: [
          { name: 'a', unit: {} },
          { name: 'b', unit: { name: 'b', init: (): void => undefined } },
          { name: 'c', unit: { dependsOn: [] } },
        ],
      }),
    ).not.toThrow()
  })
})

describe('init / dispose 顺序：声明序 / 逆序（设计 §4.1 / §7.3）', () => {
  it('init：services 按对象声明序 → middlewares 按数组序', async () => {
    const calls: string[] = []
    const services = {
      ledger: {
        init: () => {
          calls.push('init:ledger')
        },
      },
      repository: {
        init: () => {
          calls.push('init:repository')
        },
      },
      mailer: {
        init: () => {
          calls.push('init:mailer')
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

    await initLifecycleUnits({ services, middlewares })

    expect(calls).toEqual(['init:ledger', 'init:repository', 'init:mailer', 'init:m1', 'init:m2'])
  })

  it('dispose：middlewares 数组逆序 → services 声明序逆序', async () => {
    const calls: string[] = []
    const services = {
      ledger: {
        dispose: () => {
          calls.push('dispose:ledger')
        },
      },
      repository: {
        dispose: () => {
          calls.push('dispose:repository')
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

    const steps = buildDisposeOrder({ services, middlewares })
    for (const step of steps) {
      await step()
    }

    expect(calls).toEqual(['dispose:m2', 'dispose:m1', 'dispose:repository', 'dispose:ledger'])
  })

  it('有效名字退路：services 用对象键（或显式 name），middlewares 用 <service>:middleware[index]', () => {
    expect(serviceUnitName({}, 'ledger')).toBe('ledger')
    expect(serviceUnitName({ name: 'alpha' }, 'ledger')).toBe('alpha')
    expect(middlewareUnitName('svc', {}, 3)).toBe('svc:middleware[3]')
    expect(middlewareUnitName('svc', { name: 'named' }, 1)).toBe('named')
  })
})

describe('startServer 集成：声明序 / 逆序 dispose 与装配期守卫', () => {
  it('services 声明序 init、中间件数组序 init；close 时统一逆序 dispose', async () => {
    const calls: string[] = []
    const server = defineServer({
      service: 'lifecycle-integration',
      title: 'Lifecycle Integration',
      description: 'lifecycle integration',
      version: '1.0.0',
      database: false,
      loadConfig: () => ({}),
      services: () => ({
        ledger: {
          init: () => {
            calls.push('init:ledger')
          },
          dispose: () => {
            calls.push('dispose:ledger')
          },
        },
        repository: {
          init: () => {
            calls.push('init:repository')
          },
          dispose: () => {
            calls.push('dispose:repository')
          },
        },
        mailer: {
          init: () => {
            calls.push('init:mailer')
          },
          dispose: () => {
            calls.push('dispose:mailer')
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
    expect(calls).toEqual(['init:ledger', 'init:repository', 'init:mailer', 'init:m1', 'init:m2'])

    await app.close()
    expect(calls).toEqual([
      'init:ledger',
      'init:repository',
      'init:mailer',
      'init:m1',
      'init:m2',
      'dispose:m2',
      'dispose:m1',
      'dispose:mailer',
      'dispose:repository',
      'dispose:ledger',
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

    const error = await captureErrorAsync(() => startServer(server, { listen: false, runWorkers: false }))
    expectDependencyNotAllowed(error)
  })

  it('service 声明 dependsOn → startServer fail-fast', async () => {
    const server = defineServer({
      service: 'lifecycle-service-dependency',
      title: 'Lifecycle Service Dependency',
      description: 'services must not depend on each other',
      version: '1.0.0',
      database: false,
      loadConfig: () => ({}),
      services: () => ({
        ledger: { dependsOn: ['repository'] },
        repository: {},
      }),
      routers: () => undefined,
    })

    const error = await captureErrorAsync(() => startServer(server, { listen: false, runWorkers: false }))
    expectDependencyNotAllowed(error)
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
