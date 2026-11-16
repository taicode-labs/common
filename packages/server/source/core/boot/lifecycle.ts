import type { LoggerLike } from '../types.js'

/**
 * 单元生命周期（`types.ts` 的 `UnitLifecycle` 运行时侧）。
 *
 * ## 三个阶段
 *
 * - **`init`**：本阶段构造完成后、下一阶段工厂之前；按**对象声明序**逐项 `await`。
 * - **`dispose`**：关闭时**逆序**执行（后 `init` 的先销毁）；单元级失败只记日志、不阻断后续。
 * - **`clean`**：**测试期专属**（`TestServer.reset()` / `reprovision()`）；失败**冒泡**。
 *
 * ## 阶段顺序
 *
 * ```
 * init ：stores → clients → services
 * clean：stores → clients → services        （测试复位）
 * close：services → clients → stores        （各阶段内部逆序）
 * ```
 *
 * `clients` 关在 `services` 之后：服务单元 `dispose()` 时可能还要落一次外部调用，客户端必须先活着。
 * `clean` 的存储在前：存储持有 `TRUNCATE ... CASCADE`，先清库再清外部数据，避免悬空引用。
 *
 * ## 没有 `setup`、没有 `reset` 相位
 *
 * - 曾经的存储 `setup()`（建表 / push schema）并入单元的 `init()`：两者都在「构造之后、下一层之前」
 *   跑，分成两个名字只会让单元作者猜该写哪个。
 * - 单元级的 `reset?.()`（只回初始态、不释放实例）已整体删除：单个单元不知道自己该把哪些派生状态
 *   拨回去。测试复位由 `clean()` + 重放 ready 基线 + `testdata/` 完成。
 *
 * ## `clean` 的契约
 *
 * `clean()` 必须把单元**恢复到 `init()` 之后的基线**，且调用后**仍可继续服务**：不释放句柄、
 * 不进入终态。把单元置于终态的清理（如 `BatchingBuffer.destroy()`）违反这条契约——那是 `dispose`。
 * 没有 `clean` 的单元被跳过。
 */

export const STORES_STAGE = 'stores'
export const CONFIG_STAGE = 'config'
export const CLIENTS_STAGE = 'clients'
export const SERVICES_STAGE = 'services'

/** 生命周期相位（逐单元日志字段 `phase`） */
export const LIFECYCLE_PHASE_INIT = 'init'
export const LIFECYCLE_PHASE_DISPOSE = 'dispose'
export const LIFECYCLE_PHASE_CLEAN = 'clean'
export type LifecyclePhase =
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

/** 逐单元日志字段（全拼）：`unit` = 对象键，`stage` = 阶段名 */
export interface LifecycleUnitLogFields {
  service: string
  unit: string
  stage: string
  phase: LifecyclePhase
}

/**
 * 一个单元的可执行生命周期（含名字与所属阶段，用于日志）。
 *
 * 由 `splitUnits()` 在解包槽位时生成：`defineStore` / `defineClient` / `defineService` 的品牌外壳、
 * 或 `services` 裸对象上的同名方法。
 */
export interface UnitEntry {
  /** 槽位对象里的键 */
  readonly name: string
  /** `init()` 本身（已绑定到单元）；无 `init` 时为 `undefined` */
  readonly init?: () => void | Promise<void>
  /** `clean()` 本身（已绑定到单元）；无 `clean` 时为 `undefined` */
  readonly clean?: () => void | Promise<void>
  /** `dispose()` 本身（已绑定到单元）；无 `dispose` 时为 `undefined` */
  readonly dispose?: () => void | Promise<void>
}

/** 单阶段单元操作入参 */
export interface UnitLifecycleParams extends LifecycleLogContext {
  /** 阶段名（`stores` / `clients` / `services`）——只用于日志 */
  stage: string
  /** 该阶段的单元（**按槽位对象声明序**） */
  units?: readonly UnitEntry[]
}

type UnitPhase = typeof LIFECYCLE_PHASE_INIT | typeof LIFECYCLE_PHASE_DISPOSE | typeof LIFECYCLE_PHASE_CLEAN

