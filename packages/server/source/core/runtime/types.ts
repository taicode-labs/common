import type { SystemError, UserError } from '@taicode/common-base'

import type { ConfigEnv } from '../env.js'

/**
 * **服务运行时类型**（layer 1）：env、槽位、单元、生命周期与定义产物。
 *
 * 本文件**不得 import fastify / fastify-type-provider-zod / auth-provider**：
 * 运行时不知道服务会被怎样暴露，HTTP（或任何其它传输）只是消费它的一种方式。
 * API 层类型（`AppInstance` / `ServerContext` / `Assemble` / `AuthGate` / `Server`）在
 * `../types.ts`，并通过它 re-export 本文件的类型，保持既有导入路径不变。
 *
 * 槽位口径（键顺序即分层）：
 *
 * ```
 * app            （身份块，无依赖）
 * roles          （服务级角色声明，可选；不进分层依赖链）
 * stores         ← env
 * config         ← env + stores
 * clients        ← stores + config（可选）
 * services       ← stores + config + clients
 * ```
 */

// ────────────────────────────────────────────────────────────
// 基础工具类型
// ────────────────────────────────────────────────────────────

/** 骨架只按 `(obj, msg)` 形态打日志；`app.log` 与 `@taicode/common-base` 的 `Logger` 都满足 */
export interface LoggerLike {
  debug: (obj: unknown, msg?: string) => void
  info: (obj: unknown, msg?: string) => void
  warn: (obj: unknown, msg?: string) => void
  error: (obj: unknown, msg?: string) => void
}

/**
 * 身份块：非 env 派生，出 spec 路径也要用。
 *
 * `version` **必填、无默认值**（缺它就是编译错误，杜绝「悄悄兜底成 1.0.0」）。
 */
export interface AppIdentity {
  /** 权限注册键 / cache 前缀 / 失效通道前缀 / 日志标签 */
  readonly title: string
  readonly service: string
  /** openapi `info.version` + 权限操作自注册；建议从 package.json 读入 */
  readonly version: string
}

/**
 * 一条**服务级**角色声明（`defineServer({ roles })` 的元素）。
 *
 * ## 为什么角色元数据在 `defineServer` 上，而不在路由上
 *
 * 角色的名称 / 描述 / 是否全局（对所有用户自动生效）是**服务级**事实：同一个角色会被多条
 * 路由引用，而路由只该回答「这条操作要求哪些角色」。把元数据挂在路由上，同一个 key 会在
 * N 条路由上出现 N 份副本——改一次名字要改 N 处，漏改一处就出现「同名角色两个描述」，
 * 而权限中心是按 key 幂等写入的，最后谁覆盖谁取决于路由注册顺序。
 *
 * 所以声明拆成两半：
 * - **元数据**（本类型）：在 `roles` 里声明一次，随权限目录一起上报；
 * - **引用**（`routerSchema({ permissions })`）：路由上只写 role key。
 *
 * ## 为什么 `key` 是字符串，而不是固定 UUID
 *
 * 角色身份由**声明方（业务仓）**用命名空间 key 表达（如 `account.basic`、`release.download`），
 * 权限中心按 key 解析 / 创建。UUID 属于「中心分配的身份」，声明方写代码时既不该也无法知道它；
 * 旧设计让路由里写死固定 UUID，等于把中心侧的实现细节复制进每个仓，且无法在多个仓之间协商。
 */
export interface PermissionRoleDefinition {
  /** 角色 key（命名空间字符串，如 `account.basic`；account 侧按 key 幂等解析 / 创建） */
  key: string
  /** 角色名称（写入权限中心时的展示名；同一 key 以最后一次声明为准） */
  name: string
  /** 角色描述 */
  description: string
  /** 是否全局角色（对所有用户自动生效，不需要逐用户绑定） */
  global: boolean
}

