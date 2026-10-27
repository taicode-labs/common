/**
 * 固定关闭 6 步（设计 §7.3）——**顺序写死在数组里**。
 *
 * 关键修正（相对现状）：Redis 晚于一切消费者释放；中间件单元与 services 统一逆序 dispose
 * （中间件数组逆序 → services 拓扑序逆序）；每步失败记日志、不阻断后续，最后聚合上报。
 */
export const SHUTDOWN_ORDER = [
  'stopProducers',
  'unsubscribeConfig',
  'disposeLifecycleUnits',
  'disposeClients',
  'disposeRedis',
  'disposeDatabase',
] as const

export type ShutdownStepName = (typeof SHUTDOWN_ORDER)[number]

export type ShutdownHandles = Record<ShutdownStepName, () => void | Promise<void>>

export interface ShutdownLogger {
  error: (obj: unknown, msg?: string) => void
}

/**
 * 顺序执行关闭步骤；单步抛错记录后**继续**后续步骤，最后聚合上报
 * （避免「config 报错导致 DB 没关」）。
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
