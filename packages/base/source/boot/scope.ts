import { runLifecycleEntry } from './lifecycle.js'

import type {
  BootContext,
  BootDefinition,
  BootModule,
  BootScopeOptions,
  BootScope,
  BootScopeState,
  ScopeStage,
  BootStageModules,
  LifecycleParams,
  ModuleLifecycle,
} from './types.js'

/**
 * `boot` 作用域：按阶段创建模块、执行生命周期，并支持父子作用域。
 *
 * 语义（与 N4 一致）：
 * - 阶段 / 模块按声明序 `init`、`clean`；`dispose` 在阶段内逆序、阶段间逆序；
 * - 动态阶段（`modules` 是函数）在前序阶段初始化完成后产出模块；
 * - `get` 先查当前作用域的覆盖值 / 已创建模块，再回落到父作用域；
 * - `override` 只影响当前作用域，不触发生命周期；
 * - `init` 失败时，已初始化模块按逆序 `dispose`，然后拒绝；
 * - `dispose` 单模块失败只记日志、不阻断后续（server 关闭语义）。
 */

interface ScopeEntry {
  readonly module: BootModule
  readonly stage: string
  value: unknown
  created: boolean
  /** `false` = 该值是 `override` 注入的现成实例，内核不负责它的生命周期 */
  lifecycleOwned: boolean
}

function tokenLabel(token: unknown): string {
  if (typeof token === 'string' || typeof token === 'symbol') {
    return String(token)
  }
  if (typeof token === 'function' && token.name) {
    return token.name
  }
  return '[object]'
}

function isDynamicStage(modules: BootStageModules): modules is (ctx: BootContext) => readonly BootModule[] | Promise<readonly BootModule[]> {
  return typeof modules === 'function'
}

class BootScopeImpl implements BootScope {
  private readonly stages: readonly ScopeStage[]
  private readonly stageEntries: ScopeEntry[][] = []
  private readonly resolvedStages: boolean[] = []
  private readonly entries = new Map<unknown, ScopeEntry>()
  private readonly overrides = new Map<unknown, unknown>()
  private readonly parent?: BootScope
  private readonly log?: BootScopeOptions['log']
  private readonly service?: string
  private currentState: BootScopeState = 'idle'

  constructor(definition: BootDefinition, options: BootScopeOptions = {}) {
    this.stages = definition.stages
    this.parent = options.parent
    this.log = options.log
    this.service = options.service

    for (const stage of this.stages) {
      const entries: ScopeEntry[] = []
      this.stageEntries.push(entries)
      // 静态阶段在构造期注册（重复 token 立刻报错）；动态阶段等到 init 时再解析
      if (isDynamicStage(stage.modules)) {
        this.resolvedStages.push(false)
        continue
      }
      this.resolvedStages.push(true)
      for (const module of stage.modules) {
        this.register(stage.name, module, entries)
      }
    }
  }

  get state(): BootScopeState {
    return this.currentState
  }

  get<Value = unknown>(token: unknown): Value {
    if (this.overrides.has(token)) {
      return this.overrides.get(token) as Value
    }
    const entry = this.entries.get(token)
    if (entry?.created) {
      return entry.value as Value
    }
    if (this.parent?.has(token)) {
      return this.parent.get<Value>(token)
    }
    const label = tokenLabel(token)
    const stage = entry?.stage
    throw new Error(
      stage === undefined
        ? `[boot] 未声明的 module：${label}`
        : `[boot] module 尚未初始化：${label}（stage "${stage}"，scope 状态 ${this.currentState}）`,
    )
  }

  has(token: unknown): boolean {
    return this.overrides.has(token) || this.entries.has(token) || (this.parent?.has(token) ?? false)
  }

  override<Value = unknown>(token: unknown, value: Value): void {
    this.overrides.set(token, value)
  }

  child(definition: BootDefinition, options: BootScopeOptions = {}): BootScope {
    return new BootScopeImpl(definition, { ...options, parent: this })
  }

