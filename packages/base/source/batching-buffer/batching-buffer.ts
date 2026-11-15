/**
 * 批处理缓冲区配置选项
 */
export interface BatchingBufferOptions<T> {
  /**
   * 批处理模式：批量处理器
   */
  batchProcessor?: (items: T[]) => Promise<void> | void
  
  /**
   * 单个处理模式：单个处理器
   */
  itemProcessor?: (item: T) => Promise<void> | void
  
  /**
   * 缓冲区大小限制，达到此数量时触发处理
   * @default 100
   */
  bufferSize?: number
  
  /**
   * 时间间隔（毫秒），距离上次处理超过此时间时触发处理
   * @default 5000
   */
  flushInterval?: number
  
  /**
   * 是否在添加项目时立即启动定时器
   * @default true
   */
  autoFlush?: boolean
}

/**
 * 批处理缓冲区
 * 
 * 提供数据暂存和批量/单个处理功能的管理对象。
 * 当缓冲区达到指定数量或距离上次处理达到一定时间时，
 * 自动调用处理方法进行数据消费。
 * 
 * @example
 * ```typescript
 * // 批量处理模式
 * const buffer = new BatchingBuffer({
 *   batchProcessor: async (items) => {
 *     console.log('批量处理:', items)
 *     await saveToDatabase(items)
 *   },
 *   bufferSize: 10,
 *   flushInterval: 5000
 * })
 * 
 * // 单个处理模式
 * const buffer = new BatchingBuffer({
 *   itemProcessor: async (item) => {
 *     console.log('单个处理:', item)
 *     await saveToDatabase([item])
 *   },
 *   bufferSize: 1,
 *   flushInterval: 1000
 * })
 * 
 * // 添加数据
 * buffer.add('data1')
 * buffer.add('data2')
 * 
 * // 手动刷新
 * await buffer.flush()
 * 
 * // 销毁
 * buffer.destroy()
 * ```
 */
export class BatchingBuffer<T> {
  private buffer: T[] = []
  private timer: ReturnType<typeof setTimeout> | null = null
  private isDestroyed: boolean = false
  private lastFlushTime: number = Date.now()
  private readonly batchProcessor?: (items: T[]) => Promise<void> | void
  private readonly itemProcessor?: (item: T) => Promise<void> | void
  private readonly bufferSize: number
  private readonly flushInterval: number
  private readonly autoFlush: boolean

  constructor(options: BatchingBufferOptions<T>) {
    // 验证处理器配置
    if (!options.batchProcessor && !options.itemProcessor) {
      throw new Error('必须提供 batchProcessor 或 itemProcessor 其中之一')
    }
    
    if (options.batchProcessor && options.itemProcessor) {
      throw new Error('只能选择 batchProcessor 或 itemProcessor 中的一个')
    }

    this.batchProcessor = options.batchProcessor
    this.itemProcessor = options.itemProcessor
    this.bufferSize = options.bufferSize ?? 100
    this.flushInterval = options.flushInterval ?? 5000
    this.autoFlush = options.autoFlush ?? true

    // 验证配置参数
    if (this.bufferSize <= 0) {
      throw new Error('bufferSize 必须大于 0')
    }
    
    if (this.flushInterval <= 0) {
      throw new Error('flushInterval 必须大于 0')
    }
  }

  /**
   * 添加数据到缓冲区
   * @param item 要添加的数据项
   */
  add(item: T): void {
    if (this.isDestroyed) {
      throw new Error('BatchingBuffer 已被销毁，不能添加新数据')
    }

    this.buffer.push(item)

    // 检查是否需要基于大小触发处理
    if (this.buffer.length >= this.bufferSize) {
      this.processBufferSync()
      return
    }

    // 启动或重置定时器
    if (this.autoFlush) {
      this.resetTimer()
    }
  }

  /**
   * 批量添加数据到缓冲区
   * @param items 要添加的数据项数组
   */
  addBatch(items: T[]): void {
    if (this.isDestroyed) {
      throw new Error('BatchingBuffer 已被销毁，不能添加新数据')
    }

    let i = 0
    while (i < items.length) {
      // 填充缓冲区直到达到大小限制
      while (i < items.length && this.buffer.length < this.bufferSize) {
        this.buffer.push(items[i])
        i++
      }
      
      // 如果缓冲区满了，处理它
      if (this.buffer.length >= this.bufferSize) {
        this.processBufferSync()
      }
    }

    // 处理剩余的项目（如果有的话）
    if (this.buffer.length > 0) {
      this.processBufferSync()
    }
  }

