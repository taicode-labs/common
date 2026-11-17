/**
 * `boot` 内核的公共类型：模块图 + 分层策略 + 生命周期。
 *
 * 不依赖任何环境：没有 Node API、React / MobX、Fastify。
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- 类型级提取（ValueOf / AnyModule / 依赖图）需要放宽 */

/** adapter 提供的最小 env 形状；业务扩展字段由 adapter 自己收窄 */
export type BootEnv = Readonly<Record<string, string | undefined>>

/** 内核只要求这两级日志 */
export interface BootLogger {
  debug: (fields: unknown, message?: string) => void
  error: (fields: unknown, message?: string) => void
}

/** 一个模块运行期的实例：值 + 自己的生命周期 */
export interface ModuleInstance<Value> {
  readonly value: Value
  init?(): void | Promise<void>
  clean?(): void | Promise<void>
  dispose?(): void | Promise<void>
  /** 仅 stores 这类需要错误分类的模块使用；boot 会按模块名收集 */
  classifyError?(error: unknown): unknown | null
}

/** 一个 layer 的约束 */
export interface LayerRule {
  /** 本层允许依赖哪些层；包含自身表示允许同层依赖 */
  readonly dependsOn: readonly string[]
  /** 本层 setup 能拿到哪些输入（env / log / adapter 自定义输入） */
  readonly inputs: readonly string[]
}

export type LayerPolicy = Readonly<Record<string, LayerRule>>

/** `defineLayers` 的产物：规则 + 输入类型 */
export interface LayersDefinition<Rules extends LayerPolicy = LayerPolicy, Inputs extends Record<string, unknown> = Record<never, never>> {
  readonly rules: Rules
  readonly __inputs?: Inputs
}

/** 依赖链上的类型视图：只包含显式声明的依赖 */
export type DepsView<Deps extends readonly AnyModule[]> = {
  [M in Deps[number] as M['name']]: ValueOf<M>
}

export type ValueOf<M> = M extends Module<any, any, any, infer Value, any, any> ? Value : never
export type NameOf<M> = M extends Module<any, any, infer Name, any, any, any> ? Name : never
export type LayerOf<M> = M extends Module<any, infer Layer, any, any, any, any> ? Layer : never

export type InputsOf<Layers extends LayerPolicy, Layer extends keyof Layers> = Layers[Layer] extends {
  inputs: infer Inputs extends readonly string[]
}
  ? Inputs[number]
  : never

type SelectedInputs<Inputs extends Record<string, unknown>, Names> = {
  readonly [K in Extract<Names, keyof Inputs>]: Inputs[K]
}

export type ModuleContext<Layers extends LayerPolicy, Layer extends keyof Layers & string, Deps extends readonly AnyModule[], Inputs extends Record<string, unknown> = Record<never, never>> = {
  readonly deps: DepsView<Deps>
} & SelectedInputs<Inputs, InputsOf<Layers, Layer>>

/** 模块定义：依赖由 `dependencies` 与 LayerPolicy 共同约束 */
export interface Module<
  Layers extends LayerPolicy,
  Layer extends keyof Layers & string,
  Name extends string,
  Value,
  Deps extends readonly AnyModule[] = readonly [],
  Inputs extends Record<string, unknown> = Record<never, never>,
> {
  readonly layer: Layer
  readonly name: Name
  readonly dependencies: Deps
  readonly setup: (ctx: ModuleContext<Layers, Layer, Deps, Inputs>) => ModuleInstance<Value> | Promise<ModuleInstance<Value>>
}

export type AnyModule = Module<any, any, string, unknown, readonly AnyModule[], any>

export interface BootOptions<Inputs extends Record<string, unknown> = Record<never, never>> {
  readonly env?: BootEnv
  readonly log?: BootLogger
  /** adapter 自定义输入（env/log 单独传，不重复出现在这里） */
  readonly inputs?: Omit<Inputs, 'env' | 'log'>
}

export interface BootHandle<Modules extends readonly AnyModule[]> {
  readonly values: { [M in Modules[number] as M['name']]: ValueOf<M> }
  readonly classifiers: {
    [M in Modules[number] as M['name']]: ((error: unknown) => unknown | null) | undefined
  }
  clean(): Promise<void>
  dispose(): Promise<void>
}

/** 生命周期执行器（server 的 unit 适配使用） */
export interface LifecycleEntry {
  readonly name: string
  init?(): void | Promise<void>
  clean?(): void | Promise<void>
  dispose?(): void | Promise<void>
}

export type LifecyclePhase = 'init' | 'clean' | 'dispose'

export interface LifecycleParams {
  readonly stage: string
  readonly service?: string
  readonly log?: BootLogger
  readonly units?: readonly LifecycleEntry[]
}
