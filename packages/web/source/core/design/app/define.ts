import { assertAuth } from './auth.js'
import { planRoutes } from '../router/route.js'
import { resolveGuard } from '../router/guard.js'

import type { WebAppAuthOptions } from './auth.js'
import type { WebAppErrorOptions } from '../../builtin/errors/index.js'
import type { WebI18nConfig, WebI18nKeys } from '../../builtin/i18n/index.js'
import type { Platform } from '../../builtin/platform/index.js'
import type { WebShell } from '../router/define.js'
import type { WebGuard } from '../router/guard.js'
import type { WebAppRoute, WebRoutePlanNode } from '../router/route.js'
import type {
  WebClientModule,
  WebModule,
  WebServiceModule,
  WebStoreModule,
  WebViewOf,
} from '../unit/define.js'
import type { WebLayer } from '../unit/layers.js'

declare const WEB_APP_ENV: unique symbol
declare const WEB_APP_STORES: unique symbol
declare const WEB_APP_CLIENTS: unique symbol
declare const WEB_APP_SERVICES: unique symbol
declare const WEB_APP_I18N: unique symbol
declare const WEB_APP_AUTH: unique symbol

/** shell 工厂拿到的 service 视图：只包含它在 `uses` 里声明过的模块 */
export interface WebShellContext<Uses extends readonly WebServiceModule[] = readonly WebServiceModule[]> {
  readonly services: WebViewOf<Uses, 'service'>
}

export interface WebShellDefinition<Uses extends readonly WebServiceModule[] = readonly WebServiceModule[]> {
  /** shell 依赖的 service；create 会在 shell 创建前完成，init 在应用渲染前完成 */
  readonly uses?: Uses
  create(context: WebShellContext<Uses>): WebShell
}

/**
 * `defineWebShell` 的产物：带依赖声明的外壳工厂。
 *
 * 依赖用 `uses` 声明，service 通过 create 参数闭包注入；装配器把它并入内置根模块的
 * 依赖边，因此 shell 不需要任何全局查找。
 */
export interface WebShellFactory<Uses extends readonly WebServiceModule[] = readonly WebServiceModule[]> {
  readonly uses: Uses
  create(context: WebShellContext<Uses>): WebShell
}

/**
 * 声明应用外壳（布局、导航、全局 Provider）。
 *
 * ```ts
 * export const shell = defineWebShell({
 *   uses: [account],
 *   create: ({ services }) => function Shell({ router, children }) {
 *     return <Layout user={services.account.current}>{children}</Layout>
 *   },
 * })
 * ```
 */
export function defineWebShell<Uses extends readonly WebServiceModule[] = []>(definition: WebShellDefinition<Uses>): WebShellFactory<Uses> {
  if (definition == null) {
    throw new Error('[web] defineWebShell 需要定义对象')
  }
  if (typeof definition.create !== 'function') {
    throw new Error('[web] defineWebShell 缺少 create 工厂')
  }
  if (definition.uses !== undefined && !Array.isArray(definition.uses)) {
    throw new Error('[web] defineWebShell 的 uses 必须是数组（没有依赖就省略）')
  }

  const uses = (definition.uses ?? []) as Uses
  for (const module of uses) {
    if (module?.layer !== 'service') {
      throw new Error(`[web] defineWebShell 的 uses 只接受 service 模块，收到 ${String(module?.layer)} "${String(module?.name)}"`)
    }
  }

  return Object.freeze({ uses, create: definition.create })
}

/**
 * 一份 web 应用声明：槽位与路由表就是组合根。
 *
 * 与 server 的 `defineServer` 同构——`clients` / `services` / `routes` 都是入口，装配器从
 * 它们出发按 `uses` 收集闭包；被引用但没有登记为入口的模块会直接报「不在本次装配里」，
 * 不再有「列了也不构造」或「没列也能构造」两套语义。
 *
 * 根应用与 router 由 common 内置，不需要用户再写 `react:router` / `react:app`；
 * `routes` 直接声明每个 path 下的组件，`shell` 只负责布局和全局包装。
 */
export interface WebAppDefinition<
  Clients extends readonly WebClientModule[] = readonly WebClientModule[],
  Services extends readonly WebServiceModule[] = readonly WebServiceModule[],
  I18n extends WebI18nConfig = WebI18nConfig,
  Stores extends readonly WebStoreModule[] = readonly WebStoreModule[],
  AuthOptions extends WebAppAuthOptions | undefined = undefined,
