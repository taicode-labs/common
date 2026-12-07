import { planModules } from '@taicode/common-base/module'

import { defineWebModule, getWebModuleDefinition } from './define.js'
import { runErrorPolicy } from './errors.js'
import { resolveGuard } from './guard.js'
import { subscribeGlobalErrors } from './host.js'
import { webLayers } from './layers.js'
import { logger } from './logger.js'
import { createWebRouter } from './router.js'
import { planRoutes } from './route.js'
import { ServiceStore } from './service-store.js'
import { toaster } from './toast.js'

import type { WebAuthService } from './auth.js'
import type {
  WebClientModule,
  WebModule,
  WebRootModule,
  WebServiceModule,
  WebStoreModule,
  WebViewOf,
} from './define.js'
import type { WebErrorPolicy, WebErrorSource } from './errors.js'
import type {
  WebGuard,
  WebGuardContext,
  WebGuardResult,
  WebGuardTask,
  WebRequestContext,
} from './guard.js'
import type { WebI18nConfig, WebI18nKeys } from './i18n.js'
import type { WebLayer } from './layers.js'
import type { Platform } from './platform.js'
import type { WebRouterFactory, WebRouterRuntime, WebShell } from './router.js'
import type { WebAppRoute, WebRouteLoaderDefinition, WebRoutePlanNode } from './route.js'
import type { ModuleNode, ModulePlan } from '@taicode/common-base/module'
import type { ReactElement } from 'react'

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

export type WebAuthDeniedHandler = (
  context: WebGuardContext,
) => WebGuardResult | Promise<WebGuardResult>

/**
 * 应用级 auth service 配置。
 *
 * 内核会把这个 service 并入路由依赖、启动时预加载、注入 `useCore().auth`，
 * 并在业务守卫之后自动执行路由 meta 上的权限检查。业务不需要再包 Provider 或手工挂
 * 权限守卫。
 */
