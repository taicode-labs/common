import { SystemError } from '@taicode/common-base'

import { UNIT_BRAND } from '../types.js'
import type { UnitEntry } from './lifecycle.js'
import type {
  AppEnv,
  AppInstance,
  ClientsContext,
  ConfigContext,
  ErrorClassifier,
  LoggerLike,
  ServerContext,
  ServiceContext,
  SlotView,
  StoresContext,
  Unit,
} from '../types.js'

/**
 * 分阶段 ctx 的运行时构造（N1 §2）。
 *
 * 每个槽位拿到的是**字段最小集合**的普通对象；`config` 用稳定 Proxy 暴露，出 spec 路径
 * （`generateOpenApi` 不跑 `config` 槽位）读到它时抛 `SystemError('CONFIG_UNAVAILABLE')`
 * —— 让「构造期不得读配置」有运行期护栏，而不仅是文档规则。
 */

/** 单元外壳的运行时识别：唯一依据是 `defineStore` / `defineClient` / `defineService` 打上的品牌键，不做鸭子类型猜测 */
function isUnit(value: unknown): value is Unit<unknown> {
  return typeof value === 'object' && value !== null && UNIT_BRAND in value
}

/** `splitUnits` 的入参口径 */
export interface SplitUnitsOptions {
  /**
   * 识别**裸对象**上自带的 `init` / `clean` / `dispose`（只给 `services` 用）。
   *
   * `stores` / `clients` 里常是第三方对象，它们的 `init` / `dispose` 是**人家自己的 API**，
   * 不能当生命周期调；因此这两层只认 `defineStore` / `defineClient` 的品牌外壳。`services` 是自家对象，
   * 直接在对象上实现生命周期是自然写法，框架照单全收。
   */
  readonly detectBare?: boolean
}

/**
 * 把一个槽位的返回值拆成「对外视图」「可执行生命周期列表」「错误分类器」。
 *
 * - **解包**：`defineClient(client, …)` → 视图里是 `client` 本身；裸对象原样（单元可选）；
 * - **收集**：单元上的 `init` / `clean` / `dispose` 按**对象声明序**收集成
 *   `{ name, init, clean, dispose }`，交给 `initUnits` / `cleanUnits` / `disposeUnits` 执行；
 * - **分类器**：单元上的 `classifyError` 按声明序收集（只有 `stores` 阶段会消费）；
 * - **剔除**：`false`（编译期静态关闭）不进视图、也不进生命周期。
 */
export function splitUnits(slots: object, options: SplitUnitsOptions = {}): {
  view: Record<string, unknown>
  units: UnitEntry[]
  classifiers: ErrorClassifier[]
} {
  const view: Record<string, unknown> = {}
  const units: UnitEntry[] = []
  const classifiers: ErrorClassifier[] = []

  for (const [key, value] of Object.entries(slots)) {
    if (value === false) {
      continue
    }
    if (isUnit(value)) {
      view[key] = value.value
      const init = typeof value.init === 'function' ? value.init.bind(value) : undefined
      const clean = typeof value.clean === 'function' ? value.clean.bind(value) : undefined
      const dispose = typeof value.dispose === 'function' ? value.dispose.bind(value) : undefined
      if (init || clean || dispose) {
        units.push({ name: key, init, clean, dispose })
      }
      if (typeof value.classifyError === 'function') {
        classifiers.push(value.classifyError.bind(value))
      }
      continue
    }
    const record = value as Record<string, unknown> | null
    if (options.detectBare && typeof record === 'object' && record !== null) {
      const init = typeof record.init === 'function' ? (record.init as () => Promise<void>).bind(record) : undefined
      const clean = typeof record.clean === 'function' ? (record.clean as () => Promise<void>).bind(record) : undefined
      const dispose = typeof record.dispose === 'function' ? (record.dispose as () => Promise<void>).bind(record) : undefined
      if (init || clean || dispose) {
        units.push({ name: key, init, clean, dispose })
      }
    }
    view[key] = value
  }

  return { view, units, classifiers }
}