> {
  /**
   * 持久化与本地缓存模块：页面需要的存储能力先落成 store，再由 service 组合。
   *
   * 与 server 的 stores 槽位同义；store 排在最底层，client / service 通过 `uses` 声明依赖。
   */
  readonly stores?: Stores
  readonly clients?: Clients
  readonly services?: Services
  /**
   * 路由表：页面、分组、重定向组成一棵树，顶层数组直接传进来。
   *
   * 页面组件是路由声明的一部分；需要按路由拆包时用 `React.lazy`，内核的 Suspense 托管
   * 加载态。组件不进入模块图，它们通过 props 拿本节点数据、通过 `useCore()` 拿 core。
   */
  readonly routes?: readonly WebAppRoute[]
  /** 可选外壳：布局、导航、全局 Provider；页面内容通过 children 传入 */
  readonly shell?: WebShellFactory
  /**
   * 应用级守卫：每次页面导航按注册顺序执行，读取节点合并后的 `meta` 决定放行或重定向。
   *
   * 守卫用 `uses` 声明依赖的 service，这些依赖会并入路由模块的依赖边；依赖本身仍须
   * 登记在 `services` 槽位。
   */
  readonly guards?: readonly WebGuard[]
  /** 全局 auth service；配置后由内核统一预加载、路由守卫与 React context 注入 */
  readonly auth?: AuthOptions
  /**
   * 语言包声明：默认语言与按需加载的语言脚本。
   *
   * 不传时 `t(key, fallback)` 直接返回代码里的兜底文案。
   */
  readonly i18n?: I18n
  /**
   * 错误目录与应用级例外策略。
   *
   * 模块生命周期、路由错误、`useAction` 和运行期未捕获错误共用同一套消费
   * 链路。`policy` 只接收原始错误与来源并同步声明一个决定；返回 `void` 时由框架默认展示。
   */
  readonly errors?: WebAppErrorOptions
}

/** 能读 `env` 的模块（store / client / service）上标注的 `Env`（`defineWebModule` 的最后一个泛型） */
type ModuleEnv<Module> = Module extends WebModule<'store' | 'client' | 'service', string, unknown, infer Env> ? Env : never

type UnionToIntersection<Union> = (Union extends unknown ? (value: Union) => void : never) extends (value: infer Intersection) => void ? Intersection : never

/**
 * 应用级 env：**由 store / client / service 模块的 `Env` 泛型合并得出**，交集正是「每个模块
 * 都能读到的字段」。
 *
 * 应用侧在模块的 `defineWebModule` 上标注一次 `Env`，`startWebApp({ env })` 就自动被约束；
 * 没有这些模块（或都没标注）时退化成 `object`，不限制。
 */
type DefinitionEnv<
  Stores extends readonly WebStoreModule[],
  Clients extends readonly WebClientModule[],
  Services extends readonly WebServiceModule[],
> = [ModuleEnv<Stores[number] | Clients[number] | Services[number]>] extends [never]
  ? object
  : UnionToIntersection<ModuleEnv<Stores[number] | Clients[number] | Services[number]>> & object

/**
 * `defineWeb()` 的产物：一份可被 `startWebApp` / `mountWebApp` 消费的定义。
 *
 * 它**不可变**且**没有状态**——同一个应用可以装配多次（测试里换一份 env 重跑就是这样），
 * 每次装配都从这份定义重新开始。
 */
export interface WebApp<
  Env extends object = object,
  Clients extends readonly WebClientModule[] = readonly WebClientModule[],
  Services extends readonly WebServiceModule[] = readonly WebServiceModule[],
  I18n extends WebI18nConfig = WebI18nConfig,
  Stores extends readonly WebStoreModule[] = readonly WebStoreModule[],
  AuthOptions extends WebAppAuthOptions | undefined = undefined,
> {
  /**
   * 宿主平台：存储、请求与日志出口。
   *
   * 浏览器用 `browserPlatform`，SSR / 测试用 `createMemoryPlatform()`，其它 web 宿主实现
   * `Platform` 即可；内核与模块层都不会直接读浏览器全局。
   */
  readonly platform: Platform
  readonly definition: WebAppDefinition<Clients, Services, I18n, Stores, AuthOptions>
  readonly [WEB_APP_ENV]: Env
  readonly [WEB_APP_STORES]: Stores
  readonly [WEB_APP_CLIENTS]: Clients
  readonly [WEB_APP_SERVICES]: Services
  readonly [WEB_APP_I18N]: I18n
  readonly [WEB_APP_AUTH]: AuthOptions
}

/** 内核内部使用的宽化定义：接受任意 auth 配置，不丢失具体应用类型 */
export type AnyWebAppDefinition = WebAppDefinition<
  readonly WebClientModule[],
  readonly WebServiceModule[],
  WebI18nConfig,
  readonly WebStoreModule[],
  WebAppAuthOptions | undefined
>

/** 内核消费者接收的任意应用；具体应用仍用 `WebApp<...>` 保留类型 */
export type AnyWebApp<Env extends object = object> = WebApp<
  Env,
  readonly WebClientModule[],
  readonly WebServiceModule[],
  WebI18nConfig,
  readonly WebStoreModule[],
  WebAppAuthOptions | undefined
>

/** `typeof app` 的应用级 env */
export type WebAppEnv<App extends AnyWebApp> = App[typeof WEB_APP_ENV]

