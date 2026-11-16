import type { LifecycleEntry, LifecycleParams, LifecyclePhase } from './types.js'

/**
 * 模块生命周期执行器（server runtime 与 web adapter 共用）。
 *
 * - `init`：按声明序逐项 `await`，失败**冒泡**；
 * - `clean`：按声明序逐项 `await`，失败**冒泡**（server 测试复位要求「没清干净就失败」）；
 * - `dispose`：按声明序**逆序**，单个失败只 `log.error`、不阻断其他模块（关闭流程统一聚合）。
 *
 * 这三个函数只关心「条目 + 顺序 + 日志」，不认识槽位、`app` 或任何传输层。
 */

const PHASE_METHOD = {
  init: 'init',
  clean: 'clean',
  dispose: 'dispose',
} as const satisfies Record<LifecyclePhase, keyof LifecycleEntry>

export async function runLifecycleEntry(params: LifecycleParams, entry: LifecycleEntry, phase: LifecyclePhase): Promise<void> {
  const step = entry[PHASE_METHOD[phase]]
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

/** 按声明序执行 `init()`；失败即中断（本阶段没准备好，下一阶段没有意义） */
export async function initModules(params: LifecycleParams): Promise<void> {
  for (const entry of params.units ?? []) {
    await runLifecycleEntry(params, entry, 'init')
  }
}

/** 按声明序执行 `clean()`；失败冒泡（没回到基线就不该继续） */
export async function cleanModules(params: LifecycleParams): Promise<void> {
  for (const entry of params.units ?? []) {
    await runLifecycleEntry(params, entry, 'clean')
  }
}

/** 按声明序逆序执行 `dispose()`；单个失败只记日志，不阻断后续模块 */
export async function disposeModules(params: LifecycleParams): Promise<void> {
  for (const entry of [...(params.units ?? [])].reverse()) {
    try {
      await runLifecycleEntry(params, entry, 'dispose')
    } catch {
      // 单条已 log.error；这里只保证关闭流程继续
    }
  }
}
