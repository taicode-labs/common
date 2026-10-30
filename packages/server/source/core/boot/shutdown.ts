/**
 * 固定关闭步（N1 §5）——**顺序写死在数组里**。
 *
 * `disposer` 是所有槽位 ctx 的标配：每个阶段一个 `Disposer`，在**创建处**注册释放。
 * 关闭时按阶段**逆序 flush**：`routers → middlewares → services → clients → config → resources`
 * （后创建的先销毁；Prisma / Redis 这类资源**最后**才断）。
 *
 * `services` 阶段内部保持既有语义：先 flush 自己的 `disposer`（原 `stopProducers`），
 * 再 `disposeServices`（单元**逆序** `dispose`）。配置失效通道已删除，故没有 `unsubscribeConfig` 步。
 *
 * `clients` 排在 `services` **之后**：服务单元 `dispose()` 时可能还要落一次外部调用。
 *
 * 固定七步：`flushRouters` → `flushMiddlewares` → `flushServices` → `disposeServices`
 * → `flushClients` → `flushConfig` → `flushResources`。
 *
 * 每步失败记日志、不阻断后续，最后聚合上报。
 */
const SHUTDOWN_ORDER = [
  'flushRouters',
  'flushMiddlewares',
  'flushServices',
  'disposeServices',
  'flushClients',
  'flushConfig',
  'flushResources',
] as const

type ShutdownStepName = (typeof SHUTDOWN_ORDER)[number]

type ShutdownHandles = Record<ShutdownStepName, () => void | Promise<void>>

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