export interface WebAppAuthOptions<Service extends WebServiceModule<string, WebAuthService> = WebServiceModule<string, WebAuthService>> {
  readonly service: Service
  /** 需要登录但当前为匿名时，由业务决定去登录页还是其它页面 */
  readonly onUnauthenticated: WebAuthDeniedHandler
  /** 已登录但没有声明的接口权限时，由业务决定去向 */
  readonly onDenied: WebAuthDeniedHandler
  /** 默认复用缓存；需要后续每次权限判定都刷新时改为 `refresh` */
  readonly strategy?: 'cache' | 'refresh'
  /** 是否在应用启动时预加载全局快照，默认开启 */
  readonly preload?: boolean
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
   * 应用级错误策略：模块启动 / ready 失败、首屏 loader / 守卫错误、运行期未捕获的异步
   * 错误都交给它；策略返回的跳转、提示与状态码由内核执行，跳转一律经内核 router。
   *
   * 页面可以局部 catch 覆盖，但默认不需要每个 `await` 都 catch。路由渲染错误仍走节点
   * `error` → 链上最近 `error` → 内置兜底页，不经过策略。
   */
  readonly onError?: WebErrorPolicy<Services>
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

function assertAuth(options: WebAppAuthOptions | undefined, services: readonly WebServiceModule[] | undefined): void {
  if (options === undefined) return
  if (options === null || typeof options !== 'object') {
    throw new Error('[web] defineWeb 的 auth 必须是对象')
  }
  if (options.service?.layer !== 'service') {
    throw new Error('[web] auth.service 必须是 service 模块')
  }
  if (!(services ?? []).includes(options.service)) {
    throw new Error(`[web] auth.service "${options.service.name}" 必须登记在 services 槽位`)
  }
  if (typeof options.onDenied !== 'function') {
    throw new Error('[web] auth.onDenied 必须是函数')
  }
  if (typeof options.onUnauthenticated !== 'function') {
    throw new Error('[web] auth.onUnauthenticated 必须是函数')
  }
  if (options.strategy !== undefined && options.strategy !== 'cache' && options.strategy !== 'refresh') {
    throw new Error(`[web] auth.strategy 只能是 'cache' / 'refresh'，收到 "${String(options.strategy)}"`)
  }
  if (options.preload !== undefined && typeof options.preload !== 'boolean') {
    throw new Error('[web] auth.preload 必须是布尔值')
  }
}

/** 内核自动追加的权限守卫；业务守卫先执行，鉴权完成后才读取权限快照 */
function createConfiguredAuthGuard(options: WebAppAuthOptions): WebGuard {
  const strategy = options.strategy ?? 'cache'
  let checked = false

  return async (context) => {
    const declared = context.meta.permissions ?? context.meta.permission
    const requirement = Array.isArray(declared) && declared.length === 0 ? undefined : declared
    const requiresAuth = context.meta.requiresAuth === true
    if (!requiresAuth && requirement === undefined) return

    const auth = context.auth
    if (auth === undefined) {
      throw new Error('[web] 权限守卫缺少 auth service：检查 defineWeb({ auth })')
    }

    // 启动预加载已经拿到新快照；首次判定直接复用它，后续导航才按 refresh 强制更新。
    if (strategy === 'refresh' && checked) {
      await auth.refresh()
    } else {
      await auth.load()
    }
    checked = true

    if (context.signal.aborted) return
    if (requiresAuth && !auth.authenticated) {
      return options.onUnauthenticated(context)
    }
    if (requirement !== undefined && !auth.allows(requirement, context.meta.permissionMode)) {
      return options.onDenied(context)
    }
  }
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
function routePlanOf(routes: readonly WebAppRoute[] | undefined): readonly WebRoutePlanNode[] {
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
  if (definition.onError !== undefined && typeof definition.onError !== 'function') {
    throw new Error('[web] defineWeb 的 onError 必须是函数')
  }

  return { platform, definition } as WebApp<DefinitionEnv<Stores, Clients, Services>, Clients, Services, I18n, Stores, AuthOptions>
}

function entriesOf(definition: AnyWebAppDefinition): readonly WebModule[] {
  return [
    ...(definition.stores ?? []),
    ...(definition.clients ?? []),
    ...(definition.services ?? []),
  ]
}

/**
 * client / service 必须登记在对应槽位：槽位就是组合根，也是 env 推导的唯一依据。
 *
 * 如果只靠 `uses` 悄悄进图，槽位视图与实际实例就会产生第二套真相。
 */
function assertCompositionRoots(definition: AnyWebAppDefinition, modules: readonly WebModule[]): void {
  const stores = new Set<WebModule>(definition.stores ?? [])
  const clients = new Set<WebModule>(definition.clients ?? [])
  const services = new Set<WebModule>(definition.services ?? [])

  for (const module of modules) {
    const layer = getWebModuleDefinition(module).layer
    if (layer === 'store' && !stores.has(module)) {
      throw new Error(`[web] store "${module.name}" 必须登记在 stores 槽位：槽位即组合根`)
    }
    if (layer === 'client' && !clients.has(module)) {
      throw new Error(`[web] client "${module.name}" 必须登记在 clients 槽位：未登记的 client 会静默失去 env 约束`)
    }
    if (layer === 'service' && !services.has(module)) {
      throw new Error(`[web] service "${module.name}" 必须登记在 services 槽位：槽位即组合根`)
    }
  }
}

/**
 * common 内置的 router 与根应用：把 routes 与可选的 shell 组合成 React 元素。
 *
 * router 不是公开层，用户不再传 `react:router` 模块；需要替换成 react-router 等实现时，
 * 后续再用高级逃生口承载。
 */
interface ShellState {
  shell?: WebShell
}

/** create 时把 router 运行时回填给装配器；SSR 读 head 用 */
interface RuntimeState {
  runtime?: WebRouterRuntime
}

/** router 的依赖：全部已登记的 service + loader / 守卫里声明过的 service */
function routerUsesOf(plan: readonly WebRoutePlanNode[], services: readonly WebServiceModule[], guards: readonly WebGuardTask[], auth: WebServiceModule<string, WebAuthService> | undefined): readonly WebServiceModule[] {
  const uses = new Set<WebServiceModule>(services)
  if (auth !== undefined) uses.add(auth)
  const walk = (nodes: readonly WebRoutePlanNode[]): void => {
    for (const node of nodes) {
      const loader = node.route.loader
      if (loader !== null && loader !== undefined && typeof loader !== 'function') {
        for (const module of (loader as WebRouteLoaderDefinition).uses) {
          if (module.layer === 'service') uses.add(module as WebServiceModule)
        }
      }
      walk(node.children)
    }
  }
  walk(plan)
  for (const guard of guards) {
    for (const module of guard.uses) {
      if (module.layer === 'service') uses.add(module as WebServiceModule)
    }
  }
  return [...uses]
}

interface RootModuleOptions {
  readonly definition: AnyWebAppDefinition
  readonly plan: readonly WebRoutePlanNode[]
  readonly env: object
  readonly platform: Platform
  /** 身份未变时沿用的 shell 组件；省略表示重新创建 */
  readonly reuseShell?: WebShell
  /** create 时把实际使用的 shell 组件回填给装配器，下一次更新可以继续沿用 */
  readonly shellState: ShellState
  /** create 时回填 router 运行时 */
  readonly runtimeState: RuntimeState
  /** SSR / SSG：内存 history 的起始 URL 与请求上下文 */
  readonly url?: string
  readonly request?: WebRequestContext
  /** 收集根应用 init 期间被错误边界接管的错误 */
  readonly startupErrors: unknown[]
  /** 首屏 loader / 守卫错误同时交给应用级错误策略 */
  readonly reportError: (source: WebErrorSource, error: unknown) => Promise<void>
  /** 根应用首次提交后通知装配器执行 ready 阶段 */
  readonly onFirstCommit: () => void
}

function createRootModule(options: RootModuleOptions): WebRootModule<'app', ReactElement> | undefined {
  const { definition, plan, env, platform, reuseShell, shellState, runtimeState, url, request, startupErrors, reportError, onFirstCommit } = options
  if (plan.length === 0) return undefined

  const auth = definition.auth
  const configuredGuards = auth === undefined
    ? definition.guards ?? []
    : [...(definition.guards ?? []), createConfiguredAuthGuard(auth)]
  const guards = Object.freeze(configuredGuards.map((guard) => resolveGuard(guard)))
  const routerUses = routerUsesOf(plan, definition.services ?? [], guards, auth?.service)

  const routerModule = defineWebModule<'react:router', 'router', WebRouterFactory, typeof routerUses>('react:router', {
    name: 'router',
    uses: routerUses,
    create: ({ services }) => (shell) => createWebRouter({
      plan,
      services: services as unknown as Readonly<Record<string, unknown>>,
      env,
      platform,
      shell,
      guards,
      ...(auth === undefined
        ? {}
        : {
            auth: {
              service: services[auth.service.name] as WebAuthService,
              preload: auth.preload,
            },
          }),
      ...(definition.i18n === undefined ? {} : { i18n: definition.i18n }),
      ...(url === undefined ? {} : { url }),
      ...(request === undefined ? {} : { request }),
      onFirstCommit,
    }),
    // 路由模块没有自己的初始化；这个空 init 的语义是「等依赖的 service 全部 init 完」。
    // 根应用的 init 依赖它，首次 loader 因而不会跑在未初始化的 service 上。
    init: () => undefined,
  })

  const shell = definition.shell
  const uses = [routerModule, ...(shell?.uses ?? [])] as const
  let runtime: WebRouterRuntime | undefined

  return defineWebModule<'react:app', 'app', ReactElement, typeof uses>('react:app', {
    name: 'app',
    uses,
    create: ({ routers, services }) => {
      const shellComponent = shell === undefined ? undefined : (reuseShell ?? shell.create({ services }))
      shellState.shell = shellComponent
      runtime = routers.router(shellComponent)
      runtimeState.runtime = runtime
      return runtime.element
    },
    // 首次路由匹配放在 init：此时依赖的 service 都已 init，loader 才能读到初始化后的数据。
    init: async () => {
      await runtime?.start()
      if (runtime === undefined) return
      for (const error of runtime.startupErrors) {
        startupErrors.push(error)
        await reportError('route', error)
      }
    },
  })
}

export interface StartWebAppOptions<Env extends object = object> {
  readonly env: Env
  /**
   * SSR / SSG：从该 URL 开始匹配（内存 history），不读浏览器地址栏。
   *
   * 浏览器启动时省略；`renderWeb` 就是带上它调用 `startWebApp`。
   */
  readonly url?: string
  /**
   * SSR / SSG：请求上下文，透传给守卫与 loader 的 `request`；同时表示本次是服务端渲染，
   * 声明 `server: 'skip'` 的守卫不执行。
   */
  readonly request?: WebRequestContext
  /**
   * 上一次装配的 handle：模块身份相同的直接沿用实例，不重新 create / init（HMR 用）。
   *
   * 被沿用的实例会转交给本次装配，旧 handle 释放时跳过它们；因此 `mountWebApp.update`
   * 是先切换 React 树、再释放旧 handle。上一次装配失败或已释放时不复用。
   */
  readonly previous?: WebAppHandle
}

/** 按模块身份取值；模块不在本次装配里时抛错。只用于装配器与测试，页面不经过它取 service */
export type WebModuleGetter = <Value>(module: WebModule<WebLayer, string, Value>) => Value

export interface WebAppHandle {
  /** 按模块身份取值；模块不在本次装配里时抛错 */
  get: WebModuleGetter
  /** common 内置根应用产出的元素；没有声明 routes 时为 undefined */
  readonly root?: ReactElement
  /**
   * 首屏加载时被路由错误边界接管的错误（loader 抛错等）。
   *
   * 首屏照常渲染，不会阻塞启动；宿主可据此上报，测试可直接断言。
   */
  readonly startupErrors: readonly unknown[]
  /**
   * 首次 React 提交后执行 `ready` 阶段；全部任务结算（含失败）后 resolve，永不 reject。
   *
   * 没有声明 routes（没有 React 树）时装配完成即执行；直接 `startWebApp` 但没有挂载
   * 根元素时不会执行，`dispose()` 会把尚未执行的 ready 结算掉。
   */
  readonly ready: Promise<void>
  /**
   * `ready` 阶段的失败，按模块包装后收集；失败不中断其余模块，也不砸应用。
   *
   * 与 `startupErrors` 分开：首屏错误已经由错误边界呈现，ready 的失败需要宿主自行决定
   * 是否提示。
   */
  readonly readyErrors: readonly unknown[]
  /**
   * 错误策略返回的 HTTP 状态码（`status` 动作），最后一次决定生效。
   *
   * 浏览器里通常没有；SSR 宿主用它设置响应状态。
   */
  readonly errorStatus?: number
  /** 逆拓扑序释放全部模块；重复调用无副作用 */
  dispose(): Promise<void>
}

/** handle 的内部状态：复用上一次装配时需要原值，以及判断旧 handle 是否已释放 */
interface HandleState {
  readonly values: Map<WebModule, unknown>
  readonly shell?: WebShell
  readonly shellFactory?: WebShellFactory
  readonly runtime?: WebRouterRuntime
  readonly isDisposed: () => boolean
}

const handleStates = new WeakMap<WebAppHandle, HandleState>()

interface GraphNode extends ModuleNode<WebLayer, WebModule> {
  readonly module: WebModule
}

/**
 * 从入口模块收集依赖闭包（DFS 后序）。
 *
 * 后序保证依赖永远排在引用者之前，因此同层「只能引用更早声明的模块」这条约束由收集过程
 * 自动满足；`planModules` 再复核层规则与重名。环在这里显式报错——闭包收集带 `seen`，
 * 不拦的话环会被静默压平，错误就落到后面的同层顺序校验上，信息完全错位。
 */
function collectModules(entries: readonly WebModule[]): readonly WebModule[] {
  const collected: WebModule[] = []
  const states = new Map<WebModule, 'visiting' | 'done'>()

  const visit = (module: WebModule, path: readonly string[]): void => {
    const state = states.get(module)
    if (state === 'done') return

    const definition = getWebModuleDefinition(module)
    const label = `${definition.layer}:${definition.name}`
    if (state === 'visiting') {
      throw new Error(`[web] 模块依赖存在环：${[...path, label].join(' → ')}`)
    }

    states.set(module, 'visiting')
    for (const dependency of definition.uses) {
      visit(dependency, [...path, label])
    }
    states.set(module, 'done')
    collected.push(module)
  }

  for (const entry of entries) {
    visit(entry, [])
  }
  return collected
}

function buildNodes(modules: readonly WebModule[]): readonly GraphNode[] {
  return modules.map((module) => {
    const definition = getWebModuleDefinition(module)
    return { layer: definition.layer, name: definition.name, uses: definition.uses, module }
  })
}

/** 按层、按名字挑出 `uses` 里属于该层的模块视图 */
function pick(uses: readonly WebModule[], layer: WebLayer, values: Readonly<Record<WebLayer, Record<string, unknown>>>): Record<string, unknown> {
  const view: Record<string, unknown> = {}
  for (const module of uses) {
    if (module.layer === layer) {
      view[module.name] = values[layer][module.name]
    }
  }
  return view
}

function prepareContext(
  node: GraphNode,
  env: object,
  values: Readonly<Record<WebLayer, Record<string, unknown>>>,
  platform: Platform,
): Record<string, unknown> {
  const definition = getWebModuleDefinition(node.module)
  // 内核注入的公共输入：`env` 由 store / client / service 共享，`toaster` 是 client / service
  // 共享的同一实例，`platform` 由应用定义提供（默认浏览器实现），`fetch` 是 client 专用的
  // `platform.fetch` 快捷入口
  const available: Record<string, unknown> = { env, toaster, platform, fetch: platform.fetch }
  const context: Record<string, unknown> = {}
  for (const input of webLayers[definition.layer].inputs) {
    if (!(input in available)) {
      throw new Error(`[web] ${definition.layer} 层声明了未知的环境输入 "${input}"`)
    }
    context[input] = available[input]
  }

  const uses = definition.uses
  if (definition.layer === 'client') {
    context.stores = pick(uses, 'store', values)
  } else if (definition.layer === 'service') {
    context.stores = pick(uses, 'store', values)
    context.clients = pick(uses, 'client', values)
    context.services = pick(uses, 'service', values)
  } else if (definition.layer === 'react:router') {
    context.services = pick(uses, 'service', values)
  } else if (definition.layer === 'react:app') {
    context.services = pick(uses, 'service', values)
    context.routers = pick(uses, 'react:router', values)
  }

  return context
}

/**
 * 装配器的核心：把模块图变成一份可运行的实例。
 *
 * 调度按依赖边逐节点推进：`create` 只等依赖的 `create`，`init` 只等依赖的 `init`，互不相关
 * 的模块各自并行，不再有「整批 await」的屏障——某个慢 `init` 不会拖住其它分支的 `create`。
 * 失败后不再启动新节点，等在飞任务全部结算后按逆拓扑序释放。
 *
 * 路由组件不是模块：它们随路由树渲染，通过 props 与 `useCore()` 拿数据，不参与这里的
 * 构造与释放。
 */
export async function startWebApp<Env extends object = object>(app: AnyWebApp<Env>, options: StartWebAppOptions<Env>): Promise<WebAppHandle> {
  if (app == null || app.definition == null) {
    throw new Error('[web] startWebApp 需要 defineWeb 的产物')
  }

  const routePlan = routePlanOf(app.definition.routes)
  const platform = app.platform
  const startupErrors: unknown[] = []
  const readyErrors: unknown[] = []
  const values = new Map<WebModule, unknown>()
  const layerValues: Record<WebLayer, Record<string, unknown>> = { store: {}, client: {}, service: {}, 'react:router': {}, 'react:app': {} }
  let disposed = false

  // ready 的完成信号：永不 reject；未触发就被释放时直接结算，避免宿主永远等下去。
  let readySettled = false
  let resolveReady: () => void = () => {}
  const ready = new Promise<void>((resolve) => { resolveReady = resolve })
  const settleReady = (): void => {
    if (readySettled) return
    readySettled = true
    resolveReady()
  }

  // 根应用首次提交（或没有根应用时装配完成）触发一次；StrictMode 重放由这个开关兜住。
  let readyStarted = false
  let runReady: () => void = settleReady
  const onFirstCommit = (): void => {
    if (readyStarted) return
    readyStarted = true
    runReady()
  }

  const getValue: WebModuleGetter = <Value>(module: WebModule<WebLayer, string, Value>): Value => {
    if (!values.has(module)) {
      throw new Error(`[web] "${module.name}" 不在本次装配里：只有组合根及其依赖闭包会被构造`)
    }
    return values.get(module) as Value
  }

  const previousState = options.previous === undefined ? undefined : handleStates.get(options.previous)
  const reusable = previousState === undefined || previousState.isDisposed() ? undefined : previousState

  // shell 与它依赖的 service 都没变时沿用旧组件，React 才能保住 shell / layout 的实例与状态。
  const shell = app.definition.shell
  let reuseShell: WebShell | undefined
  if (
    shell !== undefined
    && reusable?.shell !== undefined
    && reusable.shellFactory === shell
    && shell.uses.every((module) => reusable.values.has(module))
  ) {
    reuseShell = reusable.shell
  }
  const shellState: ShellState = {}
  const runtimeState: RuntimeState = {}

  /** 错误策略返回的状态码；`renderWeb` 用它设置 SSR 响应 */
  let errorStatus: number | undefined
  const reportError = async (source: WebErrorSource, error: unknown): Promise<void> => {
    const policy = app.definition.onError
    if (policy === undefined) return
    await runErrorPolicy(
      policy as WebErrorPolicy<readonly WebServiceModule[]>,
      {
        error,
        source,
        router: runtimeState.runtime?.router,
        services: layerValues.service as WebViewOf<readonly WebServiceModule[], 'service'>,
        ...(options.request === undefined ? {} : { request: options.request }),
      },
      { onStatus: (status) => { errorStatus = status } },
    )
  }

  const rootModule = createRootModule({
    definition: app.definition,
    plan: routePlan,
    env: options.env,
    platform,
    reuseShell,
    shellState,
    runtimeState,
    ...(options.url === undefined ? {} : { url: options.url }),
    ...(options.request === undefined ? {} : { request: options.request }),
    startupErrors,
    reportError,
    onFirstCommit,
  })
  const entries = rootModule === undefined ? entriesOf(app.definition) : [...entriesOf(app.definition), rootModule]
  const modules = collectModules(entries)
  assertCompositionRoots(app.definition, modules)

  const nodes = buildNodes(modules)
  const byModule = new Map(nodes.map((node) => [node.module, node]))
  const plan: ModulePlan<WebLayer, GraphNode> = planModules(webLayers, nodes, (reference: WebModule) => byModule.get(reference))

  const created = new Set<WebModule>()
  const initialized = new Set<WebModule>()
  const reused = new Set<WebModule>()

  // 身份相同的模块沿用旧实例：不重新 create / init，所有权也转给本次装配。
  if (reusable !== undefined) {
    for (const node of nodes) {
      if (!reusable.values.has(node.module)) continue
      const value = reusable.values.get(node.module)
      values.set(node.module, value)
      layerValues[node.layer][node.name] = value
      created.add(node.module)
      initialized.add(node.module)
      reused.add(node.module)
    }
    for (const module of reused) reusable.values.delete(module)
  }
  const dependenciesOf = (node: GraphNode): readonly GraphNode[] => plan.dependencies.get(node) ?? []
  let failure: unknown

  // 每个节点的两个阶段各是一个记忆化的 promise：谁先就绪谁先跑，不再整批等待。
  const createTasks = new Map<GraphNode, Promise<void>>()
  const initTasks = new Map<GraphNode, Promise<void>>()

  const createOf = (node: GraphNode): Promise<void> => {
    const existing = createTasks.get(node)
    if (existing !== undefined) return existing
    const task = (async (): Promise<void> => {
      if (created.has(node.module)) return
      await Promise.all(dependenciesOf(node).map(createOf))
      // 依赖链上有失败就不再构造本节点；任务本身必须结算，释放才能按序进行
      if (failure !== undefined) return
      const definition = getWebModuleDefinition(node.module)
      try {
        const value = await runStage(node.module, 'create', () => definition.create(prepareContext(node, options.env, layerValues, platform)))
        values.set(node.module, value)
        layerValues[definition.layer][node.name] = value
        created.add(node.module)
        if (definition.init === undefined) initialized.add(node.module)
      } catch (error) {
        if (failure === undefined) {
          failure = error
          await reportError('startup', error)
        }
      }
    })()
    createTasks.set(node, task)
    return task
  }

  const initOf = (node: GraphNode): Promise<void> => {
    const existing = initTasks.get(node)
    if (existing !== undefined) return existing
    const task = (async (): Promise<void> => {
      if (initialized.has(node.module)) return
      await createOf(node)
      if (failure !== undefined || !created.has(node.module)) return
      await Promise.all(dependenciesOf(node).map(initOf))
      if (failure !== undefined) return
      const definition = getWebModuleDefinition(node.module)
      try {
        await runStage(node.module, 'init', () => definition.init?.(values.get(node.module)))
        initialized.add(node.module)
      } catch (error) {
        if (failure === undefined) {
          failure = error
          await reportError('startup', error)
        }
      }
    })()
    initTasks.set(node, task)
    return task
  }

  await Promise.all([...nodes.map(createOf), ...nodes.map(initOf)])
  if (failure === undefined && (created.size < nodes.length || initialized.size < nodes.length)) {
    failure = new Error('[web] 模块调度无法继续：依赖关系未就绪')
  }

  const staticDisposeOrder = plan.order
    .slice()
    .reverse()
    .flatMap((layer) => [...plan.layers[layer]].reverse().map((node) => node.module))

  if (failure !== undefined) {
    // 沿用的实例属于上一次装配，失败时不能释放，所有权也要还回去。
    await disposeBuilt(staticDisposeOrder.filter((module) => !reused.has(module)), values).catch(() => {})
    for (const module of reused) reusable?.values.set(module, values.get(module))
    throw failure
  }

  const root = rootModule === undefined ? undefined : values.get(rootModule) as ReactElement | undefined

  // ready 按依赖边推进：依赖的 ready 完成后才跑本节点；失败只记录，不阻断后续节点。
  const readyTasks = new Map<GraphNode, Promise<void>>()
  const readyOf = (node: GraphNode): Promise<void> => {
    const existing = readyTasks.get(node)
    if (existing !== undefined) return existing
    const task = (async (): Promise<void> => {
      await Promise.all(dependenciesOf(node).map(readyOf))
      // 释放后不再启动新的 ready；已经在飞的任务无法取消
      if (disposed) return
      // 沿用的模块在上一次装配里已经 ready 过
      if (reused.has(node.module)) return
      const definition = getWebModuleDefinition(node.module)
      if (definition.ready === undefined) return
      try {
        await runStage(node.module, 'ready', () => definition.ready?.(values.get(node.module)))
      } catch (error) {
        readyErrors.push(error)
        await reportError('ready', error)
      }
    })()
    readyTasks.set(node, task)
    return task
  }
  runReady = (): void => {
    if (disposed) {
      settleReady()
      return
    }
    void Promise.all(nodes.map(readyOf)).then(settleReady, settleReady)
  }

  // 运行期未捕获的异步错误统一进策略（C9.1）；浏览器之外是空操作。
  const stopGlobalErrors = app.definition.onError === undefined
    ? undefined
    : subscribeGlobalErrors((error) => { void reportError('async', error) })

  const handle: WebAppHandle = {
    root,
    get: getValue,
    startupErrors: Object.freeze([...startupErrors]),
    get ready() { return ready },
    get readyErrors() { return Object.freeze([...readyErrors]) },
    get errorStatus() { return errorStatus },
    async dispose(): Promise<void> {
      if (disposed) return
      disposed = true
      stopGlobalErrors?.()
      settleReady()
      await disposeBuilt(staticDisposeOrder, values)
    },
  }

  handleStates.set(handle, {
    values,
    shell: shellState.shell,
    shellFactory: app.definition.shell,
    runtime: runtimeState.runtime,
    isDisposed: () => disposed,
  })

  // 没有路由就没有 React 树，不存在「首次提交」；装配完成即可执行 ready。
  if (root === undefined) onFirstCommit()

  return handle
}

/**
 * 内核内部入口：取根应用的 router 运行时。
 *
 * `renderWeb` 用它读首屏 `head`；不从公共入口导出——业务侧通过 `useCore().router` 与
 * 挂载结果拿需要的东西。
 */
export function routerRuntimeOf(handle: WebAppHandle): WebRouterRuntime | undefined {
  return handleStates.get(handle)?.runtime
}

/** 给 create / init / ready 的失败补上模块与阶段，原始错误留在 `cause` 里 */
async function runStage<Value>(module: WebModule, stage: 'create' | 'init' | 'ready', run: () => Value | Promise<Value>): Promise<Value> {
  try {
    return await run()
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    const wrapped = Object.assign(new Error(`[web] ${module.layer}:${module.name} 的 ${stage} 失败：${detail}`), { cause: error })
    logger.error(`[web] 模块 ${stage} 失败`, wrapped)
    throw wrapped
  }
}

/**
 * 按逆拓扑序释放已构造的模块；失败全部收集后一次性抛出，不打断其余释放。
 *
 * `ServiceStore` 的订阅关系由内核统一收尾：先跑模块自己的 `dispose`，再释放 store。
 * 应用只写业务清理，不需要记住调用基类的 `dispose()`。
 */
async function disposeBuilt(order: readonly WebModule[], values: ReadonlyMap<WebModule, unknown>): Promise<void> {
  const failures: Error[] = []
  for (const module of order) {
    if (!values.has(module)) continue
    const definition = getWebModuleDefinition(module)
    const value = values.get(module)
    if (definition.dispose !== undefined) {
      try {
        await definition.dispose(value)
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        const wrapped = Object.assign(new Error(`[web] ${module.layer}:${module.name} 的 dispose 失败：${detail}`), { cause: error })
        logger.error('[web] 模块 dispose 失败', wrapped)
        failures.push(wrapped)
      }
    }
    if (value instanceof ServiceStore) {
      try {
        value.dispose()
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        const wrapped = Object.assign(new Error(`[web] ${module.layer}:${module.name} 的状态释放失败：${detail}`), { cause: error })
        logger.error('[web] 模块状态释放失败', wrapped)
        failures.push(wrapped)
      }
    }
  }
  if (failures.length > 0) {
    throw Object.assign(new Error(`[web] ${failures.length} 个模块释放失败`), { errors: failures })
  }
}
