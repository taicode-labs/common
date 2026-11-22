import type { AnyStoreSeed, StoreSeedUnit } from './store-seed.js'
import type { AppEnv, LoggerLike } from './types.js'

/**
 * 模块层（设计 §3）——store / config / client / service 四层的**统一单元**。
 *
 * ## 为什么是一套而不是四套
 *
 * 四条层的差别只在「能 `uses` 什么」与「能不能读 env」，其余（名字、构造、生命周期）
 * 完全一致。四套独立的类型只会让装配器写四遍同样的循环，并让
 * `ctx.configs.A` / `ctx.services.A` 的映射各自漂移。
 *
 * ## 名字是字面量，不是 `string`
 *
 * `ModuleUnit<Kind, Name, Value, Env>` 的 `Name` 必须是调用方写下的字面量（`'settings'`），
 * 否则 `ViewOf` 只能退化成一个索引签名——`uses: [configA]` 就映射不出 `ctx.configs.A`
 * 这个具体键。`defineConfig` 的 `Name extends string` 参数负责把字面量守住。
 *
 * ## `value` 永远不赋值
 *
 * 它是**类型载体**：`ViewOf` 从它身上取 `Value`。运行期的值只在装配器里存在，
 * 单元对象本身保持不可变、可安全共享。
 */

export type ModuleKind = 'store' | 'config' | 'client' | 'service'

export interface ModuleUnit<Kind extends ModuleKind = ModuleKind, Name extends string = string, Value = unknown, Env = object> {
  readonly kind: Kind
  readonly name: Name
  /** 仅类型载体（永不赋值）：`ViewOf` 从这里取 `Value` */
  readonly value?: Value
  /** `Env` 的声明位（永不赋值）：`defineServer` 从这里推导服务级 env 类型 */
  readonly env?: Env
}

export type StoreUnit<Name extends string = string, Value = unknown, Env = object> = ModuleUnit<'store', Name, Value, Env>
export type ConfigUnit<Name extends string = string, Value = unknown, Env = object> = ModuleUnit<'config', Name, Value, Env>
export type ClientUnit<Name extends string = string, Value = unknown, Env = object> = ModuleUnit<'client', Name, Value, Env>
export type ServiceUnit<Name extends string = string, Value = unknown, Env = object> = ModuleUnit<'service', Name, Value, Env>

/**
 * 能力单元：框架声明的固定视图键（`auth` / `rateLimit`），实现可被服务仓接管。
 *
 * 品牌字段是**必需**的（唯一符号，模块外写不出来）：`override` 因此只接受框架导出的能力
 * 单元，而不是任意「恰好同层」的单元。运行期它仍然只是一个单元值——品牌只在类型层。
 */
declare const CAPABILITY: unique symbol

export interface CapabilityUnit<Kind extends ModuleKind = ModuleKind, Name extends string = string, Value = unknown> extends ModuleUnit<Kind, Name, Value> {
  readonly [CAPABILITY]: Kind
}

/** 从能力单元推出能力契约类型（`auth` → `AuthService` / `rateLimit` → `RateLimitStore`） */
export type CapabilityValue<Unit> = Unit extends ModuleUnit<ModuleKind, string, infer Value> ? Value : never

/**
 * 每一层**允许** `uses` 的单元类型（设计 §3.2）。
 *
 * | 层 | 允许引用 |
 * | --- | --- |
 * | store | 无（`never`） |
 * | config | store |
 * | client | store / config |
 * | service | store / config / client / service（同层只能引用**声明更早**的单元） |
 *
 * 同层的服务互依只允许「向后」：装配按声明序执行，向后引用意味着它已经被构造出来。
 */
export interface ModuleUses {
  store: never
  config: StoreUnit
  client: StoreUnit | ConfigUnit
  service: StoreUnit | ConfigUnit | ClientUnit | ServiceUnit
}

/** 路由能引用的单元（没有 store：路由只穿过 service） */
export type RouteUses = readonly (ConfigUnit | ClientUnit | ServiceUnit)[]

