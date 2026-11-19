import type { AppIdentity, AppInstance, LoggerLike, PermissionRoleDefinition } from './types.js'
import type { ClientUnit, ConfigUnit, ModuleKind, ModuleUnit, ServiceUnit, StoreUnit, ViewOf } from './units.js'
import type { AnyRouter } from './router.js'

/**
 * 服务定义层（设计 §2 / §3.1）——**`defineServer` 是纯定义**。
 *
 * 它只把「这个服务由哪些单元组成」和「路由 / 插件」收拢成一个值：不建连、不启动、
 * 不读配置。三个入口（`startServer` / `createTestServer` / `generateOpenApi`）消费同一份
 * 定义，因此「测试里装配的东西」与「生产里装配的东西」在结构上不可能分叉。
 */

export interface ServerDefinition<
  Stores extends readonly StoreUnit[] = readonly StoreUnit[],
  Configs extends readonly ConfigUnit[] = readonly ConfigUnit[],
  Clients extends readonly ClientUnit[] = readonly ClientUnit[],
  Services extends readonly ServiceUnit[] = readonly ServiceUnit[],
> {
  /** 身份块：日志标签、OpenAPI info、`/system/info`、权限前缀 */
  readonly app: AppIdentity
  /** 服务级角色声明（只在这里声明一次，路由上只写 key 引用） */
  readonly roles?: readonly PermissionRoleDefinition[]
  readonly stores: Stores
  readonly configs: Configs
  readonly clients?: Clients
  readonly services: Services
  /** 唯一的路由面：一条 `defineRouter` 就是一条路由 */
  readonly routes: readonly AnyRouter[]
  /**
   * Fastify 逃生口：只挂钩子 / 装饰器 / `onReady`，**不得注册路由**。
   *
   * 有序数组，**数组位置即执行序**（与单元数组同一取向）；每一项都必须是
   * `definePlugin` 的产物。
   *
   * `NoInfer`：插件的上下文泛型只做**校验**，不参与推导——否则插件声明的宽类型会把
   * 单元槽位从元组退化成 `readonly ConfigUnit[]`，`ts.configs.settings` 就丢了。
   */
  readonly plugins?: readonly PluginUnit<NoInfer<Configs>, NoInfer<Clients>, NoInfer<Services>>[]
}

/**
 * 插件上下文：**只给视图 + `onReady`**。
 *
 * - `configs` 是各 config 单元解包后的视图（按 `name` 键控）；
 * - `config` 是同一份视图的别名：内置中间件（cors / auth）按「整份配置」读取 `cors` /
 *   `server` 这些约定键，它们不知道自己被拆成了几个 config 单元；
 * - `onReady` 登记基线任务（`ready()` 之后跑一次，`reset()` 会重放，必须幂等）。
 *
 * ❗没有 `env`、没有 `stores`：插件是运行期层，只能穿过 config / clients / services。
 */
export interface PluginContext<
  Configs extends readonly ConfigUnit[] = readonly ConfigUnit[],
  Clients extends readonly ClientUnit[] = readonly ClientUnit[],
  Services extends readonly ServiceUnit[] = readonly ServiceUnit[],
> {
  readonly log: LoggerLike
  readonly configs: ViewOf<Configs, 'config'>
  /** `configs` 的别名（内置中间件按整份配置读取约定键） */
  readonly config: ViewOf<Configs, 'config'>
  readonly clients: ViewOf<Clients, 'client'>
  readonly services: ViewOf<Services, 'service'>
  onReady(task: () => void | Promise<void>): void
}

/** 插件的注册函数：拿根实例与视图，**不参与生命周期** */
export type PluginSetup<
  Configs extends readonly ConfigUnit[] = readonly ConfigUnit[],
  Clients extends readonly ClientUnit[] = readonly ClientUnit[],
  Services extends readonly ServiceUnit[] = readonly ServiceUnit[],
> = (app: AppInstance, ctx: PluginContext<Configs, Clients, Services>) => void | Promise<void>

export interface PluginDefinition<
  Name extends string = string,
  Configs extends readonly ConfigUnit[] = readonly ConfigUnit[],
  Clients extends readonly ClientUnit[] = readonly ClientUnit[],
  Services extends readonly ServiceUnit[] = readonly ServiceUnit[],
