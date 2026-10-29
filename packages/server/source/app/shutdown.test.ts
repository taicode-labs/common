import { describe, expect, it } from 'vitest'

import { defineServer, startServer } from './entries.js'
import { runShutdown, SHUTDOWN_ORDER } from './shutdown.js'

import type { ShutdownHandles, ShutdownStepName } from './shutdown.js'

/**
 * 关闭流程（N1 §5，固定六步）。
 *
 * `disposer` 是所有槽位 ctx 的标配：每个阶段一个 `Disposer`，创建处注册释放。
 * 关闭时按阶段**逆序 flush**：`routers → middlewares → services → config → resources`；
 * services 阶段内部先 flush 自己的 disposer，再逐单元逆序 `dispose`。
 *
 * 顺序写死在数组里；单步失败记录后**继续**，最后聚合上报。
 */

interface LogEntry {
  obj: unknown
  msg?: string
}

function createShutdownLog(): { entries: LogEntry[]; log: { error: (obj: unknown, msg?: string) => void } } {
  const entries: LogEntry[] = []
  return { entries, log: { error: (obj, msg) => void entries.push({ obj, msg }) } }
}

function createRecordingHandles(record: string[], throwOn?: ShutdownStepName): ShutdownHandles {
  const step = (name: ShutdownStepName) => () => {
    record.push(name)
    if (name === throwOn) {
      throw new Error(`boom:${name}`)
    }
  }
  return {
    flushRouters: step('flushRouters'),
    flushMiddlewares: step('flushMiddlewares'),
    flushServices: step('flushServices'),
    disposeServices: step('disposeServices'),
    flushConfig: step('flushConfig'),
    flushResources: step('flushResources'),
  }
}

describe('SHUTDOWN_ORDER', () => {
  it('固定六步且顺序不可变：阶段逆序 flush，services 内部先 flush 再逐单元 dispose', () => {
    expect(SHUTDOWN_ORDER).toEqual([
      'flushRouters',
      'flushMiddlewares',
      'flushServices',
      'disposeServices',
      'flushConfig',
      'flushResources',
    ])
  })
})

describe('runShutdown', () => {
  it('按固定序执行全部步骤', async () => {
    const record: string[] = []
    const { log } = createShutdownLog()

    await runShutdown(createRecordingHandles(record), log)

    expect(record).toEqual([...SHUTDOWN_ORDER])
  })

  it('单步抛错不阻断后续，并聚合上报', async () => {
    const record: string[] = []
    const { entries, log } = createShutdownLog()

    await runShutdown(createRecordingHandles(record, 'flushRouters'), log)

    expect(record).toEqual([...SHUTDOWN_ORDER])
    const aggregate = entries.find((entry) => entry.msg === '[shutdown] completed with errors')
    expect(aggregate).toBeDefined()
    const payload = aggregate?.obj as { count: number; errors: unknown[] }
    expect(payload.count).toBe(1)
    expect(payload.errors).toHaveLength(1)
  })
})

describe('关闭流程集成', () => {
  it('各阶段 disposer 按阶段逆序执行：routers → middlewares → services → config → resources', async () => {
    const calls: string[] = []

    const server = defineServer({
      app: { service: 'shutdown-stages', title: 'Shutdown Stages', version: '1.0.0' },
      resources: (ctx) => {
        ctx.disposer.add(() => {
          calls.push('flushResources')
        })
        return {}
      },
      config: (ctx) => {
        ctx.disposer.add(() => {
          calls.push('flushConfig')
        })
        return {}
      },
      services: (ctx) => {
        ctx.disposer.add(() => {
          calls.push('flushServices')
        })
        return {
          a: {
            dispose: () => {
              calls.push('disposeServiceA')
            },
          },
        }
      },
      middlewares: (ctx) => {
        ctx.disposer.add(() => {
          calls.push('flushMiddlewares')
        })
        return []
      },
      routers: (ctx) => {
        ctx.disposer.add(() => {
          calls.push('flushRouters')
        })
      },
    })

    const app = await startServer(server, { listen: false })
    await app.close()

    expect(calls).toEqual([
      'flushRouters',
      'flushMiddlewares',
      'flushServices',
      'disposeServiceA',
      'flushConfig',
      'flushResources',
    ])
  })

  it('阶段内多个 disposer 按**逆注册序**（LIFO）执行', async () => {
    const calls: string[] = []

    const server = defineServer({
      app: { service: 'shutdown-lifo', title: 'Shutdown LIFO', version: '1.0.0' },
      resources: (ctx) => {
        // 先建 A，再建 B（B 可能依赖 A）→ 关闭时先 B 后 A
        ctx.disposer.add(() => {
          calls.push('disposeA')
        })
        ctx.disposer.add(() => {
          calls.push('disposeB')
        })
        return {}
      },
      config: () => ({}),
      services: () => ({}),
      middlewares: () => [],
      routers: () => undefined,
    })

    const app = await startServer(server, { listen: false })
    await app.close()

    expect(calls).toEqual(['disposeB', 'disposeA'])
  })

  it('某个 disposer 抛错不影响同阶段其它 disposer（且 `close()` 不抛）', async () => {
    const calls: string[] = []

    const server = defineServer({
      app: { service: 'shutdown-disposer-error', title: 'Shutdown Disposer Error', version: '1.0.0' },
      resources: (ctx) => {
        ctx.disposer.add(() => {
          calls.push('disposeA')
        })
        ctx.disposer.add(() => {
          calls.push('disposeB:throw')
          throw new Error('disposer boom')
        })
        ctx.disposer.add(() => {
          calls.push('disposeC')
        })
        return {}
      },
      config: () => ({}),
      services: () => ({}),
      middlewares: () => [],
      routers: () => undefined,
    })

    const app = await startServer(server, { listen: false })

    await expect(app.close()).resolves.toBeUndefined()
    // LIFO：C → B（抛错）→ A；B 的错误不阻断 A
    expect(calls).toEqual(['disposeC', 'disposeB:throw', 'disposeA'])
  })

  it('未注册任何 disposer 时无操作：关闭照常完成', async () => {
    const calls: string[] = []

    const server = defineServer({
      app: { service: 'shutdown-empty', title: 'Shutdown Empty', version: '1.0.0' },
      resources: () => ({}),
      config: () => ({}),
      services: () => ({
        a: {
          dispose: () => {
            calls.push('disposeServiceA')
          },
        },
      }),
      middlewares: () => [],
      routers: () => undefined,
    })

    const app = await startServer(server, { listen: false })

    await expect(app.close()).resolves.toBeUndefined()
    expect(calls).toEqual(['disposeServiceA'])
  })

  it('StartServerOptions.shutdown 整体覆盖默认关闭流程', async () => {
    const calls: string[] = []
    const server = defineServer({
      app: { service: 'shutdown-override', title: 'Shutdown Override', version: '1.0.0' },
      resources: (ctx) => {
        ctx.disposer.add(() => {
          calls.push('flushResources')
        })
        return {}
      },
      config: () => ({}),
      services: () => ({
        a: {
          dispose: () => {
            calls.push('default-dispose')
          },
        },
      }),
      middlewares: () => [],
      routers: () => undefined,
    })

    const app = await startServer(server, {
      listen: false,
      shutdown: async (ctx) => {
        expect(ctx.app).toBeDefined()
        expect(ctx.services).toBeDefined()
        calls.push('custom')
      },
    })
    await app.close()

    // 整体覆盖：默认六步（含各阶段 flush）都不执行
    expect(calls).toEqual(['custom'])
  })
})
