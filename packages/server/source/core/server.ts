import type { AppIdentity, LoggerLike, PermissionRoleDefinition } from './types.js'
import type { ClientUnit, ConfigUnit, ServiceUnit, StoreUnit, ViewOf } from './units.js'
import type { AnyRouter } from './router.js'

/**
 * 服务定义层（设计 §2 / §3.1）——**`defineServer` 是纯定义**。
 *
 * 它只把「这个服务由哪些单元组成」和「路由 / 插件面」收拢成一个值：不建连、不启动、
 * 不读配置。三个入口（`startServer` / `createTestServer` / `generateOpenApi`）消费同一份
 * 定义，因此「测试里装配的东西」与「生产里装配的东西」在结构上不可能分叉。
 */

export interface ServerDefinition<
  Env = object,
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
  /** 类型载体：让 `Env` 在 `ServerDefinition` 里有个位置（运行期不存在） */
  readonly env?: (env: import('./types.js').AppEnv<Env>) => void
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

export interface ServerSurfaces<
  Configs extends readonly ConfigUnit[] = readonly ConfigUnit[],
  Clients extends readonly ClientUnit[] = readonly ClientUnit[],
  Services extends readonly ServiceUnit[] = readonly ServiceUnit[],
> {
  /** 唯一的路由面：一条 `defineRouter` 就是一条路由 */
  readonly routes: readonly AnyRouter[]
  /** Fastify 逃生口：只挂钩子 / 装饰器 / `onReady`，**不得注册路由** */
  readonly plugins?: (app: import('./types.js').AppInstance, ctx: PluginContext<Configs, Clients, Services>) => void | Promise<void>
}

export const SERVER_BRAND = 'taicode.server'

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
  readonly definition: ServerDefinition<Env, Stores, Configs, Clients, Services>
  readonly surfaces: ServerSurfaces<Configs, Clients, Services>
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

/**
 * 声明一个服务。
 *
 * ```ts
 * export const server = defineServer(
 *   { app, stores: [databaseStore], configs: [serverConfig], services: [accountService] },
 *   { routes: [getAccountRouter] },
 * )
 * ```
 *
 * `Env` 排在第一（与既有文档一致）：泛型参数一旦显式给出，TypeScript 就不再推断其余参数，
 * 所以应用侧通常不写泛型、让 `stores` / `configs` / `clients` / `services` 从数组字面量推断；
 * 需要 `Env` 参与 `ctx.env` 时，用 `satisfies ServerDefinition<Env, …>` 标注定义对象即可。
 */
export function defineServer<Env = object, Stores extends readonly StoreUnit[] = readonly StoreUnit[], Configs extends readonly ConfigUnit[] = readonly ConfigUnit[], Clients extends readonly ClientUnit[] = readonly ClientUnit[], Services extends readonly ServiceUnit[] = readonly ServiceUnit[]>(definition: ServerDefinition<Env, Stores, Configs, Clients, Services>, surfaces: ServerSurfaces<Configs, Clients, Services>): Server<Env, Stores, Configs, Clients, Services> {
  const identity = definition?.app
  if (identity === undefined || !identity.service || !identity.title || !identity.version) {
    throw new Error('[server] defineServer 缺少 app：必须声明 { service, title, version }')
  }
  if (!Array.isArray(definition.stores) || !Array.isArray(definition.configs) || !Array.isArray(definition.services)) {
    throw new Error('[server] defineServer 的 stores / configs / services 必须是数组（省略用 []）')
  }
  if (!Array.isArray(surfaces?.routes)) {
    throw new Error('[server] defineServer 的 surfaces.routes 必须是数组（没有业务路由就写 []）')
  }

  return {
    __brand: SERVER_BRAND,
    definition,
    surfaces: { routes: surfaces.routes, plugins: surfaces.plugins },
  }
}
