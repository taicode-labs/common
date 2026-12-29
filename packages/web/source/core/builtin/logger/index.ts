import { Logger as BaseLogger } from '@taicode/common-base'

import type { LogLevel, LogRecord, LogTransport } from '@taicode/common-base'

/** 可下载的一条日志：时间、级别、首参描述与其余参数 */
export interface LogEntry {
  readonly time: string
  readonly level: LogLevel
  readonly message: string
  readonly detail?: string
}

export interface LoggerOptions {
  /** 最低输出级别，默认 `info` */
  readonly level?: LogLevel
  /** 内存里保留的条数，默认 200；只影响下载，不影响 transports */
  readonly maxEntries?: number
  /** 额外出口（错误上报等），与内存记录并行 */
  readonly transports?: readonly LogTransport[]
}

const ERROR_LEVELS: readonly LogLevel[] = ['error', 'fatal']

function describeArg(arg: unknown): string {
  if (typeof arg === 'string') return arg
  if (arg instanceof Error) return arg.stack ?? `${arg.name}: ${arg.message}`
  if (typeof arg === 'object' && arg !== null) {
    try {
      return JSON.stringify(arg)
    } catch {
      return String(arg)
    }
  }
  return String(arg)
}

function toEntry(record: LogRecord): LogEntry {
  const [head, ...rest] = record.args
  return {
    time: record.timestamp.toISOString(),
    level: record.level,
    message: head === undefined ? '' : describeArg(head),
    ...(rest.length === 0 ? {} : { detail: rest.map(describeArg).join('\n') }),
  }
}

/** 内存出口：给下载入口提供可订阅快照；应用也可以换成自己的上报 transport */
class MemoryLogStore implements LogTransport {
  readonly name = 'web-memory'
  private entries: readonly LogEntry[] = []
  private readonly listeners = new Set<() => void>()
  private readonly maxEntries: number

  constructor(maxEntries: number) {
    this.maxEntries = maxEntries
  }

  log(record: LogRecord): void {
    const next = [...this.entries, toEntry(record)]
    this.entries = next.length > this.maxEntries ? next.slice(next.length - this.maxEntries) : next
    for (const listener of this.listeners) listener()
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  snapshot(): readonly LogEntry[] {
    return this.entries
  }

  clear(): void {
    if (this.entries.length === 0) return
    this.entries = []
    for (const listener of this.listeners) listener()
  }
}

function consolePrint(level: LogLevel, ...args: unknown[]): void {
  const method = level === 'error' || level === 'fatal'
    ? console.error
    : level === 'warn'
      ? console.warn
      : level === 'info'
        ? console.info
        : console.debug
  method(`[${level.toUpperCase()}]`, ...args)
}

/**
 * 浏览器日志器：级别过滤、控制台输出与内存记录。
 *
 * 与 server 的 `logger` 同一套出口语义（`LogTransport`），应用可以追加错误上报等
 * transport；内存记录只服务于「下载错误日志」。
 */
export class Logger {
  private readonly inner: BaseLogger
  private readonly store: MemoryLogStore

  constructor(options: LoggerOptions = {}) {
    this.store = new MemoryLogStore(options.maxEntries ?? 200)
    this.inner = new BaseLogger({
      level: options.level ?? 'info',
      transports: [this.store, ...(options.transports ?? [])],
      print: consolePrint,
    })
  }

  trace(...args: unknown[]): void { this.inner.trace(...args) }

  debug(...args: unknown[]): void { this.inner.debug(...args) }

  info(...args: unknown[]): void { this.inner.info(...args) }

  warn(...args: unknown[]): void { this.inner.warn(...args) }

  error(...args: unknown[]): void { this.inner.error(...args) }

  fatal(...args: unknown[]): void { this.inner.fatal(...args) }

  get level(): LogLevel {
    return this.inner.level
  }

  set level(level: LogLevel) {
    this.inner.level = level
  }

  addTransport(transport: LogTransport): void {
    this.inner.addTransport(transport)
  }

  removeTransport(name: string): void {
    this.inner.removeTransport(name)
  }

  /** 内存里的记录；React 侧用 `useSyncExternalStore` 直接读 */
  getEntries(): readonly LogEntry[] {
    return this.store.snapshot()
  }

  subscribe(listener: () => void): () => void {
    return this.store.subscribe(listener)
  }

  /** 是否出现过错误级别的日志；下载入口据此显示 */
  hasErrors(): boolean {
    return this.store.snapshot().some((entry) => ERROR_LEVELS.includes(entry.level))
  }

  clear(): void {
    this.store.clear()
  }

  /**
   * 导出为可直接附进工单的文本。
   *
   * `environment` 由平台提供（URL / UA / 语言 / 视口），内核不直接读浏览器全局；
   * 省略时只导出日志本身。
   */
  export(environment: readonly string[] = []): string {
    const lines = this.store.snapshot().map((entry) => {
      const head = `${entry.time} [${entry.level.toUpperCase()}] ${entry.message}`
      if (entry.detail === undefined) return head
      return `${head}\n${entry.detail.split('\n').map((line) => `  ${line}`).join('\n')}`
    })
    return [
      '# @taicode/common-web 错误日志',
      ...environment.map((line) => `# ${line}`),
      '',
      ...lines,
      '',
    ].join('\n')
  }
}

/** 内核与业务共用的日志器 */
export const logger = new Logger()

/** 带时间戳的错误日志文件名 */
export function createErrorLogFilename(now: Date = new Date()): string {
  return `error-log-${now.toISOString().replace(/[:.]/g, '-')}.txt`
}
