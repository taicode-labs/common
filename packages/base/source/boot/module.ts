import type { AnyModule, LayerPolicy, LayersDefinition, Module, ModuleContext, ModuleInstance } from './types.js'

export interface DefineModuleParams<Layers extends LayerPolicy, Layer extends keyof Layers & string, Name extends string, Deps extends readonly AnyModule[], Value> {
  readonly name: Name
  readonly dependencies: Deps
  readonly setup: (ctx: ModuleContext<Layers, Layer, Deps>) => ModuleInstance<Value> | Promise<ModuleInstance<Value>>
}

export interface DefineValueModuleParams<Deps extends readonly AnyModule[], Name extends string, Value> {
  readonly name: Name
  readonly dependencies: Deps
  readonly value: Value
}

/**
 * 声明一个模块。`setup` 的 ctx 只包含：
 * - `deps`：显式声明的依赖（typed）；
 * - `env` / `log`：由 layer policy 的 `inputs` 决定是否存在。
 */
export function defineModule<Layers extends LayerPolicy, Layer extends keyof Layers & string, Name extends string, const Deps extends readonly AnyModule[], Value>(layers: LayersDefinition<Layers>, layer: Layer, definition: DefineModuleParams<Layers, Layer, Name, Deps, Value>): Module<Layers, Layer, Name, Value, Deps> {
  return {
    layer,
    name: definition.name,
    dependencies: definition.dependencies as Deps,
    setup: definition.setup,
  }
}

/** 没有生命周期的模块的简写 */
export function defineValueModule<Layers extends LayerPolicy, Layer extends keyof Layers & string, Name extends string, const Deps extends readonly AnyModule[], Value>(layers: LayersDefinition<Layers>, layer: Layer, definition: DefineValueModuleParams<Deps, Name, Value>): Module<Layers, Layer, Name, Value, Deps> {
  return defineModule(layers, layer, {
    name: definition.name,
    dependencies: definition.dependencies,
    setup: () => ({ value: definition.value }),
  })
}
