import type { Disposer } from '@taicode/common-base'
import type { LoggerLike } from '../types.js'

/**
 * 生命周期序（N1 §4 / N2 §2.5）。
 *
 * **每个阶段一个 `Disposer`**（`ctx.disposer`，所有槽位都有）：在创建某个东西的地方当场
 * `ctx.disposer.add(() => 释放它)` —— 创建与释放同处一地。
 *
 * 关闭时按阶段**逆序 flush**：`routers → middlewares → services → clients → config → resources`
 * （后创建的先销毁；Prisma / Redis 这类资源最后才断）。
 *
 * **`clients` 为什么排在 `services` 之后关**：服务单元 `dispose()` 时可能还要落一次外部调用
 * （落库、通知、上报），客户端必须先活着。
 *
 * **`services` 额外有逐单元生命周期**：
 * - 单元之间**不得相互依赖**（`services` 的 ctx 没有 `services` 字段，编译期禁止）；
 * - `init` 按**对象声明序**，`dispose` **逆序**；
 * - services 阶段内部**先 flush `ctx.disposer`**（构造期注册的清理），再逐单元 `dispose`。
 *
 * `middlewares` 按**对象键序**注册；它只有 `disposer`，没有逐单元生命周期。
 */

export const RESOURCES_STAGE = 'resources'
export const CONFIG_STAGE = 'config'
export const CLIENTS_STAGE = 'clients'
export const SERVICES_STAGE = 'services'
export const MIDDLEWARES_STAGE = 'middlewares'
export const ROUTERS_STAGE = 'routers'
/** `middlewares` 的**注册期日志**阶段标签（与生命周期阶段同名） */
export const MIDDLEWARES_LOG_STAGE = MIDDLEWARES_STAGE

/** 生命周期相位（逐单元日志字段 `phase`） */
export const LIFECYCLE_PHASE_INIT = 'init'
export const LIFECYCLE_PHASE_DISPOSE = 'dispose'
export type LifecyclePhase = typeof LIFECYCLE_PHASE_INIT | typeof LIFECYCLE_PHASE_DISPOSE

/**
 * 逐单元生命周期日志上下文。
 *
 * `log` / `service` 缺省时**不打日志**（纯单测可直接调用生命周期函数，不注入假 logger）。
 * 字段名固定为全拼：`service` + `unit` + `stage` + `phase`。
 */
export interface LifecycleLogContext {
  /** 日志标签（`defineServer({ app: { service } })`）；缺省时退路名字失去前缀 */
  service?: string
  /** 记录型 logger（`ctx.log`）；缺省 = 不打日志 */
  log?: LoggerLike
}

