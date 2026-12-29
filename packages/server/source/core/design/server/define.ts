import { assertRoleKey } from '../../builtin/schema/index.js'
import { toRoleKeys } from '../router.js'
import { getModuleDefinition } from '../unit/define.js'
import { assertAuthConfig } from './auth.js'

import type { RouterRoleKey } from '../../builtin/schema/index.js'
import type { AppIdentity, AppInstance, LoggerLike, PermissionRoleDefinition } from '../unit/types.js'
import type { ClientUnit, ConfigUnit, ModuleKind, ModuleUnit, RouteUses, ServiceUnit, StoreUnit, ViewOf } from '../unit/define.js'
import type { AnyRouter } from '../router.js'
import type { AnyAuthConfig } from './auth.js'

/**
 * 服务定义层（设计 §2 / §3.1）——**`defineServer` 是纯定义**。
 *
 * 它只把「这个服务由哪些单元组成」和「路由 / 插件」收拢成一个值：不建连、不启动、
 * 不读配置。三个入口（`startServer` / `createTestServer` / `generateOpenApi`）消费同一份
 * 定义，因此「测试里装配的东西」与「生产里装配的东西」在结构上不可能分叉。
 */

/**
 * 服务级角色声明：`key` 与应用扩展的角色 key 联合（`RouterSchemaTypeRegistry`）一致。
 *
 * 角色元数据只在 `defineServer` 里声明一次，路由 `access.roles` 只写 key；
 * 两处共用同一个联合，写错 key 或声明了路由用不到的角色都会在编译期暴露。
 */
export type RouterRoleDefinition = Omit<PermissionRoleDefinition, 'key'> & { readonly key: RouterRoleKey }

/** 服务级配置：身份与角色目录，不参与模块依赖分层。 */
interface ServerConfig {
  /** 身份块：日志标签、OpenAPI info、`/system/info`、权限前缀 */
  readonly app: AppIdentity
  /** 服务级角色声明（只在这里声明一次，路由上只写 key 引用） */
  readonly roles?: readonly RouterRoleDefinition[]
  /**
   * 鉴权实现：直接声明依赖、创建与生命周期，不经过 `defineService`。
   *
   * 内核只在内部把它编译成固定名为 `auth` 的隐藏 service，交给内置 auth 插件消费。省略时
   * 使用 fail-closed 默认实现。业务实现应留在独立模块文件，组合根只登记配置。
   */
  readonly auth?: AnyAuthConfig
}

/** 服务依赖层：位置越靠前越底层。 */
interface ServerLayers<
  Stores extends readonly StoreUnit[] = readonly StoreUnit[],
  Configs extends readonly ConfigUnit[] = readonly ConfigUnit[],
  Clients extends readonly ClientUnit[] = readonly ClientUnit[],
  Services extends readonly ServiceUnit[] = readonly ServiceUnit[],
> {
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
   * `definePlugin` 的产物。插件自己用 `uses` 声明依赖，`ctx` 只出现声明过的单元。
   */
  readonly plugins?: readonly AnyPlugin[]
  /**
   * 业务自定义生命周期阶段：`setup` 在 `ready` / 基线任务 / seed 之后执行，`teardown`
   * 在单元释放之前执行。阶段只拿到「层 + 视图键 + 构造后的值」，按声明序串行。
   */
  readonly lifecycles?: readonly ServerLifecyclePhase[]
}

/** 一份服务定义：层决定依赖关系，配置只描述跨层行为。 */
export interface ServerDefinition<
  Stores extends readonly StoreUnit[] = readonly StoreUnit[],
  Configs extends readonly ConfigUnit[] = readonly ConfigUnit[],
  Clients extends readonly ClientUnit[] = readonly ClientUnit[],
  Services extends readonly ServiceUnit[] = readonly ServiceUnit[],
> {
  readonly layers: ServerLayers<Stores, Configs, Clients, Services>
  readonly config: ServerConfig
}

/** 生命周期阶段看到的单元视图：层 + 视图键（能力槽位是能力名） */
export interface ServerLifecycleNode {
  readonly kind: ModuleKind
  readonly name: string
}

/**
 * 业务自定义生命周期阶段。
 *
 * - `setup`：按层序 + 层内声明序；`teardown`：按层逆序 + 层内逆序；
 * - `layers` 收窄到指定层（teardown 时列表本身也逆序）；
 * - `value` 是该单元构造后的值（config 是当前活视图）；teardown 阶段执行时值仍然可用。
 */
export interface ServerLifecyclePhase {
  readonly name: string
  readonly direction: 'setup' | 'teardown'
  readonly layers?: readonly ModuleKind[]
  run(node: ServerLifecycleNode, value: unknown): void | Promise<void>
}

