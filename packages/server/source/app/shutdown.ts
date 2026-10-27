/**
 * 固定关闭步（设计 §7.3）——**顺序写死在数组里**。
 *
 * `setup` 统一引导块上线后，框架自己不再持有 Redis / 数据库 / 外链客户端：
 * 这些资源都在资源包里，凡实现 `LifecycleUnit`（`dispose`）的项由 `disposeLifecycleUnits`
 * 统一逆序释放（**setup 资源包排在末位**，即「Redis / 数据库晚于一切消费者释放」语义不变）。
 *
 * 因此固定三步：`stopProducers`（`ctx.disposer`）→ `unsubscribeConfig`（配置失效通道）
 * → `disposeLifecycleUnits`（中间件逆序 → services 逆序 → setup 逆序）。
 *
 * 每步失败记日志、不阻断后续，最后聚合上报。
 */
export const SHUTDOWN_ORDER = [
  'stopProducers',
  'unsubscribeConfig',
  'disposeLifecycleUnits',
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
