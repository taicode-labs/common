/* eslint-disable @typescript-eslint/no-explicit-any -- 模块图类型级校验需要放宽 */

import type { AnyModule, AppHandle, AppLogger, LayerPolicy, LayersDefinition, Module, ModuleInstance, StartOptions } from './types.js'

/**
 * 模块图：LayerPolicy + 根模块 + 依赖闭包。
 *
 * `defineApp` 只接收**根模块**，把它们的 `dependencies` 递归展开成 `modules`（按对象身份去重、
 * 依赖先入列）；`roots` 原样保留，供「由根决定导出面」这类上层设计直接使用。
 *
 * `defineApp` 会做一次装配校验（名字 / 依赖存在 / layer 规则 / 环）；
 * `start` 在真正执行前再校验一次，防止外部模块绕过类型。
 */
export interface AppDefinition<Layers extends LayerPolicy, Modules extends readonly AnyModule[], Inputs extends Record<string, unknown> = Record<never, never>> {
  readonly layers: LayersDefinition<Layers, Inputs>
  readonly roots: readonly AnyModule[]
  readonly modules: Modules
}

type ModuleLayer<M> = M extends Module<any, infer Layer, any, any, any, any> ? Layer : never
type ModuleDeps<M> = M extends Module<any, any, any, any, infer Deps extends readonly AnyModule[], any> ? Deps : readonly []
type DependencyLayerOf<Dep> = Dep extends Module<any, infer Layer, any, any, any, any> ? Layer : never
type DepLayers<Deps extends readonly AnyModule[]> = DependencyLayerOf<Deps[number]>

type InvalidModule<Layers extends LayerPolicy, M> = ModuleLayer<M> extends keyof Layers
  ? [DepLayers<ModuleDeps<M>>] extends [Layers[ModuleLayer<M>]['dependsOn'][number]]
    ? unknown
    : {
        readonly __invalidLayerDependency: {
          readonly module: M extends Module<any, any, infer Name, any, any, any> ? Name : never
          readonly dependencyLayers: DepLayers<ModuleDeps<M>>
          readonly allowed: Layers[ModuleLayer<M>]['dependsOn']
        }
      }
  : { readonly __unknownLayer: ModuleLayer<M> }

/** 类型层装配闸门：每个模块的依赖层必须符合它所在层的 dependsOn */
type ValidModules<Layers extends LayerPolicy, Modules extends readonly AnyModule[]> = {
  [I in keyof Modules]: Modules[I] extends AnyModule ? InvalidModule<Layers, Modules[I]> : never
}

/**
 * 依赖闭包（类型层）：从根模块出发，按 `name` 记忆已访问模块。
 *
 * 重名或成环时因为 `Seen` 命中而终止，不会产生无限递归；运行期由 `collectClosure` 给出明确报错。
 */
export type ModuleClosure<Roots extends readonly AnyModule[], Seen extends string = never> = Roots extends readonly (infer M extends AnyModule)[]
  ? M['name'] extends Seen
    ? never
    : M | ModuleClosure<ModuleDeps<M>, Seen | M['name']>
  : never

/** 闭包以数组形式承载，`AppHandle` 继续用 `Modules[number]` 推导 `values` / `classifiers` */
type ClosureModules<Roots extends readonly AnyModule[]> = readonly ModuleClosure<Roots>[]

/**
 * 定义 app：只传根模块，依赖闭包自动收集。
 *
 * 后序 DFS（依赖先入列）保证同层 tie-break 稳定：依赖靠前，根与根之间保持传入顺序。
 */
export function defineApp<Layers extends LayerPolicy, Inputs extends Record<string, unknown>, const Roots extends readonly AnyModule[]>(layers: LayersDefinition<Layers, Inputs>, roots: Roots & ValidModules<Layers, Roots>): AppDefinition<Layers, ClosureModules<Roots>, Inputs> {
  const modules = collectClosure(roots)
  assertApp(layers.rules, modules)
  return { layers, roots, modules: modules as unknown as ClosureModules<Roots> }
}

/**
 * 把根模块展开成依赖闭包：后序 DFS + 按对象身份去重。
 *
 * 同一 `name` 指向不同对象是装配错误（先到者胜出会让「引用了哪个模块」变成隐式事实）。
 */