/**
 * 插件上下文：**只给 `uses` 里的视图 + `onReady`**。
 *
 * - `configs` / `clients` / `services` 按 `uses` 收窄（键就是声明的单元名）；
 * - `config` 是同一份视图的别名：内置中间件（cors / auth）按「整份配置」读取 `cors` /
 *   `server` 这些约定键，它们不知道自己被拆成了几个 config 单元；
 * - `onReady` 登记基线任务（`ready()` 之后跑一次，`reset()` 会重放，必须幂等）。
 *
 * ❗没有 `env`、没有 `stores`：插件是运行期层，只能穿过 config / clients / services。
 */
export interface PluginContext<Uses extends RouteUses = RouteUses> {
  readonly log: LoggerLike
  readonly configs: ViewOf<Uses, 'config'>
  /** `configs` 的别名（内置中间件按整份配置读取约定键） */
  readonly config: ViewOf<Uses, 'config'>
  readonly clients: ViewOf<Uses, 'client'>
  readonly services: ViewOf<Uses, 'service'>
  onReady(task: () => void | Promise<void>): void
}

/** 插件的注册函数：拿根实例与视图，**不参与生命周期** */
export type PluginSetup<Uses extends RouteUses = RouteUses> = (app: AppInstance, ctx: PluginContext<Uses>) => void | Promise<void>

export interface PluginDefinition<Name extends string = string, Uses extends RouteUses = RouteUses> {
  /** 唯一名字：日志字段与重名校验用（`plugins` 数组里不得重复） */
  readonly name: Name
  /** 声明依赖的单元：`ctx` 上的视图键由它推出来（与路由的 `uses` 同一张表） */
  readonly uses?: Uses
  setup: PluginSetup<Uses>
}

/**
 * 插件的运行时形状：与单元一样是「值对象」——只带 `kind` / `name`，定义收在 `WeakMap` 里。
 *
 * `uses` 泛型只是类型载体（`setup` 永不赋值），作用是把 `ctx` 收窄成声明过的视图。
 */
export interface PluginUnit<Uses extends RouteUses = RouteUses> {
  readonly kind: 'plugin'
  readonly name: string
  /** 仅类型载体（永不赋值）：`uses` 声明，决定 `ctx` 的视图键 */
  readonly setup?: PluginSetup<Uses>
}

