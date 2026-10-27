import type { LifecycleUnit, LoggerLike, MiddlewareUnit } from './types.js'

/**
 * 生命周期序（设计 §4.1 / D8）。
 *
 * - **单元之间不得相互依赖**：`dependsOn` 已从契约与类型中移除。
 * - 顺序语义只有一条：**按对象声明序 `init`、倒序 `dispose`**（`middlewares` 按数组序）。
 * - `setup` 统一引导块的资源包作为**第一组**参与（先于 `services` / `middlewares`）：
 *   它们是后续单元的地基，故 `dispose` 时最后释放（逆序的末位）。
 */

export const SETUP_STAGE = 'setup'
export const SERVICES_STAGE = 'services'
export const MIDDLEWARES_STAGE = 'middlewares'

/** 生命周期相位（逐单元日志字段 `phase`） */
export const LIFECYCLE_PHASE_INIT = 'init'
export const LIFECYCLE_PHASE_DISPOSE = 'dispose'
export type LifecyclePhase = typeof LIFECYCLE_PHASE_INIT | typeof LIFECYCLE_PHASE_DISPOSE

/**
 * 逐单元生命周期日志上下文（设计 §7.1）。
 *
 * `log` / `service` 缺省时**不打日志**（纯单测可直接调用生命周期函数，不注入假 logger）。
 * 字段名固定为全拼（D5）：`service` + `unit` + `stage` + `phase`。
 */
export interface LifecycleLogContext {
  /** 日志标签（`defineServer({ service })`）；缺省时退路名字失去前缀 */
  service?: string
  /** 记录型 logger（`ctx.log`）；缺省 = 不打日志 */
  log?: LoggerLike
}

