interface LruNode<T> {
  key: string
  value: T
  prev: LruNode<T> | null
  next: LruNode<T> | null
}

export class LruCache<T> {
  private cache: Map<string, LruNode<T>>
  private maxSize: number
  private head: LruNode<T>
  private tail: LruNode<T>

  constructor(maxSize: number = 100) {
    if (maxSize <= 0) {
      throw new Error('maxSize must be greater than 0')
    }
    
    this.maxSize = maxSize
    this.cache = new Map<string, LruNode<T>>()
    
    // 创建虚拟头尾节点
    this.head = { key: '', value: null as unknown as T, prev: null, next: null }
    this.tail = { key: '', value: null as unknown as T, prev: null, next: null }
    this.head.next = this.tail
    this.tail.prev = this.head
  }

  // 获取缓存中的数据
  get(key: string): T | undefined {
    const node = this.cache.get(key)
    if (!node) {
      return undefined
    }
    
    // 移动到头部（最近使用）
    this.moveToHead(node)
    return node.value
  }

  // 设置缓存数据
  set(key: string, value: T): void {
    const existingNode = this.cache.get(key)
    
    if (existingNode) {
      // 更新现有节点的值并移动到头部
      existingNode.value = value
      this.moveToHead(existingNode)
    } else {
      // 创建新节点
      const newNode: LruNode<T> = {
        key,
        value,
        prev: null,
        next: null
      }
      
      // 检查是否超过容量
      if (this.cache.size >= this.maxSize) {
        // 移除最少使用的节点（尾部）
        const tail = this.removeTail()
        if (tail) {
          this.cache.delete(tail.key)
        }
      }
      
      // 添加到头部
      this.cache.set(key, newNode)
      this.addToHead(newNode)
    }
  }

  // 检查键是否存在
  has(key: string): boolean {
    return this.cache.has(key)
  }

  // 删除指定键
  delete(key: string): boolean {
    const node = this.cache.get(key)
    if (!node) {
      return false
    }
    
    this.removeNode(node)
    this.cache.delete(key)
    return true
  }

  // 获取当前缓存大小
  get size(): number {
    return this.cache.size
  }

  // 获取最大容量
  get capacity(): number {
    return this.maxSize
  }

  // 清空缓存
  clear(): void {
    this.cache.clear()
    this.head.next = this.tail
    this.tail.prev = this.head
  }

  // 获取所有键（按使用频率排序，最近使用的在前）
  keys(): string[] {
    const keys: string[] = []
    let current = this.head.next
    while (current && current !== this.tail) {
      keys.push(current.key)
      current = current.next
    }
    return keys
  }

  // 获取所有值（按使用频率排序，最近使用的在前）
  values(): T[] {
    const values: T[] = []
    let current = this.head.next
    while (current && current !== this.tail) {
      values.push(current.value)
      current = current.next
    }
    return values
  }

  // 获取所有键值对
  entries(): Array<[string, T]> {
    const entries: Array<[string, T]> = []
    let current = this.head.next
    while (current && current !== this.tail) {
      entries.push([current.key, current.value])
      current = current.next
    }
    return entries
  }

  // 私有方法：添加节点到头部
  private addToHead(node: LruNode<T>): void {
    node.prev = this.head
    node.next = this.head.next
    
    if (this.head.next) {
      this.head.next.prev = node
    }
    this.head.next = node
  }

  // 私有方法：移除节点
  private removeNode(node: LruNode<T>): void {
    if (node.prev) {
      node.prev.next = node.next
    }
    if (node.next) {
      node.next.prev = node.prev
    }
  }

  // 私有方法：移动节点到头部
  private moveToHead(node: LruNode<T>): void {
    this.removeNode(node)
    this.addToHead(node)
  }

  // 私有方法：移除尾部节点
  private removeTail(): LruNode<T> | null {
    const lastNode = this.tail.prev
    if (lastNode && lastNode !== this.head) {
      this.removeNode(lastNode)
      return lastNode
    }
    return null
  }
}