function collectClosure(roots: readonly AnyModule[]): AnyModule[] {
  const byName = new Map<string, AnyModule>()
  const ordered: AnyModule[] = []

  const visit = (module: AnyModule): void => {
    const existing = byName.get(module.name)
    if (existing !== undefined) {
      if (existing !== module) {
        throw new Error(`[app] module 名字重复："${module.name}"`)
      }
      return
    }

    byName.set(module.name, module)
    for (const dependency of module.dependencies) {
      visit(dependency)
    }
    ordered.push(module)
  }

  for (const root of roots) {
    visit(root)
  }

  return ordered
}

const NOOP_LOGGER: AppLogger = {
  debug: () => undefined,
  error: () => undefined,
}

export interface AppPlan {
  /** 依赖层级：同一层互相无依赖，可并行初始化；下一层要等上一层 init 完成 */
  readonly levels: readonly (readonly AnyModule[])[]
}

/** 只做装配校验与批次规划，不执行任何 setup/init */
export function planApp<Layers extends LayerPolicy, Inputs extends Record<string, unknown>, Modules extends readonly AnyModule[]>(app: AppDefinition<Layers, Modules, Inputs>): AppPlan {
  assertApp(app.layers.rules, app.modules)
  return { levels: topologicalLevels(app.modules) }
}

export async function start<Layers extends LayerPolicy, Inputs extends Record<string, unknown>, const Modules extends readonly AnyModule[]>(app: AppDefinition<Layers, Modules, Inputs>, options: StartOptions<Inputs> = {}): Promise<AppHandle<Modules>> {
  const plan = planApp(app)

  const log = options.log ?? NOOP_LOGGER
  const provided: Record<string, unknown> = { log, ...(options.inputs ?? {}) }
  const rules = app.layers.rules
  const levels = plan.levels

  const values = new Map<string, unknown>()
  const instances: Array<{ module: AnyModule; instance: ModuleInstance<unknown> }> = []
  let disposed = false

  const disposeInstances = async (): Promise<void> => {
    for (const entry of [...instances].reverse()) {
      try {
        await entry.instance.dispose?.()
      } catch (error) {
        log.error(
          { module: entry.module.name, layer: entry.module.layer, error },
          `[app] dispose "${entry.module.name}" failed`,
        )
      }
    }
    instances.length = 0
    values.clear()
    disposed = true
  }

  /**
   * 一批「依赖已经全部 ready」的模块并行初始化。
   *
   * 批内模块之间没有依赖，因此可以同时 setup/init；下一批要等这一批全部 init 完成。
   */
  const initLevel = async (level: readonly AnyModule[]): Promise<{ module: AnyModule; instance: ModuleInstance<unknown> }[]> => {
    const results = await Promise.allSettled(
      level.map(async module => {
        const deps = Object.fromEntries(module.dependencies.map(dependency => [dependency.name, values.get(dependency.name)]))
        const inputs = rules[module.layer]?.inputs ?? []

        const missing = inputs.filter(input => !(input in provided))
        if (missing.length > 0) {
          throw new Error(`[app] module "${module.name}" 缺少输入：${missing.join(', ')}`)
        }

        const ctx = {
          deps,
          ...Object.fromEntries(inputs.map(input => [input, provided[input]])),
        }

        const instance = (await module.setup(ctx as never)) as ModuleInstance<unknown>
        values.set(module.name, instance.value)

        try {
          await instance.init?.()
        } catch (error) {
          return { module, instance, error }
        }

        return { module, instance, error: undefined }
      }),
    )

    const levelInstances: Array<{ module: AnyModule; instance: ModuleInstance<unknown> }> = []
    let firstError: unknown

    results.forEach(result => {
      if (result.status === 'fulfilled') {
        levelInstances.push({ module: result.value.module, instance: result.value.instance })
        if (result.value.error !== undefined && firstError === undefined) {
          firstError = result.value.error
        }
      } else if (firstError === undefined) {
        firstError = result.reason
      }
    })

    instances.push(...levelInstances)

    if (firstError !== undefined) {
      throw firstError
    }

    return levelInstances
  }

  try {
    for (const level of levels) {
      await initLevel(level)
    }
  } catch (error) {
    await disposeInstances()
    throw error
  }

  const handle: AppHandle<Modules> = {
    values: Object.fromEntries(values) as AppHandle<Modules>['values'],
    classifiers: Object.fromEntries(
      instances.map(entry => [entry.module.name, entry.instance.classifyError?.bind(entry.instance)]),
    ) as AppHandle<Modules>['classifiers'],
    async clean(): Promise<void> {
      for (const entry of instances) {
        await entry.instance.clean?.()
      }
    },
    async dispose(): Promise<void> {
      if (!disposed) {
        await disposeInstances()
      }
    },
  }

  return handle
}

