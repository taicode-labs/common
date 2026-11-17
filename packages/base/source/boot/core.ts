/* eslint-disable @typescript-eslint/no-explicit-any -- 模块图类型级校验需要放宽 */

import type { AnyModule, BootHandle, BootLogger, BootOptions, LayerPolicy, LayersDefinition, Module, ModuleInstance } from './types.js'

/**
 * 模块图：LayerPolicy + 一组 Module。
 *
 * `defineCore` 会做一次装配校验（名字 / 依赖存在 / layer 规则 / 环）；
 * `boot` 在真正执行前再校验一次，防止外部模块绕过类型。
 */
export interface CoreDefinition<Layers extends LayerPolicy, Modules extends readonly AnyModule[]> {
  readonly layers: LayersDefinition<Layers>
  readonly modules: Modules
}

type ModuleLayer<M> = M extends Module<any, infer Layer, any, any, any> ? Layer : never
type ModuleDeps<M> = M extends Module<any, any, any, any, infer Deps extends readonly AnyModule[]> ? Deps : readonly []
type DependencyLayerOf<Dep> = Dep extends Module<any, infer Layer, any, any, any> ? Layer : never
type DepLayers<Deps extends readonly AnyModule[]> = DependencyLayerOf<Deps[number]>

type InvalidModule<Layers extends LayerPolicy, M> = ModuleLayer<M> extends keyof Layers
  ? [DepLayers<ModuleDeps<M>>] extends [Layers[ModuleLayer<M>]['dependsOn'][number]]
    ? unknown
    : {
        readonly __invalidLayerDependency: {
          readonly module: M extends Module<any, any, infer Name, any, any> ? Name : never
          readonly dependencyLayers: DepLayers<ModuleDeps<M>>
          readonly allowed: Layers[ModuleLayer<M>]['dependsOn']
        }
      }
  : { readonly __unknownLayer: ModuleLayer<M> }

/** 类型层装配闸门：每个模块的依赖层必须符合它所在层的 dependsOn */
type ValidModules<Layers extends LayerPolicy, Modules extends readonly AnyModule[]> = {
  [I in keyof Modules]: Modules[I] extends AnyModule ? InvalidModule<Layers, Modules[I]> : never
}

export function defineCore<Layers extends LayerPolicy, const Modules extends readonly AnyModule[]>(layers: LayersDefinition<Layers>, modules: Modules & ValidModules<Layers, Modules>): CoreDefinition<Layers, Modules> {
  assertCore(layers.rules, modules)
  return { layers, modules }
}

const NOOP_LOGGER: BootLogger = {
  debug: () => undefined,
  error: () => undefined,
}

export async function boot<Layers extends LayerPolicy, const Modules extends readonly AnyModule[]>(core: CoreDefinition<Layers, Modules>, options: BootOptions = {}): Promise<BootHandle<Modules>> {
  assertCore(core.layers.rules, core.modules)

  const log = options.log ?? NOOP_LOGGER
  const env = options.env ?? {}
  const rules = core.layers.rules
  const order = topologicalOrder(core.modules)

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
          `[boot] dispose "${entry.module.name}" failed`,
        )
      }
    }
    instances.length = 0
    values.clear()
    disposed = true
  }

  try {
    for (const module of order) {
      const deps = Object.fromEntries(module.dependencies.map(dependency => [dependency.name, values.get(dependency.name)]))
      const inputs = rules[module.layer]?.inputs ?? []

      const ctx = {
        deps,
        ...(inputs.includes('env') ? { env } : {}),
        ...(inputs.includes('log') ? { log } : {}),
      }

      const instance = (await module.setup(ctx as never)) as ModuleInstance<unknown>
      values.set(module.name, instance.value)
      instances.push({ module, instance })

      try {
        await instance.init?.()
      } catch (error) {
        await disposeInstances()
        throw error
      }
    }
  } catch (error) {
    await disposeInstances()
    throw error
  }

  const handle: BootHandle<Modules> = {
    values: Object.fromEntries(values) as BootHandle<Modules>['values'],
    classifiers: Object.fromEntries(
      instances.map(entry => [entry.module.name, entry.instance.classifyError?.bind(entry.instance)]),
    ) as BootHandle<Modules>['classifiers'],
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
function assertCore(rules: LayerPolicy, modules: readonly AnyModule[]): void {
  const byName = new Map<string, AnyModule>()

  for (const module of modules) {
    if (!(module.layer in rules)) {
      throw new Error(`[boot] module "${module.name}" 使用了未知 layer "${module.layer}"`)
    }
    if (byName.has(module.name)) {
      throw new Error(`[boot] module 名字重复："${module.name}"`)
    }
    byName.set(module.name, module)
  }

  for (const module of modules) {
    const rule = rules[module.layer]!
    for (const dependency of module.dependencies) {
      const target = byName.get(dependency.name)
      if (target === undefined) {
        throw new Error(`[boot] module "${module.name}" 依赖了未提供的 module "${dependency.name}"`)
      }
      if (!rule.dependsOn.includes(target.layer)) {
        throw new Error(
          `[boot] module "${module.name}"（layer "${module.layer}"）不能依赖 "${target.name}"（layer "${target.layer}"）；允许的层：${rule.dependsOn.join(', ') || '无'}`,
        )
      }
    }
  }

  topologicalOrder(modules)
}

/** 稳定的拓扑排序：同层按输入数组顺序 */
function topologicalOrder(modules: readonly AnyModule[]): AnyModule[] {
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

  const ready = modules.filter(module => indegree.get(module.name) === 0).map(module => module.name)
  ready.sort((a, b) => (index.get(a) ?? 0) - (index.get(b) ?? 0))

  const order: AnyModule[] = []
  while (ready.length > 0) {
    const name = ready.shift()!
    const module = byName.get(name)!
    order.push(module)

    for (const dependentName of dependents.get(name) ?? []) {
      const next = (indegree.get(dependentName) ?? 0) - 1
      indegree.set(dependentName, next)
      if (next === 0) {
        ready.push(dependentName)
      }
    }
    ready.sort((a, b) => (index.get(a) ?? 0) - (index.get(b) ?? 0))
  }

  if (order.length !== modules.length) {
    const cycle = findCycle(modules, byName)
    throw new Error(`[boot] module 依赖存在环：${cycle.join(' -> ')}`)
  }

  return order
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