/**
 * `uses` → `ctx` 的键映射。
 *
 * ```ts
 * const configA = defineConfig({ name: 'A', … })
 * const serviceA = defineService({ name: 'A', … })
 * type Ctx = ModuleContext<'service', [typeof configA, typeof serviceA]>
 * // Ctx['configs'] = { readonly A: ConfigA }
 * // Ctx['services'] = { readonly A: ServiceA }
 * ```
 *
 * 只映射**该层**的单元：`configA` 不会出现在 `services` 里，反之亦然；同名的两个单元
 * 各归各层，不会互相覆盖。
 */
type UnitName<Unit, Kind extends ModuleKind> = Unit extends ModuleUnit<Kind, infer Name extends string, unknown> ? Name : never

type UnitValue<Unit, Kind extends ModuleKind> = Unit extends ModuleUnit<Kind, string, infer Value> ? Value : never

export type ViewOf<Uses extends readonly ModuleUnit[], Kind extends ModuleKind> = {
  readonly [Unit in Uses[number] as UnitName<Unit, Kind>]: UnitValue<Unit, Kind>
}

/**
 * 单元工厂拿到的上下文。
 *
 * 每层**只出现它能用的键**——拿不到的东西在类型上根本不存在，而不是类型化成 `never` /
 * 空对象再让人误以为可以用：
 *
 * | 层 | `log` | `env` | `stores` | `configs` | `clients` | `services` |
 * | --- | --- | --- | --- | --- | --- | --- |
 * | store | ✓ | ✓ | — | — | — | — |
 * | config | ✓ | ✓ | ✓ | — | — | — |
 * | client | ✓ | — | ✓ | ✓ | — | — |
 * | service | ✓ | — | ✓ | ✓ | ✓ | ✓ |
 *
 * 视图键本身也只含 `uses` 里声明过的单元（声明即依赖）。
 */
export type ModuleContext<Kind extends ModuleKind, Uses extends readonly ModuleUnit[] = [], Env = object> = { readonly log: LoggerLike } & (Kind extends 'store' | 'config' ? { readonly env: AppEnv<Env> } : unknown) &
  (Kind extends 'config' | 'client' | 'service' ? { readonly stores: ViewOf<Uses, 'store'> } : unknown) &
  (Kind extends 'client' | 'service' ? { readonly configs: ViewOf<Uses, 'config'> } : unknown) &
  (Kind extends 'service' ? { readonly clients: ViewOf<Uses, 'client'>; readonly services: ViewOf<Uses, 'service'> } : unknown)

/** store 的 `create` 入参（无 `uses`） */
export type StoreContext<Env = object> = ModuleContext<'store', [], Env>
/** config 的 `create` 入参 */
export type ConfigContextFor<Uses extends readonly StoreUnit[] = [], Env = object> = ModuleContext<'config', Uses, Env>
/** client 的 `create` 入参 */
export type ClientContextFor<Uses extends readonly (StoreUnit | ConfigUnit)[] = []> = ModuleContext<'client', Uses>
/** service 的 `create` 入参 */
export type ServiceContextFor<Uses extends readonly ModuleUnit[] = []> = ModuleContext<'service', Uses>

/**
 * 错误归属：**每个单元负责把自己的错误翻译成框架错误**。
 *
 * 框架不做任何集中分类——单元在依赖调用边界（DB / Redis / 下游 HTTP）catch 到的东西，
 * 由它自己翻译成 `UserError` / `SystemError` 再抛出。这样错误码与它的领域贴着写，
 * 不存在「别人先把自己的错误认领走」这种依赖声明顺序的隐式耦合。
 *
 * 响应层只负责**已经翻译好的**错误：`UserError` → 400、`SystemError` → 500；
 * 未翻译的异常一律落 `UNKNOWN_ERROR`（500），并且说明该单元漏做了这一步。
 */
