import { describe, expect, it, vi } from 'vitest'
import { Disposer } from '@taicode/common-base'

import { defineServer, startServer } from './entries.js'
import {
  buildDisposeOrder,
  disposeStage,
  initServiceUnits,
  LIFECYCLE_PHASE_DISPOSE,
  LIFECYCLE_PHASE_INIT,
  MIDDLEWARES_LOG_STAGE,
  middlewareUnitName,
  RESOURCES_STAGE,
  SERVICES_STAGE,
  serviceUnitName,
} from './lifecycle.js'
import { createRecordingLogger } from './test-support.js'

import type { LifecycleUnitLogFields } from './lifecycle.js'
import type { LogEntry, RecordingLogger } from './test-support.js'

/**
 * 逐单元日志。
 *
 * - **注册期**：每个中间件注册后打一条 `debug`，带 `{ service, unit, stage: 'middlewares' }`；
 * - **init / dispose**：逐单元 `debug`（开始 / 完成），失败 `error`；带 `{ service, unit, stage, phase }`；
 * - **阶段 flush**：`disposeStage` 每阶段一条 `debug`（`unit` = 阶段名）；
 * - 中间件名字：`unit.name ?? '<service>:middleware[<index>]'`；services 用对象键。
 *
 * 分两层验证：
 * 1. **单元层**：直接调 `initServiceUnits` / `buildDisposeOrder`，注入记录型 logger；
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

describe('逐单元日志：init / dispose', () => {
  it('init 逐单元 debug：单元名 = 对象键', async () => {
    const log = createRecordingLogger()
    const services: Record<string, unknown> = {
      alpha: { init: (): void => undefined },
      beta: { init: (): void => undefined },
    }

    await initServiceUnits({ service: 'svc', log, services })

    expect(unitsOf(log, LIFECYCLE_PHASE_INIT, SERVICES_STAGE, 'start')).toEqual(['alpha', 'beta'])
    expect(unitsOf(log, LIFECYCLE_PHASE_INIT, SERVICES_STAGE, 'done')).toEqual(['alpha', 'beta'])
    expectServiceField(log, 'svc')
    expect(serviceUnitName('alpha')).toBe('alpha')
  })

  it('dispose 逐单元 debug：声明序逆序', async () => {
    const log = createRecordingLogger()
    const services: Record<string, unknown> = {
      alpha: { dispose: (): void => undefined },
      beta: { dispose: (): void => undefined },
    }

    for (const step of buildDisposeOrder({ service: 'svc', log, services })) {
      await step()
    }

    expect(unitsOf(log, LIFECYCLE_PHASE_DISPOSE, SERVICES_STAGE, 'start')).toEqual(['beta', 'alpha'])
    expectServiceField(log, 'svc')
  })

  it('单元 init 抛错 → 逐单元 error（带 unit / stage / phase）后重新抛出', async () => {
    const log = createRecordingLogger()
    const services: Record<string, unknown> = {
      boom: {
        init: () => {
          throw new Error('init boom')
        },
      },
    }

    await expect(initServiceUnits({ service: 'svc', log, services })).rejects.toThrow('init boom')

    const failure = log.entries.find((entry: LogEntry) => entry.level === 'error')
    expect(failure).toBeDefined()
    const fields = failure?.obj as LifecycleUnitLogFields & { error?: unknown }
    expect(fields.unit).toBe('boom')
    expect(fields.stage).toBe(SERVICES_STAGE)
    expect(fields.phase).toBe(LIFECYCLE_PHASE_INIT)
    expect((fields.error as Error).message).toBe('init boom')
  })

  it('不传 logger → 生命周期函数照常工作（纯函数式调用不发日志）', async () => {
    const calls: string[] = []
    const services: Record<string, unknown> = {
      alpha: {
        init: () => {
          calls.push('init')
        },
      },
    }

    await initServiceUnits({ services })

    expect(calls).toEqual(['init'])
  })

  it('中间件日志名字退路：`<service>:middleware[index]`', () => {
    expect(middlewareUnitName('svc', {}, 3)).toBe('svc:middleware[3]')
    expect(middlewareUnitName('svc', { name: 'named' }, 1)).toBe('named')
  })

  it('阶段 flush：`unit` / `stage` = 阶段名，`phase` = dispose', async () => {
    const log = createRecordingLogger()
    const disposer = new Disposer()

    await disposeStage({ service: 'svc', log, stage: RESOURCES_STAGE, disposer })

    const fields = log.entries.map((entry: LogEntry) => entry.obj as LifecycleUnitLogFields)
    expect(fields.length).toBeGreaterThan(0)
    for (const field of fields) {
      expect(field.service).toBe('svc')
      expect(field.unit).toBe(RESOURCES_STAGE)
      expect(field.stage).toBe(RESOURCES_STAGE)
      expect(field.phase).toBe(LIFECYCLE_PHASE_DISPOSE)
    }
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

describe('startServer 真路径：注册 / init / dispose 逐单元日志', () => {
  it('中间件注册、services 的 init / dispose 日志都能拿到名字；未命名用退路', async () => {
    captured.lines.length = 0

    const server = defineServer({
      app: { service: 'logging-svc', title: 'Logging Service', version: '1.0.0' },
      resources: () => ({}),
      config: () => ({}),
      services: () => ({
        alpha: {
          init: (): void => undefined,
          dispose: (): void => undefined,
        },
      }),
      middlewares: () => [
        { name: 'named', register: (): void => undefined },
        // 未命名 → 退路 `logging-svc:middleware[1]`
        { register: (): void => undefined },
      ],
      routers: () => undefined,
    })

    const app = await startServer(server, { listen: false })
    await app.close()

    const records = capturedRecords()

    // 注册期：字段 `{ service, unit, stage }`，未命名走退路
    const registered = matchRecords(records, { msg: '[middleware] registered' })
    expect(matchRecords(registered, { unit: 'named', stage: MIDDLEWARES_LOG_STAGE }).length).toBe(1)
    expect(matchRecords(registered, { unit: 'logging-svc:middleware[1]', stage: MIDDLEWARES_LOG_STAGE }).length).toBe(1)
    expect(matchRecords(registered, { service: 'logging-svc' }).length).toBe(2)

    // init / dispose：services 逐单元 debug（带 `phase`）
    expect(matchRecords(records, { unit: 'alpha', stage: SERVICES_STAGE, phase: LIFECYCLE_PHASE_INIT }).length).toBeGreaterThan(0)
    expect(matchRecords(records, { unit: 'alpha', stage: SERVICES_STAGE, phase: LIFECYCLE_PHASE_DISPOSE }).length).toBeGreaterThan(0)

    // 中间件**没有逐单元生命周期**：没有 middlewares 阶段的 init 日志；dispose 只有阶段 flush
    expect(matchRecords(records, { stage: MIDDLEWARES_LOG_STAGE, phase: LIFECYCLE_PHASE_INIT })).toHaveLength(0)
    const middlewareDispose = matchRecords(records, {
      stage: MIDDLEWARES_LOG_STAGE,
      phase: LIFECYCLE_PHASE_DISPOSE,
    })
    expect(middlewareDispose.length).toBeGreaterThan(0)
    expect(middlewareDispose.every((record) => record.unit === MIDDLEWARES_LOG_STAGE)).toBe(true)
  })
})
