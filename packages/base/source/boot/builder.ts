import { runLifecycleEntry } from './lifecycle.js'

import type { BootLogger, LifecycleEntry, LifecycleParams } from './types.js'

/**
 * **无 DI 的 boot builder**（`product/designs/boot/design.md`）。
 *
 * 与过渡版 `BootScope` 的区别：
 * - 没有 token / `get` / `override` / 父子容器；
 * - `stage` 立即执行并返回 typed `value`，依赖通过闭包显式引用；
 * - 作用域就是一个 Boot 实例（SSR / HMR 各自 `createBoot()` / `dispose()`）。
 */

export interface BootOptions {
  readonly log?: BootLogger
  readonly service?: string
  /** adapter 自己的输入；内核不解释 */
  readonly env?: unknown
}

export interface StageLifecycle<Value> {
  init?(value: Value): void | Promise<void>
  clean?(value: Value): void | Promise<void>
  dispose?(value: Value): void | Promise<void>
}

export interface BootStage<Value> {
  readonly name: string
  readonly value: Value
}

export type BootState = 'idle' | 'running' | 'ready' | 'disposed'

export interface Boot {
  readonly state: BootState
  stage<Value>(name: string, run: (options: BootOptions) => Value | Promise<Value>, lifecycle?: StageLifecycle<Value>): Promise<BootStage<Value>>
  clean(): Promise<void>
  dispose(): Promise<void>
  /** 在逆序 dispose 之前执行（LIFO）；用于停掉配置刷新等后台资源 */
  beforeDispose(task: () => void | Promise<void>): void
}

interface BootEntry<Value = unknown> {
  readonly name: string
  readonly value: Value
  readonly lifecycle?: StageLifecycle<Value>
}

type LifecyclePhase = 'init' | 'clean' | 'dispose'

class BootImpl implements Boot {
  private readonly options: BootOptions
  private readonly entries: BootEntry[] = []
  private readonly beforeDisposeTasks: Array<() => void | Promise<void>> = []
  private currentState: BootState = 'idle'

  constructor(options: BootOptions) {
    this.options = options
  }

  get state(): BootState {
    return this.currentState
  }

  async stage<Value>(name: string, run: (options: BootOptions) => Value | Promise<Value>, lifecycle?: StageLifecycle<Value>): Promise<BootStage<Value>> {
    if (this.currentState === 'disposed') {
      throw new Error(`[boot] 已释放，不能再创建 stage "${name}"`)
    }
    if (this.currentState === 'running') {
      throw new Error(`[boot] stage 必须顺序执行，不能并发创建 "${name}"`)
    }

    this.currentState = 'running'

    let value: Value
    try {
      value = await run(this.options)
    } catch (error) {
      await this.rollback()
      throw error
    }

    const entry: BootEntry<Value> = { name, value, lifecycle }
    this.entries.push(entry)

    try {
      await this.runPhase(entry, 'init')
    } catch (error) {
      await this.rollback()
      throw error
    }

    this.currentState = 'ready'
    return { name, value }
  }

  async clean(): Promise<void> {
    if (this.currentState !== 'ready') {
      return
    }
    for (const entry of this.entries) {
      await this.runPhase(entry, 'clean')
    }
  }

  async dispose(): Promise<void> {
    if (this.currentState === 'disposed') {
      return
    }
    await this.release()
    this.currentState = 'disposed'
  }

  beforeDispose(task: () => void | Promise<void>): void {
    if (this.currentState === 'disposed') {
      throw new Error('[boot] 已释放，不能再登记 beforeDispose 任务')
    }
    this.beforeDisposeTasks.push(task)
  }

  private async rollback(): Promise<void> {
    await this.release()
    this.currentState = 'disposed'
  }

  private async release(): Promise<void> {
    // 后台资源先停：它们可能在 stage 释放期间继续触发
    for (const task of [...this.beforeDisposeTasks].reverse()) {
      try {
        await task()
      } catch (error) {
        this.options.log?.error({ service: this.options.service ?? '', phase: 'beforeDispose', error }, '[boot] beforeDispose failed')
      }
    }
    this.beforeDisposeTasks.length = 0

    for (const entry of [...this.entries].reverse()) {
      try {
        await this.runPhase(entry, 'dispose')
      } catch {
        // 单条已 log.error；继续释放其余 stage
      }
    }
    this.entries.length = 0
  }

  private async runPhase(entry: BootEntry, phase: LifecyclePhase): Promise<void> {
    const method = entry.lifecycle?.[phase]
    if (typeof method !== 'function') {
      return
    }

    const lifecycleEntry: LifecycleEntry = {
      name: entry.name,
      [phase]: () => (method as (value: unknown) => void | Promise<void>).call(entry.lifecycle, entry.value),
    }
    const params: LifecycleParams = {
      stage: entry.name,
      service: this.options.service,
      log: this.options.log,
      units: [lifecycleEntry],
    }

    await runLifecycleEntry(params, lifecycleEntry, phase)
  }
}

/** 创建一次装配的 boot 实例（SSR / HMR / 测试各建各的） */
export function createBoot(options: BootOptions = {}): Boot {
  return new BootImpl(options)
}