export type ModuleDefinition<
  Kind extends ModuleKind,
  Name extends string,
  Value,
  Uses extends readonly ModuleUnit[] = [],
  Env = object,
> = {
  readonly name: Name
  /** 本单元依赖的其它单元；同一层只能引用声明在它之前的（设计 §3.2） */
  readonly uses?: Uses & readonly ModuleUses[Kind][]
  create(ctx: ModuleContext<Kind, Uses, Env>): Value | Promise<Value>
  /** 全部单元构造完成后调用（按层、按声明序）；失败中断启动 */
  init?(value: Value): void | Promise<void>
  /** 释放本单元（关闭流程，逆声明序） */
  dispose?(value: Value): void | Promise<void>
}

/**
 * store 定义比其它层多一个 `seeds` 槽位。
 *
 * `seeds` 是普通数组，元素是 `defineStoreSeed(...)` 产出的 seed 模块——与 stores / configs /
 * services 一样，「声明一个单元，再把它列进数组」。数组位置就是默认执行序，`deps` 再按 name
 * 调整；seed 模块可以放在单独文件里复用。
 *
 * seed 的 `Value` 在 `defineStoreSeed<Value>` 上给出（也可以用 `load` 的参数标注推出）；
 * `NoInfer` 让 `Value` / `Env` 只由 `create` 推断，seed 模块不会把 store 的类型带偏。
 */
export type StoreDefinition<Name extends string, Value, Env = object> = ModuleDefinition<'store', Name, Value, [], Env> & {
  /** 本 store 的预置数据；只在可清理环境装载，`deps` 决定跨 seed 的执行顺序 */
  readonly seeds?: readonly StoreSeedUnit<NoInfer<Value>, NoInfer<Env>>[]
}
export type ConfigDefinition<Name extends string, Value, Uses extends readonly StoreUnit[] = [], Env = object> = ModuleDefinition<'config', Name, Value, Uses, Env>

/**
 * `defineConfig.from` 的入参：只声明「原始值从哪来」，把「未配置怎么兜底 / 写坏了怎么办」
 * 交给框架。
 *
 * 三种形态按 `loader` 的职责区分：
 *
 * | 形态 | `loader` 返回 | 校验 |
 * | --- | --- | --- |
 * | 给 `schema`（zod 等，带 `parse`） | 原始值（`unknown`） | `schema.parse` |
 * | 给 `parse`（自定义） | 原始值（`unknown`） | `parse` |
 * | 都不给 | **已经完整的值** | 无（loader 自己保证形状） |
 *
 * 共同语义：`loader` 每次刷新都重跑；`null` / `undefined` = 尚未配置，直接取 `fallback`
 * （不告警）；校验抛错 = 已配置但写坏了，记一条 `warn` 后取 `fallback`，这次刷新照常完成。
 */
export type ConfigFromDefinition<Name extends string, Value, Uses extends readonly StoreUnit[] = [], Env = object> = {
  readonly name: Name
  readonly uses?: Uses & readonly ModuleUses['config'][]
  /** 未配置 / 校验失败时的**完整**值（下游直接读字段，不存在「让调用方判空」的形态） */
  readonly fallback: Value
} & (
  | {
    /** 校验 + 归一：通常直接给 zod schema（结构上只要有 `parse` 即可） */
    readonly schema: { parse(raw: unknown): NoInfer<Value> }
    readonly parse?: undefined
    readonly loader: (ctx: ConfigContextFor<Uses, Env>) => unknown | Promise<unknown>
  }
  | {
    readonly parse: (raw: unknown) => NoInfer<Value>
    readonly schema?: undefined
    readonly loader: (ctx: ConfigContextFor<Uses, Env>) => unknown | Promise<unknown>
  }
  | {
    readonly schema?: undefined
    readonly parse?: undefined
    readonly loader: (ctx: ConfigContextFor<Uses, Env>) => NoInfer<Value> | null | undefined | Promise<NoInfer<Value> | null | undefined>
  }
)

