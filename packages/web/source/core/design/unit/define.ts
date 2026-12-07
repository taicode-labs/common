import type { WebLayer } from './layers.js'
import type { FetchLike, Platform } from '../../builtin/platform/index.js'
import type { WebToast } from '../../builtin/toast/index.js'

/**
 * web 模块：`store` / `client` / `service` / `react:router` / `react:app` 五层的统一单元。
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
  /** 仅类型载体（永不赋值）：store / client / service 模块声明它需要的 env 形状 */
  readonly env?: Env
}

export type WebStoreModule<Name extends string = string, Value = unknown, Env = object> = WebModule<'store', Name, Value, Env>
export type WebClientModule<Name extends string = string, Value = unknown, Env = object> = WebModule<'client', Name, Value, Env>
export type WebServiceModule<Name extends string = string, Value = unknown, Env = object> = WebModule<'service', Name, Value, Env>
export type WebRouterModule<Name extends string = string, Value = unknown> = WebModule<'react:router', Name, Value>
export type WebRootModule<Name extends string = string, Value = unknown> = WebModule<'react:app', Name, Value>

/**
 * 每层**允许** `uses` 的模块类型，与 `webLayers` 的策略逐行对应（类型层）。
 *
 * | 层 | 允许引用 |
 * | --- | --- |
 * | store | 无（`never`） |
 * | client | store |
 * | service | store / client / service（同层只能引用**声明更早**的模块） |
 * | react:router | service |
 * | react:app | react:router / service |
 *
 * 路由组件不进入模块图：它们通过 props 拿路由数据、通过 `useCore()` 拿完整 core。
 */
export interface WebModuleUses {
  store: never
  client: WebStoreModule
  service: WebStoreModule | WebClientModule | WebServiceModule
  'react:router': WebServiceModule
  'react:app': WebRouterModule | WebServiceModule
}

type ModuleName<Module, Layer extends WebLayer> = Module extends WebModule<Layer, infer Name extends string, unknown> ? Name : never

type ModuleValue<Module, Layer extends WebLayer> = Module extends WebModule<Layer, string, infer Value> ? Value : never

/**
 * `uses` → `ctx` 的按层视图。
 *
 * ```ts
 * const http = defineClient({ name: 'http', … })
 * const account = defineService({ name: 'account', uses: [http], … })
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
 * | 层 | `env` | `stores` | `clients` | `services` | `routers` | `toaster` | `platform` | `fetch` |
 * | --- | --- | --- | --- | --- | --- | --- | --- | --- |
 * | store | ✓ | — | — | — | — | — | ✓ | — |
 * | client | ✓ | ✓ | — | — | — | ✓ | ✓ | ✓ |
 * | service | ✓ | ✓ | ✓ | ✓ | — | ✓ | ✓ | — |
 * | react:router | — | — | — | ✓ | — | — | — | — |
 * | react:app | — | — | — | ✓ | ✓ | — | — | — |
 *
 * `toaster`、`platform` 与 `fetch` 是内核注入的输入（层策略里的 `inputs`），不是模块：
 * 没有状态、没有构造顺序，所有业务模块拿到的是同一个实例。`fetch` 只给 client 层，等于
 * `platform.fetch`：client 是业务的请求边界，生成 SDK / 第三方 client 一律用它构造。
 * 平台只有三样原语：`storage`（local / session / cookie）、`fetch` 与 `logger`，模块不
 * 直接读浏览器全局；业务持久化在需要共享 / 前缀 / TTL 时用内置的 `LocalStore` /
 * `SessionStore` / `CookieStore` 封装成 store，单点读写直接用 `platform.storage`。
 */
export type WebModuleContext<Layer extends WebLayer, Uses extends readonly WebModule[] = [], Env = object> = (Layer extends 'store' ? { readonly env: Env; readonly platform: Platform } : unknown) &
  (Layer extends 'client'
    ? { readonly env: Env; readonly stores: WebViewOf<Uses, 'store'>; readonly toaster: WebToast; readonly platform: Platform; readonly fetch: FetchLike }
    : unknown) &
  (Layer extends 'service'
    ? {
        readonly env: Env
        readonly stores: WebViewOf<Uses, 'store'>
        readonly clients: WebViewOf<Uses, 'client'>
        readonly services: WebViewOf<Uses, 'service'>
        readonly toaster: WebToast
        readonly platform: Platform
      }
    : unknown) &
  (Layer extends 'react:router' ? { readonly services: WebViewOf<Uses, 'service'> } : unknown) &
  (Layer extends 'react:app' ? { readonly services: WebViewOf<Uses, 'service'>; readonly routers: WebViewOf<Uses, 'react:router'> } : unknown)

export type StoreContextFor<Env = object> = WebModuleContext<'store', [], Env>
export type ClientContextFor<Uses extends readonly WebModule[] = [], Env = object> = WebModuleContext<'client', Uses, Env>
export type ServiceContextFor<Uses extends readonly WebModule[] = [], Env = object> = WebModuleContext<'service', Uses, Env>