  /**
   * 手动刷新缓冲区，处理所有待处理的数据
   * @returns Promise，在处理完成后 resolve
   */
  async flush(): Promise<void> {
    return this.processBufferAsync()
  }

  /**
   * 获取当前缓冲区中的数据数量
   */
  get size(): number {
    return this.buffer.length
  }

  /**
   * 检查缓冲区是否为空
   */
  get isEmpty(): boolean {
    return this.buffer.length === 0
  }

  /**
   * 检查是否已被销毁
   */
  get destroyed(): boolean {
    return this.isDestroyed
  }

  /**
   * 获取距离上次刷新的时间（毫秒）
   */
  get timeSinceLastFlush(): number {
    return Date.now() - this.lastFlushTime
  }

  /**
   * 非破坏性复位：停定时器、丢弃待处理数据，实例仍可继续使用。
   *
   * 与 `destroy()` 的分工：
   * - `reset()` 是**测试期复位**：实例保持可用，后续 `add()` / `flush()` 照常；
   * - `destroy()` 是**生产关闭语义**：终态，之后 `add()` 抛错。
   *
   * 已销毁的实例不会被 `reset()` 复活（`add()` 仍然抛错）——销毁是单向的。
   */
  reset(): void {
    this.clearTimer()
    this.buffer = []
    this.lastFlushTime = Date.now()
  }

  /**
   * 销毁缓冲区，清理定时器并处理剩余数据
   * @param flushRemaining 是否处理剩余数据，默认为 true
   */
  async destroy(flushRemaining: boolean = true): Promise<void> {
    if (this.isDestroyed) {
      return
    }

    this.clearTimer()

    if (flushRemaining && this.buffer.length > 0) {
      await this.processBufferAsync()
    } else {
      this.buffer = []
    }

    this.isDestroyed = true
  }

  /**
   * 重置定时器
   */
  private resetTimer(): void {
    this.clearTimer()
    
    this.timer = setTimeout(() => {
      this.processBufferSync()
    }, this.flushInterval)
  }

  /**
   * 清除定时器
   */
  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  /**
   * 同步处理缓冲区（用于基于大小的触发）
   */
  private processBufferSync(): void {
    if (this.buffer.length === 0 || this.isDestroyed) {
      return
    }

    this.clearTimer()
    const itemsToProcess = this.buffer.splice(0)

    try {
      if (this.batchProcessor) {
        // 批量处理模式
        const result = this.batchProcessor(itemsToProcess)
        // 如果返回 Promise，处理异步
        if (result && typeof result.then === 'function') {
          result.catch(() => {
            // 处理失败时，将数据重新放回缓冲区开头
            this.buffer.unshift(...itemsToProcess)
          })
        }
      } else if (this.itemProcessor) {
        // 单个处理模式 - 同步处理每个项目
        for (let i = 0; i < itemsToProcess.length; i++) {
          const item = itemsToProcess[i]
          try {
            const result = this.itemProcessor(item)
            // 如果返回 Promise，处理异步
            if (result && typeof result.then === 'function') {
              result.catch(() => {
                // 处理失败时，将数据重新放回缓冲区开头
                this.buffer.unshift(item)
              })
            }
          } catch (error) {
            // 同步错误处理 - 只把未处理的项目放回缓冲区
            this.buffer.unshift(...itemsToProcess.slice(i))
            throw error
          }
        }
      }
      this.lastFlushTime = Date.now()
    } catch (error) {
      // 批量处理模式的错误处理
      if (this.batchProcessor) {
        this.buffer.unshift(...itemsToProcess)
      }
      throw error
    }
  }

  /**
   * 异步处理缓冲区（用于手动刷新和销毁）
   */
  private async processBufferAsync(): Promise<void> {
    if (this.buffer.length === 0) {
      return
    }

    this.clearTimer()
    const itemsToProcess = this.buffer.splice(0)

    try {
      if (this.batchProcessor) {
        // 批量处理模式
        await this.batchProcessor(itemsToProcess)
      } else if (this.itemProcessor) {
        // 单个处理模式
        for (const item of itemsToProcess) {
          await this.itemProcessor(item)
        }
      }
      this.lastFlushTime = Date.now()
    } catch (error) {
      // 处理失败时，将数据重新放回缓冲区开头（如果没有被销毁）
      if (!this.isDestroyed) {
        this.buffer.unshift(...itemsToProcess)
      }
      throw error
    }
  }
}
