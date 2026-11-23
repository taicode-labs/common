import type { WebLayer } from './layers.js'

/**
 * web 模块：`client` / `service` / `react:page` / `react:router` / `react:app` 五层的统一单元。
 *
 * 与 server 的 `ModuleUnit` 同构，差别只有两个：
 * - 层名由 `webLayers` 决定（`WebLayer`），不是独立的一套 `ModuleKind`；
 * - 没有 kind 之外的元信息折叠——web 不做能力单元覆盖，`value` 只作类型载体。
 *
 * `value` **永不赋值**：它是让 `WebViewOf` 能从模块上取出 `Value` 的载体；运行期的值只存在
 * 于 `startWebApp` 的装配结果里。模块本身是不可变值对象，可以自由传递、放进 `uses`。
 */
export interface WebModule<Layer extends WebLayer = WebLayer, Name extends string = string, Value = unknown, Env = object> {
  readonly layer: Layer
  readonly name: Name
  /** 仅类型载体（永不赋值）：`WebViewOf` 从这里取 `Value` */
  readonly value?: Value
  /** 仅类型载体（永不赋值）：client 模块声明它需要的 env 形状 */
  readonly env?: Env
}

export type WebClientModule<Name extends string = string, Value = unknown, Env = object> = WebModule<'client', Name, Value, Env>
export type WebServiceModule<Name extends string = string, Value = unknown> = WebModule<'service', Name, Value>
export type WebPageModule<Name extends string = string, Value = unknown> = WebModule<'react:page', Name, Value>
export type WebRouterModule<Name extends string = string, Value = unknown> = WebModule<'react:router', Name, Value>
export type WebRootModule<Name extends string = string, Value = unknown> = WebModule<'react:app', Name, Value>

/**
 * 每层**允许** `uses` 的模块类型，与 `webLayers` 的策略逐行对应（类型层）。
 *
 * | 层 | 允许引用 |
 * | --- | --- |
 * | client | 无（`never`） |
 * | service | client / service（同层只能引用**声明更早**的模块） |
 * | react:page | service / react:page |
 * | react:router | react:page / service |
 * | react:app | react:router / service |
 */
export interface WebModuleUses {
  client: never
  service: WebClientModule | WebServiceModule
  'react:page': WebServiceModule | WebPageModule
  'react:router': WebPageModule | WebServiceModule
  'react:app': WebRouterModule | WebServiceModule
}

type ModuleName<Module, Layer extends WebLayer> = Module extends WebModule<Layer, infer Name extends string, unknown> ? Name : never

type ModuleValue<Module, Layer extends WebLayer> = Module extends WebModule<Layer, string, infer Value> ? Value : never

/**
 * `uses` → `ctx` 的按层视图。
 *
 * ```ts
 * const http = defineWebModule('client', { name: 'http', … })
 * const account = defineWebModule('service', { name: 'account', uses: [http], … })
 * type Ctx = WebModuleContext<'service', [typeof http, typeof account]>
 * // Ctx['clients'] = { readonly http: HttpClient }
 * // Ctx['services'] = { readonly account: AccountService }
 * ```
 *
 * 只映射**该层**的模块：同名模块分属两层时各归各层，不会互相覆盖。视图键本身也只含
 * `uses` 里声明过的模块——声明即依赖。
 */
export type WebViewOf<Uses extends readonly WebModule[], Layer extends WebLayer> = {
  readonly [Module in Uses[number] as ModuleName<Module, Layer>]: ModuleValue<Module, Layer>
}

/**
 * 模块工厂拿到的上下文：每层只出现它能用的键。
 *
 * | 层 | `env` | `clients` | `services` | `pages` | `routers` |
 * | --- | --- | --- | --- | --- | --- |
 * | client | ✓ | — | — | — | — |
 * | service | — | ✓ | ✓ | — | — |
 * | react:page | — | — | ✓ | ✓ | — |
 * | react:router | — | — | ✓ | ✓ | — |
 * | react:app | — | — | ✓ | — | ✓ |
 */
export type WebModuleContext<Layer extends WebLayer, Uses extends readonly WebModule[] = [], Env = object> = (Layer extends 'client' ? { readonly env: Env } : unknown) &
  (Layer extends 'service' ? { readonly clients: WebViewOf<Uses, 'client'>; readonly services: WebViewOf<Uses, 'service'> } : unknown) &
  (Layer extends 'react:page' ? { readonly services: WebViewOf<Uses, 'service'>; readonly pages: WebViewOf<Uses, 'react:page'> } : unknown) &
  (Layer extends 'react:router' ? { readonly services: WebViewOf<Uses, 'service'>; readonly pages: WebViewOf<Uses, 'react:page'> } : unknown) &
  (Layer extends 'react:app' ? { readonly services: WebViewOf<Uses, 'service'>; readonly routers: WebViewOf<Uses, 'react:router'> } : unknown)

