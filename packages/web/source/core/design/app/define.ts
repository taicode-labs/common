import { assertAuthConfig } from './auth.js'
import { planRoutes } from '../router/route.js'
import { resolveGuard } from '../router/guard.js'
import { getModuleDefinition } from '../unit/define.js'

import type { AnyAuthConfig, AuthConfig } from './auth.js'
import type { ErrorOptions } from '../../builtin/errors/index.js'
import type { I18nConfig, I18nKeys } from '../../builtin/i18n/index.js'
import type { Shell } from '../router/define.js'
import type { Guard } from '../router/guard.js'
import type { AppRoute, RoutePlanNode } from '../router/route.js'
import type {
  ClientModule,
  AppModule,
  ServiceModule,
  StoreModule,
} from '../unit/define.js'
import type { AppLayer } from '../unit/layers.js'

declare const APP_ENV: unique symbol
declare const APP_STORES: unique symbol
declare const APP_CLIENTS: unique symbol
declare const APP_SERVICES: unique symbol
declare const APP_I18N: unique symbol
declare const APP_AUTH: unique symbol

/**
 * 应用依赖层：位置越靠前越底层。
 *
 * 与 server 的 `defineServer` 同构——`clients` / `services` / `routes` 都是入口，装配器从
 * 它们出发按 `uses` 收集闭包；被引用但没有登记为入口的模块会直接报「不在本次装配里」，
 * 不再有「列了也不构造」或「没列也能构造」两套语义。
 */
export interface AppLayers<
  Stores extends readonly StoreModule[] = readonly StoreModule[],
  Clients extends readonly ClientModule[] = readonly ClientModule[],
  Services extends readonly ServiceModule[] = readonly ServiceModule[],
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
  readonly routes?: readonly AppRoute[]
  /**
   * 应用级守卫：每次页面导航按注册顺序执行，读取节点合并后的 `meta` 决定放行或重定向。
   *
   * 守卫用 `uses` 声明依赖的 service，这些依赖会并入路由模块的依赖边；依赖本身仍须
   * 登记在 `services` 槽位。
   */
  readonly guards?: readonly Guard[]
}

/** 应用级配置：不参与依赖分层，由内核在装配时消费。 */
export interface AppConfig<
  I18n extends I18nConfig = I18nConfig,
  Auth extends AnyAuthConfig | undefined = AnyAuthConfig | undefined,
> {
  /**
   * 应用级 auth：直接声明依赖、创建与生命周期，不经过 `defineService`。
   *
   * 内核会把它编译成内部隐藏 service，并通过 `useAuth()` / `usePermissions()` 和路由守卫
   * 消费它。业务实现应放在独立文件，再由组合根登记配置。
   */
  readonly auth?: Auth
  /** 根视图组件；布局、导航和全局包装都在这里，页面内容通过 children 传入 */
  readonly shell?: Shell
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
  readonly errors?: ErrorOptions
}

/** 一份 web 应用定义：层决定依赖关系，配置只描述跨层行为。 */
export interface AppDefinition<
  Stores extends readonly StoreModule[] = readonly StoreModule[],
  Clients extends readonly ClientModule[] = readonly ClientModule[],
  Services extends readonly ServiceModule[] = readonly ServiceModule[],
  I18n extends I18nConfig = I18nConfig,
  Auth extends AnyAuthConfig | undefined = AnyAuthConfig | undefined,
> {
  readonly layers: AppLayers<Stores, Clients, Services>
  readonly config?: AppConfig<I18n, Auth>
}

/** 能读 `env` 的模块（store / client / service）上标注的 `Env`（`defineModule` 的最后一个泛型） */
type ModuleEnv<Unit> = Unit extends AppModule<'store' | 'client' | 'service', string, unknown, infer Env> ? Env : never

type UnionToIntersection<Union> = (Union extends unknown ? (value: Union) => void : never) extends (value: infer Intersection) => void ? Intersection : never

/**
 * 应用级 env：**由 store / client / service 模块的 `Env` 泛型合并得出**，交集正是「每个模块
 * 都能读到的字段」。
 *
 * 应用侧在模块的 `defineStore` / `defineClient` / `defineService` 上标注一次 `Env`，
 * `startApp` / `mountApp` / `renderApp` 的 `env` 就自动被约束；
 * 没有这些模块（或都没标注）时退化成 `object`，不限制。
 */
type DefinitionEnv<
  Stores extends readonly StoreModule[],
  Clients extends readonly ClientModule[],
  Services extends readonly ServiceModule[],
  Auth extends AnyAuthConfig | undefined = undefined,
