import type { AnyModule, LayerPolicy, LayersDefinition, Module, ModuleContext, ModuleInstance } from './types.js'

export interface DefineModuleParams<Layers extends LayerPolicy, Layer extends keyof Layers & string, Name extends string, Deps extends readonly AnyModule[], Value, Inputs extends Record<string, unknown>> {
  readonly name: Name
  readonly dependencies: Deps
  readonly setup: (ctx: ModuleContext<Layers, Layer, Deps, Inputs>) => ModuleInstance<Value> | Promise<ModuleInstance<Value>>
}

export interface DefineValueModuleParams<Deps extends readonly AnyModule[], Name extends string, Value> {
  readonly name: Name
  readonly dependencies: Deps
  readonly value: Value
}

/**
 * 声明一个模块。`setup` 的 ctx 只包含：
 * - `deps`：显式声明的依赖（typed）；
 * - `inputs`：由 layer policy 的 `inputs` 决定，来自 start options。
 */
export function defineModule<Layers extends LayerPolicy, Inputs extends Record<string, unknown>, Layer extends keyof Layers & string, Name extends string, const Deps extends readonly AnyModule[], Value>(layers: LayersDefinition<Layers, Inputs>, layer: Layer, definition: DefineModuleParams<Layers, Layer, Name, Deps, Value, Inputs>): Module<Layers, Layer, Name, Value, Deps, Inputs> {
  return {
    layer,
    name: definition.name,
    dependencies: definition.dependencies as Deps,
    setup: definition.setup,
  }
}

/** 没有生命周期的模块的简写 */
export function defineValueModule<Layers extends LayerPolicy, Inputs extends Record<string, unknown>, Layer extends keyof Layers & string, Name extends string, const Deps extends readonly AnyModule[], Value>(layers: LayersDefinition<Layers, Inputs>, layer: Layer, definition: DefineValueModuleParams<Deps, Name, Value>): Module<Layers, Layer, Name, Value, Deps, Inputs> {
  return defineModule(layers, layer, {
    name: definition.name,
    dependencies: definition.dependencies,
    setup: () => ({ value: definition.value }),
  })
}
