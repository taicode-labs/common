import type { WebLayer } from './layers.js'
import type { RegisteredRoutes, RouteApiOf, RoutePagePath } from './route.js'
import type { ComponentType, ReactNode } from 'react'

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
export type WebRouterModule<Name extends string = string, Value = unknown> = WebModule<'react:router', Name, Value>
export type WebRootModule<Name extends string = string, Value = unknown> = WebModule<'react:app', Name, Value>

/** 页面组件：不接收路由 props；有子路由时接收 children，自己决定包在哪 */
export interface WebPageComponentProps {
  readonly children?: ReactNode
}

export type WebPageComponent = ComponentType<WebPageComponentProps>

/**
 * 视图模块：`react:page` 层的值，声明自己消费的完整路径。
 *
 * 路由节点必须挂在同一路径上；两者分处不同文件，由装配期校验。
 */
export interface WebPageModule<Name extends string = string, Path extends string = string> extends WebModule<'react:page', Name, WebPageComponent> {
  readonly path: Path
}

export type WebPage = WebPageModule<string, string>
export type WebPageLoader = () => Promise<WebPage>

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

/**
 * `react:page` 的 create 上下文：本节点的 route api 由装配器注入。
 *
 * 模块声明的 `path` 必须在类型层落在一棵路由树里（`RegisteredRoutes` 未注册时是
 * `string`），装配期再校验它与节点 `fullPath` 一致。
 */
export type PageDefinitionContext<Path extends string, Uses extends readonly WebModule[] = []> =
  PageContextFor<Uses> & { readonly route: RouteApiOf<RegisteredRoutes, Path> }

/** `definePage` 的 render 上下文：比 create 多一个 children（有子路由时由内核传入） */
export type WebPageRenderContext<Path extends string, Uses extends readonly WebModule[] = []> =
  PageDefinitionContext<Path, Uses> & { readonly children?: ReactNode }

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

/** 运行期统一按「字段都可能缺」的形状检查，分支判断完再断言成对应类型 */
interface AnyModuleDefinition {
  readonly name?: unknown
  readonly create?: unknown
  readonly uses?: unknown
  readonly path?: unknown
  readonly init?: unknown
  readonly dispose?: unknown
}

/** 读取模块的定义；不是 `defineWebModule` 产出的对象直接报错 */
export function getWebModuleDefinition(module: WebModule): CompiledWebModuleDefinition {
  const definition = definitions.get(module)
  if (definition === undefined) {
    throw new Error(`[web] "${String(module?.name)}" 不是 defineWebModule 的产物`)
  }
  return definition
}

/** `react:page` 的模块定义：比通用定义多一个 `path`，create 拿到本节点的 route api */
export interface WebPageModuleDefinition<
  Name extends string = string,
  Path extends string = string,
  Uses extends readonly WebModule[] = [],
> {
  readonly name: Name
  /** 本模块消费的完整路径；必须与路由节点的 fullPath 一致（装配期校验） */
  readonly path: Path
  readonly uses?: Uses & readonly WebModuleUses['react:page'][]
  create(ctx: PageDefinitionContext<Path, Uses>): WebPageComponent
  init?(value: WebPageComponent): void | Promise<void>
  dispose?(value: WebPageComponent): void | Promise<void>
}

/** `definePage` 的定义：render 直接返回内容，比 create 少一层「组件工厂」 */
export interface WebPageDefinition<
  Name extends string = string,
  Path extends string = string,
  Uses extends readonly WebModule[] = [],
