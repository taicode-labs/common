import { describe, expect, it } from 'vitest'

import { defineServer, startServer } from './entries.js'
import { runShutdown, SHUTDOWN_ORDER } from './shutdown.js'

import type { ShutdownHandles, ShutdownStepName } from './shutdown.js'
import type { LifecycleUnit } from './types.js'

/**
 * 关闭流程（设计 §7.3，固定三步）。
 *
 * `setup` 统一引导块上线后，框架不再持有 Redis / 数据库 / 外链客户端：资源在资源包里，
 * 凡实现 `LifecycleUnit` 的项随 `disposeLifecycleUnits` 逆序释放（**setup 资源包最后**）。
 *
 * 顺序写死在数组里：`stopProducers` → `unsubscribeConfig` → `disposeLifecycleUnits`；
 * 单步失败记录后**继续**，最后聚合上报。
 */

interface LogEntry {
  obj: unknown
  msg?: string
}

function createShutdownLog(): { entries: LogEntry[]; log: { error: (obj: unknown, msg?: string) => void } } {
  const entries: LogEntry[] = []
  return { entries, log: { error: (obj, msg) => entries.push({ obj, msg }) } }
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
    unsubscribeConfig: step('unsubscribeConfig'),
    disposeLifecycleUnits: step('disposeLifecycleUnits'),
  }
}

describe('SHUTDOWN_ORDER（设计 §7.3）', () => {
  it('固定三步且顺序不可变', () => {
    expect(SHUTDOWN_ORDER).toEqual([
      'stopProducers',
      'unsubscribeConfig',
      'disposeLifecycleUnits',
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

    await runShutdown(createRecordingHandles(record, 'unsubscribeConfig'), log)

    expect(record).toEqual([...SHUTDOWN_ORDER])
    const aggregate = entries.find((entry) => entry.msg === '[shutdown] completed with errors')
    expect(aggregate).toBeDefined()
    const payload = aggregate?.obj as { count: number; errors: unknown[] }
    expect(payload.count).toBe(1)
    expect(payload.errors).toHaveLength(1)
  })
})

describe('关闭流程集成（设计 §7.3）', () => {
  it('默认三步按序执行：disposer → lifecycle 逆序（setup 资源包最后释放）', async () => {
    const calls: string[] = []

    const server = defineServer({
      service: 'shutdown-integration',
      title: 'Shutdown Integration',
      description: 'shutdown integration',
      version: '1.0.0',
      // 资源包里的 LifecycleUnit：dispose 发生在 services / middlewares 之后
      setup: (): { database: LifecycleUnit } => ({
        database: {
          dispose: () => {
            calls.push('disposeDatabase')
          },
        },
      }),
      loadConfig: () => ({}),
      services: (ctx) => {
        ctx.disposer.addDisposer(() => {
          calls.push('stopProducers')
        })
        ctx.onConfigChange(() => undefined)
        return {
          a: {
            dispose: () => {
              calls.push('disposeLifecycleUnits')
            },
          },
        }
      },
      routers: () => undefined,
    })

    const app = await startServer(server, { listen: false, runWorkers: false })
    await app.close()

    expect(calls).toEqual(['stopProducers', 'disposeLifecycleUnits', 'disposeDatabase'])
  })

  it('StartServerOptions.shutdown 整体覆盖默认关闭流程', async () => {
    const calls: string[] = []
    const server = defineServer({
      service: 'shutdown-override',
      title: 'Shutdown Override',
      description: 'shutdown override',
      version: '1.0.0',
      setup: () => ({}),
      loadConfig: () => ({}),
      services: () => ({
        a: {
          dispose: () => {
            calls.push('default-dispose')
          },
        },
      }),
      routers: () => undefined,
    })

    const app = await startServer(server, {
      listen: false,
      runWorkers: false,
      shutdown: async () => {
        calls.push('custom')
      },
    })
    await app.close()

    expect(calls).toEqual(['custom'])
  })
})