/**
 * Redis 句柄（惰性包装）。
 *
 * 框架**不操作** Redis 命令，只持有并在关闭时透传 dispose；构造时不建连、不 ping。
 * 因此保持开放类型，各仓注入自己的客户端实现不受约束。
 */
export interface RedisHandle {
  client: unknown
  dispose: () => void | Promise<void>
}

// ────────────────────────────────────────────────────────────
// 单元与视图
// ────────────────────────────────────────────────────────────

/**
 * 单元：**值 + 生命周期分离**。
 *
 * 为什么不把生命周期挂在值上（像 service 的 `init` / `dispose`）：存储 / 客户端多是**第三方对象**
 * （`PrismaClient`、Redis client、连接池），形状改不了 —— `prisma.init = …` 是在改别人的类型。
 * 单元是框架私有外壳，`value` 保持原样。
 *
 * ```ts
 * stores: ({ env }) => ({
 *   database: defineStore(createPrisma(env.DATABASE_URL), {
 *     init: () => prisma.$connect(),
 *     clean: () => truncateAll(prisma),
 *     dispose: () => prisma.$disconnect(),
 *     classifyError: (error) => (isPrismaError(error) ? new SystemError('DATABASE_ERROR') : null),
 *   }),
 *   cache: env.REDIS_URL ? defineStore(createRedis(env.REDIS_URL)) : false,
 * })
 * ```
 *
 * 消费方读 `ctx.stores.database` 拿到的是 `PrismaClient` 本身（`SlotView` 会解包），不是
 * `Unit<PrismaClient>`。
 *
 * ## 单元是可选的
 *
 * 裸对象照旧可用：`stores: () => ({ database: prisma })`。需要生命周期的第三方对象才包一层。
 * **服务**是本仓自己写的对象，直接在对象上实现 `init` / `clean` / `dispose` 即可，不必包单元。
 *
 * ## `clean()` 必须恢复到基线
 *
 * `TestServer.reset()` 只跑 `clean()`，**不再重放 `init()`**。因此单元的 `clean()` 必须把数据
 * 恢复到 `init()` 刚结束的样子（清表 + 重建基线，如权限角色种子）。这条契约让复位只有一个
 * 相位，不再有「clean 之后还要重放 setup」的第二套顺序。
 *
 * **不碰结构**：表 / 索引 / 序列的定义归 `init()` 或 npm script；`clean()` 只清行——典型实现是
 * `TRUNCATE ... RESTART IDENTITY CASCADE`。方言 / 表清单 / 级联策略只有持有连接的单元知道，
 * 框架只认「清干净」这个契约。
 *
 * ## 用例间的样本数据不在单元上
 *
 * 「清表 + 重新插入样本数据」属于 **`testdata/` 目录 + 每脚本自带 `load()`**（见
 * `test-support/testdata.ts`）。`clean()` 是它的**前置条件**：`testdata/` 负责「必要的那几行」
 * 存在，`clean()` 负责「此外的一切」不存在。两者在 `TestServer.reset()` / `reprovision()` 里
 * 按固定顺序串起来。
 *
 * ## 生命周期
 *
 * | 方法 | 谁调 | 何时 |
 * | --- | --- | --- |
 * | `init()` | 框架（运行期入口） | 本阶段构造完成后、下一阶段工厂之前，声明序 |
 * | `clean()` | 框架（仅测试入口） | 用例间复位；执行完必须与 `init()` 完成后等价 |
 * | `dispose()` | 框架（关闭流程） | 逐阶段逆序 |
 *
 * `init()` 是**一次性的**（建连、起监听、预热）；`clean()` 是**可复用的**（清数据、失效缓存、
 * 丢弃缓冲，句柄仍可用）；只属于终态的清理（如 `BatchingBuffer.destroy()`）归 `dispose()`。
 *
 * **不要写 `if (ENV === 'test')`**：准备动作应当是状态驱动的（迁移工具会自己比对现状、只补
 * 差量），生产与测试跑同一份代码。需要区分环境时，区分点应当来自 `ctx.env`。
 */