/**
 * 装配校验：
 * - module 名字唯一；
 * - 依赖的 module 必须在同一份 modules 里；
 * - 依赖的 layer 必须在该 layer 的 `dependsOn` 里；
 * - 依赖图无环。
 */
function assertApp(rules: LayerPolicy, modules: readonly AnyModule[]): void {
  const byName = new Map<string, AnyModule>()

  for (const module of modules) {
    if (!(module.layer in rules)) {
      throw new Error(`[app] module "${module.name}" 使用了未知 layer "${module.layer}"`)
    }
    if (byName.has(module.name)) {
      throw new Error(`[app] module 名字重复："${module.name}"`)
    }
    byName.set(module.name, module)
  }

  for (const module of modules) {
    const rule = rules[module.layer]!
    for (const dependency of module.dependencies) {
      const target = byName.get(dependency.name)
      if (target === undefined) {
        throw new Error(`[app] module "${module.name}" 依赖了未提供的 module "${dependency.name}"`)
      }
      if (!rule.dependsOn.includes(target.layer)) {
        throw new Error(
          `[app] module "${module.name}"（layer "${module.layer}"）不能依赖 "${target.name}"（layer "${target.layer}"）；允许的层：${rule.dependsOn.join(', ') || '无'}`,
        )
      }
    }
  }

  topologicalLevels(modules)
}

/**
 * 按依赖层级分组：同一层内的模块互相没有依赖，可以并行初始化；
 * 下一层必须等上一层的 init 全部完成。同层顺序按输入数组稳定排序。
 */
function topologicalLevels(modules: readonly AnyModule[]): AnyModule[][] {
  const index = new Map(modules.map((module, position) => [module.name, position]))
  const byName = new Map(modules.map(module => [module.name, module]))
  const indegree = new Map<string, number>()
  const dependents = new Map<string, string[]>()

  for (const module of modules) {
    indegree.set(module.name, module.dependencies.length)
    for (const dependency of module.dependencies) {
      const list = dependents.get(dependency.name) ?? []
      list.push(module.name)
      dependents.set(dependency.name, list)
    }
  }

  let ready = modules.filter(module => indegree.get(module.name) === 0).map(module => module.name)
  ready.sort((a, b) => (index.get(a) ?? 0) - (index.get(b) ?? 0))

  const levels: AnyModule[][] = []
  let processed = 0

  while (ready.length > 0) {
    levels.push(ready.map(name => byName.get(name)!))
    const next: string[] = []

    for (const name of ready) {
      processed += 1
      for (const dependentName of dependents.get(name) ?? []) {
        const remaining = (indegree.get(dependentName) ?? 0) - 1
        indegree.set(dependentName, remaining)
        if (remaining === 0) {
          next.push(dependentName)
        }
      }
    }

    ready = next.sort((a, b) => (index.get(a) ?? 0) - (index.get(b) ?? 0))
  }

  if (processed !== modules.length) {
    const cycle = findCycle(modules, byName)
    throw new Error(`[app] module 依赖存在环：${cycle.join(' -> ')}`)
  }

  return levels
}

function findCycle(modules: readonly AnyModule[], byName: Map<string, AnyModule>): string[] {
  const visiting = new Set<string>()
  const visited = new Set<string>()
  const stack: string[] = []

  const visit = (name: string): string[] | undefined => {
    if (visiting.has(name)) {
      const start = stack.indexOf(name)
      return [...stack.slice(start), name]
    }
    if (visited.has(name)) {
      return undefined
    }

    visiting.add(name)
    stack.push(name)
    for (const dependency of byName.get(name)?.dependencies ?? []) {
      const cycle = visit(dependency.name)
      if (cycle !== undefined) {
        return cycle
      }
    }
    stack.pop()
    visiting.delete(name)
    visited.add(name)
    return undefined
  }

  for (const module of modules) {
    const cycle = visit(module.name)
    if (cycle !== undefined) {
      return cycle
    }
  }

  return []
}
