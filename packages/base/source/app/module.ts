import type { AnyModule, LayerPolicy, LayersDefinition, Module, ModuleContext, ModuleInstance } from './types.js'

/** 该 layer 允许依赖哪些层 */
type DependencyLayer<Layers extends LayerPolicy, Layer extends keyof Layers & string> = Layers[Layer]['dependsOn'][number]

/**
 * 依赖项的 layer 约束。
 *
 * 把越层检查放到**定义处**：依赖模块不必出现在 `defineApp` 的根列表里，也能在写 `dependencies`
 * 时就报错，而不是等到装配。运行期 `assertApp` 仍然兜底。
 */
type DependencyModule<Layers extends LayerPolicy, Layer extends keyof Layers & string> = {
  readonly layer: DependencyLayer<Layers, Layer>
}

/**
 * 在定义处检查 `dependencies` 的 layer，同时保持 `Deps` 的元组推导。
 *
 * 直接把约束写在 `Deps extends …` 上会让 `Deps` 不再是 `AnyModule`（`ctx` 反向兼容问题），
 * 因此用交叉类型单独约束这个属性。
 */
type DepsWithin<Layers extends LayerPolicy, Layer extends keyof Layers & string, Deps extends readonly AnyModule[]> = {
  readonly dependencies: Deps & readonly DependencyModule<Layers, Layer>[]
}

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
 * 绑定了一份 layer 策略的模块工厂。
 *
 * `setup` 的 ctx 只包含：
 * - `deps`：显式声明的依赖（typed）；
 * - `inputs`：由这份策略里该 layer 的 `inputs` 决定，来自 start options。
 */
export interface BoundModuleFactories<Layers extends LayerPolicy, Inputs extends Record<string, unknown>> {
  defineModule<Layer extends keyof Layers & string, Name extends string, const Deps extends readonly AnyModule[], Value>(
    layer: Layer,
    definition: DefineModuleParams<Layers, Layer, Name, Deps, Value, Inputs> & DepsWithin<Layers, Layer, Deps>,
  ): Module<Layers, Layer, Name, Value, Deps, Inputs>

  defineValueModule<Layer extends keyof Layers & string, Name extends string, const Deps extends readonly AnyModule[], Value>(
    layer: Layer,
    definition: DefineValueModuleParams<Deps, Name, Value> & DepsWithin<Layers, Layer, Deps>,
  ): Module<Layers, Layer, Name, Value, Deps, Inputs>
}

/**
 * 把一份 layer 策略绑定成模块工厂。
 *
 * 策略只在 `defineApp` 与这里出现，模块定义处只写 layer 名：
 *
 * ```ts
 * const { defineModule } = bindLayers(serverLayers)
 * defineModule('service', { name: 'accountService', dependencies: [], setup: … })
 * ```
 *
 * 测试可以绑定自己的策略，互不影响；不同 adapter 各自绑定，同名 layer 不冲突。
 */
export function bindLayers<Layers extends LayerPolicy, Inputs extends Record<string, unknown>>(
  layers: LayersDefinition<Layers, Inputs>,
): BoundModuleFactories<Layers, Inputs> {
  void layers

  return {
    defineModule(layer, definition) {
      return {
        layer,
        name: definition.name,
        dependencies: definition.dependencies,
        setup: definition.setup,
      }
    },
    defineValueModule(layer, definition) {
      return {
        layer,
        name: definition.name,
        dependencies: definition.dependencies,
        setup: () => ({ value: definition.value }),
      }
    },
  }
}