export interface UnitLifecycle {
  init?(): void | Promise<void>
  clean?(): void | Promise<void>
  dispose?(): void | Promise<void>
  /**
   * 仅 `stores` 消费：本存储错误域的分类器（响应层用）。
   *
   * 一个存储一个分类器，只认领自己域内的错误；认领不了返回 `null` 交给下一个。按声明序短路；
   * 全部未命中 / 一个都没声明 → 响应层落 `UNKNOWN_ERROR` 兜底。
   */
  classifyError?: ErrorClassifier
}

/** 单元品牌：`defineStore` / `defineClient` / `defineService` 产物的唯一识别方式（不再靠 `'value' in obj` 之类的鸭子类型） */
export const UNIT_BRAND: unique symbol = Symbol('taicode.unit')

export interface Unit<Value> extends UnitLifecycle {
  readonly [UNIT_BRAND]: true
  /** 真正的对象（框架不碰） */
  readonly value: Value
}

/**
 * 构造单元的函数形状（三个槽位专用构造器共用）。实现见 `core/unit.ts`
 * （`runtime/types.ts` 只放类型，不放运行时值）。
 */
export type DefineUnit = <Value>(value: Value, lifecycle?: UnitLifecycle) => Unit<Value>

/** 单元 → 值；非单元原样通过（单元可选，裸对象照旧可用） */
export type UnwrapUnit<Value> = Value extends Unit<infer Inner> ? Inner : Value

/**
 * 剔掉「静态关闭」的键，并从保留键的类型里抹掉 `false` 分支（编译期静态开关）。
 *
 * 三种写法，三种语义，都被精确表达：
 * - `cache: false`（**纯 `false`**）→ **静态关闭**：`Live<Value>` 里该键**不存在**，访问直接编译失败；
 * - `cache: Cache | false`（**条件构造**）→ 键**保留**，但类型收窄为 `Cache`（`false` 分支被
 *   `Exclude` 抹掉）——运行期 `liveStores` 会剔掉值为 `false` 的那一项，所以类型与运行时一致；
 * - `cache: Cache | undefined`（**显式可选**）→ 键存在、类型保持 `Cache | undefined`（`undefined`
 *   表示「运行时缺省」，与「静态关闭」语义不同，不受影响）。
 *
 * 旧版 `Value[K] extends false ? never : K` 只能处理「纯 `false`」，遇到 `Cache | false` 会把
 * 整个键保留且类型仍含 `false`（与运行时剔除行为不符）。现版用 `Exclude<Value[K], false>` 对齐。
 */
export type Live<Value> = {
  [K in keyof Value as[Exclude<Value[K], false>] extends [never] ? never : K]: Exclude<Value[K], false>
}

/**
 * 框架在 ctx 上暴露的**记录槽位**视图（`stores` / `clients` / `services` 共用）。
 *
 * 三件事：`Awaited<>` 归一 + `false` 键剔除（静态关闭）+ **单元解包**。
 *
 * 解包是必须的：`ctx.stores.database` 必须是那个客户端本身，不能是
 * `Unit<PrismaClient>` —— 否则每个消费方都要多写一层 `.value`，而单元外壳
 * 是框架用来挂生命周期的实现细节。
 */
export type SlotView<Slots> = Live<{
  [K in keyof Awaited<Slots>]: UnwrapUnit<Awaited<Slots>[K]>
}>

