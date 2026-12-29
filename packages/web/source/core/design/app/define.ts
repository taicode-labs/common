import { assertAuthConfig } from './auth.js'
import { planRoutes } from '../router/route.js'
import { resolveGuard } from '../router/guard.js'
import { getModuleDefinition } from '../unit/define.js'

import type { AnyAuthConfig, AuthConfig } from './auth.js'
import type { AuthService } from '../../builtin/auth/index.js'
import type { ErrorOptions } from '../../builtin/errors/index.js'
import type { I18nConfig, I18nKeys } from '../../builtin/i18n/index.js'
import type { Guard } from '../router/guard.js'
import type { AppRoute, RoutePlanNode } from '../router/route.js'
import type {
  ClientModule,
  AppModule,
  ServiceModule,
  StoreModule,
} from '../unit/define.js'

declare const APP_ENV: unique symbol
declare const APP_STORES: unique symbol
declare const APP_CLIENTS: unique symbol
declare const APP_SERVICES: unique symbol
declare const APP_I18N: unique symbol
declare const APP_AUTH: unique symbol

/** 模块槽位既接受单值，也接受有序数组。 */
export type ModuleSlot<T> = T | readonly T[]

type SlotItems<Slot> = Slot extends readonly unknown[]
  ? Slot
  : Slot extends undefined
    ? readonly []
    : readonly [Slot]

/**
 * 应用模块：依赖层 + 固定契约。
 *
 * `auth` 是框架固定认领的 `Auth` 契约；其余槽位是可组合模块。
 */
export interface AppModules<
  Stores extends ModuleSlot<StoreModule> | undefined = readonly StoreModule[],
  Clients extends ModuleSlot<ClientModule> | undefined = readonly ClientModule[],
  Services extends ModuleSlot<ServiceModule> | undefined = readonly ServiceModule[],
  Auth extends AnyAuthConfig | undefined = AnyAuthConfig | undefined,
> {
  /**
   * 应用级 auth：直接声明依赖、创建与生命周期，不经过 `defineService`。
   *
   * 内核会把它编译成内部隐藏 service，并通过 `useAuth()` / `usePermissions()` 和路由守卫
   * 消费它。业务实现应放在独立文件，再由组合根登记。
   */
  readonly auth?: Auth

  /** 持久化与本地缓存模块：页面需要的存储能力先落成 store，再由 service 组合。 */
  readonly stores?: Stores
  readonly clients?: Clients
  readonly services?: Services

  /** 路由表：页面、分组、重定向组成一棵树。 */
  readonly routes?: ModuleSlot<AppRoute>
  /** 应用级守卫：每次页面导航按注册顺序执行。 */
  readonly guards?: ModuleSlot<Guard>
}

/** 运行期配置：由内核消费的跨模块设施。 */
export interface AppRuntimeConfig<I18n extends I18nConfig = I18nConfig> {
  /**
   * 语言包声明：默认语言与按需加载的语言脚本。
   *
   * 不传时 `t(key, fallback)` 直接返回代码里的兜底文案。
   */
  readonly i18n?: I18n
  /**
   * 错误目录与应用级例外策略。
   *
   * 模块生命周期、路由错误、`useAction` 和运行期未捕获错误共用同一套消费链路。
   */
  readonly error?: ErrorOptions
}

/** 一份 web 应用定义：modules 描述应用组成，runtime 描述运行设施。 */
export interface AppDefinition<
  Stores extends ModuleSlot<StoreModule> | undefined = ModuleSlot<StoreModule> | undefined,
  Clients extends ModuleSlot<ClientModule> | undefined = ModuleSlot<ClientModule> | undefined,
  Services extends ModuleSlot<ServiceModule> | undefined = ModuleSlot<ServiceModule> | undefined,
  I18n extends I18nConfig = I18nConfig,
  Auth extends AnyAuthConfig | undefined = AnyAuthConfig | undefined,
> {
  readonly modules: AppModules<Stores, Clients, Services, Auth>
  readonly runtime?: AppRuntimeConfig<I18n>
}

/** 内核消费的归一化定义：所有模块槽位都已经是数组。 */
export interface NormalizedAppDefinition<
  Stores extends readonly StoreModule[] = readonly StoreModule[],
  Clients extends readonly ClientModule[] = readonly ClientModule[],
  Services extends readonly ServiceModule[] = readonly ServiceModule[],
  I18n extends I18nConfig = I18nConfig,
  Auth extends AnyAuthConfig | undefined = AnyAuthConfig | undefined,
