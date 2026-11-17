/**
 * 框架与业务模块共用的日志形状。
 *
 * 骨架只按 `(obj, msg)` 形态打日志；`app.log`（pino）与 `@taicode/common-base` 的
 * `Logger` 都满足。`AppLogger`（只要求 `debug` / `error`）是内核的最小契约，
 * server 的模块可以要求更多级别，因此单独声明。
 */
export interface LoggerLike {
  debug: (obj: unknown, msg?: string) => void
  info: (obj: unknown, msg?: string) => void
  warn: (obj: unknown, msg?: string) => void
  error: (obj: unknown, msg?: string) => void
}

/**
 * 把任意日志实现补齐成 `LoggerLike`。
 *
 * 内核只承诺 `debug` / `error`（`start()` 直接调用时，模块拿到的是最小 `AppLogger`），
 * 而 server 的模块会用 `info` / `warn`。缺的级别补成 no-op，已有的级别原样透传——
 * `startServer()` 传进来的转发 logger 是全量的，不能在这里被削成两个级别。
 */
export function normalizeLogger(log: Partial<LoggerLike> | undefined): LoggerLike {
  const emit =
    (level: keyof LoggerLike) =>
    (obj: unknown, message?: string): void => {
      log?.[level]?.(obj, message)
    }

  return { debug: emit('debug'), info: emit('info'), warn: emit('warn'), error: emit('error') }
}