export type WebModuleDefinition<Layer extends WebLayer, Name extends string, Value, Uses extends readonly WebModule[] = [], Env = object> = {
  readonly name: Name
  /** 本模块依赖的其它模块；同层只能引用声明在它之前的（装配器按依赖闭包排好序） */
  readonly uses?: Uses & readonly WebModuleUses[Layer][]
  create(ctx: WebModuleContext<Layer, Uses, Env>): Value | Promise<Value>
  /** 本模块 create 成功且依赖的 init 完成后调用；互不依赖的模块并行 */
  init?(value: Value): void | Promise<void>
  /**
   * 首次 React 提交后调用；不阻塞渲染，失败记入 `handle.readyErrors` 而不中断应用。
   *
   * 适合放首屏之后的预热（订阅、预取）。每次装配最多执行一次；HMR 沿用的模块跳过，
   * 实例更新后随新装配重新执行。
   */
  ready?(value: Value): void | Promise<void>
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
  readonly ready?: (value: unknown) => void | Promise<void>
  readonly dispose?: (value: unknown) => void | Promise<void>
}

const definitions = new WeakMap<object, CompiledWebModuleDefinition>()

/** 运行期统一按「字段都可能缺」的形状检查，分支判断完再断言成对应类型 */
interface AnyModuleDefinition {
  readonly name?: unknown
  readonly create?: unknown
  readonly uses?: unknown
  readonly init?: unknown
  readonly ready?: unknown
  readonly dispose?: unknown
}

/** 读取模块的定义；不是内核模块定义产出的对象直接报错 */
export function getWebModuleDefinition(module: WebModule): CompiledWebModuleDefinition {
  const definition = definitions.get(module)
  if (definition === undefined) {
    throw new Error(`[web] "${String(module?.name)}" 不是内核模块定义的产物`)
  }
  return definition
}

/**
 * 内核内部的模块声明原语：按层创建模块并做运行期校验。
 *
 * 业务侧只用 `defineStore` / `defineClient` / `defineService`，它不从公共入口导出；
 * `react:router`、`react:app` 两层也由内核自己用同一原语声明。
 */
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

  const module: Record<string, unknown> = { layer, name: definition.name }
  definitions.set(module, {
    layer: layer as WebLayer,
    name: definition.name,
    uses: (definition.uses ?? []) as readonly WebModule[],
    create: definition.create as (ctx: unknown) => unknown,
    init: definition.init as ((value: unknown) => void | Promise<void>) | undefined,
    ready: definition.ready as ((value: unknown) => void | Promise<void>) | undefined,
    dispose: definition.dispose as ((value: unknown) => void | Promise<void>) | undefined,
  })
  Object.freeze(module)
  return module as unknown as WebModule
}

/**
 * 声明一个 store 模块：页面需要的持久化 / 本地缓存能力先落成 store，再由 service 组合。
 *
 * store 是最底层，只能读 `env` 与 `platform`，不引用其它模块。默认的三种存储直接复用
 * 内置实现：`LocalStore` 持久化、`SessionStore` 会话级、`CookieStore` 写 cookie：
 *
 * ```ts
 * export const drafts = defineStore({
 *   name: 'drafts',
 *   create: ({ platform }) => new LocalStore(platform, { prefix: 'draft:' }),
 * })
 *
 * export const session = defineStore({
 *   name: 'session',
 *   create: ({ platform }) => new SessionStore(platform),
 * })
 * ```
 */
export function defineStore<Name extends string, Value, Env = object>(
  definition: WebModuleDefinition<'store', Name, Value, [], Env>,
): WebStoreModule<Name, Value, Env> {
  return defineWebModule('store', definition)
}

/**
 * 声明一个 client 模块。
 *
 * client 是业务的请求边界：`create` 拿到 `env` 与 `fetch`（等于 `ctx.platform.fetch`），
 * 返回本次装配的实例。`Env` 需要在泛型上标注一次，参与 `defineWeb` 的 env 推导：
 *
 * ```ts
 * export const http = defineClient<'http', HttpClient, [], AppEnv>({
 *   name: 'http',
 *   create: ({ env, fetch }) => new HttpClient(env.apiBaseUrl, fetch),
 * })
 * ```
 */
export function defineClient<Name extends string, Value, Uses extends readonly WebModule[] = [], Env = object>(
  definition: WebModuleDefinition<'client', Name, Value, Uses, Env>,
): WebClientModule<Name, Value, Env> {
  return defineWebModule('client', definition)
}

/**
 * 声明一个 service 模块。
 *
 * service 和 store / client 一样能读 `env`；需要应用级配置时在泛型上标注 `Env`，
 * 它同样参与 `defineWeb` 的 env 推导。配置只在 `create` 里读一次，之后用注入值。
 *
 * ```ts
 * export const account = defineService<'account', AccountService, [typeof http], AppEnv>({
 *   name: 'account',
 *   uses: [http],
 *   create: ({ env, clients }) => new AccountService(clients.http, env.pageSize),
 * })
 * ```
 */
export function defineService<Name extends string, Value, Uses extends readonly WebModule[] = [], Env = object>(
  definition: WebModuleDefinition<'service', Name, Value, Uses, Env>,
): WebServiceModule<Name, Value, Env> {
  return defineWebModule('service', definition)
}