> {
  /** 唯一名字：日志字段与重名校验用（`plugins` 数组里不得重复） */
  readonly name: Name
  setup: PluginSetup<Configs, Clients, Services>
}

/**
 * 插件的运行时形状：与单元一样是「值对象」——只带 `kind` / `name`，定义收在 `WeakMap` 里。
 *
 * 三个视图泛型只是类型载体（`setup` 永不赋值），作用是把插件声明的上下文与
 * `defineServer` 推断出的槽位对齐：声明得比服务窄 / 宽都会在这一步报编译错误。
 */
export interface PluginUnit<
  Configs extends readonly ConfigUnit[] = readonly ConfigUnit[],
  Clients extends readonly ClientUnit[] = readonly ClientUnit[],
  Services extends readonly ServiceUnit[] = readonly ServiceUnit[],
> {
  readonly kind: 'plugin'
  readonly name: string
  /** 仅类型载体（永不赋值）：插件上下文的槽位声明 */
  readonly setup?: PluginSetup<Configs, Clients, Services>
}

const pluginDefinitions = new WeakMap<object, CompiledPluginDefinition>()

interface CompiledPluginDefinition {
  readonly name: string
  readonly setup: (app: unknown, ctx: unknown) => void | Promise<void>
}

/** 读取插件定义；不是 `definePlugin` 产出的对象直接报错 */
export function getPluginDefinition(unit: PluginUnit): CompiledPluginDefinition {
  const definition = pluginDefinitions.get(unit)
  if (definition === undefined) {
    throw new Error(`[plugin] "${String(unit?.name)}" 不是 definePlugin 的产物`)
  }
  return definition
}

/**
 * 声明一个插件：装饰器 / 钩子 / `onReady` 都挂在这里，**按 `plugins` 数组序执行**。
 *
 * ```ts
 * export const requestTimingPlugin = definePlugin({
 *   name: 'request-timing',
 *   setup(app, ctx: DemoPluginContext) {
 *     app.addHook('onSend', …)
 *   },
 * })
 * ```
 *
 * `ctx` 的注解（如 `PluginContext<[typeof settings], …, …>`）决定槽位泛型；
 * 不写注解则按最宽的视图处理（键退化为索引签名）。
 */
export function definePlugin<Name extends string, Configs extends readonly ConfigUnit[], Clients extends readonly ClientUnit[], Services extends readonly ServiceUnit[]>(definition: PluginDefinition<Name, Configs, Clients, Services>): PluginUnit<Configs, Clients, Services> {
  if (typeof definition?.name !== 'string' || definition.name === '') {
    throw new Error('[plugin] 缺少 name：插件必须有非空名字（它同时是日志字段）')
  }
  if (typeof definition.setup !== 'function') {
    throw new Error(`[plugin] "${definition.name}" 缺少 setup 注册函数`)
  }

  const unit: PluginUnit<Configs, Clients, Services> = { kind: 'plugin', name: definition.name }
  pluginDefinitions.set(unit, {
    name: definition.name,
    setup: definition.setup as (app: unknown, ctx: unknown) => void | Promise<void>,
  })
  Object.freeze(unit)
  return unit
}

export const SERVER_BRAND = 'taicode.server'

/** `Env` 在 `Server` 上的声明位：只用于类型，运行期不存在（未导出的唯一符号，外部写不出来） */
declare const SERVER_ENV: unique symbol

/**
 * `defineServer()` 的产物：一份可被三个入口消费的定义。
 *
 * 它**不可变**且**没有状态**——`startServer(server)` 可以在同一进程里被调用多次（测试就是这样），
 * 每次装配都从这份定义重新开始。
 */
export interface Server<
  Env = object,
  Stores extends readonly StoreUnit[] = readonly StoreUnit[],
  Configs extends readonly ConfigUnit[] = readonly ConfigUnit[],
  Clients extends readonly ClientUnit[] = readonly ClientUnit[],
  Services extends readonly ServiceUnit[] = readonly ServiceUnit[],