> {
  readonly modules: {
    readonly auth?: Auth
    readonly stores: Stores
    readonly clients: Clients
    readonly services: Services
    readonly routes: readonly AppRoute[]
    readonly guards: readonly Guard[]
  }
  readonly runtime?: AppRuntimeConfig<I18n>
}

/** 能读 `env` 的模块（store / client / service）上标注的 `Env` */
type ModuleEnv<Unit> = Unit extends AppModule<'store' | 'client' | 'service', string, unknown, infer Env> ? Env : never

type UnionToIntersection<Union> = (Union extends unknown ? (value: Union) => void : never) extends (value: infer Intersection) => void ? Intersection : never

type DefinitionEnv<
  Stores extends readonly StoreModule[],
  Clients extends readonly ClientModule[],
  Services extends readonly ServiceModule[],
  Auth extends AnyAuthConfig | undefined = undefined,
> = [ModuleEnv<Stores[number] | Clients[number] | Services[number]> | AuthEnvOf<Auth>] extends [never]
  ? object
  : UnionToIntersection<ModuleEnv<Stores[number] | Clients[number] | Services[number]> | AuthEnvOf<Auth>> & object

type AuthEnvOf<Auth> = Auth extends AuthConfig<infer _Uses, infer Env, infer _User> ? Env : never
type AuthUserOf<Auth> = Auth extends AuthConfig<infer _Uses, infer _Env, infer User> ? User : never

/** `defineApp()` 的产物：不可变、无状态，可被多次装配。 */
export interface App<
  Env extends object = object,
  Stores extends readonly StoreModule[] = readonly StoreModule[],
  Clients extends readonly ClientModule[] = readonly ClientModule[],
  Services extends readonly ServiceModule[] = readonly ServiceModule[],
  I18n extends I18nConfig = I18nConfig,
  Auth extends AnyAuthConfig | undefined = AnyAuthConfig | undefined,
> {
  readonly definition: NormalizedAppDefinition<Stores, Clients, Services, I18n, Auth>
  readonly [APP_ENV]: Env
  readonly [APP_STORES]: Stores
  readonly [APP_CLIENTS]: Clients
  readonly [APP_SERVICES]: Services
  readonly [APP_I18N]: I18n
  readonly [APP_AUTH]: Auth
}

/** 内核内部使用的宽化定义 */
export type AnyAppDefinition = NormalizedAppDefinition<
  readonly StoreModule[],
  readonly ClientModule[],
  readonly ServiceModule[],
  I18nConfig,
  AnyAuthConfig | undefined
>

/** 内核消费者接收的任意应用 */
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
export type AppStores<App extends AnyApp> = App[typeof APP_STORES]
export type AppClients<App extends AnyApp> = App[typeof APP_CLIENTS]
export type AppServices<App extends AnyApp> = App[typeof APP_SERVICES]
export type AppI18n<App extends AnyApp> = App[typeof APP_I18N]

/** `typeof app` 的 auth service 实例类型 */
export type AppAuthService<App extends AnyApp> = AuthService<AuthUserOf<App[typeof APP_AUTH]>>

/** `typeof app` 可用的词条 key */
export type AppI18nKeys<App extends AnyApp> = I18nKeys<AppI18n<App>>

function slotItems<T>(slot: ModuleSlot<T> | undefined): readonly T[] {
  if (slot === undefined) return []
  if (Array.isArray(slot)) return slot
  return [slot as T]
}

function assertSlot(slotName: string, layer: 'store' | 'client' | 'service', slot: ModuleSlot<AppModule> | undefined): readonly AppModule[] {
  const modules = slotItems(slot)
  for (const module of modules) {
    if (module?.layer !== layer) {
      throw new Error(`[web] defineApp 的 modules.${slotName} 只接受 ${layer} 模块，收到 ${String(module?.layer)} "${String(module?.name)}"`)
    }
  }
  return modules
}

function assertGuards(slot: ModuleSlot<Guard> | undefined): readonly Guard[] {
  const guards = slotItems(slot)
  for (const guard of guards) resolveGuard(guard)
  return guards
}

/**
 * 路由表在装配期折成计划：顶层规则、重复路径、index 位置、绝对子路径都在这里校验。
 */
export function routePlanOf(routes: ModuleSlot<AppRoute> | undefined): readonly RoutePlanNode[] {
  return planRoutes(slotItems(routes))
}

/**
 * 声明一个 web 应用。
 *
 * ```ts
 * export const app = defineApp({
 *   modules: {
 *     auth,
 *     stores: drafts,
 *     clients: http,
 *     services: todos,
 *     routes,
 *   },
 *   runtime: {
 *     i18n,
 *     error,
 *   },
 * })
 * ```
 */