/**
 * `config` 槽位的**读取能力**（不是容器）。
 *
 * 装配期各单元需要的是「能不能读、读到什么」，不是「一个有 `current` 字段的箱子」——
 * 后者把**写入**也一并交给了每个拿到 `ApiBootContext` 的步骤，绕开 `buildConfig` 就能改配置。
 * 因此这里只暴露读：`available`（有没有产出）+ `read()`（读，未产出即抛）。
 *
 * 写入通道是**私有 Symbol**（本文件内、不导出）：调用方连键名都写不出来，只能通过
 * `provideConfig()` 写，而它只被 `buildConfig`（含自动 / 手动刷新）调用。
 *
 * **值是可变槽位**：刷新时 `provideConfig()` 用新值整体替换旧值（引用级原子替换，永不出现
 * `undefined` 中间态）。
 *
 * 因此对外给消费方的**不是**这个槽位，而是 `view`——一个**稳定的、按路径解析的深层 Proxy**：
 * 每一次属性读（不管嵌套多深）都从槽位重新解析当前值。这样连「`config` 被解构成局部变量 /
 * 传进构造函数存起来」的写法也仍然读到最新一份（getter 只覆盖 `ctx.config` 这一层；只要有
 * 任何一层被抓成对象，就必须靠代理按路径重解析，否则整体替换后它是旧的）。
 */
export interface ConfigAccess<Config> {
  /** `config` 槽位是否已产出（出 spec 路径恒为 `false`） */
  readonly available: boolean
  /** 读配置；未产出时抛 `SystemError('CONFIG_UNAVAILABLE')` */
  read(): Awaited<Config>
  /**
   * **稳定引用**的**深层**活视图（Proxy）：任意深度上的一次读都回到槽位取当前值。
   *
   * 因此 `const { webhook } = ctx.config` 这种解构也**不会**失效——`webhook` 是一个按路径解析的
   * 代理，`webhook.url` 每次读都重新走 `read().webhook.url`。配置整体替换后旧引用照样读到
   * 新值，调用方无需为此改写。
   *
   * 只有**非容器**（原始值、`Date` / `Map` / 类实例等）按值返回：那些值本身不承载「后续会
   * 被整体替换」的嵌套结构，拿到即是快照。容器（普通对象 / 数组）才递归代理。
   */
  readonly view: Awaited<Config>
}

const CONFIG_WRITE = Symbol('config.write')

interface WritableConfigAccess<Config> extends ConfigAccess<Config> {
  [CONFIG_WRITE](value: Awaited<Config>): void
}

/**
 * 普通容器（数组 / 普通对象）才递归代理；其它（原始值、`Date`、`Map`、类实例…）按值透传。
 *
 * 判据是**原型**而不是 `typeof`：`Date` 之类自身含内部槽，套代理会被结构化克隆、日期运算
 * 等路径识别成「不是 Date」，反而制造故障；而它们也不是「会被整体替换的配置嵌套」。
 */
function isPlainContainer(value: unknown): boolean {
  if (value === null || typeof value !== 'object') {
    return false
  }
  if (Array.isArray(value)) {
    return true
  }
  const prototype = Object.getPrototypeOf(value) as object | null
  return prototype === Object.prototype || prototype === null
}

/** `util.inspect` 的钩子；不装这个 `console.log(ctx.config)` 只会打出 `{}`（目标对象是空的） */
const CONFIG_VIEW_INSPECT = Symbol.for('nodejs.util.inspect.custom')

const readonlyWrite = (): never => {
  throw new TypeError('config 是只读活视图：请写回配置源，而不是写 ctx.config')
}

