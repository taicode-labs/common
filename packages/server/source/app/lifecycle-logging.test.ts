import { describe, expect, it, vi } from 'vitest'

import { defineServer } from './define-server.js'
import {
  buildDisposeOrder,
  initLifecycleUnits,
  LIFECYCLE_PHASE_DISPOSE,
  LIFECYCLE_PHASE_INIT,
  MIDDLEWARES_STAGE,
  middlewareUnitName,
  SERVICES_STAGE,
  validateLifecycleDependencies,
} from './lifecycle.js'
import { startServer } from './start-server.js'
import { createRecordingLogger } from './test-support.js'

import type { LifecycleUnitLogFields } from './lifecycle.js'
import type { LogEntry, RecordingLogger } from './test-support.js'
import type { LifecycleUnit, MiddlewareUnit } from './types.js'

/**
 * 中间件名字正式化 + 逐单元日志（设计 §4.2 / §7.1 / §10-12）。
 *
 * - **注册期**：每个中间件注册后打一条 `debug`，带 `{ service, unit, stage: 'middlewares' }`。
 * - **init / dispose**：逐单元 `debug`（开始 / 完成），失败 `error`；带 `{ service, unit, stage, phase }`。
 * - **有效名字**（§4.1 确定性退路）：`unit.name ?? '<service>:middleware[<index>]'`（`services` 用对象键）。
 *
 * 分两层验证：
 * 1. **单元层**：直接调 `initLifecycleUnits` / `buildDisposeOrder`，注入记录型 logger（`createRecordingLogger`）。
 * 2. **真路径**：`startServer(server, { listen: false })` 走完整装配；把框架 logger 的写入流接到
 *    捕获数组（mock `./core/logging.js` 的 `createLoggerOptions`），再按字段断言。
 */

// ── 单元层：记录型 logger ────────────────────────────────────────

/** 按相位 / 阶段 / 消息片段挑出 `unit` 列表（保序） */
function unitsOf(log: RecordingLogger, phase: string, stage: string, messagePart: string): string[] {
  return log.entries
    .filter((entry: LogEntry) => entry.level === 'debug' && entry.msg?.includes(messagePart) === true)
    .map((entry: LogEntry) => entry.obj as LifecycleUnitLogFields)
    .filter((fields: LifecycleUnitLogFields) => fields.phase === phase && fields.stage === stage)
    .map((fields: LifecycleUnitLogFields) => fields.unit)
}

function expectServiceField(log: RecordingLogger, service: string): void {
  const fields = log.entries
    .filter((entry: LogEntry) => entry.level === 'debug')
    .map((entry: LogEntry) => entry.obj as LifecycleUnitLogFields)
  expect(fields.length).toBeGreaterThan(0)
  for (const field of fields) {
    expect(field.service).toBe(service)
  }
}

describe('逐单元日志：init / dispose（设计 §7.1）', () => {
  it('init 逐单元 debug：显式 name 与退路 `<service>:middleware[index]` 都带得到', async () => {
    const log = createRecordingLogger()
    const services: Record<string, unknown> = {
      alpha: { init: (): void => undefined } satisfies LifecycleUnit,
    }
    const middlewares: MiddlewareUnit[] = [
      {
        name: 'named',
        init: (): void => undefined,
        handle: () => Promise.resolve(),
      },
      {
        // 未命名 → 退路名字
        init: (): void => undefined,
        handle: () => Promise.resolve(),
      },
    ]
    const validation = validateLifecycleDependencies({ service: 'svc', services, middlewares })

    await initLifecycleUnits({
      service: 'svc',
      log,
      services,
      serviceOrder: validation.serviceOrder,
      middlewares,
    })

    expect(unitsOf(log, LIFECYCLE_PHASE_INIT, SERVICES_STAGE, 'start')).toEqual(['alpha'])
    expect(unitsOf(log, LIFECYCLE_PHASE_INIT, SERVICES_STAGE, 'done')).toEqual(['alpha'])
    expect(unitsOf(log, LIFECYCLE_PHASE_INIT, MIDDLEWARES_STAGE, 'start')).toEqual([
      'named',
      'svc:middleware[1]',
    ])
    expect(unitsOf(log, LIFECYCLE_PHASE_INIT, MIDDLEWARES_STAGE, 'done')).toEqual([
      'named',
      'svc:middleware[1]',
    ])
    expectServiceField(log, 'svc')
    // 退路格式：`<service>:middleware[<index>]`
    expect(middlewareUnitName('svc', {}, 3)).toBe('svc:middleware[3]')
  })

  it('dispose 逐单元 debug：中间件数组逆序，位次仍按原数组序号命名', async () => {
    const log = createRecordingLogger()
    const services: Record<string, unknown> = {
      alpha: { dispose: (): void => undefined } satisfies LifecycleUnit,
    }
    const middlewares: MiddlewareUnit[] = [
      { name: 'named', dispose: (): void => undefined, handle: () => Promise.resolve() },
      { dispose: (): void => undefined, handle: () => Promise.resolve() },
    ]

    const steps = buildDisposeOrder({ service: 'svc', log, services, serviceOrder: ['alpha'], middlewares })
    for (const step of steps) {
      await step()
    }

    // 关闭序：中间件数组逆序 → services 逆序
    expect(unitsOf(log, LIFECYCLE_PHASE_DISPOSE, MIDDLEWARES_STAGE, 'start')).toEqual([
      'svc:middleware[1]',
      'named',
    ])
    expect(unitsOf(log, LIFECYCLE_PHASE_DISPOSE, SERVICES_STAGE, 'start')).toEqual(['alpha'])
    expectServiceField(log, 'svc')
  })

  it('单元 init 抛错 → 逐单元 error（带 unit / stage / phase）后重新抛出', async () => {
    const log = createRecordingLogger()
    const middlewares: MiddlewareUnit[] = [
      {
        name: 'boom',
        init: () => {
          throw new Error('init boom')
        },
        handle: () => Promise.resolve(),
      },
    ]

    await expect(
      initLifecycleUnits({ service: 'svc', log, services: {}, serviceOrder: [], middlewares }),
    ).rejects.toThrow('init boom')

    const failure = log.entries.find((entry: LogEntry) => entry.level === 'error')
    expect(failure).toBeDefined()
    const fields = failure?.obj as LifecycleUnitLogFields & { error?: unknown }
    expect(fields.unit).toBe('boom')
    expect(fields.stage).toBe(MIDDLEWARES_STAGE)
    expect(fields.phase).toBe(LIFECYCLE_PHASE_INIT)
    expect((fields.error as Error).message).toBe('init boom')
  })

  it('不传 logger → 生命周期函数照常工作（纯函数式调用不发日志）', async () => {
    const calls: string[] = []
    const middlewares: MiddlewareUnit[] = [
      {
        handle: () => Promise.resolve(),
        init: () => {
          calls.push('init')
        },
      },
    ]

    await initLifecycleUnits({ services: {}, serviceOrder: [], middlewares })

    expect(calls).toEqual(['init'])
  })
})

