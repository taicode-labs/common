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
 * **`services` 额外有逐单元生命周期**（两个相位，语义互不替代）：
 * - 单元之间**不得相互依赖**（`services` 的 ctx 没有 `services` 字段，编译期禁止）；
 * - `init`（建状态）按**对象声明序**；
 * - `dispose`（终态释放）**逆序**，只出现在关闭流程里；
 * - services 阶段内部**先 flush `ctx.disposer`**（构造期注册的清理），再逐单元 `dispose`。
 *
 * ## 单元上没有 `reset` 相位
 *
 * 曾经存在过单元级的 `reset?.()`（只回初始态、不释放实例），后来被**整体删除**：单个单元无法
 * 知道自己该把哪些派生状态拨回去，连接池、路由表这类启动期设施也不归它管。
 *
 * 测试复位是**装配层**的原子操作：`TestServer.reset()` 依次跑 `clean()` → 中间件状态复位
 * （`ctx.onReset`，如限流计数）→ 资源 `setup()` → 重放 ready 基线（`ctx.onReady`，如权限目录
 * 自注册）→ 重放 `testdata/` → 刷新 `config`。单元只需要实现可复用的 `clean()`，不需要新增
 * 相位；两类中间件钩子都由中间件自己登记，框架负责在正确的时点各调用一次。
 *
 * `middlewares` 因此仍有**两条测试期钩子**：`onReset` 清进程内状态、`onReady` 重建启动期基线
 * ——它们都不属于生产关闭流程，也不改变中间的注册序。
 *
 * ## `clean` 相位
 *
 * `clean` 是**测试期专属**的「清数据」相位（清行、清缓存、丢弃写入缓冲，不清结构），对
 * `resources` 与 `services` 都成立。它不在关闭流程里，由 `TestServer.reset()` 与
 * `TestServer.reprovision()` 调用，因此失败**冒泡**（清不干净还继续跑，后面全是伪绿）。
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
export const LIFECYCLE_PHASE_CLEAN = 'clean'
export type LifecyclePhase =
  | typeof LIFECYCLE_PHASE_SETUP
  | typeof LIFECYCLE_PHASE_INIT
  | typeof LIFECYCLE_PHASE_DISPOSE
  | typeof LIFECYCLE_PHASE_CLEAN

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

/** `setupResourceUnits` / `cleanResourceUnits` / `disposeResourceUnits` 入参（资源单元有 `setup` / `clean` / `dispose`） */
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
  /** `clean()` 本身（已从单元外壳上取好）；无 `clean` 时为 `undefined` */
  clean?: () => void | Promise<void>
}

async function callLifecycleMethod(unit: unknown, method: 'init' | 'dispose' | 'clean'): Promise<void> {
  if (isObject(unit) && typeof unit[method] === 'function') {
    await (unit[method] as () => void | Promise<void>)()
  }
}

/**
 * 执行单个生命周期单元（init / clean / dispose），并打逐单元日志。
 *
 * 失败时 `error` 后**重新抛出**：调用方（`startServer` 直接冒泡；关闭流程逐步骤聚合）自行决定后续。
 */