/**
 * 应用扩展后的 env 类型（固定 env + 应用声明的扩展字段）。
 *
 * `ConfigEnv` 是框架**固定约定**的最小集合（`ENV` / `API_PORT` / ...），不接受业务字段；
 * 业务字段（如 `REDIS_KEY_PREFIX`、第三方 token）由应用声明：`Env` 是 `defineServer` 的**第一个
 * 泛型**，可**手写** `defineServer<{ FOO?: string }>({...})`，也可从 `stores` / `config` 工厂的
 * `ctx` 类型标注（`StoresContext<Env>` / `ConfigContext<Env>`）推导；两种方式都让扩展字段并进
 * `ctx.env`、有类型地访问。（手写 `Env` 的代价见 `defineServer` 文档：其余泛型会退化为 `object`。）
 *
 * ⚠️ **只是类型声明，不影响加载**：env 的加载完全走框架内置逻辑（dotenv 分层 + 进程注入，
 * 见 `env.ts`），框架**不提供自定义加载**。运行期扩展字段的值就是内置加载后的 `process.env[key]`
 * （字符串直通，不映射 / 不校验 / 不给默认值——要默认值 / 归一化在 `stores` 里自己做）。
 *
 * 这样各仓不必再往 `ctx.env` 上开「`process.env.XXX` 无类型后门」——用泛型或 ctx 标注声明即可。
 *
 * ```ts
 * // 命名工厂：参数标注扩展 env，`defineServer` 从中推导 Env（point-free 最简）
 * function createStores(ctx: StoresContext<{ REDIS_KEY_PREFIX?: string }>) {
 *   return { cache: createCache({ prefix: ctx.env.REDIS_KEY_PREFIX ?? 'account' }) }
 * }
 * const server = defineServer({ app, stores: createStores, config, services }, assemble)
 * ```
 */
export type AppEnv<Env> = ConfigEnv & Env

// ────────────────────────────────────────────────────────────
// 分阶段 ctx
// ────────────────────────────────────────────────────────────

/**
 * 存储错误分类器（响应层用）。
 *
 * **每个存储声明自己的分类器**（一个存储一个）：只认领自己错误域内的错误，认领不了返回 `null`
 * 交给下一个。返回值只能是 `UserError`（→400）或 `SystemError`（→500）：分类器不负责决定
 * 状态码，也不允许返回字符串 / 普通 `Error`。由存储在 `defineStore(value, { classifyError })`
 * 上声明；按声明序求值取第一个非 `null` 的结果；全部未命中 / 一个都没声明 → 响应层落
 * `UNKNOWN_ERROR` 兜底。
 */
export type ErrorClassifier = (error: unknown) => UserError | SystemError | null

/**
 * `stores(ctx)` 的入参：**`env` + `log`**。
 *
 * 结构上排除 `config` / `services` / `app` → 「存储依赖配置」这类循环**编译期写不出来**。
 * 生命周期与错误分类器都挂在单元上（`defineStore`），ctx 只提供「读 env」这一件事。
 *
 * ```ts
 * stores: ({ env }) => ({
 *   database: defineStore(new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) }), {
 *     init: () => database.$connect(),
 *     dispose: () => database.$disconnect(),
 *     classifyError: (error) => (isPrismaError(error) ? new SystemError('DATABASE_ERROR') : null),
 *   }),
 * })
 * ```
 */
export interface StoresContext<Env = object> {
  readonly env: AppEnv<Env>
  readonly log: LoggerLike
}

export type StoresFactory<Stores, Env = object> = (ctx: StoresContext<Env>) => Stores

