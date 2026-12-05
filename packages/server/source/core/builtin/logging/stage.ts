import type { LoggerLike } from '../../design/unit/types.js'

/**
 * 装配步名（设计 §7.5，固定集合）。
 *
 * `config` / `shutdown` 不是装配步：它们是装配之后的运行期 / 关闭阶段，各自在自己的调用点打日志。
 * 测试复位的清理记在 `seeds` 阶段（`[seed] cleaned`），store 不再有独立的 `clean` 阶段。
 */
export type BootStage = 'env' | 'stores' | 'core' | 'configs' | 'clients' | 'services' | 'plugins' | 'routes' | 'ready' | 'seeds' | 'tasks' | 'lifecycle' | 'listen'

/** 失败时由构造点标注的「出错单元」（`store:database` / `config:settings` / `plugin:auth` …） */
interface FailureUnitCarrier {
  readonly unit?: string
}

/**
 * 给单元 `create` / `init` / `load` 抛出的错误标注所属单元，供 `[boot] failed` 报一次。
 *
 * 标注是**非枚举**属性：不改变错误的 JSON 形态与堆栈，只是给入口一个定位标签。错误对象被冻结
 * 时放弃标注（日志里少一个 `unit` 字段，不影响回滚与重抛）。
 */
export function withFailureUnit(error: unknown, unit: string): unknown {
  if (error instanceof Error && (error as FailureUnitCarrier).unit === undefined) {
    try {
      Object.defineProperty(error, 'unit', { value: unit, configurable: true })
    } catch {
      // 冻结 / 不可扩展的错误对象：定位信息只能放弃
    }
  }
  return error
}

function failureUnit(error: unknown): string | undefined {
  const unit = (error as FailureUnitCarrier | null | undefined)?.unit
  return typeof unit === 'string' ? unit : undefined
}

/**
 * 跑一个装配步（设计 §7.5「过程」面）。
 *
 * - **成功**：打一条 `[boot] <stage>`（`info`），带 `elapsedMs` 与 `describe` 给出的计数；
 * - **失败**：先打**一条** `[boot] failed`（`stage` + 出错 `unit`，如果有；错误只走 `err`），
 *   再原样抛出，由入口统一回滚。单元内部不重复刷 `error`。
 */
export async function runBootStage<T>(log: LoggerLike, stage: BootStage, task: () => T | Promise<T>, describe?: (result: T) => Record<string, unknown>): Promise<T> {
  const startedAt = performance.now()

  try {
    const result = await task()
    log.info({ stage, ...describe?.(result), elapsedMs: Math.round(performance.now() - startedAt) }, `[boot] ${stage}`)
    return result
  } catch (error) {
    const unit = failureUnit(error)
    log.error({ stage, ...(unit === undefined ? {} : { unit }), err: error }, '[boot] failed')
    throw error
  }
}
