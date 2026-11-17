import type { LoggerLike } from '../logger.js'

/**
 * 内置信号处理。
 *
 * `SIGTERM` / `SIGINT` / `uncaughtException` / `unhandledRejection` ⇒ `close()`（模块 dispose 链）
 * ⇒ `process.exit(0/1)`。只有 `startServer` 且真正 listen 时安装；测试不装——退出由测试框架决定。
 *
 * @returns detach 函数（移除本次注册的监听器）
 */
export function attachSignalHandlers(close: () => Promise<void>, log: LoggerLike): () => void {
  let closing = false

  const shutdown = (signal: string, code: number): void => {
    if (closing) {
      return
    }
    closing = true
    log.info({ signal }, '[server] received shutdown signal')
    close().then(
      () => {
        log.info({ signal }, '[server] shutdown complete')
        process.exit(code)
      },
      (error: unknown) => {
        log.error({ error }, '[server] error during shutdown')
        process.exit(1)
      },
    )
  }

  const onSigterm = (): void => shutdown('SIGTERM', 0)
  const onSigint = (): void => shutdown('SIGINT', 0)
  const onUncaught = (error: unknown): void => {
    log.error({ error }, '[server] uncaught exception')
    shutdown('uncaughtException', 1)
  }
  const onRejection = (reason: unknown): void => {
    log.error({ reason }, '[server] unhandled rejection')
    shutdown('unhandledRejection', 1)
  }

  process.on('SIGTERM', onSigterm)
  process.on('SIGINT', onSigint)
  process.on('uncaughtException', onUncaught)
  process.on('unhandledRejection', onRejection)

  return () => {
    process.off('SIGTERM', onSigterm)
    process.off('SIGINT', onSigint)
    process.off('uncaughtException', onUncaught)
    process.off('unhandledRejection', onRejection)
  }
}