export function createConfigAccess<Config>(): ConfigAccess<Config> {
  let value: Awaited<Config> | undefined

  const read = (): Awaited<Config> => {
    if (value === undefined) {
      throw new SystemError(
        'CONFIG_UNAVAILABLE',
        undefined,
        '配置尚未就绪（generateOpenApi 路径不跑 config 槽位）：任何单元不得在构造期读配置',
      )
    }
    return value
  }

  /**
   * 按**路径**解析当前值：每次陷阱都从 `read()` 重新走一遍。
   *
   * 这是「解构也安全」的全部秘密——代理只记路径、不记对象。若像朴素深代理那样把创建时的
   * 原始对象闭包进去，整体替换配置后旧闭包仍是旧对象，`const { webhook } = ctx.config` 就回到
   * 了失效状态（一层代理的老毛病只是从一层挪到了两层）。
   */
  const resolveAt = (path: PropertyKey[]): unknown => {
    let current: unknown = read()
    for (const key of path) {
      if (current === null || typeof current !== 'object') {
        return undefined
      }
      current = (current as Record<PropertyKey, unknown>)[key]
    }
    return current
  }

  const pathKey = (path: PropertyKey[]): string => path.map((key) => (typeof key === 'symbol' ? `@${String(key)}` : String(key))).join('\u0001')

  /** 路径 → 代理。同一路径恒回同一个代理，`ctx.config.webhook === ctx.config.webhook` 成立 */
  const nodes = new Map<string, object>()

  const createNode = (path: PropertyKey[], target: Record<PropertyKey, unknown> | unknown[]): object => {
    Object.defineProperty(target, CONFIG_VIEW_INSPECT, {
      value: () => resolveAt(path),
      enumerable: false,
      configurable: true,
    })

    const asObject = (): Record<PropertyKey, unknown> | unknown[] | undefined => {
      const current = resolveAt(path)
      return current === null || typeof current !== 'object' ? undefined : (current as Record<PropertyKey, unknown>)
    }

    return new Proxy(target, {
      get: (_target, key) => {
        const current = asObject()
        if (current === undefined) {
          return undefined
        }
        if (key === CONFIG_VIEW_INSPECT) {
          return (): unknown => current
        }
        if (typeof key === 'symbol') {
          return Reflect.get(current, key, current)
        }
        const child = (current as Record<PropertyKey, unknown>)[key]
        return isPlainContainer(child) ? nodeAt([...path, key]) : child
      },
      // `in` / `Object.keys` / `JSON.stringify` 必须看到**当前那份**的键，否则会退化成 `{}`
      has: (_target, key) => {
        const current = asObject()
        return current !== undefined && Reflect.has(current, key)
      },
      ownKeys: () => {
        const current = asObject()
        return current === undefined ? [] : Reflect.ownKeys(current)
      },
      getOwnPropertyDescriptor: (_target, key) => {
        const current = asObject()
        if (current === undefined) {
          return undefined
        }
        // 数组的 `length` 必须按目标数组（`[]`）的口径报告，否则违反代理不变量直接抛
        if (Array.isArray(current) && key === 'length') {
          return { value: current.length, writable: true, enumerable: false, configurable: false }
        }
        const descriptor = Reflect.getOwnPropertyDescriptor(current, key)
        return descriptor === undefined ? undefined : { ...descriptor, configurable: true }
      },
      getPrototypeOf: () => {
        const current = asObject()
        return current === undefined ? null : Object.getPrototypeOf(current) as object | null
      },
      set: readonlyWrite,
      deleteProperty: readonlyWrite,
      defineProperty: readonlyWrite,
    })
  }

  const nodeAt = (path: PropertyKey[]): unknown => {
    const current = resolveAt(path)
    if (!isPlainContainer(current)) {
      return current
    }
    const key = pathKey(path)
    const cached = nodes.get(key)
    if (cached !== undefined) {
      return cached
    }
    const node = createNode(path, Array.isArray(current) ? [] : {})
    nodes.set(key, node)
    return node
  }

  // 根节点必须先建（`config` 尚未就绪时也要有稳定引用），按「配置是对象」取 `{}` 为目标
  const root = createNode([], {})
  nodes.set(pathKey([]), root)
  const view = root as Awaited<Config>

  const access: WritableConfigAccess<Config> = {
    get available(): boolean {
      return value !== undefined
    },
    read,
    view,
    [CONFIG_WRITE](next: Awaited<Config>): void {
      value = next
    },
  }

  return access
}

