/**
 * 固定关闭步（N1 §5）——**顺序写死在数组里**。
 *
 * 新口径下框架不再持有 Redis / 数据库 / 外链客户端（这些都在 `resources` 里，由各仓自行构造，
 * 需要释放时放 `services` 单元）；配置失效通道已删除，故没有 `unsubscribeConfig` 步。
 *
 * 固定两步：`stopProducers`（`ctx.disposer` 注册的清理）→ `disposeServices`（services 逆序）。
 *
 * 每步失败记日志、不阻断后续，最后聚合上报。
 */
export const SHUTDOWN_ORDER = ['stopProducers', 'disposeServices'] as const

export type ShutdownStepName = (typeof SHUTDOWN_ORDER)[number]

export type ShutdownHandles = Record<ShutdownStepName, () => void | Promise<void>>

export interface ShutdownLogger {
  error: (obj: unknown, msg?: string) => void
}

/**
 * 顺序执行关闭步骤；单步抛错记录后**继续**后续步骤，最后聚合上报
 * （避免「一步报错导致后面资源没关」）。
 */
export async function runShutdown(handles: ShutdownHandles, log: ShutdownLogger): Promise<void> {
  const errors: unknown[] = []

  for (const step of SHUTDOWN_ORDER) {
    try {
      await handles[step]()
    } catch (error) {
      errors.push(error)
      log.error({ error, step }, '[shutdown] step failed')
    }
  }

  if (errors.length > 0) {
    log.error({ errors, count: errors.length }, '[shutdown] completed with errors')
  }
}