/** 逐单元日志字段（全拼）：`unit` = 有效名字（阶段 flush 时为阶段名），`stage` = 阶段名 */
export interface LifecycleUnitLogFields {
  service: string
  unit: string
  stage: string
  phase: LifecyclePhase
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/**
 * `services` 有效名字：**对象键即单元名**（N1 §4：没有 `name` 字段）。
 */
function serviceUnitName(key: string): string {
  return key
}

/**
 * `middlewares` 日志名字：**对象键即单元名**（与 `services` 同口径）。
 *
 * 键为空串时退路 `<service>:middleware`（仅用于注册期日志，不影响注册序）。
 */
export function middlewareUnitName(service: string, key: string): string {
  return key.length > 0 ? key : `${service}:middleware`
}

/** `initServiceUnits` 入参（参数签名内联对象类型已按 lint 规则外提） */
export interface InitServiceUnitsParams extends LifecycleLogContext {
  /** `services(ctx)` 返回的对象（**对象键即单元名**） */
  services?: Record<string, unknown>
}

async function callInit(unit: unknown): Promise<void> {
  if (isObject(unit) && typeof unit.init === 'function') {
    await (unit.init as () => void | Promise<void>)()
  }
}

async function callDispose(unit: unknown): Promise<void> {
  if (isObject(unit) && typeof unit.dispose === 'function') {
    await (unit.dispose as () => void | Promise<void>)()
  }
}

/**
 * 执行单个生命周期单元（init / dispose），并打逐单元日志。
 *
 * 失败时 `error` 后**重新抛出**：调用方（`startServer` 直接冒泡；关闭流程逐步骤聚合）自行决定后续。
 */
async function runLifecycleUnit(params: LifecycleLogContext, unit: string, value: unknown, phase: LifecyclePhase): Promise<void> {
  const fields: LifecycleUnitLogFields = { service: params.service ?? '', unit, stage: SERVICES_STAGE, phase }
  params.log?.debug(fields, `[lifecycle] ${phase} "${unit}" start`)
  try {
    if (phase === LIFECYCLE_PHASE_INIT) {
      await callInit(value)
    } else {
      await callDispose(value)
    }
    params.log?.debug(fields, `[lifecycle] ${phase} "${unit}" done`)
  } catch (error) {
    params.log?.error({ ...fields, error }, `[lifecycle] ${phase} "${unit}" failed`)
    throw error
  }
}

/**
 * 启动序：`services` 按**对象声明序**逐项 `await init?.()`；逐项打日志。
 */
export async function initServiceUnits(params: InitServiceUnitsParams): Promise<void> {
  for (const key of Object.keys(params.services ?? {})) {
    await runLifecycleUnit(params, serviceUnitName(key), params.services?.[key], LIFECYCLE_PHASE_INIT)
  }
}

/** `buildDisposeOrder` / `disposeServiceUnits` 入参（参数签名内联对象类型已按 lint 规则外提） */
export interface DisposeServiceUnitsParams extends LifecycleLogContext {
  /** `services(ctx)` 返回的对象（**对象键即单元名**） */
  services?: Record<string, unknown>
}

/**
 * 关闭序：`services` 按声明序**逆序**逐项 `dispose?.()`。
 */
function buildDisposeOrder(params: DisposeServiceUnitsParams): Array<() => void | Promise<void>> {
  const steps: Array<() => void | Promise<void>> = []
  for (const key of Object.keys(params.services ?? {}).reverse()) {
    steps.push(() => runLifecycleUnit(params, serviceUnitName(key), params.services?.[key], LIFECYCLE_PHASE_DISPOSE))
  }
  return steps
}

/**
 * 关闭步 `disposeServices`：`services` 声明序逆序释放。
 *
 * 单元级失败已在 `runLifecycleUnit` 内 `log.error`（带 service / unit / stage / phase）；
 * 此处仅保证单步不阻断后续。
 */
export async function disposeServices(params: DisposeServiceUnitsParams): Promise<void> {
  for (const step of buildDisposeOrder(params)) {
    try {
      await step()
    } catch {
      // 单元级 `runLifecycleUnit` 已 log.error；此处仅保证不阻断后续
    }
  }
}

/** `disposeStage` 入参（参数签名内联对象类型已按 lint 规则外提） */
export interface DisposeStageParams extends LifecycleLogContext {
  /** 阶段名（`routers` / `middlewares` / `services` / `config` / `resources`） */
  stage: string
  /** 该阶段的 `Disposer`（构造期注册的清理函数，**逆注册序**执行） */
  disposer: Disposer
}

/**
 * 关闭步：flush 某个阶段的 `disposer`。
 *
 * 单元名 = 阶段名（一个阶段一个 `Disposer`，不逐注册项打日志）；`phase` 固定 `dispose`。
 * 单个清理函数失败由 `Disposer` 自己捕获记录，不影响同阶段其它函数。
 */
export async function disposeStage(params: DisposeStageParams): Promise<void> {
  const fields: LifecycleUnitLogFields = {
    service: params.service ?? '',
    unit: params.stage,
    stage: params.stage,
    phase: LIFECYCLE_PHASE_DISPOSE,
  }
  params.log?.debug(fields, `[lifecycle] ${LIFECYCLE_PHASE_DISPOSE} "${params.stage}" start`)
  await params.disposer.dispose()
  params.log?.debug(fields, `[lifecycle] ${LIFECYCLE_PHASE_DISPOSE} "${params.stage}" done`)
}
