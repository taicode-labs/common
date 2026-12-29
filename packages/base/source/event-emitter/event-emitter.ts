type Unsubscribe = () => void
type EventEmitterListener<T = unknown> = (data: T) => void

export class EventEmitter<Events extends object = object> {
  private listeners: { [K in keyof Events]?: EventEmitterListener<Events[K]>[] } = {}

  constructor() {
    this.on = this.on.bind(this)
    this.off = this.off.bind(this)
    this.once = this.once.bind(this)
    this.emit = this.emit.bind(this)
    this.cleanup = this.cleanup.bind(this)
  }

  /**
   * 订阅事件
   * @param type 事件类型
   * @param listener 回调函数
   */
  on<K extends keyof Events>(type: K, listener: EventEmitterListener<Events[K]>): Unsubscribe {
    if (!this.listeners[type]) {
      this.listeners[type] = []
    }
    this.listeners[type]!.push(listener)

    return () => this.off(type, listener)
  }

  /**
   * 取消订阅
   * @param type 事件类型
   * @param listener 要移除的回调函数（可选）
   */
  off<K extends keyof Events>(type: K, listener?: EventEmitterListener<Events[K]>): void {
    if (!this.listeners[type]) return

    if (!listener) {
      // 移除该事件的所有监听器
      delete this.listeners[type]
    } else {
      // 移除特定监听器
      this.listeners[type] = this.listeners[type]!.filter(
        (fn) => fn !== listener
      )
    }
  }

  /**
   * 触发事件
   * @param type 事件类型
   * @param data 要传递的数据
   */
  emit<K extends keyof Events>(type: K, data: Events[K]): void {
    const listeners = this.listeners[type]
    // 复制数组避免回调中取消订阅导致的遍历问题
    if (listeners) {
      listeners.slice().forEach((fn) => fn(data))
    }
  }

  /**
   * 一次性订阅
   * @param type 事件类型
   * @param listener 回调函数
   */
  once<K extends keyof Events>(type: K, listener: EventEmitterListener<Events[K]>): void {
    const onceWrapper: EventEmitterListener<Events[K]> = (data) => {
      listener(data)
      this.off(type, onceWrapper)
    }
    this.on(type, onceWrapper)
  }

  cleanup() {
    this.listeners = {}
  }
}

export type { EventEmitterListener, Unsubscribe }