/**
 * `config(ctx)` 的入参：`env` + `log` + 存储视图。
 *
 * **没有** `services`（此时尚未构造）/ `app`（此时尚未装配）。
 *
 * ```ts
 * config: async ({ stores }) => {
 *   const row = await stores.database.systemConfig.findFirst()   // 每次重跑都再读一次
 *   return { rateLimit: row?.rateLimit, webhook: { url: row?.webhookUrl } }
 * }
 * ```
 *
 * ## 返回值是**可刷新的快照**（自动更新，机制由框架内部持有）
 *
 * 工厂**会被重复执行**：首次在装配期，之后由框架按内部固定节拍（`DEFAULT_CONFIG_REFRESH_INTERVAL_MS`，
 * 60s）自动重跑（测试复位时 `TestServer.reset()` 也会触发一次；没有对业务开放的手动刷新入口）。每次成功重跑都会
 * **原子替换**读到的值，因此所有消费点看到的都是最新一份：
 *
 * - `ctx.config` 是**稳定的 Proxy 活视图**，且是**深层**的：任意深度的读（`ctx.config.webhook.url`）
 *   都回到槽位取当前值；
 * - 因此**解构也是安全的**：`const { webhook } = ctx.config` 里的 `webhook` 是按路径解析的代理，
 *   配置整体替换后它照样读到新值。把 `config` 或它的任一子对象交给别的对象长期持有同样跟随。
 *   没有「必须现取」的写法约束——需要显式快照时才自己拷贝（`{ ...ctx.config.webhook }`）。
 *
 * 失败语义是**fail-open**：重跑抛错时保留上一份配置并 `log.error`，不会让进程带着半份配置运行。
 *
 * **本槽位没有生命周期**：工厂只该读数据 / 拼装值。要在里面建常驻资源，放 `stores` 的单元——
 * 配置会被重复执行，任何「构造一次」的东西放这里都会在每次重跑时叠加。
 */
export interface ConfigContext<Stores, Env = object> {
  readonly env: AppEnv<Env>
  readonly log: LoggerLike
  readonly stores: SlotView<Stores>
}

export type ConfigFactory<Stores, Config, Env = object> = (ctx: ConfigContext<Stores, Env>) => Config

/**
 * `clients(ctx)` 的入参：`log` + `stores` + `config`。
 *
 * 与 `ServiceContext` 同一依赖集，差别只在**时序与语义**：`clients` 在 `services` 之前构造，
 * 因此服务单元可以共享同一份外部客户端，而不必让 service 之间互相依赖（即使允许，也不推荐）。
 *
 * ❗**故意没有 `env`**（运行期不得读 env）；❗**故意没有 `services`**（此时尚未构造）；
 * ❗**故意没有 `app`**（拿不到 app 就不可能注册路由）。
 *
 * 语义边界：`stores` = **我们拥有的基础设施**（连接串来自 env）；`clients` = **我们调用的
 * 外部服务**（地址 / 凭证来自业务配置，即 `config`）。这也是它必须排在 `config` 之后的原因。
 *
 * ```ts
 * clients: ({ config, log }) => ({
 *   upstream: defineClient(createHttpClient({ baseUrl: config.upstream.baseUrl, log }), {
 *     dispose: () => http.close(),
 *   }),
 * })
 * ```
 *
 * 没有外部客户端时**省略本槽位**（框架默认空客户端包）——独立成层只为「分层依赖」
 * （排在 `config` 之后、`services` 之前），不要求「必须出现」。
 */
export interface ClientsContext<Stores, Config> {
  readonly log: LoggerLike

  readonly config: Awaited<Config>
  readonly stores: SlotView<Stores>
}

export type ClientsFactory<Stores, Config, Clients> = (ctx: ClientsContext<NoInfer<Stores>, NoInfer<Config>>) => Clients

/**
 * `services(ctx)` 的入参：`log` + `stores` + `config` + `clients`。
 *
 * ❗**故意没有 `env`**（服务层属运行期，不得读 env）；❗**故意没有 `services`**（框架不保证 service 之间的初始化顺序；依赖须调用期解析，允许但不推荐）。
 *
 * ```ts
 * services: ({ stores, config, clients, log }) => ({
 *   user: createUserService({ database: stores.database, config, log }),
 *   queue: createQueue({ redis: stores.redis }),   // 常驻服务：自己实现 init / clean / dispose
 * })
 * ```
 *
 * 两个约束：
 * - **不得返回原始类型值**（`string` / `number` / `boolean`）——那是配置，不是服务。
 * - **service 之间允许依赖，但不推荐**：要共享的实例优先放 `clients`；确实需要互相引用时，
 *   依赖必须在调用期解析（或惰性取用），不能假设对方在 `init` 时已就绪。需要常驻存储的单元
 *   自己实现 `init()` / `clean()` / `dispose()`（框架按阶段顺序执行）。
 */