/** 逐单元日志字段（全拼，D5）：`unit` = 有效名字，`stage` ∈ `services` / `middlewares` */
export interface LifecycleUnitLogFields {
  service: string
  unit: string
  stage: string
  phase: LifecyclePhase
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function readName(value: unknown, fallback: string): string {
  if (isObject(value) && typeof value.name === 'string' && value.name.length > 0) {
    return value.name
  }
  return fallback
}

/**
 * `services` 有效名字（设计 §4.1 确定性退路）：`unit.name ?? 对象键`。
 *
 * 单一口径：逐单元日志（§7.1）均用它。
 */
export function serviceUnitName(unit: unknown, key: string): string {
  return readName(unit, key)
}

/**
 * `middlewares` 有效名字（设计 §4.1 确定性退路）：`unit.name ?? '<service>:middleware[<index>]'`。
 *
 * 单一口径：注册 / init / dispose 日志（§4.2 / §7.1）均用它。
 */
export function middlewareUnitName(service: string, unit: unknown, index: number): string {
  return readName(unit, `${service}:middleware[${index}]`)
}

/** `initLifecycleUnits` 入参（参数签名内联对象类型已按 lint 规则外提） */
export interface InitLifecycleUnitsParams extends LifecycleLogContext {
  /** `setup(ctx)` 返回的资源包（值为 `LifecycleUnit` 形态的项参与 init） */
  setup?: Record<string, unknown>
  services?: Record<string, unknown>
  middlewares: readonly LifecycleUnit[]
}

/** 资源包 / 单元组里值为 `false` 的项 = 编译期静态关闭：不参与生命周期 */
function liveEntries(group: Record<string, unknown> | undefined): Array<[string, unknown]> {
  return Object.entries(group ?? {}).filter(([, value]) => value !== false)
}

/**
 * 启动序（设计 §4.1）：`setup` 资源包 → `services`（对象声明序）→ `middlewares`（数组序）；逐项 `await init?.()`。
 *
 * 逐单元打日志（设计 §7.1）：开始 / 完成 `debug`，失败 `error`（带 `service` + `unit` + `stage` + `phase`）。
 */
export async function initLifecycleUnits(params: InitLifecycleUnitsParams): Promise<void> {
  for (const [key, unit] of liveEntries(params.setup)) {
    await runLifecycleUnit(params, SETUP_STAGE, serviceUnitName(unit, key), unit, LIFECYCLE_PHASE_INIT)
  }
  for (const key of Object.keys(params.services ?? {})) {
    const unit = params.services?.[key]
    await runLifecycleUnit(params, SERVICES_STAGE, serviceUnitName(unit, key), unit, LIFECYCLE_PHASE_INIT)
  }
  for (const [index, unit] of params.middlewares.entries()) {
    await runLifecycleUnit(params, MIDDLEWARES_STAGE, middlewareUnitName(params.service ?? '', unit, index), unit, LIFECYCLE_PHASE_INIT)
  }
}

async function callInit(unit: unknown): Promise<void> {
  if (isObject(unit) && typeof unit.init === 'function') {
    await (unit.init as () => void | Promise<void>)()
  }
}

/** `buildDisposeOrder` 入参（参数签名内联对象类型已按 lint 规则外提） */
export interface BuildDisposeOrderParams extends LifecycleLogContext {
  /** `setup(ctx)` 返回的资源包（值为 `LifecycleUnit` 形态的项参与 dispose） */
  setup?: Record<string, unknown>
  services?: Record<string, unknown>
  middlewares: readonly LifecycleUnit[]
}

/**
 * 关闭序（设计 §7.3）：`middlewares` 按数组**逆序** → `services` 按声明序**逆序** → `setup` 资源包**逆序**
 * （地基最后释放）；每步 `Promise.allSettled` 语义（失败记日志、不阻断后续）由调用方聚合。
 *
 * 逐单元打日志（设计 §7.1）：开始 / 完成 `debug`，失败 `error`（带 `service` + `unit` + `stage` + `phase`）。
 */
export function buildDisposeOrder(params: BuildDisposeOrderParams): Array<() => void | Promise<void>> {
  const steps: Array<() => void | Promise<void>> = []
  const indexed = params.middlewares.map((unit, index) => ({ unit, index }))
  for (const { unit, index } of [...indexed].reverse()) {
    steps.push(() => runLifecycleUnit(params, MIDDLEWARES_STAGE, middlewareUnitName(params.service ?? '', unit, index), unit, LIFECYCLE_PHASE_DISPOSE))
  }
  for (const key of Object.keys(params.services ?? {}).reverse()) {
    const unit = params.services?.[key]
    steps.push(() => runLifecycleUnit(params, SERVICES_STAGE, serviceUnitName(unit, key), unit, LIFECYCLE_PHASE_DISPOSE))
  }
  for (const [key, unit] of liveEntries(params.setup).reverse()) {
    steps.push(() => runLifecycleUnit(params, SETUP_STAGE, serviceUnitName(unit, key), unit, LIFECYCLE_PHASE_DISPOSE))
  }
  return steps
}

async function callDispose(unit: unknown): Promise<void> {
  if (isObject(unit) && typeof unit.dispose === 'function') {
    await (unit.dispose as () => void | Promise<void>)()
  }
}

async function callUnitLifecycle(phase: LifecyclePhase, unit: unknown): Promise<void> {
  if (phase === LIFECYCLE_PHASE_INIT) {
    await callInit(unit)
    return
  }
  await callDispose(unit)
}

/**
 * 执行单个生命周期单元（init / dispose），并打逐单元日志（设计 §7.1）。
 *
 * 失败时 `error` 后**重新抛出**：调用方（`startServer` 直接冒泡；关闭流程逐步骤聚合）自行决定后续。
 */
async function runLifecycleUnit(params: LifecycleLogContext, stage: string, unit: string, value: unknown, phase: LifecyclePhase): Promise<void> {
  const fields: LifecycleUnitLogFields = { service: params.service ?? '', unit, stage, phase }
  params.log?.debug(fields, `[lifecycle] ${phase} "${unit}" start`)
  try {
    await callUnitLifecycle(phase, value)
    params.log?.debug(fields, `[lifecycle] ${phase} "${unit}" done`)
  } catch (error) {
    params.log?.error({ ...fields, error }, `[lifecycle] ${phase} "${unit}" failed`)
    throw error
  }
}

/** `disposeLifecycleUnits` 入参（参数签名内联对象类型已按 lint 规则外提） */
export interface DisposeLifecycleUnitsParams<Setup, Config> extends LifecycleLogContext {
  setup?: Record<string, unknown>
  services?: Record<string, unknown>
  middlewares: readonly MiddlewareUnit<Setup, Config>[]
}

/**
 * 关闭步 `disposeLifecycleUnits`（设计 §7.3 第 3 步）：中间件数组逆序 → services 声明序逆序
 * → setup 资源包逆序。
 *
 * 单元级失败已在 `runLifecycleUnit` 内 `log.error`（带 service / unit / stage / phase）；
 * 此处仅保证单步不阻断后续。
 */
export async function disposeLifecycleUnits<Setup, Config>(params: DisposeLifecycleUnitsParams<Setup, Config>): Promise<void> {
  const steps = buildDisposeOrder({
    setup: params.setup,
    services: params.services,
    middlewares: params.middlewares,
    log: params.log,
    service: params.service,
  })
  for (const step of steps) {
    try {
      await step()
    } catch {
      // 单元级 `runLifecycleUnit` 已 log.error；此处仅保证不阻断后续
    }
  }
}