/**
 * 集合位置的类型擦除：`plugins` 数组不参与槽位推导，任何 `uses` 的插件都算数。
 * 与 `AnyRouter` 同一取向。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 见上
export type AnyPlugin = PluginUnit<any>

const pluginDefinitions = new WeakMap<object, CompiledPluginDefinition>()

interface CompiledPluginDefinition {
  readonly name: string
  readonly uses: RouteUses
  readonly setup: (app: unknown, ctx: unknown) => void | Promise<void>
}

/** 读取插件定义；不是 `definePlugin` 产出的对象直接报错 */
export function getPluginDefinition(unit: AnyPlugin): CompiledPluginDefinition {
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
 *   uses: [settings, todoService] as const,
 *   setup(app, ctx) {
 *     app.addHook('onSend', …)
 *     ctx.services.todo.list() // ctx 上只有 uses 里声明过的单元
 *   },
 * })
 * ```
 *
 * `uses` 同时是运行期依赖声明：装配器按它挑视图，未声明的单元在 `ctx` 上不存在。
 */
export function definePlugin<Name extends string, Uses extends RouteUses = []>(definition: PluginDefinition<Name, Uses>): PluginUnit<Uses> {
  if (typeof definition?.name !== 'string' || definition.name === '') {
    throw new Error('[plugin] 缺少 name：插件必须有非空名字（它同时是日志字段）')
  }
  if (typeof definition.setup !== 'function') {
    throw new Error(`[plugin] "${definition.name}" 缺少 setup 注册函数`)
  }
  if (definition.uses !== undefined && !Array.isArray(definition.uses)) {
    throw new Error(`[plugin] "${definition.name}" 的 uses 必须是数组（没有依赖就省略）`)
  }

  const unit: PluginUnit<Uses> = { kind: 'plugin', name: definition.name }
  pluginDefinitions.set(unit, {
    name: definition.name,
    uses: definition.uses ?? [],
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
export type EnvOf<S> = S extends Server<infer Env, AnySlot, AnySlot, AnySlot, AnySlot> ? Env : never
export type StoresOf<S> = S extends Server<AnySlot, infer Units, AnySlot, AnySlot, AnySlot> ? Units : never
export type ConfigsOf<S> = S extends Server<AnySlot, AnySlot, infer Units, AnySlot, AnySlot> ? Units : never
export type ClientsOf<S> = S extends Server<AnySlot, AnySlot, AnySlot, infer Units, AnySlot> ? Units : never
export type ServicesOf<S> = S extends Server<AnySlot, AnySlot, AnySlot, AnySlot, infer Units> ? Units : never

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
 * 角色 key 的统一校验：`defineServer({ config: { roles } })` 与每条路由的 `access.roles`。
 *
 * 规则只有一条（见 `assertRoleKey`）：内置 key 或本服务命名空间 `<service>/<role>`。
 * 校验放在声明期，所以写错的 key 在**导入模块**时就抛错，而不是启动后由权限中心
 * 静默跳过（该操作随后只剩 super-admin 能访问，且没有任何报错）。
 */
function assertServerRoleKeys(service: string, definition: ServerDefinition): void {
  for (const role of definition.config.roles ?? []) {
    assertRoleKey(service, role.key, 'defineServer({ config: { roles } })')
  }

  for (const router of definition.layers.routes) {
    const route = router.definition
    for (const key of toRoleKeys(route.access)) {
      assertRoleKey(service, key, `路由 ${route.method} ${route.path}`)
    }
  }
}

/**
 * 声明一个服务。
 *
 * ```ts
 * export const server = defineServer({
 *   layers: {
 *     stores: [databaseStore],
 *     configs: [serverConfig],
 *     services: [accountService],
 *     routes: [getAccountRouter],
 *   },
 *   config: {
 *     app: { service: 'account', title: 'Account', version: '1.0.0' },
 *     auth: authConfig,
 *   },
 * })
 * ```
 *
 * 各层单元与 `app` / `roles` / `auth` 配置项由职责文件分别导出；组合根只逐项 import 后登记，
 * 不得另建导出整份 `layers` 或 `config` 的聚合模块。
 *
 * **不需要写任何泛型**：`stores` / `configs` / `clients` / `services` 从数组字面量推断，
 * `Env` 由各单元自己的 `Env` 泛型合并（在 `defineStore` / `defineConfig` 上标注一次，
 * `Server` 与 `createTestServer(...).env` 就自动拿到 `AppEnv<Env>`）。
 */
export function defineServer<Stores extends readonly StoreUnit[] = readonly StoreUnit[], Configs extends readonly ConfigUnit[] = readonly ConfigUnit[], Clients extends readonly ClientUnit[] = readonly ClientUnit[], Services extends readonly ServiceUnit[] = readonly ServiceUnit[]>(definition: ServerDefinition<Stores, Configs, Clients, Services>): Server<DefinitionEnv<Stores, Configs>, Stores, Configs, Clients, Services> {
  if (definition == null || typeof definition !== 'object') {
    throw new Error('[server] defineServer 需要定义对象')
  }
  const layers = definition.layers
  if (layers == null || typeof layers !== 'object') {
    throw new Error('[server] defineServer 需要 layers')
  }
  const config = definition.config
  if (config == null || typeof config !== 'object') {
    throw new Error('[server] defineServer 需要 config')
  }
  const identity = config.app
  if (identity === undefined || !identity.service || !identity.title || !identity.version) {
    throw new Error('[server] defineServer 缺少 config.app：必须声明 { service, title, version }')
  }
  if (!Array.isArray(layers.stores) || !Array.isArray(layers.configs) || !Array.isArray(layers.services)) {
    throw new Error('[server] defineServer 的 layers.stores / configs / services 必须是数组（省略用 []）')
  }
  if (layers.clients !== undefined && !Array.isArray(layers.clients)) {
    throw new Error('[server] defineServer 的 layers.clients 必须是数组（没有客户端就省略）')
  }
  if (!Array.isArray(layers.routes)) {
    throw new Error('[server] defineServer 的 layers.routes 必须是数组（没有业务路由就写 []）')
  }
  if (layers.plugins !== undefined && !Array.isArray(layers.plugins)) {
    throw new Error('[server] defineServer 的 layers.plugins 必须是数组（没有插件就省略）')
  }
  if (layers.lifecycles !== undefined && !Array.isArray(layers.lifecycles)) {
    throw new Error('[server] defineServer 的 layers.lifecycles 必须是数组（没有阶段就省略）')
  }
  if (config.roles !== undefined && !Array.isArray(config.roles)) {
    throw new Error('[server] defineServer 的 config.roles 必须是数组（没有角色就省略）')
  }
  assertAuthConfig(config.auth)
  for (const service of layers.services) {
    if (getModuleDefinition(service).name === 'auth') {
      throw new Error('[server] layers.services 不能声明名为 "auth" 的 service：鉴权实现统一写在 config.auth')
    }
  }

  const lifecycleNames = new Set<string>()
  for (const phase of layers.lifecycles ?? []) {
    if (typeof phase?.name !== 'string' || phase.name === '') {
      throw new Error('[server] lifecycles 里每个阶段必须有非空 name')
    }
    if (typeof phase.run !== 'function') {
      throw new Error(`[server] lifecycles 阶段 "${phase.name}" 缺少 run`)
    }
    if (lifecycleNames.has(phase.name)) {
      throw new Error(`[server] lifecycles 里阶段名重复："${phase.name}"：日志与报错按 name 定位`)
    }
    lifecycleNames.add(phase.name)
  }

  assertServerRoleKeys(identity.service, definition)

  return { __brand: SERVER_BRAND, definition }
}
