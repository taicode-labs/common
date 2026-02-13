// 基础 Logger 实现，支持简单的日志输出和扩展能力
import type { LogTransport, LogRecord } from './transport.js'
import { defaultLogFormatter, type LogFormatter } from './formatter.js'

export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal'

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
  private _level: LogLevel
  private formatter: LogFormatter
  private transports: LogTransport[]
  private print?: (level: LogLevel, ...args: any[]) => void

  constructor(options: LoggerOptions = {}) {
    this._level = options.level || 'info'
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
    // 映射 pino 兼容的 level 到 console 方法
    let consoleMethod: (...args: any[]) => void;
    switch (level) {
      case 'trace':
      case 'debug':
        consoleMethod = console.debug || console.log;
        break;
      case 'info':
        consoleMethod = console.info || console.log;
        break;
      case 'warn':
        consoleMethod = console.warn || console.log;
        break;
      case 'error':
      case 'fatal':
        consoleMethod = console.error || console.log;
        break;
      default:
        consoleMethod = console.log;
    }
    // eslint-disable-next-line no-console
    consoleMethod(prefix, ...args)
  }

  private shouldLog(level: LogLevel): boolean {
    const order: LogLevel[] = ['trace', 'debug', 'info', 'warn', 'error', 'fatal']
    return order.indexOf(level) >= order.indexOf(this._level)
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

  trace(...args: any[]) {
    if (this.shouldLog('trace')) {
      this.logToTransports('trace', args)
      this.logToPrint('trace', args)
    }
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

  fatal(...args: any[]) {
    if (this.shouldLog('fatal')) {
      this.logToTransports('fatal', args)
      this.logToPrint('fatal', args)
    }
  }

  silent() {
    // Pino 兼容的 silent 方法 - 无操作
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
  async closeTransports(): Promise<void> {
    const closePromises = this.transports
      .map(transport => transport.close?.())
      .filter(Boolean) as Promise<void>[]

    await Promise.all(closePromises)
  }

  /**
   * Pino 兼容的 child 方法
   * 创建一个共享配置的子 logger
   */
  child(bindings?: Record<string, any>, options?: Partial<LoggerOptions>): Logger {
    // 合并选项，子 logger 继承父 logger 的配置
    const childOptions: LoggerOptions = {
      level: options?.level || this._level,
      transports: options?.transports || this.transports,
      formatter: options?.formatter || this.formatter,
      print: options?.print || this.print
    }

    const childLogger = new Logger(childOptions)
    
    // 如果提供了 bindings，我们可以在这里处理
    // 目前的实现中，bindings 主要用于标识，不直接影响日志输出
    // 在更完整的实现中，这些 bindings 会被添加到每个日志条目中
    
    return childLogger
  }

  /**
   * Pino 兼容的 level getter/setter
   */
  get level(): LogLevel {
    return this._level
  }

  set level(newLevel: LogLevel) {
    this._level = newLevel
  }
}

export const logger = new Logger()