export interface ServiceContext<Stores, Config, Clients = unknown> {
  readonly log: LoggerLike

  readonly config: Awaited<Config>
  readonly clients: SlotView<Clients>
  readonly stores: SlotView<Stores>
}

// ────────────────────────────────────────────────────────────
// 槽位形状闸门
// ────────────────────────────────────────────────────────────

/**
 * 槽位返回值形状闸门**的判据**（不是闸门本身）：
 * - 原始类型值（`string` / `number` / `boolean`）**拒绝**（防把配置塞进 `services` / `clients`）。
 *
 * 注意施加位置：本类型**不出现在工厂的返回类型上**，只作为 {@link SlotGate} 的条件类型判据、
 * 由 `defineServer` 追加在**入参**上。旧写法（挂在返回值上）会让 `Server` 产物无法回喂
 * `defineServer` 做组合定义，详见 `SlotGate` 的 docblock。
 */
export type SlotShape<Slots> = {
  [K in keyof Slots]: Slots[K] extends string | number | boolean ? never : Slots[K]
}

/** 形状非法时被点名的那几个键（`string` / `number` / `boolean` 的键） */
export type InvalidSlotKeys<Slots> = {
  [K in keyof Slots]: Slots[K] extends string | number | boolean ? K : never
}[keyof Slots]

/**
 * 槽位形状闸门的**施加位置**：`defineServer` 的**入参**，不是返回类型。
 *
 * ## 为什么不在返回类型上做交集
 *
 * 旧写法是 `services: (ctx) => Services & SlotShape<Services>` —— 闸门挂在工厂**返回值**上。
 * 它有两个代价，第二个是致命的：
 *
 * 1. 报错点远离原因：写错时错误落在「返回类型不可赋值」，指向具体的某个属性，而不是
 *    「槽位里不许放配置」。
 * 2. **组合定义（composition）无法编译**。`Server` 产物的 `services` 类型里已经含一层
 *    `& SlotShape<Services>`；再喂回 `defineServer({ ...server })` 时，新调用的
 *    `Services` 需要满足 `S & Shape<S> & Shape<S & Shape<S>>` —— `SlotShape` 被套
 *    两层，且带 `NoInfer<>` 的家庭成员使反向推断不可逆，`Services` 只能回落成 `object`。
 *    后果：装配回调一夜之间拿不到 `ctx.services` 的类型。
 *    （框架文档自己推荐的模块级测试写法正是 `defineServer({ ...server }, assemble)`。）
 *
 * ## 现在的写法
 *
 * 工厂返回**裸 `Services`**（可以正常推导、spread 后也可以正常反推），闸门作为**入参的
 * 条件类型**追加：
 *
 * ```ts
 * definition: ServerDefinition<R, C, Cl, S, E> & SlotGate<Clients> & SlotGate<Services>
 * ```
 *
 * - 形状合法 → `unknown`，交集恒等，什么都不挡。
 * - 形状非法 → 要求一个**不存在**的 `__slots_invalid` 属性，编译失败，且报错文案里
 *   直接点名违规的键（`{ readonly __slots_invalid: "port" }`）。
 *
 * 用 `[Slots] extends [...]` 的元组包裹是为了**关掉分布式条件类型**；否则联合类型的
 * `Slots` 会被拆开逐个判断。
 */
export type SlotGate<Slots> = [Slots] extends [SlotShape<Slots>]
  ? unknown
  : { readonly __slots_invalid: InvalidSlotKeys<Slots> }

// ────────────────────────────────────────────────────────────
// 定义产物
// ────────────────────────────────────────────────────────────