/** `typeof app` 登记的 store 模块 */
export type WebAppStores<App extends AnyWebApp> = App[typeof WEB_APP_STORES]

/** `typeof app` 登记的 client 模块 */
export type WebAppClients<App extends AnyWebApp> = App[typeof WEB_APP_CLIENTS]

/** `typeof app` 登记的 service 模块；页面通过 `core.services` 消费的就是这一组 */
export type WebAppServices<App extends AnyWebApp> = App[typeof WEB_APP_SERVICES]

/** `typeof app` 的 i18n 配置（带英文语言包推出的 key 联合） */
export type WebAppI18n<App extends AnyWebApp> = App[typeof WEB_APP_I18N]

/** `typeof app` 配置的 auth service 实例类型 */
export type WebAppAuthService<App extends AnyWebApp> =
  App[typeof WEB_APP_AUTH] extends WebAppAuthOptions<infer Service>
    ? Service extends WebServiceModule<string, infer Value> ? Value : never
    : never

/** `typeof app` 可用的词条 key；`useI18n<App>()` 用它约束 `t` */
export type WebAppI18nKeys<App extends AnyWebApp> = WebI18nKeys<WebAppI18n<App>>

function assertGuards(guards: readonly WebGuard[] | undefined): void {
  if (guards === undefined) return
  if (!Array.isArray(guards)) {
    throw new Error('[web] defineWeb 的 guards 必须是数组（没有守卫就省略）')
  }
  for (const guard of guards) resolveGuard(guard)
}

function assertSlot(slot: string, layer: WebLayer, modules: readonly WebModule[] | undefined): void {
  if (modules === undefined) return
  if (!Array.isArray(modules)) {
    throw new Error(`[web] defineWeb 的 ${slot} 必须是数组（没有就省略）`)
  }
  for (const module of modules) {
    if (module?.layer !== layer) {
      throw new Error(`[web] defineWeb 的 ${slot} 只接受 ${layer} 模块，收到 ${String(module?.layer)} "${String(module?.name)}"`)
    }
  }
}

/**
 * 路由表在装配期折成计划：顶层规则、重复路径、index 位置、绝对子路径都在这里校验。
 *
 * 单条的 path / title / component 已经在 `defineRoute` 里拦过。
 */
export function routePlanOf(routes: readonly WebAppRoute[] | undefined): readonly WebRoutePlanNode[] {
  if (routes === undefined) return []
  if (!Array.isArray(routes)) {
    throw new Error('[web] defineWeb 的 routes 必须是数组（没有路由就省略）')
  }
  return planRoutes(routes)
}

/**
 * 声明一个 web 应用。
 *
 * 第一个参数是宿主平台（浏览器传 `browserPlatform`，SSR / 测试传 `createMemoryPlatform()`），
 * 第二个参数才是模块槽位与路由表：
 *
 * ```ts
 * export const app = defineWeb(browserPlatform, {
 *   stores: [drafts],
 *   clients: [http],
 *   services: [todos],
 *   routes: [
 *     defineRoute({ path: '/', title: '任务', component: HomePage }),
 *     defineRoute({ path: '/about', title: '关于', component: lazy(() => import('./about.js')) }),
 *   ],
 *   shell,
 * })
 * ```
 *
 * `stores` / `clients` / `services` / `routes` 都是入口；路由组件不进入模块图，运行时通过
 * `useCore()` 取实例。
 */
export function defineWeb<
  Clients extends readonly WebClientModule[] = [],
  Services extends readonly WebServiceModule[] = [],
  I18n extends WebI18nConfig = WebI18nConfig,
  Stores extends readonly WebStoreModule[] = [],
  AuthOptions extends WebAppAuthOptions | undefined = undefined,
>(platform: Platform, definition: WebAppDefinition<Clients, Services, I18n, Stores, AuthOptions>): WebApp<DefinitionEnv<Stores, Clients, Services>, Clients, Services, I18n, Stores, AuthOptions> {
  if (platform == null) {
    throw new Error('[web] defineWeb 需要宿主平台：浏览器传 browserPlatform，SSR / 测试传 createMemoryPlatform()')
  }
  if (definition == null) {
    throw new Error('[web] defineWeb 需要定义对象')
  }
  assertSlot('stores', 'store', definition.stores)
  assertSlot('clients', 'client', definition.clients)
  assertSlot('services', 'service', definition.services)
  assertGuards(definition.guards)
  assertAuth(definition.auth, definition.services)
  routePlanOf(definition.routes)
  if (definition.errors !== undefined) {
    if (typeof definition.errors !== 'object' || definition.errors === null) {
      throw new Error('[web] defineWeb 的 errors 必须是对象')
    }
    if (definition.errors.policy !== undefined && typeof definition.errors.policy !== 'function') {
      throw new Error('[web] defineWeb 的 errors.policy 必须是函数')
    }
  }

  return { platform, definition } as WebApp<DefinitionEnv<Stores, Clients, Services>, Clients, Services, I18n, Stores, AuthOptions>
}
