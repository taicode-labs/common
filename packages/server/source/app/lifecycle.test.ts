import { describe, expect, it } from 'vitest'

import { defineServer, startServer } from './entries.js'
import { buildDisposeOrder, initServiceUnits, serviceUnitName } from './lifecycle.js'

/**
 * 生命周期（N1 §4）。
 *
 * - **每个阶段一个 `Disposer`**（`ctx.disposer`）：创建处注册释放，关闭时按阶段逆序 flush；
 * - **`services` 额外有逐单元生命周期**：按**对象声明序** `init` / **逆序** `dispose`；
 * - services 阶段内部：先 flush 自己的 `disposer`，再逐单元 `dispose`；
 * - **没有 `dependsOn`**（`services` 的 ctx 没有 `services` 字段，编译期禁止互依）；
 * - 单元名 = **对象键**。
 */

describe('init / dispose 顺序：声明序 / 逆序（N1 §4 / §5）', () => {
  it('init：services 按对象声明序', async () => {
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

    await initServiceUnits({ services })

    expect(calls).toEqual(['init:ledger', 'init:repository', 'init:mailer'])
  })

  it('dispose：services 按声明序逆序', async () => {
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

    for (const step of buildDisposeOrder({ services })) {
      await step()
    }

    expect(calls).toEqual(['dispose:repository', 'dispose:ledger'])
  })

  it('不是 ServiceUnit 的值照样能放（框架只检测 init / dispose 是否为函数）', async () => {
    const calls: string[] = []
    const services = {
      plain: { hello: 'world' },
      lifecycle: {
        init: () => {
          calls.push('init:lifecycle')
        },
      },
    }

    await initServiceUnits({ services })

    expect(calls).toEqual(['init:lifecycle'])
  })

  it('单元名 = 对象键', () => {
    expect(serviceUnitName('ledger')).toBe('ledger')
    expect(serviceUnitName('repository')).toBe('repository')
  })
})

describe('startServer 集成：声明序 init / 逆序 dispose', () => {
  it('services 声明序 init；中间件按数组序注册但不参与生命周期；close 时 services 逆序 dispose', async () => {
    const calls: string[] = []
    const server = defineServer({
      app: { service: 'lifecycle-integration', title: 'Lifecycle Integration', version: '1.0.0' },
      resources: () => ({}),
      config: () => ({}),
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
          register: () => {
            calls.push('register:m1')
          },
        },
        {
          name: 'm2',
          register: () => {
            calls.push('register:m2')
          },
        },
      ],
      routers: () => undefined,
    })

    const app = await startServer(server, { listen: false })
    expect(calls).toEqual(['init:ledger', 'init:repository', 'init:mailer', 'register:m1', 'register:m2'])

    await app.close()
    expect(calls).toEqual([
      'init:ledger',
      'init:repository',
      'init:mailer',
      'register:m1',
      'register:m2',
      'dispose:mailer',
      'dispose:repository',
      'dispose:ledger',
    ])
  })

  it('单元 init 抛错 → startServer 冒泡失败', async () => {
    const server = defineServer({
      app: { service: 'lifecycle-init-error', title: 'Lifecycle Init Error', version: '1.0.0' },
      resources: () => ({}),
      config: () => ({}),
      services: () => ({
        broken: {
          init: () => {
            throw new Error('init boom')
          },
        },
      }),
      middlewares: () => [],
      routers: () => undefined,
    })

    await expect(startServer(server, { listen: false })).rejects.toThrow('init boom')
  })
})