  async init(): Promise<void> {
    if (this.currentState !== 'idle') {
      throw new Error(`[boot] 只能初始化一次（当前状态 ${this.currentState}）`)
    }

    this.currentState = 'initializing'
    try {
      for (let index = 0; index < this.stages.length; index += 1) {
        const entries = await this.resolveStage(index)
        for (const entry of entries) {
          // 覆盖值是现成的实例：不创建、不初始化、不触发生命周期
          if (this.overrides.has(entry.module.token)) {
            entry.value = this.overrides.get(entry.module.token)
            entry.created = true
            entry.lifecycleOwned = false
            continue
          }

          entry.value = await entry.module.create(this)
          entry.created = true

          if (entry.module.lifecycle !== undefined) {
            await runLifecycleEntry(this.lifecycleParams(entry), this.lifecycleEntry(entry), 'init')
          }
        }
      }
      this.currentState = 'initialized'
    } catch (error) {
      await this.disposeCreated()
      this.currentState = 'disposed'
      throw error
    }
  }

  async clean(): Promise<void> {
    if (this.currentState !== 'initialized') {
      return
    }
    for (const entries of this.stageEntries) {
      for (const entry of entries) {
        if (!entry.created || !entry.lifecycleOwned || entry.module.lifecycle === undefined) {
          continue
        }
        await runLifecycleEntry(this.lifecycleParams(entry), this.lifecycleEntry(entry), 'clean')
      }
    }
  }

  async dispose(): Promise<void> {
    if (this.currentState === 'disposed') {
      return
    }
    await this.disposeCreated()
    this.currentState = 'disposed'
  }

  private register(stage: string, module: BootModule, entries: ScopeEntry[]): void {
    if (this.entries.has(module.token)) {
      throw new Error(`[boot] 重复的 module token：${tokenLabel(module.token)}（stage "${stage}"）`)
    }
    const entry: ScopeEntry = { module, stage, value: undefined, created: false, lifecycleOwned: true }
    entries.push(entry)
    this.entries.set(module.token, entry)
  }

  private async resolveStage(index: number): Promise<ScopeEntry[]> {
    if (this.resolvedStages[index]) {
      return this.stageEntries[index]
    }

    const stage = this.stages[index]
    const modules = isDynamicStage(stage.modules) ? await stage.modules(this) : stage.modules
    const entries = this.stageEntries[index]
    for (const module of modules) {
      this.register(stage.name, module, entries)
    }
    this.resolvedStages[index] = true
    return entries
  }

  private async disposeCreated(): Promise<void> {
    for (const entries of [...this.stageEntries].reverse()) {
      for (const entry of [...entries].reverse()) {
        if (!entry.created || !entry.lifecycleOwned || entry.module.lifecycle === undefined) {
          continue
        }
        try {
          await runLifecycleEntry(this.lifecycleParams(entry), this.lifecycleEntry(entry), 'dispose')
        } catch {
          // 单条已 log.error；关闭流程继续
        }
      }
    }
  }

  private lifecycleEntry(entry: ScopeEntry): { name: string } & ModuleLifecycle {
    const lifecycle = entry.module.lifecycle ?? {}
    return {
      name: tokenLabel(entry.module.token),
      init: lifecycle.init?.bind(lifecycle),
      clean: lifecycle.clean?.bind(lifecycle),
      dispose: lifecycle.dispose?.bind(lifecycle),
    }
  }

  private lifecycleParams(entry: ScopeEntry): LifecycleParams {
    return { stage: entry.stage, service: this.service, log: this.log, units: [this.lifecycleEntry(entry)] }
  }
}

/** 构造一个未初始化的作用域（web adapter 可先建好、在挂载时再 `init()`） */
export function createBootScope(definition: BootDefinition, options?: BootScopeOptions): BootScope {
  return new BootScopeImpl(definition, options)
}

/** 构造并初始化根作用域：绝大多数入口用这个 */
export async function boot(definition: BootDefinition, options?: BootScopeOptions): Promise<BootScope> {
  const scope = createBootScope(definition, options)
  await scope.init()
  return scope
}

/** 模块声明辅助：保留 `token` 的类型推断 */
export function defineModule<Value = unknown>(token: unknown, create: (ctx: BootContext) => Value | Promise<Value>, lifecycle?: ModuleLifecycle): BootModule<Value> {
  return { token, create, lifecycle }
}

/** 把 `[token, value]` 列表快速转成模块（无生命周期） */
export function defineValueModules(entries: ReadonlyArray<readonly [unknown, unknown]>): BootModule[] {
  return entries.map(([token, value]) => defineModule(token, () => value))
}

/** 阶段声明辅助（只做类型收敛，不改变顺序） */
export function defineStage(name: string, modules: BootStageModules): ScopeStage {
  return { name, modules }
}
