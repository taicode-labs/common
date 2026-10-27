import { describe, expect, it } from 'vitest'

import { defineServer, startServer } from './entries.js'
import {
  buildDisposeOrder,
  initLifecycleUnits,
  middlewareUnitName,
  serviceUnitName,
} from './lifecycle.js'

import type { MiddlewareUnit } from './types.js'

/**
 * 生命周期（设计 §4.1 / D8）
 *
 * - **`services` 之间不得相互依赖**：`dependsOn` 已移除，顺序语义只有「对象声明序 / 数组序」。
 * - 有效名字退路：`services` 用对象键、`middlewares` 用 `<service>:middleware[index]`。
 */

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

describe('startServer 集成：声明序 / 逆序 dispose', () => {
  it('services 声明序 init、中间件数组序 init；close 时统一逆序 dispose', async () => {
    const calls: string[] = []
    const server = defineServer({
      service: 'lifecycle-integration',
      title: 'Lifecycle Integration',
      description: 'lifecycle integration',
      version: '1.0.0',
      setup: () => ({}),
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

  it('单元 init 抛错 → startServer 冒泡失败', async () => {
    const server = defineServer({
      service: 'lifecycle-init-error',
      title: 'Lifecycle Init Error',
      description: 'init error must reject',
      version: '1.0.0',
      setup: () => ({}),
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
