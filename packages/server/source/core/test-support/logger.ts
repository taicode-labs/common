import type { LoggerLike } from '../design/unit/types.js'

/**
 * 静默日志：直连工厂的单测用它顶替 `ctx.log`，避免业务单测被日志噪音淹没。
 *
 * **装配型测试不要用**——那里应当传真实的 `ctx.log`，让日志走框架装配出来的实例；
 * 这里只是「没有装配、也不需要观察日志」时的最小替身。
 */
export const silentLogger: LoggerLike = {
  debug() {},
  info() {},
  warn() {},
  error() {},
}