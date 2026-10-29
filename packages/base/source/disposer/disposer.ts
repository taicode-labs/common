import { logger } from '../logger/index.js'

type CleanupFunction = () => unknown | Promise<unknown>

/**
 * 清理失败时的日志出口（结构性类型）。
 *
 * 既兼容 base 全局 logger 的可变参形式 `(...args: unknown[])`，
 * 也兼容 pino 的 `log.error(obj, msg)`；调用方传入应用自己的 logger 后，
 * 失败日志就不会落进 console，而是进应用日志流。
 */
export interface DisposerLogSink {
  error(payload: unknown, message?: string): void
}

export interface DisposerOptions {
  /** 失败日志出口；不传则回退到 base 全局 logger */
  log?: DisposerLogSink
  /** 日志标签，用于区分是哪个阶段的 disposer（缺省 `disposer`） */
  label?: string
}

export class Disposer {
  private cleanupFunctions: CleanupFunction[] = []

  constructor(private readonly opts: DisposerOptions = {}) {}

  // 添加清理函数
  add(cleanupFn: CleanupFunction): void {
    this.cleanupFunctions.push(cleanupFn)
  }

  // 执行所有清理函数（LIFO：后注册的先执行）
  async dispose(): Promise<void> {
    const cleanupFunctions = this.cleanupFunctions
    this.cleanupFunctions = []

    // 后创建的东西依赖先创建的，必须**后**销毁：逆注册序执行
    for (const cleanupFn of [...cleanupFunctions].reverse()) {
      try {
        await cleanupFn()
      } catch (error) {
        // 单个清理失败不阻断后续，也不向调用方抛出
        const label = this.opts.label ?? 'disposer'
        const sink = this.opts.log ?? logger
        sink.error({ error }, `[${label}] cleanup failed`)
      }
    }
  }
}
