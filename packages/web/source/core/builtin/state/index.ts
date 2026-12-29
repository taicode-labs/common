/**
 * 可订阅状态的最小契约：`subscribe` / `snapshot` 两个成员即可。
 *
 * 组件契约与 `StatefulService.follow()` 都只认这两个成员，因此：
 * - 继承 `StatefulService` 的 service 天然满足；
 * - `CachedApi` 这类自己维护状态的工具类可以直接交给 `useServiceState` 订阅；
 * - 业务仓自己实现的对象也不需要 import 任何基类。
 */
export interface StateSource<State> {
  readonly subscribe: (listener: () => void) => () => void
  readonly snapshot: () => State
}

/**
 * service 状态基类。
 *
 * 子类只写 `build()`（把内部状态折成一份快照），改完状态调用 `emit()`；要把别的状态源
 * （如 `CachedApi`）并进来时，在构造函数里 `this.follow(source)`。
 *
 * ```ts
 * export class TodosService extends StatefulService<TodosState> {
 *   private items: readonly Todo[] = []
 *
 *   protected build(): TodosState {
 *     return { items: this.items }
 *   }
 *
 *   async add(title: string): Promise<void> {
 *     this.items = [...this.items, { id: crypto.randomUUID(), title }]
 *     this.emit()
 *   }
 * }
 * ```
 *
 * `build()` 只在 `emit()` / `follow()` 之后的下一次读取时执行，结果被缓存。
 * `useSyncExternalStore` 要求状态未变时 `snapshot()` 返回同一引用；派生快照因此在
 * 两次变更之间保持同一引用，不会每次渲染都新建对象。
 */
export abstract class StatefulService<State> implements StateSource<State> {

  private readonly listeners = new Set<() => void>()

  /** 已关联的状态源 → 解绑函数；同一来源只订阅一次 */
  private readonly sources = new Map<StateSource<unknown>, () => void>()

  private snapshotValue: State | undefined
  private built = false
  private disposed = false

  /** 稳定引用：可以直接交给 `useServiceState` */
  readonly subscribe = (listener: () => void): (() => void) => {
    if (this.disposed) return () => {}
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** 当前快照；状态未变时返回同一引用 */
  readonly snapshot = (): State => {
    if (!this.built) {
      this.snapshotValue = this.build()
      this.built = true
    }
    return this.snapshotValue as State
  }

  /**
   * 把内部状态折成快照。
   *
   * 只在 `emit()` / `follow()` 之后的下一次 `snapshot()` 调用；实现应保持纯函数，
   * 不要在这里发请求或写状态。
   */
  protected abstract build(): State

  /** 状态已变化：作废缓存的快照并通知订阅者 */
  protected emit(): void {
    this.built = false
    for (const listener of this.listeners) listener()
  }

  /**
   * 关联另一个状态源：来源变化时作废本 store 的快照并转发通知。
   *
   * 订阅者只订阅本 store，来源的细节由 `build()` 决定要不要读进来；同一来源重复关联
   * 只保留一份订阅，返回的解绑函数可重复调用。`dispose()` 会统一解绑。
   */
  protected follow(source: StateSource<unknown>): () => void {
    if (this.disposed) return () => {}

    if (!this.sources.has(source)) {
      this.sources.set(source, source.subscribe(() => { this.emit() }))
    }

    return () => {
      const release = this.sources.get(source)
      if (release === undefined) return
      this.sources.delete(source)
      release()
    }
  }

  /** 是否已经释放。释放后的实例不再接受订阅，调用方需要重建而不是复用 */
  isDisposed(): boolean {
    return this.disposed
  }

  /**
   * 解绑全部关联的状态源并清空订阅者；重复调用无副作用。
   *
   * 装配期：service 值继承 `StatefulService` 时，装配器在模块自己的 `dispose` 之后自动调用，
   * 应用不需要在 `defineService` 里再写一次。组件内部自己持有的实例仍由组件的清理函数负责。
   * 基类不持有计时器或请求，这里只负责订阅关系。
   */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const release of this.sources.values()) release()
    this.sources.clear()
    this.listeners.clear()
  }
}