> {
  readonly name: Name
  readonly path: Path
  readonly uses?: Uses & readonly WebModuleUses['react:page'][]
  render(context: WebPageRenderContext<Path, Uses>): ReactNode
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
 *
 * `react:page` 层多一个必填的 `path`，省略直接报错；简单的页面用 `definePage` 更省事。
 */
export function defineWebModule<
  const Name extends string,
  const Path extends RoutePagePath<RegisteredRoutes>,
  const Uses extends readonly WebModule[] = [],
>(layer: 'react:page', definition: WebPageModuleDefinition<Name, Path, Uses>): WebPageModule<Name, Path>

export function defineWebModule<Layer extends WebLayer, Name extends string, Value, Uses extends readonly WebModule[] = [], Env = object>(layer: Layer, definition: WebModuleDefinition<NoInfer<Layer>, Name, Value, Uses, Env>): WebModule<Layer, Name, Value, Env>

export function defineWebModule(layer: string, definition: AnyModuleDefinition): WebModule {
  if (typeof definition?.name !== 'string' || definition.name === '') {
    throw new Error(`[web] ${layer} 缺少 name：每个模块必须有非空名字（它同时是 ctx 上的键）`)
  }
  if (typeof definition.create !== 'function') {
    throw new Error(`[web] ${layer} "${definition.name}" 缺少 create 工厂`)
  }
  if (definition.uses !== undefined && !Array.isArray(definition.uses)) {
    throw new Error(`[web] ${layer} "${definition.name}" 的 uses 必须是数组（没有依赖就省略）`)
  }
  if (layer === 'react:page' && (typeof definition.path !== 'string' || definition.path === '')) {
    throw new Error(`[web] react:page "${definition.name}" 缺少 path：视图模块必须声明自己消费的完整路径`)
  }

  const module: Record<string, unknown> = { layer, name: definition.name }
  if (layer === 'react:page') module.path = definition.path
  definitions.set(module, {
    layer: layer as WebLayer,
    name: definition.name,
    uses: (definition.uses ?? []) as readonly WebModule[],
    create: definition.create as (ctx: unknown) => unknown,
    init: definition.init as ((value: unknown) => void | Promise<void>) | undefined,
    dispose: definition.dispose as ((value: unknown) => void | Promise<void>) | undefined,
  })
  Object.freeze(module)
  return module as unknown as WebModule
}

/**
 * 声明一个视图模块：`react:page` 的层内简写。
 *
 * `render` 在组件渲染期执行，hook 与普通组件一致；`services` / `pages` 来自本模块的
 * `uses`，`route` 是本节点的 api，`children` 是有子路由时由内核传入的内容。
 *
 * ```tsx
 * export const usersPage = definePage({
 *   name: 'users',
 *   path: '/manage/users',
 *   uses: [users],
 *   render: ({ services, route }) => {
 *     const { page } = route.useSearch()
 *     return <UsersList items={services.users.items} page={page} />
 *   },
 * })
 * ```
 */
export function definePage<
  const Name extends string,
  const Path extends RoutePagePath<RegisteredRoutes>,
  const Uses extends readonly WebModule[] = [],
>(definition: WebPageDefinition<Name, Path, Uses>): WebPageModule<Name, Path> {
  if (definition === null || typeof definition !== 'object') {
    throw new Error('[web] definePage 需要定义对象')
  }
  if (typeof definition.name !== 'string' || definition.name === '') {
    throw new Error('[web] definePage 缺少 name')
  }
  if (typeof definition.path !== 'string' || definition.path === '') {
    throw new Error(`[web] definePage "${definition.name}" 缺少 path：视图模块必须声明自己消费的完整路径`)
  }
  if (typeof definition.render !== 'function') {
    throw new Error(`[web] definePage "${definition.name}" 缺少 render 函数`)
  }

  const render = definition.render

  return defineWebModule('react:page', {
    name: definition.name,
    path: definition.path,
    uses: definition.uses as (Uses & readonly WebModuleUses['react:page'][]) | undefined,
    create: (ctx) => {
      function PageComponent(props: WebPageComponentProps): ReactNode {
        return render({ ...ctx, children: props.children } as WebPageRenderContext<Path, Uses>)
      }
      return PageComponent as unknown as WebPageComponent
    },
  })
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
