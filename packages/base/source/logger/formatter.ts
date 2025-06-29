/**
 * 格式化器配置模块
 * 提供各种类型数据的格式化功能
 */
import { UserError, SystemError, UnknownError } from '../error'

export interface FormatterConfig {
  /** 错误对象格式化器 */
  error?: (error: unknown) => string
  /** 日期格式化器 */
  date?: (date: Date) => string
  /** 对象格式化器 */
  object?: (obj: any) => string
  /** 数组格式化器 */
  array?: (arr: any[]) => string
  /** 函数格式化器 */
  function?: (fn: Function) => string
  /** 其他类型格式化器 */
  other?: (value: any) => string
}

/**
 * 日志格式化器接口
 * 定义格式化器的核心方法
 */
export interface LogFormatter {
  /** 格式化单个参数 */
  format(arg: any): string
  /** 格式化参数数组 */
  formatArguments(args: any[]): string[]
}

export interface ErrorFormatterOptions {
  /** 是否显示堆栈信息 */
  showStack?: boolean
  /** 是否显示错误上下文 */
  showContext?: boolean
  /** 是否使用颜色（在支持的终端中） */
  useColors?: boolean
}

/**
 * 日志格式化器
 * 负责根据配置格式化各种类型的参数
 */
export class DefaultLogFormatter implements LogFormatter {
  private errorOptions: ErrorFormatterOptions
  private config: Required<Omit<FormatterConfig, 'error'>>

  constructor(config: FormatterConfig = {}, errorOptions: ErrorFormatterOptions = {}) {
    this.errorOptions = {
      showStack: errorOptions.showStack ?? true,
      showContext: errorOptions.showContext ?? true,
      useColors: errorOptions.useColors ?? true,
    }

    this.config = {
      date: config.date || this.formatDate.bind(this),
      object: config.object || this.formatObject.bind(this),
      array: config.array || this.formatArray.bind(this),
      function: config.function || this.formatFunction.bind(this),
      other: config.other || this.formatOther.bind(this),
    }
  }

  /**
   * 格式化单个参数
   */
  format(arg: any): string {
    if (arg instanceof Error) {
      return this.formatError(arg, this.errorOptions)
    }

    if (arg instanceof Date) {
      return this.config.date(arg)
    }

    if (Array.isArray(arg)) {
      return this.config.array(arg)
    }

    if (typeof arg === 'function') {
      return this.config.function(arg)
    }

    if (typeof arg === 'object' && arg !== null) {
      return this.config.object(arg)
    }

    return this.config.other(arg)
  }

  /**
   * 格式化参数数组
   */
  formatArguments(args: any[]): string[] {
    return args.map(arg => this.format(arg))
  }

  /**
   * 格式化错误对象
   */
  private formatError(error: unknown, options: ErrorFormatterOptions = {}): string {
    const opts = {
      showStack: options.showStack ?? true,
      showContext: options.showContext ?? true,
      useColors: options.useColors ?? true,
    }

    if (UserError.is(error)) {
      return this.formatUserError(error, opts)
    }

    if (SystemError.is(error)) {
      return this.formatSystemError(error, opts)
    }

    if (UnknownError.is(error)) {
      return this.formatUnknownError(error, opts)
    }

    if (error instanceof Error) {
      return this.formatGenericError(error, opts)
    }

    return this.formatUnknownValue(error)
  }

  private formatUserError(error: UserError, opts: Required<ErrorFormatterOptions>): string {
    const lines = [
      this.colorize(`🚫 User Error [${error.type}]`, 'red', opts.useColors),
      `Message: ${error.message}`,
    ]

    if (opts.showContext && error.context) {
      lines.push(`Context: ${this.formatContext(error.context)}`)
    }

    if (opts.showStack && error.stack) {
      lines.push(`Stack: ${error.stack}`)
    }

    return lines.join('\n  ')
  }