/** 写入 `config` 产物（唯一的写入口：由 `buildConfig` 调用，不在 `ApiBootContext` 上暴露） */
export function provideConfig<Config>(access: ConfigAccess<Config>, value: Awaited<Config>): void {
  const write = (access as WritableConfigAccess<Config>)[CONFIG_WRITE]
  if (write === undefined) {
    throw new Error('[config] 非法写入：`ConfigAccess` 只能由 `createConfigAccess()` 产出')
  }
  write(value)
}

/**
 * `config` 的**刷新通道**（框架内部持有：自动节拍与 `TestServer.reset()` 各触发一次，
 * 不对业务暴露「手动刷新」入口）。
 *
 * 装配期 `buildConfig` 用 `attach()` 接上真正的重跑实现；出 spec 路径不跑 `config` 槽位，
 * 因此永远停在「未接上」——此时调用它抛 `CONFIG_UNAVAILABLE`，与 `read()` 同一口径。
 *
 * 通道本身**不持有配置值**（值仍在 `ConfigAccess` 里），只负责「触发一次重跑」，
 * 所以在 `buildContext` 阶段就能登记（此时还读不到配置）。
 */
export interface ConfigRefreshChannel {
  /** 立即重跑 `config` 工厂并原子替换；未接上实现时抛 `CONFIG_UNAVAILABLE`。失败**不吞**（抛给调用方） */
  refresh(): Promise<void>
  /** 接上重跑实现（只由 `buildConfig` 调用一次） */
  attach(run: () => Promise<void>): void
}

export function createConfigRefreshChannel(): ConfigRefreshChannel {
  let run: (() => Promise<void>) | undefined
  let inFlight: Promise<void> | undefined

  return {
    refresh(): Promise<void> {
      if (run === undefined) {
        return Promise.reject(
          new SystemError(
            'CONFIG_UNAVAILABLE',
            undefined,
            '配置尚未就绪（generateOpenApi 路径不跑 config 槽位）：没有可刷新的配置',
          ),
        )
      }
      // 单飞：同一时刻只允许一次重跑在飞。重叠的触发（定时器撞上手动刷新）**复用**同一次结果，
      // 既不堆积库查询，也不会让「手动刷新的错误」被后来的定时器覆盖掉。
      const pending = inFlight
      if (pending !== undefined) {
        return pending
      }
      // `run` 声明为 `() => Promise<void>`，因此不会同步抛错，`inFlight` 的赋值与清空不会错序
      const tracked = run().finally(() => {
        inFlight = undefined
      })
      inFlight = tracked
      return tracked
    },
    attach(next: () => Promise<void>): void {
      run = next
    },
  }
}

/**
 * `runtime → 刷新通道` 的旁表：刷新能力**不装饰到任何对外对象上**。
 *
 * 理由与 `ConfigAccess` 一致——装饰一个 `refresh` 属性等于把「重跑配置」的入口发给每个
 * 拿得到上下文的单元；旁表只让框架内部的调用点（自动节拍 / `reset()`）能拿到通道。
 *
 * 键是**运行时上下文对象**，不是 Fastify 实例：layer 1 不认识 `app`，配置刷新也不依赖 HTTP。
 * API 层若只有 `app`，用 `getApiConfigRefresh(app)` 解析；那是组合层的便利函数。
 */
const configRefreshChannels = new WeakMap<object, ConfigRefreshChannel>()

export function registerConfigRefresh(runtime: object, channel: ConfigRefreshChannel): void {
  configRefreshChannels.set(runtime, channel)
}

/** 取某个运行时的刷新通道；没装配过（或出 spec 路径）即抛 `CONFIG_UNAVAILABLE` */
export function getConfigRefresh(runtime: object): ConfigRefreshChannel {
  const channel = configRefreshChannels.get(runtime)
  if (channel === undefined) {
    throw new SystemError('CONFIG_UNAVAILABLE', undefined, '这个运行时不是本框架装配出来的：没有可刷新的配置')
  }
  return channel
}

/**
 * `runtime → 测试复位清理` 的旁表。
 *
 * 标准插件预设持有一些**框架自有状态**（目前是限流计数）：它不是业务槽位里的单元，因而
 * `cleanServerUnits` 扫不到；但 `TestServer.reset()` 又必须把它归零，否则下一条用例会继承
 * 上一条的配额。旁表让「谁创建状态，谁登记清理」——预设登记，`reset()` 执行。
 *
 * 与配置刷新通道同口径：键是运行时上下文，不是 Fastify 实例。
 */
