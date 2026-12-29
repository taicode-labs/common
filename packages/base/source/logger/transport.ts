/**
 * LogTransport 抽象接口和实现
 * LogTransport 负责处理和存储结构化的日志数据
 */
import { RingCache } from '../ring-cache/index.js'
import type { LogLevel } from './logger.js'

/**
 * 日志记录接口
 * 包含完整的结构化日志信息
 */
export interface LogRecord {
  /** 日志级别 */
  level: LogLevel
  /** 时间戳 */
  timestamp: Date
  /** 原始参数数组 */
  args: unknown[]
  /** 可选的附加元数据 */
  metadata?: Record<string, unknown>
}

/**
 * LogTransport 抽象接口
 * 负责处理结构化日志数据的存储和管理
 */
export interface LogTransport {
  /** LogTransport 名称 */
  readonly name: string

  /** 最低日志级别 */
  level?: LogLevel

  /** 是否启用 */
  enabled?: boolean

  /**
   * 处理日志记录
   * @param record 结构化的日志记录
   */
  log(record: LogRecord): void | Promise<void>

  /**
   * 关闭 LogTransport，清理资源
   */
  close?(): void | Promise<void>
}

/**
 * 内存 LogTransport 配置选项
 */
export interface MemoryLogTransportOptions {
  /** 最大存储的日志条数 */
  maxRecords?: number
  /** 最低日志级别 */
  level?: LogLevel
  /** 是否启用 */
  enabled?: boolean
}

/**
 * 内存中的日志条目
 */
export interface MemoryLogEntry extends LogRecord {
  /** 唯一标识符 */
  id: string
}

/**
 * 内存 LogTransport 实现
 * 将结构化日志数据存储在内存中，支持查询和分析
 * 使用RingCache实现高效的FIFO行为
 */
export class MemoryLogTransport implements LogTransport {
  public readonly name: string = 'memory'
  public level?: LogLevel
  public enabled: boolean = true

  private cache: RingCache<LogRecord>
  private static readonly LOG_LEVELS: LogLevel[] = ['trace', 'debug', 'info', 'warn', 'error', 'fatal']

  constructor(options: MemoryLogTransportOptions = {}) {
    this.level = options.level
    this.enabled = options.enabled ?? true
    this.cache = new RingCache<LogRecord>({
      capacity: options.maxRecords ?? 1000
    })
  }

  /**
   * 检查是否应该处理此级别的日志
   */
  private shouldLog(level: LogLevel): boolean {
    if (!this.enabled) {
      return false
    }

    if (!this.level) {
      return true
    }

    const currentIndex = MemoryLogTransport.LOG_LEVELS.indexOf(level)
    const minIndex = MemoryLogTransport.LOG_LEVELS.indexOf(this.level)

    return currentIndex >= minIndex
  }

  public log(record: LogRecord): void {
    if (!this.shouldLog(record.level)) {
      return
    }

    this.cache.add(record)
  }

  /**
   * 获取所有日志记录
   */
  public getRecords(): readonly MemoryLogEntry[] {
    return this.cache.getAll().map(entry => ({
      ...entry.data,
      id: entry.id
    }))
  }

  /**
   * 根据级别获取日志记录
   */
  public getRecordsByLevel(level: LogLevel): MemoryLogEntry[] {
    return this.cache.search(entry => entry.data.level === level)
      .map(entry => ({
        ...entry.data,
        id: entry.id
      }))
  }

  /**
   * 根据时间范围获取日志记录
   */
  public getRecordsByTimeRange(start: Date, end: Date): MemoryLogEntry[] {
    return this.cache.getByTimeRange(start, end)
      .map(entry => ({
        ...entry.data,
        id: entry.id
      }))
  }

  /**
   * 搜索日志记录
   * @param predicate 搜索条件函数
   */
  public searchRecords(predicate: (record: MemoryLogEntry) => boolean): MemoryLogEntry[] {
    return this.getRecords().filter(predicate)
  }

  /**
   * 根据参数内容搜索
   * @param searchText 搜索文本
   */
  public searchByContent(searchText: string): MemoryLogEntry[] {
    const lowerSearchText = searchText.toLowerCase()
    return this.cache.search(entry =>
      entry.data.args.some(arg => {
        if (typeof arg === 'string') {
          return arg.toLowerCase().includes(lowerSearchText)
        }
        if (typeof arg === 'object' && arg !== null) {
          try {
            return JSON.stringify(arg).toLowerCase().includes(lowerSearchText)
          } catch {
            return false
          }
        }
        return false
      })
    ).map(entry => ({
      ...entry.data,
      id: entry.id
    }))
  }

  /**
   * 获取最近的 N 条记录
   */
  public getRecentRecords(count: number): MemoryLogEntry[] {
    return this.cache.getRecent(count).map(entry => ({
      ...entry.data,
      id: entry.id
    }))
  }

  /**
   * 获取统计信息
   */
  public getStats(): {
    total: number
    byLevel: Record<LogLevel, number>
    oldestTimestamp?: Date
    newestTimestamp?: Date
  } {
    const cacheStats = this.cache.getStats()
    const all = this.cache.getAll()

    const stats = {
      total: cacheStats.size,
      byLevel: {
        debug: 0,
        info: 0,
        warn: 0,
        error: 0
      } as Record<LogLevel, number>,
      oldestTimestamp: cacheStats.oldestTimestamp,
      newestTimestamp: cacheStats.newestTimestamp
    }

    if (all.length === 0) {
      return stats
    }

    // 统计各级别数量
    all.forEach(entry => {
      stats.byLevel[entry.data.level]++
    })

    return stats
  }

  /**
   * 清空所有记录
   */
  public clear(): void {
    this.cache.clear()
  }

  /**
   * 导出为 JSON 格式
   */
  public exportToJSON(): string {
    return JSON.stringify(this.getRecords(), null, 2)
  }

  /**
   * 关闭 LogTransport
   */
  public close(): void {
    this.clear()
  }
}