/**
 * `defineConfig` 的调用签名：普通声明，或 `defineConfig.from({ loader })` 采用内置的
 * 「读取 → 校验 → 兜底」机制（自动刷新 / 主动刷新 / 深层活视图本来就属于所有 config 单元）。
 */
export interface ConfigFactory {
  <Name extends string, Value, Uses extends readonly StoreUnit[] = [], Env = object>(definition: ConfigDefinition<Name, Value, Uses, Env>): ConfigUnit<Name, Value, Env>
  from<Name extends string, Value, Uses extends readonly StoreUnit[] = [], Env = object>(definition: ConfigFromDefinition<Name, Value, Uses, Env>): ConfigUnit<Name, Value, Env>
}
export type ClientDefinition<Name extends string, Value, Uses extends readonly (StoreUnit | ConfigUnit)[] = []> = ModuleDefinition<'client', Name, Value, Uses>
export type ServiceDefinition<Name extends string, Value, Uses extends readonly (StoreUnit | ConfigUnit | ClientUnit | ServiceUnit)[] = []> = ModuleDefinition<'service', Name, Value, Uses>

/**
 * 覆盖能力单元的定义：`override` 指向**能力单元本身**，`create` 的返回类型由它推出。
 *
 * 覆盖单元自己的 `name` 只作日志 / 报错标签：它不产生视图键（返回的单元类型是
 * `ModuleUnit<Kind, never, never>`），写进 `uses` 在装配期报错。
 */
type ModuleOverrideDefinition<Kind extends ModuleKind, Name extends string, Override extends CapabilityUnit, Uses extends readonly ModuleUnit[], Env = object> = {
  readonly name: Name
  readonly uses?: Uses & readonly ModuleUses[Kind][]
  readonly override: Override
  create(ctx: ModuleContext<Kind, Uses, Env>): CapabilityValue<Override> | Promise<CapabilityValue<Override>>
  init?(value: CapabilityValue<Override>): void | Promise<void>
  dispose?(value: CapabilityValue<Override>): void | Promise<void>
}

export type StoreOverrideDefinition<Name extends string, Override extends CapabilityUnit<'store'>, Env = object> = ModuleOverrideDefinition<'store', Name, Override, [], Env>
export type ServiceOverrideDefinition<Name extends string, Override extends CapabilityUnit<'service'>, Uses extends readonly ModuleUnit[] = [], Env = object> = ModuleOverrideDefinition<'service', Name, Override, Uses, Env>

/** 能力单元本身的定义（框架内部用；没有 `uses`，实现即默认实现） */
export type CapabilityDefinition<Kind extends 'store' | 'service', Name extends string, Value, Env = object> = {
  readonly name: Name
  create(ctx: ModuleContext<Kind, [], Env>): Value | Promise<Value>
  init?(value: Value): void | Promise<void>
  dispose?(value: Value): void | Promise<void>
}

/**
 * 运行期可见的单元定义（装配器专用）。
 *
 * 不能从 `ModuleUnit` 上读——公开单元只带 `kind` / `name`；定义收在 `WeakMap` 里，
 * 单元因此保持「值对象」的形状（可自由传递、`Object.freeze`）。
 */
export interface CompiledModuleDefinition {
  readonly kind: ModuleKind
  readonly name: string
  readonly uses: readonly ModuleUnit[]
  readonly create: (ctx: unknown) => unknown
  readonly init?: (value: unknown) => void | Promise<void>
  readonly dispose?: (value: unknown) => void | Promise<void>
  /** store 专用；其它层恒为 `[]` */
  readonly seeds: readonly AnyStoreSeed[]
  /** 覆盖目标（能力单元）；普通单元恒为 `undefined` */
  readonly override?: ModuleUnit
  /** 是否是框架声明的能力单元（视图键固定、可被 override） */
  readonly capability: boolean
}

const definitions = new WeakMap<object, CompiledModuleDefinition>()