export type ClientContextFor<Uses extends readonly WebModule[] = [], Env = object> = WebModuleContext<'client', Uses, Env>
export type ServiceContextFor<Uses extends readonly WebModule[] = []> = WebModuleContext<'service', Uses>
export type PageContextFor<Uses extends readonly WebModule[] = []> = WebModuleContext<'react:page', Uses>
export type RouterContextFor<Uses extends readonly WebModule[] = []> = WebModuleContext<'react:router', Uses>
export type RootContextFor<Uses extends readonly WebModule[] = []> = WebModuleContext<'react:app', Uses>

export type WebModuleDefinition<Layer extends WebLayer, Name extends string, Value, Uses extends readonly WebModule[] = [], Env = object> = {
  readonly name: Name
  /** 本模块依赖的其它模块；同层只能引用声明在它之前的（装配器按依赖闭包排好序） */
  readonly uses?: Uses & readonly WebModuleUses[Layer][]
  create(ctx: WebModuleContext<Layer, Uses, Env>): Value | Promise<Value>
  /** 本模块 create 成功且依赖的 init 完成后调用；互不依赖的模块并行 */
  init?(value: Value): void | Promise<void>
  /** 按逆拓扑序释放本模块；失败会被收集，全部执行完再抛 */
  dispose?(value: Value): void | Promise<void>
}

/**
 * 运行期可见的模块定义（装配器专用）。
 *
 * 不从 `WebModule` 上读——公开模块只带 `layer` / `name`；定义收在 `WeakMap` 里，模块因此
 * 保持「值对象」形状，可以 `Object.freeze`、可以放进 `uses`、可以按身份查。
 */
export interface CompiledWebModuleDefinition {
  readonly layer: WebLayer
  readonly name: string
  readonly uses: readonly WebModule[]
  readonly create: (ctx: unknown) => unknown
  readonly init?: (value: unknown) => void | Promise<void>
  readonly dispose?: (value: unknown) => void | Promise<void>
}

const definitions = new WeakMap<object, CompiledWebModuleDefinition>()

/** 读取模块的定义；不是 `defineWebModule` 产出的对象直接报错 */
export function getWebModuleDefinition(module: WebModule): CompiledWebModuleDefinition {
  const definition = definitions.get(module)
  if (definition === undefined) {
    throw new Error(`[web] "${String(module?.name)}" 不是 defineWebModule 的产物`)
  }
  return definition
}

/**
 * 声明一个 web 模块。
 *
 * ```ts
 * const http = defineWebModule<'client', 'http', HttpClient, [], AppEnv>({
 *   name: 'http',
 *   create: (ctx) => new HttpClient(ctx.env.apiBaseUrl),
 * })
 *
 * const account = defineWebModule('service', {
 *   name: 'account',
 *   uses: [http],
 *   create: ({ clients }) => new AccountService(clients.http),
 * })
 * ```
 */
export function defineWebModule<Layer extends WebLayer, Name extends string, Value, Uses extends readonly WebModule[] = [], Env = object>(layer: Layer, definition: WebModuleDefinition<NoInfer<Layer>, Name, Value, Uses, Env>): WebModule<Layer, Name, Value, Env> {
  if (typeof definition?.name !== 'string' || definition.name === '') {
    throw new Error(`[web] ${layer} 缺少 name：每个模块必须有非空名字（它同时是 ctx 上的键）`)
  }
  if (typeof definition.create !== 'function') {
    throw new Error(`[web] ${layer} "${definition.name}" 缺少 create 工厂`)
  }
  if (definition.uses !== undefined && !Array.isArray(definition.uses)) {
    throw new Error(`[web] ${layer} "${definition.name}" 的 uses 必须是数组（没有依赖就省略）`)
  }

  const module: WebModule<Layer, Name, Value, Env> = { layer, name: definition.name }
  definitions.set(module, {
    layer,
    name: definition.name,
    uses: definition.uses ?? [],
    create: definition.create as (ctx: unknown) => unknown,
    init: definition.init as ((value: unknown) => void | Promise<void>) | undefined,
    dispose: definition.dispose as ((value: unknown) => void | Promise<void>) | undefined,
  })
  Object.freeze(module)
  return module
}

/**
 * 声明一个 client 模块：`defineWebModule('client', …)` 的层内简写。
 *
 * client 是唯一能读 env 的层，`Env` 需要在泛型上标注一次：
 *
 * ```ts
 * export const http = defineClient<'http', HttpClient, [], AppEnv>({
 *   name: 'http',
 *   create: ({ env }) => new HttpClient(env.apiBaseUrl),
 * })
 * ```
 */
export function defineClient<Name extends string, Value, Uses extends readonly WebModule[] = [], Env = object>(
  definition: WebModuleDefinition<'client', Name, Value, Uses, Env>,
): WebClientModule<Name, Value, Env> {
  return defineWebModule('client', definition)
}

/**
 * 声明一个 service 模块：`defineWebModule('service', …)` 的层内简写。
 *
 * ```ts
 * export const account = defineService({
 *   name: 'account',
 *   uses: [http],
 *   create: ({ clients }) => new AccountService(clients.http),
 * })
 * ```
 */
export function defineService<Name extends string, Value, Uses extends readonly WebModule[] = []>(
  definition: WebModuleDefinition<'service', Name, Value, Uses>,
): WebServiceModule<Name, Value> {
  return defineWebModule('service', definition)
}