export function defineApp<
  Stores extends ModuleSlot<StoreModule> | undefined = undefined,
  Clients extends ModuleSlot<ClientModule> | undefined = undefined,
  Services extends ModuleSlot<ServiceModule> | undefined = undefined,
  I18n extends I18nConfig = I18nConfig,
  Auth extends AnyAuthConfig | undefined = undefined,
>(
  definition: AppDefinition<Stores, Clients, Services, I18n, Auth>,
): App<
  DefinitionEnv<SlotItems<Stores>, SlotItems<Clients>, SlotItems<Services>, Auth>,
  SlotItems<Stores>,
  SlotItems<Clients>,
  SlotItems<Services>,
  I18n,
  Auth
> {
  if (definition == null) {
    throw new Error('[web] defineApp 需要定义对象')
  }
  const modules = definition.modules
  if (modules == null || typeof modules !== 'object') {
    throw new Error('[web] defineApp 需要 modules')
  }

  const stores = assertSlot('stores', 'store', modules.stores)
  const clients = assertSlot('clients', 'client', modules.clients)
  const services = assertSlot('services', 'service', modules.services)
  const guards = assertGuards(modules.guards)
  routePlanOf(modules.routes)

  for (const service of services) {
    if (getModuleDefinition(service).name === 'auth') {
      throw new Error('[web] modules.services 不能声明名为 "auth" 的 service：鉴权实现统一写在 modules.auth')
    }
  }
  assertAuthConfig(modules.auth)

  if (definition.runtime !== undefined && (definition.runtime === null || typeof definition.runtime !== 'object')) {
    throw new Error('[web] defineApp 的 runtime 必须是对象')
  }
  const error = definition.runtime?.error
  if (error !== undefined) {
    if (typeof error !== 'object' || error === null) {
      throw new Error('[web] defineApp 的 runtime.error 必须是对象')
    }
    if (error.policy !== undefined && typeof error.policy !== 'function') {
      throw new Error('[web] defineApp 的 runtime.error.policy 必须是函数')
    }
  }
  const i18n = definition.runtime?.i18n
  if (i18n !== undefined) {
    if (i18n === null || typeof i18n !== 'object') {
      throw new Error('[web] defineApp 的 runtime.i18n 必须是对象')
    }
    if (typeof i18n.defaultLocale !== 'string' || i18n.defaultLocale === '') {
      throw new Error('[web] defineApp 的 runtime.i18n.defaultLocale 必须是非空字符串')
    }
    if (i18n.locales !== undefined && (i18n.locales === null || typeof i18n.locales !== 'object' || Array.isArray(i18n.locales))) {
      throw new Error('[web] defineApp 的 runtime.i18n.locales 必须是 locale → 语言包对象')
    }
    for (const [locale, source] of Object.entries(i18n.locales ?? {})) {
      if (typeof source !== 'function' && (source === null || typeof source !== 'object' || Array.isArray(source))) {
        throw new Error(`[web] defineApp 的 runtime.i18n.locales.${locale} 必须是语言包对象或 loader`)
      }
    }
    if (i18n.fallbackLocale !== undefined && (typeof i18n.fallbackLocale !== 'string' || i18n.fallbackLocale === '')) {
      throw new Error('[web] defineApp 的 runtime.i18n.fallbackLocale 必须是非空字符串')
    }
    if (i18n.storageKey !== undefined && i18n.storageKey !== false && (typeof i18n.storageKey !== 'string' || i18n.storageKey === '')) {
      throw new Error('[web] defineApp 的 runtime.i18n.storageKey 必须是非空字符串或 false')
    }
  }

  const normalized: NormalizedAppDefinition<SlotItems<Stores>, SlotItems<Clients>, SlotItems<Services>, I18n, Auth> = {
    modules: {
      ...(modules.auth === undefined ? {} : { auth: modules.auth }),
      stores: stores as SlotItems<Stores>,
      clients: clients as SlotItems<Clients>,
      services: services as SlotItems<Services>,
      routes: slotItems(modules.routes),
      guards,
    },
    ...(definition.runtime === undefined ? {} : { runtime: definition.runtime }),
  }

  return { definition: normalized } as App<
    DefinitionEnv<SlotItems<Stores>, SlotItems<Clients>, SlotItems<Services>, Auth>,
    SlotItems<Stores>,
    SlotItems<Clients>,
    SlotItems<Services>,
    I18n,
    Auth
  >
}