> = [ModuleEnv<Stores[number] | Clients[number] | Services[number]> | AuthEnvOf<Auth>] extends [never]
  ? object
  : UnionToIntersection<ModuleEnv<Stores[number] | Clients[number] | Services[number]> | AuthEnvOf<Auth>> & object

type AuthEnvOf<Auth> = Auth extends AuthConfig<infer _Uses, infer Env> ? Env : never

/**
 * `defineApp()` 的产物：一份可被 `startApp` / `mountApp` 消费的定义。
 *
 * 它**不可变**且**没有状态**——同一个应用可以装配多次（测试里换一份 env 重跑就是这样），
 * 每次装配都从这份定义重新开始。
 */
export interface App<
  Env extends object = object,
  Stores extends readonly StoreModule[] = readonly StoreModule[],
  Clients extends readonly ClientModule[] = readonly ClientModule[],
  Services extends readonly ServiceModule[] = readonly ServiceModule[],
  I18n extends I18nConfig = I18nConfig,
  Auth extends AnyAuthConfig | undefined = AnyAuthConfig | undefined,
> {
  readonly definition: AppDefinition<Stores, Clients, Services, I18n, Auth>
  readonly [APP_ENV]: Env
  readonly [APP_STORES]: Stores
  readonly [APP_CLIENTS]: Clients
  readonly [APP_SERVICES]: Services
  readonly [APP_I18N]: I18n
  readonly [APP_AUTH]: Auth
}

/** 内核内部使用的宽化定义：接受任意 auth 配置，不丢失具体应用类型 */
export type AnyAppDefinition = AppDefinition<
  readonly StoreModule[],
  readonly ClientModule[],
  readonly ServiceModule[],
  I18nConfig,
  AnyAuthConfig | undefined
>

/** 内核消费者接收的任意应用；具体应用仍用 `App<...>` 保留类型 */
export type AnyApp<Env extends object = object> = App<
  Env,
  readonly StoreModule[],
  readonly ClientModule[],
  readonly ServiceModule[],
  I18nConfig,
  AnyAuthConfig | undefined
>

/** `typeof app` 的应用级 env */
export type AppEnv<App extends AnyApp> = App[typeof APP_ENV]

/** `typeof app` 登记的 store 模块 */
export type AppStores<App extends AnyApp> = App[typeof APP_STORES]

/** `typeof app` 登记的 client 模块 */
export type AppClients<App extends AnyApp> = App[typeof APP_CLIENTS]

/** `typeof app` 登记的 service 模块；页面通过 `core.services` 消费的就是这一组 */
export type AppServices<App extends AnyApp> = App[typeof APP_SERVICES]

/** `typeof app` 的 i18n 配置（带英文语言包推出的 key 联合） */
export type AppI18n<App extends AnyApp> = App[typeof APP_I18N]

type AuthServiceOf<Auth> = Auth extends { create(...args: infer _Args): infer Result }
  ? Awaited<Result>
  : never

/** `typeof app` 配置的 auth service 实例类型 */
export type AppAuthService<App extends AnyApp> = AuthServiceOf<App[typeof APP_AUTH]>

/** `typeof app` 可用的词条 key；`useI18n<App>()` 用它约束 `t` */
export type AppI18nKeys<App extends AnyApp> = I18nKeys<AppI18n<App>>

function assertGuards(guards: readonly Guard[] | undefined): void {
  if (guards === undefined) return
  if (!Array.isArray(guards)) {
    throw new Error('[web] defineApp 的 guards 必须是数组（没有守卫就省略）')
  }
  for (const guard of guards) resolveGuard(guard)
}

function assertSlot(slot: string, layer: AppLayer, modules: readonly AppModule[] | undefined): void {
  if (modules === undefined) return
  if (!Array.isArray(modules)) {
    throw new Error(`[web] defineApp 的 ${slot} 必须是数组（没有就省略）`)
  }
  for (const module of modules) {
    if (module?.layer !== layer) {
      throw new Error(`[web] defineApp 的 ${slot} 只接受 ${layer} 模块，收到 ${String(module?.layer)} "${String(module?.name)}"`)
    }
  }
}

/**
 * 路由表在装配期折成计划：顶层规则、重复路径、index 位置、绝对子路径都在这里校验。
 *
 * 单条的 path / title / component 已经在 `defineRoute` 里拦过。
 */
export function routePlanOf(routes: readonly AppRoute[] | undefined): readonly RoutePlanNode[] {
  if (routes === undefined) return []
  if (!Array.isArray(routes)) {
    throw new Error('[web] defineApp 的 routes 必须是数组（没有路由就省略）')
  }
  return planRoutes(routes)
}

