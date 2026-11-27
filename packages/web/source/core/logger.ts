import { Logger } from '@taicode/common-base'

import type { LogLevel, LogRecord, LogTransport } from '@taicode/common-base'

/** 可下载的一条日志：时间、级别、首参描述与其余参数 */
export interface WebLogEntry {
  readonly time: string
  readonly level: LogLevel
  readonly message: string
  readonly detail?: string
}

export interface WebLoggerOptions {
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

function toEntry(record: LogRecord): WebLogEntry {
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
  private entries: readonly WebLogEntry[] = []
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

  snapshot(): readonly WebLogEntry[] {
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

function environmentLines(): string[] {
  if (typeof window === 'undefined') return []
  const viewport = `${window.innerWidth}×${window.innerHeight}`
  return [
    `URL: ${window.location.href}`,
    `User-Agent: ${typeof navigator === 'undefined' ? '' : navigator.userAgent}`,
    `语言: ${typeof document === 'undefined' ? '' : document.documentElement.lang}`,
    `视口: ${viewport}`,
    `时间: ${new Date().toISOString()}`,
  ]
}

/**
 * 浏览器日志器：级别过滤、控制台输出与内存记录。
 *
 * 与 server 的 `logger` 同一套出口语义（`LogTransport`），应用可以追加错误上报等
 * transport；内存记录只服务于「下载错误日志」。
 */
export class WebLogger {
  private readonly inner: Logger
  private readonly store: MemoryLogStore

  constructor(options: WebLoggerOptions = {}) {
    this.store = new MemoryLogStore(options.maxEntries ?? 200)
    this.inner = new Logger({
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
  getEntries(): readonly WebLogEntry[] {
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

  /** 导出为可直接附进工单的文本 */
  export(): string {
    const lines = this.store.snapshot().map((entry) => {
      const head = `${entry.time} [${entry.level.toUpperCase()}] ${entry.message}`
      if (entry.detail === undefined) return head
      return `${head}\n${entry.detail.split('\n').map((line) => `  ${line}`).join('\n')}`
    })
    return [
      '# @taicode/common-web 错误日志',
      ...environmentLines().map((line) => `# ${line}`),
      '',
      ...lines,
      '',
    ].join('\n')
  }
}

/** 内核与业务共用的浏览器日志器 */
export const logger = new WebLogger()

/** 触发浏览器下载；非浏览器环境直接跳过 */
export function downloadText(content: string, filename: string): void {
  if (typeof document === 'undefined') return
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  setTimeout(() => { URL.revokeObjectURL(url) }, 0)
}

/** 带时间戳的错误日志文件名 */
export function errorLogFilename(now: Date = new Date()): string {
  return `error-log-${now.toISOString().replace(/[:.]/g, '-')}.txt`
}
