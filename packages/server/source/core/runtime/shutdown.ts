/**
 * 固定关闭步（N1 §5）——**顺序写死在数组里**。
 *
 * 只有 `disposer` 的时代已经过去：常驻资源必须**作为单元返回**，由框架按阶段逆序释放。
 * 框架内部唯一保留的释放器是配置刷新定时器（`flushBackground`），它不属于任何槽位。
 *
 * 四步：`flushBackground` → `disposeServices` → `disposeClients` → `disposeStores`。
 *
 * - **先停后台**：定时器可能触发 `config` 重跑，必须在拆依赖之前停掉。
 * - **`services` 先于 `clients`**：服务单元 `dispose()` 时可能还要落一次外部调用。
 * - **`stores` 最后**：Prisma / Redis 这类连接在其它一切释放完之后才断。
 * - 每阶段内部**逆序** `dispose()`（后 `init` 的先销毁），单元级失败只记日志。
 *
 * 每步失败记日志、不阻断后续，最后聚合上报。
 */
const SHUTDOWN_ORDER = ['flushBackground', 'disposeServices', 'disposeClients', 'disposeStores'] as const

type ShutdownStepName = (typeof SHUTDOWN_ORDER)[number]

type ShutdownHandles = Record<ShutdownStepName, () => void | Promise<void>>

export interface ShutdownLogger {
  error: (obj: unknown, msg?: string) => void
}

/**
 * 顺序执行关闭步骤；单步抛错记录后**继续**后续步骤，最后聚合上报
 * （避免「一步报错导致后面存储没关」）。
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