/** 读取单元的定义；不是 `define*` 产出的对象直接报错 */
export function getModuleDefinition(unit: ModuleUnit): CompiledModuleDefinition {
  const definition = definitions.get(unit)
  if (definition === undefined) {
    throw new Error(`[module] "${String(unit?.name)}" 不是 defineStore / defineConfig / defineClient / defineService 的产物`)
  }
  return definition
}

function register(unit: object, definition: CompiledModuleDefinition): void {
  definitions.set(unit, definition)
  Object.freeze(unit)
}

/** `defineUnit` 的入参：任意层定义 + 可选的覆盖目标（能力单元） */
type UnitFactoryDefinition<Kind extends ModuleKind, Name extends string, Value, Uses extends readonly ModuleUnit[], Env> = ModuleDefinition<Kind, Name, Value, Uses, Env> & {
  readonly override?: ModuleUnit
}

function defineUnit<Kind extends ModuleKind, Name extends string, Value, Uses extends readonly ModuleUnit[], Env>(kind: Kind, definition: UnitFactoryDefinition<Kind, Name, Value, Uses, Env>, capability = false): ModuleUnit<Kind, Name, Value, Env> {
  if (typeof definition?.name !== 'string' || definition.name === '') {
    throw new Error(`[module] ${kind} 缺少 name：每个单元必须有非空名字（它同时是 ctx 上的键）`)
  }
  if (typeof definition.create !== 'function') {
    throw new Error(`[module] ${kind} "${definition.name}" 缺少 create 工厂`)
  }

  const override = definition.override
  if (override !== undefined) {
    const target = getModuleDefinition(override)
    if (!target.capability) {
      throw new Error(`[module] ${kind} "${definition.name}" 的 override 指向了普通单元 "${target.name}"：只能覆盖框架导出的能力单元`)
    }
    if (target.kind !== kind) {
      throw new Error(`[module] ${kind} "${definition.name}" 不能覆盖 ${target.kind} 能力 "${target.name}"：能力与层绑定`)
    }
  }

  const unit: ModuleUnit<Kind, Name, Value, Env> = { kind, name: definition.name }
  const seeds: readonly AnyStoreSeed[] = kind === 'store' ? ((definition as unknown as StoreDefinition<Name, Value, Env>).seeds ?? []) : []
  if (!Array.isArray(seeds)) {
    throw new Error(`[module] store "${definition.name}" 的 seeds 必须是数组`)
  }

  register(unit, {
    kind,
    name: definition.name,
    uses: definition.uses ?? [],
    create: definition.create as (ctx: unknown) => unknown,
    init: definition.init as ((value: unknown) => void | Promise<void>) | undefined,
    dispose: definition.dispose as ((value: unknown) => void | Promise<void>) | undefined,
    seeds,
    override,
    capability,
  })
  return unit
}

/** 声明一个 store：我们拥有的基础设施（连接串来自 env），谁都不依赖它 */
export function defineStore<Name extends string, Value, Env = object>(definition: StoreDefinition<Name, Value, Env>): StoreUnit<Name, Value, Env>
export function defineStore<Name extends string, Override extends CapabilityUnit<'store'>, Env = object>(definition: StoreOverrideDefinition<Name, Override, Env>): StoreUnit<never, never, Env>
export function defineStore(definition: StoreDefinition<string, unknown> | StoreOverrideDefinition<string, CapabilityUnit<'store'>>): StoreUnit<string, unknown> {
  return defineUnit('store', definition as unknown as StoreDefinition<string, unknown>)
}

/**
 * 用内置机制声明 config：`loader` 只负责「读原始值」，校验与缺省由框架完成。
 *
 * 与手写 `defineConfig({ create })` 的区别只是**谁写刷新逻辑**：
 * 这里每个刷新周期都重跑 `loader`，其余（原子替换、60s 自动节拍、`refreshConfig(app)`、
 * `ctx.configs.<name>` 深层活视图）由框架统一提供，两种形态没有任何第二套机制。
 */
