import { describe, expect, it } from 'vitest'

import { defineServer } from './define-server.js'
import { SHUTDOWN_ORDER } from './shutdown.js'

import type { ModuleAssembly, ServerModule } from './module.js'
import type { DefineServerOptions, ErrorFactories, LoggerLike, ShutdownImplementations } from './types.js'
import type { ShutdownStepName } from './shutdown.js'

const P1_OPT_OUT = {
  context: false,
  response: false,
  cors: false,
  schema: false,
  'rate-limit': false,
  auth: false,
  openapi: false,
  database: false,
} as const

const DUMMY_ERRORS: ErrorFactories = {
  UserError: class extends Error {},
  SystemError: class extends Error {},
}

function createTestLog(): { log: LoggerLike; errors: unknown[] } {
  const errors: unknown[] = []
  const log: LoggerLike = {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: (obj) => {
      errors.push(obj)
    },
  }
  return { log, errors }
}

function createBaseOptions(overrides: Partial<DefineServerOptions> = {}): DefineServerOptions {
  return {
    serviceName: 'test',
    title: 'Test',
    description: 'Test service',
    errors: DUMMY_ERRORS,
    config: { loadConfig: () => ({ debug: false, port: 0 }) },
    modules: { ...P1_OPT_OUT },
    serverOptions: { port: 0, host: '127.0.0.1' },
    signal: false,
    createServices: () => ({}),
    registerRouters: () => undefined,
    ...overrides,
  }
}

function createRecordingShutdownModule(record: string[], throwOn?: ShutdownStepName): ServerModule {
  const createStep = (name: ShutdownStepName) => () => {
    record.push(name)
    if (name === throwOn) {
      throw new Error(`boom:${name}`)
    }
  }
  const shutdown: ShutdownImplementations = {
    stopProducers: createStep('stopProducers'),
    unsubscribeConfig: createStep('unsubscribeConfig'),
    disposeConfig: createStep('disposeConfig'),
    disposeServices: createStep('disposeServices'),
    disposeClients: createStep('disposeClients'),
    disposeRedis: createStep('disposeRedis'),
    disposeDb: createStep('disposeDb'),
  }
  return { name: 'env', shutdown }
}

describe('关闭 7 步', () => {
  it('顺序写死、beforeShutdown 在最前', async () => {
    const record: string[] = []
    const app = await defineServer(
      createBaseOptions({
        modules: { ...P1_OPT_OUT, env: createRecordingShutdownModule(record) } as ModuleAssembly,
        beforeShutdown: () => {
          record.push('beforeShutdown')
        },
      }),
    )
    await app.close()
    expect(record).toEqual(['beforeShutdown', ...SHUTDOWN_ORDER])
  })

  it('单步抛错不阻断后续，且聚合上报（不吞第一个错误）', async () => {
    const record: string[] = []
    const { log, errors } = createTestLog()
    const app = await defineServer(
      createBaseOptions({
        log,
        modules: { ...P1_OPT_OUT, env: createRecordingShutdownModule(record, 'disposeConfig') } as ModuleAssembly,
        beforeShutdown: () => {
          record.push('beforeShutdown')
          throw new Error('boom:beforeShutdown')
        },
      }),
    )
    await app.close()

    // disposeConfig 抛错后，4~7 步仍然执行
    expect(record).toEqual(['beforeShutdown', ...SHUTDOWN_ORDER])
    expect(errors).toHaveLength(1)
    const aggregated = errors[0] as { errors?: unknown[]; count?: number }
    expect(aggregated.count).toBe(2)
    expect(aggregated.errors).toHaveLength(2)
  })

  it('shutdown 选项整体覆盖默认关闭流程', async () => {
    const record: string[] = []
    const app = await defineServer(
      createBaseOptions({
        modules: { ...P1_OPT_OUT, env: createRecordingShutdownModule(record) } as ModuleAssembly,
        beforeShutdown: () => {
          record.push('beforeShutdown')
        },
        shutdown: () => {
          record.push('custom')
        },
      }),
    )
    await app.close()
    expect(record).toEqual(['custom'])
  })

  it('模块 hooks.beforeShutdown 生效（调用方选项优先）', async () => {
    const record: string[] = []
    const module: ServerModule = {
      name: 'env',
      hooks: {
        beforeShutdown: () => {
          record.push('module-before')
        },
      },
      shutdown: {
        stopProducers: () => {
          record.push('stopProducers')
        },
      },
    }
    const app = await defineServer(createBaseOptions({ modules: { ...P1_OPT_OUT, env: module } as ModuleAssembly }))
    await app.close()
    expect(record).toEqual(['module-before', 'stopProducers'])
  })

  it('默认 disposeServices 用 Promise.allSettled 释放 services（单服务抛错不影响其它）', async () => {
    let disposed = 0
    const app = await defineServer(
      createBaseOptions({
        createServices: () => ({
          a: {
            dispose: () => {
              disposed += 1
            },
          },
          b: {
            dispose: () => {
              disposed += 1
              throw new Error('service dispose failed')
            },
          },
        }),
      }),
    )
    await app.close()
    expect(disposed).toBe(2)
  })
})
