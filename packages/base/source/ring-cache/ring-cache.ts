/**
 * 环形缓存（Ring Cache）实现
 * 专门用于日志场景的FIFO（先进先出）缓存
 * 
 * 特点：
 * - FIFO行为：新数据总是添加到尾部，当容量满时从头部移除旧数据
 * - 固定容量：避免内存无限增长
 * - 高效操作：O(1)的添加和访问操作
 * - 适用场景：日志记录、事件历史、时间序列数据等
 */

/**
 * 环形缓存配置选项
 */
export interface RingCacheOptions {
  /** 缓存容量，默认为1000 */
  capacity?: number
}

/**
 * 环形缓存条目
 */
export interface RingCacheEntry<T> {
  /** 数据 */
  data: T
  /** 添加时间戳 */
  timestamp: Date
  /** 条目ID */
  id: string
}

/**
 * 环形缓存统计信息
 */
export interface RingCacheStats {
  /** 当前条目数量 */
  size: number
  /** 缓存容量 */
  capacity: number
  /** 是否已满 */
  isFull: boolean
  /** 最旧条目的时间戳 */
  oldestTimestamp?: Date
  /** 最新条目的时间戳 */
  newestTimestamp?: Date
  /** 总共添加的条目数（包括已被覆盖的） */
  totalAdded: number
}

/**
 * 环形缓存实现
 * 使用固定大小的数组实现FIFO行为的环形缓存
 */
export class RingCache<T> {
  private buffer: (RingCacheEntry<T> | undefined)[]
  private head: number = 0  // 指向最旧的元素
  private tail: number = 0  // 指向下一个要插入的位置
  private size: number = 0
  private capacity: number
  private totalAdded: number = 0
  private nextId: number = 1

  constructor(options: RingCacheOptions = {}) {
    this.capacity = options.capacity ?? 1000
    if (this.capacity <= 0) {
      throw new Error('Capacity must be greater than 0')
    }
    this.buffer = new Array(this.capacity)
  }

  /**
   * 添加新条目到缓存
   * 如果缓存已满，将覆盖最旧的条目
   */
  add(data: T): RingCacheEntry<T> {
    const entry: RingCacheEntry<T> = {
      data,
      timestamp: new Date(),
      id: this.generateId()
    }

    this.buffer[this.tail] = entry
    this.tail = (this.tail + 1) % this.capacity
    this.totalAdded++

    if (this.size < this.capacity) {
      this.size++
    } else {
      // 缓存已满，头指针也需要移动
      this.head = (this.head + 1) % this.capacity
    }

    return entry
  }

  /**
   * 获取所有缓存条目（按添加顺序）
   */
  getAll(): RingCacheEntry<T>[] {
    if (this.size === 0) {
      return []
    }

    const result: RingCacheEntry<T>[] = []
    
    for (let i = 0; i < this.size; i++) {
      const index = (this.head + i) % this.capacity
      const entry = this.buffer[index]
      if (entry) {
        result.push(entry)
      }
    }

    return result
  }

  /**
   * 获取最近的N个条目
   */
  getRecent(count: number): RingCacheEntry<T>[] {
    if (count <= 0 || this.size === 0) {
      return []
    }

    const actualCount = Math.min(count, this.size)
    const result: RingCacheEntry<T>[] = []

    // 从尾部向前获取
    for (let i = 0; i < actualCount; i++) {
      const index = (this.tail - 1 - i + this.capacity) % this.capacity
      const entry = this.buffer[index]
      if (entry) {
        result.unshift(entry) // 保持时间顺序
      }
    }

    return result
  }

  /**
   * 获取最旧的N个条目
   */
  getOldest(count: number): RingCacheEntry<T>[] {
    if (count <= 0 || this.size === 0) {
      return []
    }

    const actualCount = Math.min(count, this.size)
    const result: RingCacheEntry<T>[] = []

    for (let i = 0; i < actualCount; i++) {
      const index = (this.head + i) % this.capacity
      const entry = this.buffer[index]
      if (entry) {
        result.push(entry)
      }
    }

    return result
  }

  /**
   * 根据时间范围获取条目
   */
  getByTimeRange(start: Date, end: Date): RingCacheEntry<T>[] {
    return this.getAll().filter(entry => 
      entry.timestamp >= start && entry.timestamp <= end
    )
  }

  /**
   * 搜索满足条件的条目
   */
  search(predicate: (entry: RingCacheEntry<T>) => boolean): RingCacheEntry<T>[] {
    return this.getAll().filter(predicate)
  }

  /**
   * 获取缓存统计信息
   */
  getStats(): RingCacheStats {
    const all = this.getAll()
    
    return {
      size: this.size,
      capacity: this.capacity,
      isFull: this.size >= this.capacity,
      oldestTimestamp: all.length > 0 ? all[0].timestamp : undefined,
      newestTimestamp: all.length > 0 ? all[all.length - 1].timestamp : undefined,
      totalAdded: this.totalAdded
    }
  }

  /**
   * 检查缓存是否为空
   */
  isEmpty(): boolean {
    return this.size === 0
  }

  /**
   * 检查缓存是否已满
   */
  isFull(): boolean {
    return this.size >= this.capacity
  }

  /**
   * 获取当前缓存大小
   */
  getSize(): number {
    return this.size
  }

  /**
   * 获取缓存容量
   */
  getCapacity(): number {
    return this.capacity
  }

  /**
   * 清空缓存
   */
  clear(): void {
    this.buffer = new Array(this.capacity)
    this.head = 0
    this.tail = 0
    this.size = 0
    this.totalAdded = 0
    this.nextId = 1
  }

  /**
   * 导出为数组格式
   */
  toArray(): T[] {
    return this.getAll().map(entry => entry.data)
  }

  /**
   * 导出为JSON格式
   */
  toJSON(): string {
    return JSON.stringify(this.getAll(), null, 2)
  }

  /**
   * 生成唯一ID
   */
  private generateId(): string {
    return `${Date.now()}-${this.nextId++}`
  }

  /**
   * 创建迭代器，支持for...of语法
   */
  *[Symbol.iterator](): Iterator<RingCacheEntry<T>> {
    for (let i = 0; i < this.size; i++) {
      const index = (this.head + i) % this.capacity
      const entry = this.buffer[index]
      if (entry) {
        yield entry
      }
    }
  }
}
