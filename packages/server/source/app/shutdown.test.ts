import { describe, expect, it } from 'vitest'

import { defineServer, startServer } from './entries.js'
import { runShutdown, SHUTDOWN_ORDER } from './shutdown.js'

import type { ShutdownHandles, ShutdownStepName } from './shutdown.js'

/**
 * 关闭流程（N1 §5，固定两步）。
 *
 * 新口径下框架不再持有 Redis / 数据库 / 外链客户端（都在 `resources` 里，由各仓自行构造；
 * 需要释放时放 `services` 单元）；配置失效通道已删除。
 *
 * 顺序写死在数组里：`stopProducers` → `disposeServices`；单步失败记录后**继续**，最后聚合上报。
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
    stopProducers: step('stopProducers'),
    disposeServices: step('disposeServices'),
  }
}

describe('SHUTDOWN_ORDER', () => {
  it('固定两步且顺序不可变', () => {
    expect(SHUTDOWN_ORDER).toEqual(['stopProducers', 'disposeServices'])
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

    await runShutdown(createRecordingHandles(record, 'stopProducers'), log)

    expect(record).toEqual([...SHUTDOWN_ORDER])
    const aggregate = entries.find((entry) => entry.msg === '[shutdown] completed with errors')
    expect(aggregate).toBeDefined()
    const payload = aggregate?.obj as { count: number; errors: unknown[] }
    expect(payload.count).toBe(1)
    expect(payload.errors).toHaveLength(1)
  })
})

describe('关闭流程集成', () => {
  it('默认两步按序执行：disposer → services 逆序', async () => {
    const calls: string[] = []

    const server = defineServer({
      app: { service: 'shutdown-integration', title: 'Shutdown Integration', version: '1.0.0' },
      resources: () => ({ database: { dispose: () => calls.push('disposeResource') } }),
      config: () => ({}),
      services: (ctx) => {
        ctx.disposer.addDisposer(() => {
          calls.push('stopProducers')
        })
        return {
          a: {
            dispose: () => {
              calls.push('disposeServiceA')
            },
          },
          b: {
            dispose: () => {
              calls.push('disposeServiceB')
            },
          },
        }
      },
      middlewares: () => [],
      routers: () => undefined,
    })

    const app = await startServer(server, { listen: false })
    await app.close()

    // 资源不在生命周期内（框架只管 services）
    expect(calls).toEqual(['stopProducers', 'disposeServiceB', 'disposeServiceA'])
  })

  it('StartServerOptions.shutdown 整体覆盖默认关闭流程', async () => {
    const calls: string[] = []
    const server = defineServer({
      app: { service: 'shutdown-override', title: 'Shutdown Override', version: '1.0.0' },
      resources: () => ({}),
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

    expect(calls).toEqual(['custom'])
  })
})
