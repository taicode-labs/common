import type { FastifyInstance } from 'fastify'

import type { LoggerLike } from './types.js'

/**
 * 内置信号处理（design §4.1 第 15 步尾部）。
 *
 * `SIGTERM` / `SIGINT` / `uncaughtException` / `unhandledRejection` ⇒ `app.close()`（触发 onClose
 * 的关闭 7 步）⇒ `process.exit(0/1)`。可通过 `signal: false` 整体关掉（测试 / 嵌入场景）。
 *
 * @returns detach 函数（移除本次注册的监听器）
 */
export function attachSignalHandlers(app: FastifyInstance, log: LoggerLike): () => void {
  let closing = false

  const shutdown = (signal: string, code: number): void => {
    if (closing) {
      return
    }
    closing = true
    log.info({ signal }, '[server] received shutdown signal')
    app.close().then(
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