const PHASE_METHOD = {
  [LIFECYCLE_PHASE_INIT]: 'init',
  [LIFECYCLE_PHASE_CLEAN]: 'clean',
  [LIFECYCLE_PHASE_DISPOSE]: 'dispose',
} as const

/** 跑一个单元的一个相位（统一日志；失败记录后**重新抛出**，由调用方决定吞还是冒泡） */
async function runUnit(params: UnitLifecycleParams, unit: UnitEntry, phase: UnitPhase): Promise<void> {
  const step = unit[PHASE_METHOD[phase]]
  if (!step) {
    return
  }

  const fields: LifecycleUnitLogFields = { service: params.service ?? '', unit: unit.name, stage: params.stage, phase }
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
 * 按**对象声明序**逐项 `await init()`。
 *
 * **失败即中断**：本阶段单元没准备好，下一阶段工厂一律没有意义（`config` 常从数据库读），
 * 直接冒泡给入口，由入口把已构造的阶段释放掉。
 */
export async function initUnits(params: UnitLifecycleParams): Promise<void> {
  for (const unit of params.units ?? []) {
    await runUnit(params, unit, LIFECYCLE_PHASE_INIT)
  }
}

/**
 * 按**对象声明序**逐项 `await clean()`（**测试期**）。
 *
 * **失败冒泡**：清不干净还继续跑，后面的断言全是鬼。
 */
export async function cleanUnits(params: UnitLifecycleParams): Promise<void> {
  for (const unit of params.units ?? []) {
    await runUnit(params, unit, LIFECYCLE_PHASE_CLEAN)
  }
}

/**
 * 按声明序**逆序**逐项 `await dispose()`。
 *
 * 单元级失败已 `log.error`，此处吞掉以保证单个单元不阻断其他单元（关闭流程由 `runShutdown`
 * 聚合上报）。
 */
export async function disposeUnits(params: UnitLifecycleParams): Promise<void> {
  for (const unit of [...(params.units ?? [])].reverse()) {
    try {
      await runUnit(params, unit, LIFECYCLE_PHASE_DISPOSE)
    } catch {
      // 单元级已 log.error；此处仅保证不阻断其他单元
    }
  }
}

/** `cleanServerUnits` 入参：一次装配的三个阶段单元 */
export interface CleanServerUnitsParams extends LifecycleLogContext {
  /** `stores(ctx)` 拆出的单元（**按对象声明序**） */
  stores?: readonly UnitEntry[]
  /** `clients(ctx)` 拆出的单元（**按对象声明序**） */
  clients?: readonly UnitEntry[]
  /** `services(ctx)` 拆出的单元（**按对象声明序**） */
  services?: readonly UnitEntry[]
}

/**
 * **测试期清数据**：把一次装配里三个阶段单元的 `clean()` 按固定顺序全跑一遍。
 *
 * 顺序不能倒：`stores` → `clients` → `services`。数据库存储必须排**最前**（它持有
 * `TRUNCATE ... CASCADE`），服务 / 客户端的 `clean()` 之后才轮得到「库外的数据」——先清库再清
 * 外部，反过来会把刚插进 mock 的引用撞成悬空。
 *
 * ## 为什么编排在这里，而不是调用方
 *
 * 「清哪些、按什么顺序清」是**装配层的事实**：只有入口才知道三个阶段各拆出了哪些单元。测试
 * 入口只需要知道「我要一份干净基线」——它不该拿到 `UnitEntry[]` 这种下层产物，更不该自己拼顺序。
 * 因此本函数是**唯一**的清数据入口；`TestServer.reset()` 与 `TestServer.reprovision()` 都只调它。
 */
export async function cleanServerUnits(params: CleanServerUnitsParams): Promise<void> {
  const base = { service: params.service, log: params.log }
  await cleanUnits({ ...base, stage: STORES_STAGE, units: params.stores })
  await cleanUnits({ ...base, stage: CLIENTS_STAGE, units: params.clients })
  await cleanUnits({ ...base, stage: SERVICES_STAGE, units: params.services })
}