async function runLifecycleUnit(params: LifecycleLogContext, unit: string, value: unknown, phase: LifecyclePhase): Promise<void> {
  const fields: LifecycleUnitLogFields = { service: params.service ?? '', unit, stage: SERVICES_STAGE, phase }
  params.log?.debug(fields, `[lifecycle] ${phase} "${unit}" start`)
  try {
    if (phase === LIFECYCLE_PHASE_INIT) {
      await callLifecycleMethod(value, 'init')
    } else if (phase === LIFECYCLE_PHASE_CLEAN) {
      await callLifecycleMethod(value, 'clean')
    } else {
      await callLifecycleMethod(value, 'dispose')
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
    await runLifecycleUnit(params, key, params.services?.[key], LIFECYCLE_PHASE_INIT)
  }
}

/**
 * **测试期清数据**：`services` 按**对象声明序**逐项 `await clean?.()`；逐项打日志。
 *
 * ## 它解决的是「库外的服务数据」，不是「内存里的状态」
 *
 * 库里那部分数据由资源单元的 `clean()` 负责（`cleanResourceUnits`），因为只有持有连接的
 * 单元才知道自己的方言与表。但有些服务数据并不在**业务的**库里：
 *
 * - 队列命名空间里的 key；
 * - 临时目录 / 临时文件；
 * - 外部 mock 的预置状态。
 *
 * 删库删不掉这些，而把它们留在世上就成了下一条用例的隐形污染。由单元自己声明 `clean()`
 * 后，清理变成**单元的公开契约**：单元作者知道怎么清，测试只需要说「给我一份干净基线」。
 *
 * ## 与 `init` / `dispose` 的关系
 *
 * - `init()` 建状态，`clean()` 只清**数据**、不释放句柄、不重置实例；
 * - `clean()` **不是** `dispose()`：调用后单元必须**仍可继续服务下一条用例**（数据已空、缓存
 *   已失效、缓冲已丢弃，但句柄可用）；把单元置于终态的清理（如 `BatchingBuffer.destroy()`）
 *   违反这条契约；
 * - 没有 `clean` 的单元被跳过（只有持有库外数据的单元需要实现）；
 * - 失败**冒泡**：清理没做干净就继续跑，后面的断言全是鬼。
 *
 * 内存态（进程内缓存、写入缓冲区）也属于 `clean()` 的职责：能由外部数据派生或能安全丢弃的，
 * 都应在这一步复位。只有启动期一次性状态（监听器、连接池、路由表）无法复位——它们属于环境，
 * 需要换环境时由 `TestServer.reprovision()` 处理。
 */
export async function cleanServiceUnits(params: InitServiceUnitsParams): Promise<void> {
  for (const key of Object.keys(params.services ?? {})) {
    await runLifecycleUnit(params, key, params.services?.[key], LIFECYCLE_PHASE_CLEAN)
  }
}

/** 资源单元生命周期步骤的相位 */
type ResourcePhase = typeof LIFECYCLE_PHASE_SETUP | typeof LIFECYCLE_PHASE_DISPOSE | typeof LIFECYCLE_PHASE_CLEAN

const RESOURCE_STEP_KEY: Record<ResourcePhase, 'setup' | 'dispose' | 'clean'> = {
  [LIFECYCLE_PHASE_SETUP]: 'setup',
  [LIFECYCLE_PHASE_DISPOSE]: 'dispose',
  [LIFECYCLE_PHASE_CLEAN]: 'clean',
}

/** 跑一个资源单元生命周期步骤（统一日志，失败冒泡给调用方决定） */
async function runResourceUnit(params: ResourceLifecycleParams, unit: ResourceSetupUnit, phase: ResourcePhase): Promise<void> {
  const step = unit[RESOURCE_STEP_KEY[phase]]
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
 * `resources` 的测试期清理：按**对象声明序**逐项 `await clean()`；逐项打日志。
 *
 * **失败即冒泡**：清理没做干净就重新装配，后面全是伪绿。
 *
 * 「资源 → 服务」的先后由 `cleanServerUnits` 编排，本函数只负责「资源这一段」。
 */
export async function cleanResourceUnits(params: ResourceLifecycleParams): Promise<void> {
  for (const unit of params.units ?? []) {
    await runResourceUnit(params, unit, LIFECYCLE_PHASE_CLEAN)
  }
}

/** `cleanServerUnits` 入参（一次装配的两类单元：资源单元 + 服务单元） */
export interface CleanServerUnitsParams extends LifecycleLogContext {
  /** `buildResources` 收集的资源单元（**按 `resources` 对象声明序**） */
  resources?: readonly ResourceSetupUnit[]
  /** `services(ctx)` 返回的对象（**对象键即单元名**） */
  services?: Record<string, unknown>
}

/**
 * **测试期清数据**：把一次装配里「有 `clean()` 的单元」按固定顺序全跑一遍。
 *
 * 顺序不能倒：资源在前、服务在后。数据库资源必须排**最前**（它持有 `TRUNCATE ... CASCADE`），
 * 服务单元的 `clean()` 之后才轮得到「库外的数据」——先清库再清外部，反过来会把刚插进 mock
 * 的引用撞成悬空。
 *
 * ## 为什么编排在这里，而不是调用方
 *
 * 「清哪些、按什么顺序清」是**装配层的事实**：只有 `buildResources` 才知道资源单元是什么、
 * 只有 `initServiceUnits` 的同一份 `services` 对象才知道服务单元有哪些。测试入口只需要知道
 * 「我要一份干净基线」——它不该拿到 `ResourceSetupUnit[]` 这种下层产物，更不该自己拼顺序。
 *
 * 因此本函数是**唯一**的清数据入口；`TestServer.reset()` 与 `TestServer.reprovision()` 都只调它，
 * 不直接碰下面两个分步。
 *
 * **失败冒泡**：清不干净还继续装配，后面的断言全是鬼。
 */
export async function cleanServerUnits(params: CleanServerUnitsParams): Promise<void> {
  await cleanResourceUnits({ service: params.service, log: params.log, units: params.resources })
  await cleanServiceUnits({ service: params.service, log: params.log, services: params.services })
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