export function defineConfigFrom<Name extends string, Value, Uses extends readonly StoreUnit[] = [], Env = object>(
  definition: ConfigFromDefinition<Name, Value, Uses, Env>,
): ConfigUnit<Name, Value, Env> {
  const { name, schema, parse, fallback, loader } = definition
  const normalize: (raw: unknown) => Value =
    schema !== undefined
      ? (raw) => schema.parse(raw)
      : parse ?? ((raw) => raw as Value)

  return defineUnit<'config', Name, Value, Uses, Env>('config', {
    name,
    uses: definition.uses,
    async create(ctx: ConfigContextFor<Uses, Env>): Promise<Value> {
      const raw = await loader(ctx)
      if (raw === null || raw === undefined) {
        return fallback
      }

      try {
        return normalize(raw)
      } catch (error) {
        // 配置写坏不能拖垮整个进程：回退默认值，下一次刷新还会再试
        ctx.log.warn(
          { stage: 'config', key: name, err: error },
          `[config] ${name} 配置无法解析，回退默认值`,
        )
        return fallback
      }
    },
  })
}

/**
 * 声明一个 config：可刷新、可被下游层读取的配置单元（可以有多份）。
 *
 * 两种写法共用一个入口：
 *
 * ```ts
 * // 完全自己实现：每个刷新周期重跑 create
 * defineConfig({ name: 'demo', create: (ctx) => ... })
 *
 * // 采用内置机制：loader 读原始值，schema/parse 校验，fallback 兜底
 * defineConfig.from({ name: 'account', loader: ..., schema: AccountSchema, fallback: DEFAULT })
 * ```
 */
export const defineConfig: ConfigFactory = Object.assign(
  <Name extends string, Value, Uses extends readonly StoreUnit[] = [], Env = object>(
    definition: ConfigDefinition<Name, Value, Uses, Env>,
  ): ConfigUnit<Name, Value, Env> => defineUnit('config', definition),
  { from: defineConfigFrom },
)

/** 声明一个 client：我们调用的外部服务（地址 / 凭证来自 config） */
export function defineClient<Name extends string, Value, Uses extends readonly (StoreUnit | ConfigUnit)[] = []>(definition: ClientDefinition<Name, Value, Uses>): ClientUnit<Name, Value> {
  return defineUnit('client', definition)
}

/** 声明一个 service：业务单元（可引用更早声明的 store / config / client / service） */
export function defineService<Name extends string, Value, Uses extends readonly (StoreUnit | ConfigUnit | ClientUnit | ServiceUnit)[] = []>(definition: ServiceDefinition<Name, Value, Uses>): ServiceUnit<Name, Value>
export function defineService<Name extends string, Override extends CapabilityUnit<'service'>, Uses extends readonly ModuleUnit[] = []>(definition: ServiceOverrideDefinition<Name, Override, Uses>): ServiceUnit<never, never>
export function defineService(definition: ServiceDefinition<string, unknown> | ServiceOverrideDefinition<string, CapabilityUnit<'service'>>): ServiceUnit<string, unknown> {
  return defineUnit('service', definition as unknown as ServiceDefinition<string, unknown>)
}

/**
 * 声明一个能力单元（框架内部）：`Value` 就是能力契约，`create` 即默认实现。
 *
 * 品牌只在类型层：运行期对象与普通单元同形（`kind` + `name`），所以装配器一视同仁；
 * `override` 的编译期约束靠它，运行期再加一道 `capability` 复核（见 `defineUnit`）。
 */
export function defineCapabilityUnit<Kind extends 'store' | 'service', Name extends string, Value, Env = object>(kind: Kind, definition: CapabilityDefinition<Kind, Name, Value, Env>): CapabilityUnit<Kind, Name, Value> {
  return defineUnit(kind, definition as unknown as ModuleDefinition<Kind, Name, Value, [], Env>, true) as CapabilityUnit<Kind, Name, Value>
}
