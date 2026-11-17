import type { LoggerLike } from './types.js'

/**
 * 单元生命周期（`types.ts` 的 `UnitLifecycle` 运行时侧）。
 *
 * 单元是**模块内部**的粒度：一个 module 的 `setup` 把槽位拆成若干单元，再由该 module 的
 * `ModuleInstance` 把 init / clean / dispose 接到这里。模块之间的顺序由 boot 的依赖图决定，
 * 本文件只负责「一个模块内部、按声明序」的执行。
 *
 * ## 三个阶段
 *
 * - **`init`**：模块 setup 完成后、依赖它的模块开始之前；按**对象声明序**逐项 `await`。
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

/**
 * 一个单元的可执行生命周期（含名字与所属阶段，用于日志）。
 *
 * 由 `splitUnits()` 在解包槽位时生成：`defineStore` / `defineClient` / `defineService` 的品牌外壳、
 * 或 `services` 裸对象上的同名方法。
 */
export interface UnitEntry {
  readonly name: string
  init?(): void | Promise<void>
  clean?(): void | Promise<void>
  dispose?(): void | Promise<void>
}

/** 单阶段单元操作入参 */
export interface UnitLifecycleParams {
  /** 阶段名（`stores` / `clients` / `services`）——只用于日志 */
  readonly stage: string
  /** 日志标签（`defineServer({ app: { service } })`）；缺省时退路名字失去前缀 */
  readonly service?: string
  /** 记录型 logger（`ctx.log`）；缺省 = 不打日志 */
  readonly log?: LoggerLike
  /** 该阶段的单元（**按槽位对象声明序**） */
  readonly units?: readonly UnitEntry[]
}

type LifecyclePhase = 'init' | 'clean' | 'dispose'

async function runPhase(params: UnitLifecycleParams, entry: UnitEntry, phase: LifecyclePhase): Promise<void> {
  const step = entry[phase]
  if (typeof step !== 'function') {
    return
  }

  const fields = { service: params.service ?? '', stage: params.stage, unit: entry.name, phase }
  params.log?.debug(fields, `[lifecycle] ${phase} "${entry.name}" start`)
  try {
    await step()
    params.log?.debug(fields, `[lifecycle] ${phase} "${entry.name}" done`)
  } catch (error) {
    params.log?.error({ ...fields, error }, `[lifecycle] ${phase} "${entry.name}" failed`)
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
  for (const entry of params.units ?? []) {
    await runPhase(params, entry, 'init')
  }
}

/**
 * 按**对象声明序**逐项 `await clean()`（**测试期**）。
 *
 * **失败冒泡**：清不干净还继续跑，后面的断言全是鬼。
 */
export async function cleanUnits(params: UnitLifecycleParams): Promise<void> {
  for (const entry of params.units ?? []) {
    await runPhase(params, entry, 'clean')
  }
}

/**
 * 按声明序**逆序**逐项 `await dispose()`。
 *
 * 单元级失败已 `log.error`，此处吞掉以保证单个单元不阻断其他单元；模块之间的关闭顺序由
 * boot 的依赖图负责。
 */
export async function disposeUnits(params: UnitLifecycleParams): Promise<void> {
  for (const entry of [...(params.units ?? [])].reverse()) {
    try {
      await runPhase(params, entry, 'dispose')
    } catch {
      // 单条已 log.error；这里只保证关闭流程继续
    }
  }
}
