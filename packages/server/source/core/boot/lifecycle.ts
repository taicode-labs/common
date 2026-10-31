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
 * `middlewares` 按**数组顺序**注册；它只有 `disposer`，没有逐单元生命周期。
 */

export const RESOURCES_STAGE = 'resources'
export const CONFIG_STAGE = 'config'
export const CLIENTS_STAGE = 'clients'
export const SERVICES_STAGE = 'services'
export const MIDDLEWARES_STAGE = 'middlewares'
export const ROUTERS_STAGE = 'routers'

/** 生命周期相位（逐单元日志字段 `phase`） */
export const LIFECYCLE_PHASE_SETUP = 'setup'
export const LIFECYCLE_PHASE_INIT = 'init'
export const LIFECYCLE_PHASE_DISPOSE = 'dispose'
export type LifecyclePhase =
  | typeof LIFECYCLE_PHASE_SETUP
  | typeof LIFECYCLE_PHASE_INIT
  | typeof LIFECYCLE_PHASE_DISPOSE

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
 * `middlewares` 日志名字：**数组项的名字**（`MiddlewareUnit.name`，或裸函数的占位名 `middleware[i]`）。
 *
 * 名字为空串时退路 `<service>:middleware`（仅用于注册期日志，不影响注册序——顺序由数组位置决定）。
 */
export function middlewareUnitName(service: string, name: string): string {
  return name.length > 0 ? name : `${service}:middleware`
}

/** `initServiceUnits` 入参（参数签名内联对象类型已按 lint 规则外提） */
export interface InitServiceUnitsParams extends LifecycleLogContext {
  /** `services(ctx)` 返回的对象（**对象键即单元名**） */
  services?: Record<string, unknown>
}

/** `setupResourceUnits` / `disposeResourceUnits` 入参（资源单元有 `setup` / `dispose`） */
export interface ResourceLifecycleParams extends LifecycleLogContext {
  /** 有生命周期方法的资源单元（**按 `resources` 对象声明序**） */
  units?: readonly ResourceSetupUnit[]
}

/** 一个资源单元的可执行生命周期（含名字，用于日志） */
export interface ResourceSetupUnit {
  /** `resources` 对象里的键 */
  name: string
  /** `setup()` 本身（已从单元外壳上取好）；无 `setup` 时为 `undefined` */
  setup?: () => void | Promise<void>
  /** `dispose()` 本身（已从单元外壳上取好）；无 `dispose` 时为 `undefined` */
  dispose?: () => void | Promise<void>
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

/** 一个资源单元的可执行生命周期（含名字，用于日志） */
export interface ResourceSetupUnit {
  /** `resources` 对象里的键 */
  name: string
  /** `setup()` 本身（已从单元外壳上取好）；无 `setup` 时为 `undefined` */
  setup?: () => void | Promise<void>
  /** `dispose()` 本身（已从单元外壳上取好）；无 `dispose` 时为 `undefined` */
  dispose?: () => void | Promise<void>
}

/** 资源单元阶段（`setup` / `dispose` 共用）的日志上下文 */
export interface ResourceLifecycleParams extends LifecycleLogContext {
  /** 有生命周期方法 `phase` 的资源单元（**按 `resources` 对象声明序**） */
  units?: readonly ResourceSetupUnit[]
}

/**
 * 启动序：`services` 按**对象声明序**逐项 `await init?.()`；逐项打日志。
 */
export async function initServiceUnits(params: InitServiceUnitsParams): Promise<void> {
  for (const key of Object.keys(params.services ?? {})) {
    await runLifecycleUnit(params, key, params.services?.[key], LIFECYCLE_PHASE_INIT)
  }
}

/** 跑一个资源单元生命周期步骤（统一日志，失败冒泡给调用方决定） */
async function runResourceUnit(
  params: ResourceLifecycleParams,
  unit: ResourceSetupUnit,
  phase: typeof LIFECYCLE_PHASE_SETUP | typeof LIFECYCLE_PHASE_DISPOSE,
): Promise<void> {
  const step = phase === LIFECYCLE_PHASE_SETUP ? unit.setup : unit.dispose
  if (!step) {
    return
  }

  const fields: LifecycleUnitLogFields = { service: params.service ?? '', unit: unit.name, stage: RESOURCES_STAGE, phase }
  params.log?.debug(fields, `[lifecycle] ${phase} "${unit.name}" start`)
  try {
    await step()
    params.log?.debug(fields, `[lifecycle] ${phase} "${unit.name}" done`)
  } catch (error) {
    params.log?.error({ ...fields, error }, `[lifecycle] ${phase} "${unit.name}" failed`)
    throw error
  }
}

/**
 * `resources` 的装配期准备：按**对象声明序**逐项 `await setup()`；逐项打日志。
 *
 * 与 `initServiceUnits` 同形，差别在单元来源：资源值往往是第三方对象（没有 `setup` 方法），
 * 单元外壳由 `buildResources` 在解包时收集成 `{ name, setup, dispose }`。
 *
 * **失败即中断**：资源准备失败时后续资源、`config`、`services` 都没有意义，直接冒泡给入口，
 * 由入口把已构造的资源释放掉（与「端口占用」同一处理）。不放进关闭流程聚合——那不是关闭失败。
 */
export async function setupResourceUnits(params: ResourceLifecycleParams): Promise<void> {
  for (const unit of params.units ?? []) {
    await runResourceUnit(params, unit, LIFECYCLE_PHASE_SETUP)
  }
}

/**
 * `resources` 的关闭：按声明序**逆序**逐项 `await dispose()`。
 *
 * 与 `disposeServices` 同语义：单元级失败已 `log.error`，此处吞掉以保证单个资源不阻断其他资源。
 *
 * 在关闭流程中排在 `flushResources`（阶段 `Disposer`）**之前**：单元 `dispose` 是资源自己的
 * 正事（断连），而 `disposer` 是本阶段临时产物的逃生口，后者不应挡住前者。
 */
export async function disposeResourceUnits(params: ResourceLifecycleParams): Promise<void> {
  for (const unit of [...(params.units ?? [])].reverse()) {
    try {
      await runResourceUnit(params, unit, LIFECYCLE_PHASE_DISPOSE)
    } catch {
      // 单元级已 log.error；此处仅保证不阻断其他资源
    }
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
  return Object.keys(params.services ?? {})
    .reverse()
    .map((key) => () => runLifecycleUnit(params, key, params.services?.[key], LIFECYCLE_PHASE_DISPOSE))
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
