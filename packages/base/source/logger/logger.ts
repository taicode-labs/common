// 基础 Logger 实现，支持简单的日志输出和扩展能力
import { DefaultLogFormatter, defaultLogFormatter, LogFormatter } from './formatter'
import { LogTransport, LogRecord } from './transport'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface LoggerOptions {
  level?: LogLevel
  /** LogTransport 实例数组，用于处理结构化日志数据 */
  transports?: LogTransport[]
  /** 格式化器实例 */
  formatter?: LogFormatter
  /** 传统的 print 函数，用于向后兼容 */
  print?: (level: LogLevel, ...args: any[]) => void
}

export class Logger {
  private level: LogLevel
  private transports: LogTransport[]
  private formatter: LogFormatter
  private print?: (level: LogLevel, ...args: any[]) => void

  constructor(options: LoggerOptions = {}) {
    this.level = options.level || 'info'
    this.formatter = options.formatter || defaultLogFormatter
    this.transports = options.transports || []
    this.print = options.print

    // 如果没有 transports 且没有 print，使用默认的控制台输出
    if (this.transports.length === 0 && !this.print) {
      this.print = this.defaultPrint
    }
  }

  private defaultPrint(level: LogLevel, ...args: any[]) {
    const prefix = `[${level.toUpperCase()}]`;
    // eslint-disable-next-line no-console
    (console[level] || console.log)(prefix, ...args)
  }

  private shouldLog(level: LogLevel): boolean {
    const order: LogLevel[] = ['debug', 'info', 'warn', 'error']
    return order.indexOf(level) >= order.indexOf(this.level)
  }

  /**
   * 记录日志到所有 transports
   */
  private logToTransports(level: LogLevel, args: any[]): void {
    if (this.transports.length === 0) {
      return
    }

    const record: LogRecord = {
      level,
      timestamp: new Date(),
      args: [...args] // 创建副本避免引用问题
    }

    // 并行发送到所有 transports
    this.transports.forEach(transport => {
      try {
        const result = transport.log(record)
        // 如果返回 Promise，静默处理错误
        if (result && typeof result.catch === 'function') {
          result.catch(() => {
            // 静默处理 transport 错误，避免影响主程序
          })
        }
      } catch {
        // 静默处理 transport 错误，避免影响主程序
      }
    })
  }

  /**
   * 使用传统 print 方式记录日志（向后兼容）
   */
  private logToPrint(level: LogLevel, args: any[]): void {
    if (!this.print) {
      return
    }

    // 为了向后兼容，保持原始行为：传递格式化后的参数
    const formattedArgs = this.formatter.formatArguments(args)
    this.print(level, ...formattedArgs)
  }

  debug(...args: any[]) {
    if (this.shouldLog('debug')) {
      this.logToTransports('debug', args)
      this.logToPrint('debug', args)
    }
  }

  info(...args: any[]) {
    if (this.shouldLog('info')) {
      this.logToTransports('info', args)
      this.logToPrint('info', args)
    }
  }

  warn(...args: any[]) {
    if (this.shouldLog('warn')) {
      this.logToTransports('warn', args)
      this.logToPrint('warn', args)
    }
  }

  error(...args: any[]) {
    if (this.shouldLog('error')) {
      this.logToTransports('error', args)
      this.logToPrint('error', args)
    }
  }

  /**
   * 添加 LogTransport
   */
  addTransport(transport: LogTransport): void {
    this.transports.push(transport)
  }

  /**
   * 移除 LogTransport
   */
  removeTransport(transportName: string): void {
    this.transports = this.transports.filter(t => t.name !== transportName)
  }

  /**
   * 获取所有 LogTransports
   */
  getTransports(): readonly LogTransport[] {
    return [...this.transports]
  }

  /**
   * 关闭所有 LogTransports
   */
  async close(): Promise<void> {
    const closePromises = this.transports
      .map(transport => transport.close?.())
      .filter(Boolean) as Promise<void>[]

    await Promise.all(closePromises)
  }
}

export const logger = new Logger()