> {
  readonly __brand: typeof SERVER_BRAND
  readonly definition: ServerDefinition<Stores, Configs, Clients, Services>
  readonly [SERVER_ENV]?: Env
}

/**
 * 条件类型里的槽位占位。`unknown` 表达不了「任意单元数组」（它不满足 `readonly XUnit[]`
 * 约束），而集合位置本来就不关心具体类型，因此 `any` 是唯一写法——禁用面收在这一处。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 见上
type AnySlot = any

/** 从 `Server` 推出某个槽位的泛型（入口与测试对象的签名用） */
export type ServerEnv<S> = S extends Server<infer Env, AnySlot, AnySlot, AnySlot, AnySlot> ? Env : never
export type ServerStores<S> = S extends Server<AnySlot, infer Units, AnySlot, AnySlot, AnySlot> ? Units : never
export type ServerConfigs<S> = S extends Server<AnySlot, AnySlot, infer Units, AnySlot, AnySlot> ? Units : never
export type ServerClients<S> = S extends Server<AnySlot, AnySlot, AnySlot, infer Units, AnySlot> ? Units : never
export type ServerServices<S> = S extends Server<AnySlot, AnySlot, AnySlot, AnySlot, infer Units> ? Units : never

/** 装配器只需「某个」定义：槽位全部擦除（`Env` 由入口单独传） */
export type AnyServer = Server<AnySlot, AnySlot, AnySlot, AnySlot, AnySlot>

type UnionToIntersection<Union> = (Union extends unknown ? (value: Union) => void : never) extends (value: infer Intersection) => void ? Intersection : never

/** 单元上标注的 `Env`（`defineStore` / `defineConfig` 的最后一个泛型） */
type UnitEnv<Unit> = Unit extends ModuleUnit<ModuleKind, string, unknown, infer Env> ? Env : object

/**
 * 服务级 env：**由 `stores` / `configs` 单元的 `Env` 泛型合并得出**。
 *
 * 只有 store / config 能读 env，所以只合并这两层；交集正是「每个单元都能拿到的字段」，
 * 应用侧因此在 `defineServer` 上什么都不用写。
 */
type DefinitionEnv<Stores extends readonly StoreUnit[], Configs extends readonly ConfigUnit[]> =
  [UnitEnv<Stores[number]> | UnitEnv<Configs[number]>] extends [never] ? object : UnionToIntersection<UnitEnv<Stores[number]> | UnitEnv<Configs[number]>>

/**
 * 声明一个服务。
 *
 * ```ts
 * export const server = defineServer({
 *   app,
 *   stores: [databaseStore],
 *   configs: [serverConfig],
 *   services: [accountService],
 *   routes: [getAccountRouter],
 * })
 * ```
 *
 * **不需要写任何泛型**：`stores` / `configs` / `clients` / `services` 从数组字面量推断，
 * `Env` 由各单元自己的 `Env` 泛型合并（在 `defineStore` / `defineConfig` 上标注一次，
 * `Server` 与 `createTestServer(...).env` 就自动拿到 `AppEnv<Env>`）。
 */
export function defineServer<Stores extends readonly StoreUnit[] = readonly StoreUnit[], Configs extends readonly ConfigUnit[] = readonly ConfigUnit[], Clients extends readonly ClientUnit[] = readonly ClientUnit[], Services extends readonly ServiceUnit[] = readonly ServiceUnit[]>(definition: ServerDefinition<Stores, Configs, Clients, Services>): Server<DefinitionEnv<Stores, Configs>, Stores, Configs, Clients, Services> {
  const identity = definition?.app
  if (identity === undefined || !identity.service || !identity.title || !identity.version) {
    throw new Error('[server] defineServer 缺少 app：必须声明 { service, title, version }')
  }
  if (!Array.isArray(definition.stores) || !Array.isArray(definition.configs) || !Array.isArray(definition.services)) {
    throw new Error('[server] defineServer 的 stores / configs / services 必须是数组（省略用 []）')
  }
  if (!Array.isArray(definition.routes)) {
    throw new Error('[server] defineServer 的 routes 必须是数组（没有业务路由就写 []）')
  }

  return { __brand: SERVER_BRAND, definition }
}