/**
 * 声明一个 web 应用。
 *
 * 定义只包含应用自身；平台到 `startApp(app, platform, options)` / `mountApp` / `renderApp`
 * 才注入。
 *
 * ```ts
 * export const app = defineApp({
 *   layers: {
 *     stores: [drafts],
 *     clients: [http],
 *     services: [todos],
 *     routes: [
 *       defineRoute({ path: '/', title: '任务', component: HomePage }),
 *     ],
 *   },
 *   config: {
 *     auth,
 *     shell: AppShell,
 *     i18n,
 *     errors,
 *   },
 * })
 * ```
 *
 * `auth` / `i18n` / `errors` 都由各自职责文件导出普通配置对象，组合根只 import 后登记；
 * 不要再包一层导出整份 `layers` 或 `config` 的聚合模块。
 *
 * `stores` / `clients` / `services` / `routes` 都是入口；路由组件不进入模块图，运行时通过
 * `useCore()` 取实例。
 */
export function defineApp<
  Stores extends readonly StoreModule[] = [],
  Clients extends readonly ClientModule[] = [],
  Services extends readonly ServiceModule[] = [],
  I18n extends I18nConfig = I18nConfig,
  Auth extends AnyAuthConfig | undefined = undefined,
>(definition: AppDefinition<Stores, Clients, Services, I18n, Auth>): App<DefinitionEnv<Stores, Clients, Services, Auth>, Stores, Clients, Services, I18n, Auth> {
  if (definition == null) {
    throw new Error('[web] defineApp 需要定义对象')
  }
  const layers = definition.layers
  if (layers == null || typeof layers !== 'object') {
    throw new Error('[web] defineApp 需要 layers')
  }
  assertSlot('stores', 'store', layers.stores)
  assertSlot('clients', 'client', layers.clients)
  assertSlot('services', 'service', layers.services)
  for (const service of layers.services ?? []) {
    if (getModuleDefinition(service).name === 'auth') {
      throw new Error('[web] layers.services 不能声明名为 "auth" 的 service：鉴权实现统一写在 config.auth')
    }
  }
  assertGuards(layers.guards)
  routePlanOf(layers.routes)
  if (definition.config !== undefined && (definition.config === null || typeof definition.config !== 'object')) {
    throw new Error('[web] defineApp 的 config 必须是对象')
  }
  const auth = definition.config?.auth
  assertAuthConfig(auth)
  const errors = definition.config?.errors
  if (errors !== undefined) {
    if (typeof errors !== 'object' || errors === null) {
      throw new Error('[web] defineApp 的 errors 必须是对象')
    }
    if (errors.policy !== undefined && typeof errors.policy !== 'function') {
      throw new Error('[web] defineApp 的 errors.policy 必须是函数')
    }
  }
  const i18n = definition.config?.i18n
  if (i18n !== undefined) {
    if (i18n === null || typeof i18n !== 'object') {
      throw new Error('[web] defineApp 的 i18n 必须是对象')
    }
    if (typeof i18n.defaultLocale !== 'string' || i18n.defaultLocale === '') {
      throw new Error('[web] defineApp 的 i18n.defaultLocale 必须是非空字符串')
    }
    if (i18n.locales !== undefined && (i18n.locales === null || typeof i18n.locales !== 'object' || Array.isArray(i18n.locales))) {
      throw new Error('[web] defineApp 的 i18n.locales 必须是 locale → 语言包对象')
    }
    for (const [locale, source] of Object.entries(i18n.locales ?? {})) {
      if (typeof source !== 'function' && (source === null || typeof source !== 'object' || Array.isArray(source))) {
        throw new Error(`[web] defineApp 的 i18n.locales.${locale} 必须是语言包对象或 loader`)
      }
    }
    if (i18n.fallbackLocale !== undefined && (typeof i18n.fallbackLocale !== 'string' || i18n.fallbackLocale === '')) {
      throw new Error('[web] defineApp 的 i18n.fallbackLocale 必须是非空字符串')
    }
    if (i18n.storageKey !== undefined && i18n.storageKey !== false && (typeof i18n.storageKey !== 'string' || i18n.storageKey === '')) {
      throw new Error('[web] defineApp 的 i18n.storageKey 必须是非空字符串或 false')
    }
  }

  return { definition } as App<DefinitionEnv<Stores, Clients, Services, Auth>, Stores, Clients, Services, I18n, Auth>
}