// ── 真路径：`startServer` 走完整装配，捕获框架 logger 写入 ────────

const captured = vi.hoisted(() => ({ lines: [] as string[] }))

vi.mock('./core/logging.js', () => ({
  LOG_REDACT_PATHS: [],
  // 把 pino 的目标流换成捕获数组（level=debug，否则逐单元 debug 不会落盘）
  createLoggerOptions: () => ({
    level: 'debug',
    stream: {
      write: (chunk: string): void => {
        captured.lines.push(chunk)
      },
    },
  }),
}))

interface CapturedRecord {
  level?: number
  msg?: string
  service?: string
  unit?: string
  stage?: string
  phase?: string
}

function capturedRecords(): CapturedRecord[] {
  return captured.lines
    .join('')
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as CapturedRecord)
}

/** 按字段匹配捕获到的记录（pino 还会加 `time` / `pid` 等，故只比关键字段） */
function matchRecords(records: CapturedRecord[], match: Partial<CapturedRecord>): CapturedRecord[] {
  return records.filter((record) =>
    Object.entries(match).every(([key, value]) => (record as Record<string, unknown>)[key] === value),
  )
}

describe('startServer 真路径：注册 / init / dispose 逐单元日志（设计 §4.2 / §7.1）', () => {
  it('中间件注册、init、dispose 的日志都能拿到名字；未命名用退路', async () => {
    captured.lines.length = 0

    const server = defineServer({
      service: 'logging-svc',
      title: 'Logging Service',
      description: '逐单元日志',
      version: '1.0.0',
      database: false,
      loadConfig: () => ({}),
      services: () => ({
        alpha: {
          init: (): void => undefined,
          dispose: (): void => undefined,
        } satisfies LifecycleUnit,
      }),
      middlewares: () => [
        {
          name: 'named',
          handle: (_input, next) => next(),
          init: (): void => undefined,
          dispose: (): void => undefined,
        },
        {
          // 未命名 → 退路 `logging-svc:middleware[1]`
          handle: (_input, next) => next(),
          init: (): void => undefined,
          dispose: (): void => undefined,
        },
      ],
      routers: () => undefined,
    })

    const app = await startServer(server, { listen: false, runWorkers: false })
    await app.close()

    const records = capturedRecords()

    // 注册期：字段 `{ service, unit, stage }`，未命名走退路
    const registered = matchRecords(records, { msg: '[middleware] registered' })
    expect(matchRecords(registered, { unit: 'named', stage: MIDDLEWARES_STAGE }).length).toBe(1)
    expect(matchRecords(registered, { unit: 'logging-svc:middleware[1]', stage: MIDDLEWARES_STAGE }).length).toBe(1)
    expect(matchRecords(registered, { service: 'logging-svc' }).length).toBe(2)

    // init：services + middlewares 两个阶段都有逐单元 debug（带 `phase: 'init'`）
    expect(matchRecords(records, { unit: 'alpha', stage: SERVICES_STAGE, phase: LIFECYCLE_PHASE_INIT }).length).toBeGreaterThan(0)
    expect(matchRecords(records, { unit: 'named', stage: MIDDLEWARES_STAGE, phase: LIFECYCLE_PHASE_INIT }).length).toBeGreaterThan(0)
    expect(matchRecords(records, { unit: 'logging-svc:middleware[1]', stage: MIDDLEWARES_STAGE, phase: LIFECYCLE_PHASE_INIT }).length).toBeGreaterThan(0)

    // dispose：中间件逆序 + services 逆序，逐单元 debug
    expect(matchRecords(records, { unit: 'alpha', stage: SERVICES_STAGE, phase: LIFECYCLE_PHASE_DISPOSE }).length).toBeGreaterThan(0)
    expect(matchRecords(records, { unit: 'named', stage: MIDDLEWARES_STAGE, phase: LIFECYCLE_PHASE_DISPOSE }).length).toBeGreaterThan(0)
    expect(matchRecords(records, { unit: 'logging-svc:middleware[1]', stage: MIDDLEWARES_STAGE, phase: LIFECYCLE_PHASE_DISPOSE }).length).toBeGreaterThan(0)
  })
})