  private formatSystemError(error: SystemError, opts: Required<ErrorFormatterOptions>): string {
    const lines = [
      this.colorize(`⚠️ System Error [${error.type}]`, 'yellow', opts.useColors),
      `Message: ${error.message}`,
    ]

    if (opts.showContext && error.context) {
      lines.push(`Context: ${this.formatContext(error.context)}`)
    }

    if (opts.showStack && error.stack) {
      lines.push(`Stack: ${error.stack}`)
    }

    return lines.join('\n  ')
  }

  private formatUnknownError(error: UnknownError, opts: Required<ErrorFormatterOptions>): string {
    const lines = [
      this.colorize('❓ Unknown Error', 'magenta', opts.useColors),
      `Message: ${error.message}`,
    ]

    if (opts.showContext && error.context) {
      lines.push(`Context: ${this.formatContext(error.context)}`)
    }

    if (opts.showStack && error.stack) {
      lines.push(`Stack: ${error.stack}`)
    }

    return lines.join('\n  ')
  }

  private formatGenericError(error: Error, opts: Required<ErrorFormatterOptions>): string {
    const lines = [
      this.colorize(`💥 ${error.name}`, 'red', opts.useColors),
      `Message: ${error.message}`,
    ]

    // 处理额外的错误属性
    const additionalProps = Object.getOwnPropertyNames(error)
      .filter(prop => !['name', 'message', 'stack'].includes(prop))
      .map(prop => `${prop}: ${this.formatSimple((error as any)[prop])}`)
      .filter(Boolean)

    if (additionalProps.length > 0) {
      lines.push(`Additional: ${additionalProps.join(', ')}`)
    }

    if (opts.showStack && error.stack) {
      lines.push(`Stack: ${error.stack}`)
    }

    return lines.join('\n  ')
  }

  private formatUnknownValue(value: unknown): string {
    return `Unknown Error: ${this.formatOther(value)}`
  }

  private formatContext(context: any): string {
    if (!context || typeof context !== 'object') {
      return String(context)
    }

    try {
      return JSON.stringify(context, null, 2)
    } catch {
      return String(context)
    }
  }

  private colorize(text: string, color: string, useColors: boolean): string {
    if (!useColors) {
      return text
    }

    const colors: Record<string, string> = {
      red: '\x1b[31m',
      yellow: '\x1b[33m',
      magenta: '\x1b[35m',
      reset: '\x1b[0m',
    }

    return `${colors[color] || ''}${text}${colors.reset}`
  }

  private formatDate(date: Date): string {
    return date.toISOString()
  }

  private formatObject(obj: any): string {
    if (obj === null) return 'null'
    if (obj === undefined) return 'undefined'

    try {
      return JSON.stringify(obj, null, 2)
    } catch {
      return String(obj)
    }
  }

  private formatArray(arr: any[]): string {
    try {
      return JSON.stringify(arr, null, 2)
    } catch {
      return String(arr)
    }
  }

  private formatFunction(fn: Function): string {
    return `[Function: ${fn.name || 'anonymous'}]`
  }

  private formatSimple(value: any): string {
    if (value === null) return 'null'
    if (value === undefined) return 'undefined'
    if (typeof value === 'string') return value
    if (typeof value === 'number' || typeof value === 'boolean') return String(value)
    if (typeof value === 'symbol') return value.toString()
    if (typeof value === 'bigint') return value.toString() + 'n'

    return String(value)
  }

  private formatOther(value: any): string {
    if (value === null) return '[null]'
    if (value === undefined) return '[undefined]'
    if (typeof value === 'string') return value // 字符串保持原样，不添加类型标识
    if (typeof value === 'number') return `${value}`
    if (typeof value === 'boolean') return `${value}`
    if (typeof value === 'symbol') return `[symbol] ${value.toString()}`
    if (typeof value === 'bigint') return `[bigint] ${value.toString()}n`

    return String(value)
  }
}

/**
 * 默认的日志格式化器实例
 */
export const defaultLogFormatter = new DefaultLogFormatter()