const frameworkCleanups = new WeakMap<object, Array<() => Promise<void>>>()

/** 登记一次「测试复位时归零」的清理（只由框架内置设施调用） */
export function registerFrameworkCleanup(runtime: object, cleanup: () => Promise<void>): void {
  const cleanups = frameworkCleanups.get(runtime)
  if (cleanups === undefined) {
    frameworkCleanups.set(runtime, [cleanup])
    return
  }
  cleanups.push(cleanup)
}

/** 执行某个运行时登记的全部清理，**按登记序逐个 await**（失败冒泡：没清干净不能让复位假装成功） */
export async function runFrameworkCleanups(runtime: object): Promise<void> {
  for (const cleanup of frameworkCleanups.get(runtime) ?? []) {
    await cleanup()
  }
}

/** 按**已知键**从配置值里取字段（框架内置单元消费配置的单一入口；不做形状校验） */
export function readConfigKey(config: unknown, key: string): unknown {
  return (config as Record<string, unknown> | undefined)?.[key]
}

/** `stores(ctx)` 入参 */
export interface StoresContextParams<Env = object> {
  env: AppEnv<Env>
  log: LoggerLike
}

export function createStoresContext<Env = object>(params: StoresContextParams<Env>): StoresContext<Env> {
  return { env: params.env, log: params.log }
}

/** `config(ctx)` 入参 */
export interface ConfigContextParams<Stores, Env = object> {
  env: AppEnv<Env>
  log: LoggerLike
  stores: SlotView<Stores>
}

export function createConfigContext<Stores, Env = object>(params: ConfigContextParams<Stores, Env>): ConfigContext<Stores, Env> {
  return { env: params.env, log: params.log, stores: params.stores }
}

/** `clients(ctx)` 入参（与 `services` 同依赖集：`stores` + `config`） */
export interface ClientsContextParams<Stores, Config> {
  log: LoggerLike
  stores: SlotView<Stores>
  configAccess: ConfigAccess<Config>
}

export function createClientsContext<Stores, Config>(params: ClientsContextParams<Stores, Config>): ClientsContext<Stores, Config> {
  return {
    log: params.log,
    stores: params.stores,
    // 稳定 Proxy：`ctx.config.x` 每次都取当前一份（见 `ConfigAccess.view`）
    config: params.configAccess.view,
  }
}

/** `services(ctx)` 入参 */
export interface ServiceContextParams<Stores, Config, Clients> {
  log: LoggerLike
  stores: SlotView<Stores>
  configAccess: ConfigAccess<Config>
  clients: SlotView<Clients>
}

export function createServiceContext<Stores, Config, Clients>(params: ServiceContextParams<Stores, Config, Clients>): ServiceContext<Stores, Config, Clients> {
  return {
    log: params.log,
    stores: params.stores,
    clients: params.clients,
    // 稳定 Proxy：`ctx.config.x` 每次都取当前一份（见 `ConfigAccess.view`）
    config: params.configAccess.view,
  }
}

/** `assemble(ctx)` 入参 */
export interface ServerContextParams<Config, Clients, Services> {
  app: AppInstance
  log: LoggerLike
  services: SlotView<Services>
  configAccess: ConfigAccess<Config>
  clients: SlotView<Clients>
  /** 收集器：`runAssemble` 注入，把 ready 后要执行的基线任务按登记序收起来 */
  registerReadyTask: (task: () => Promise<void>) => void
}

export function createServerContext<Config, Clients, Services>(params: ServerContextParams<Config, Clients, Services>): ServerContext<Config, Clients, Services> {
  return {
    app: params.app,
    log: params.log,
    services: params.services,
    clients: params.clients,
    onReady: params.registerReadyTask,
    // 稳定 Proxy：`ctx.config.x` 每次都取当前一份（见 `ConfigAccess.view`）
    config: params.configAccess.view,
  }
}