/**
 * `defineServer()` 第一个入参中的**数据槽位**（键顺序=分层）。
 *
 * ```
 * app → stores(env) → config(env+stores) → (clients?)(stores+config)
 *     → services(stores+config+clients)
 * ```
 *
 * **没有 `middlewares` / `routers` 槽位**：插件注册与路由注册都是普通代码，写在
 * `defineServer` 的第二个入参（`assemble`）里。框架只负责把这四层依赖建好。
 *
 * `clients` 槽位**可选**（省略即空客户端包、`Clients` 退化为空）。
 *
 * 槽位上的形状闸门（`SlotShape<Slots>`）**不写在本接口上**，而是由 `defineServer`
 * 追加在入参上（`& SlotGate<Clients> & SlotGate<Services> & AuthGate<Services>`）：本接口的工厂
 * 返回裸产物类型，保证类型可正常推导、且 `Server` 产物能原样喂回 `defineServer` 做组合定义。
 */
export interface ServerDefinition<Stores, Config, Clients = object, Services = object, Env = object> {
  app: AppIdentity
  /**
   * 服务级**角色声明**（**可选**，缺省 = 不声明任何角色）。
   *
   * **不是工厂、没有依赖**：它是静态契约，与路由上的 `routerSchema({ permissions })` 一起构成
   * 权限目录（元数据在 `roles`、引用在路由）。`auth` 自注册时把角色声明一并上报，由权限中心按
   * `key` 幂等 upsert。**不进分层依赖链**：谁都不依赖它，它也不读任何东西。
   */
  roles?: readonly PermissionRoleDefinition[]
  /**
   * 存储工厂。`ctx` 类型可写 `StoresContext<Env>` 声明应用扩展 env —— `Env` 从这里推导、
   * 并进 `ctx.env`（见 `AppEnv`）。不声明即 `Env = object`（无扩展）。
  */
  stores: StoresFactory<Stores, Env>
  config: ConfigFactory<NoInfer<Stores>, Config, Env>
  /**
   * 外部服务客户端（**我们调用的、地址/凭证来自业务配置的外部服务**）。
   *
   * 存在的唯一理由是「`services` 之间没有可靠的共享通道（允许依赖，但不推荐）」与「客户端需要 `config`」这两条约束
   * 的交集：多个 service / 插件必须共享同一份客户端，而它们之间没有共享通道。
   *
   * **可选**：没有外部客户端就**省略**本槽位（框架默认 `() => ({})`，`Clients` 退化为空）——
   * 不再要求写一行仪式性的 `clients: () => ({})`。独立成层的意义只在于「分层依赖」
   * （客户端排在 `config` 之后、`services` 之前），不在于「必须出现」。
   */
  clients?: ClientsFactory<NoInfer<Stores>, NoInfer<Config>, Clients>
  /**
   * 业务单元工厂。
   *
   * 返回**裸 `Services`**：形状闸门（不许返回 `string` / `number` / `boolean`）在
   * `defineServer` 的入参上一并施加（`SlotGate`），不挂在返回类型上——否则
   * `Server` 产物无法再喂回 `defineServer` 做组合定义。
   *
   * **`auth` 键有特殊含义**：内置插件从 `services.auth` 取鉴权提供方（`AuthClient`）。
   * 形状由 `AuthGate` 校验；没有 `auth` 时只告警、不装鉴权。
   *
   * `Services` 在这里**故意不加 `NoInfer<>`**：`assemble` 的 `ctx.services` 依赖它的
   * 推断结果，一旦反向推断被阻断，`Services` 会塌成 `object`。
   */
  services: (ctx: ServiceContext<NoInfer<Stores>, NoInfer<Config>, NoInfer<Clients>>) => Services
}

/**
 * 服务模块运行时的**定义**：不含 `assemble`。
 *
 * `assemble` 是「怎么把服务暴露出去」的代码，属于 API 层；运行时只关心定义本身。
 */
export type RuntimeDefinition<Stores, Config, Clients = object, Services = object, Env = object> = ServerDefinition<
  Stores,
  Config,
  Clients,
  Services,
  Env
>
