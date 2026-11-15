import { SystemError } from '@taicode/common-base'

import type { ResourceSetupUnit } from './lifecycle.js'
import type { Disposer } from '@taicode/common-base'
import type {
  AppEnv,
  AppInstance,
  ClientsContext,
  ClientsView,
  ConfigContext,
  ErrorClassifier,
  LoggerLike,
  MiddlewareContext,
  ResourceUnit,
  ResourcesContext,
  ResourcesView,
  RouterContext,
  ServiceContext,
} from '../types.js'

/**
 * 分阶段 ctx 的运行时构造（N1 §2）。
 *
 * 每个槽位拿到的是**字段最小集合**的普通对象；`config` 用稳定 Proxy 暴露，出 spec 路径
 * （`generateOpenApi` 不跑 `config` 槽位）读到它时抛 `SystemError('CONFIG_UNAVAILABLE')`
 * —— 让「构造期不得读配置」有运行期护栏，而不仅是文档规则。
 */

/**
 * 运行时镜像 `Live<Value>`：剔除值为 `false` 的键（编译期静态关闭）。
 *
 * `resources` 与 `clients` 两个槽位共用这套口径。
 */
export function liveResources(resources: object): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(resources)) {
    if (value !== false) {
      result[key] = value
    }
  }
  return result
}

/** 单元外壳的运行时识别（`defineResource` 产物的唯一形状） */
function isResourceUnit(value: unknown): value is ResourceUnit<unknown> {
  return typeof value === 'object' && value !== null && 'value' in value && !('then' in value)
}

/**
 * 把 `resources(ctx)` 的返回值拆成「对外视图」与「可执行生命周期列表」。
 *
 * 三件事：
 * - **解包**：`defineResource(client, …)` → 视图里是 `client` 本身；裸对象原样（单元可选）；
 * - **收集**：有 `setup` / `clean` / `dispose` 的单元按**对象声明序**收集成
 *   `{ name, setup, clean, dispose }`，分别交给 `setupResourceUnits` / `cleanResourceUnits`
 *   / `disposeResourceUnits` 执行；
 * - **剔除**：`false` 键与 `liveResources` 同口径（静态关闭的资源不参与生命周期）。
 *
 * ❗识别靠 `'value' in obj && !('then' in obj)`：`Resources` 允许是 Promise（`Awaited<>`
 * 归一），但**单个资源值本身是 thenable 的极端情况**不当单元——宁可把它当裸值，
 * 也不要把它错当单元。
 */
export function splitResourceUnits(resources: object): {
  view: Record<string, unknown>
  units: ResourceSetupUnit[]
} {
  const view: Record<string, unknown> = {}
  const units: ResourceSetupUnit[] = []

  for (const [key, value] of Object.entries(resources)) {
    if (value === false) {
      continue
    }
    if (isResourceUnit(value)) {
      view[key] = value.value
      const setup = typeof value.setup === 'function' ? value.setup.bind(value) : undefined
      const clean = typeof value.clean === 'function' ? value.clean.bind(value) : undefined
      const dispose = typeof value.dispose === 'function' ? value.dispose.bind(value) : undefined
      if (setup || clean || dispose) {
        units.push({ name: key, setup, clean, dispose })
      }
      continue
    }
    view[key] = value
  }

  return { view, units }
}

/**
 * `config` 槽位的**读取能力**（不是容器）。
 *
 * 装配期各单元需要的是「能不能读、读到什么」，不是「一个有 `current` 字段的箱子」——
 * 后者把**写入**也一并交给了每个拿到 `BootContext` 的步骤，绕开 `buildConfig` 就能改配置。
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
   * 因此 `const { cors } = ctx.config` 这种解构也**不会**失效——`cors` 是一个按路径解析的
   * 代理，`cors.enabled` 每次读都重新走 `read().cors.enabled`。配置整体替换后旧引用照样读到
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
   * 原始对象闭包进去，整体替换配置后旧闭包仍是旧对象，`const { cors } = ctx.config` 就回到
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

  /** 路径 → 代理。同一路径恒回同一个代理，`ctx.config.cors === ctx.config.cors` 成立 */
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

/** 写入 `config` 产物（唯一的写入口：由 `buildConfig` 调用，不在 `BootContext` 上暴露） */
export function provideConfig<Config>(access: ConfigAccess<Config>, value: Awaited<Config>): void {
  const write = (access as WritableConfigAccess<Config>)[CONFIG_WRITE]
  if (write === undefined) {
    throw new Error('[config] 非法写入：`ConfigAccess` 只能由 `createConfigAccess()` 产出')
  }
  write(value)
}

/**
 * `config` 的**刷新通道**（对外暴露成 `refreshConfig(app)`）。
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
 * `app → 刷新通道` 的旁表：刷新能力**不装饰到 Fastify 实例上**。
 *
 * 理由与 `ConfigAccess` 一致——装饰一个 `refreshConfig` 属性等于把「写配置」的入口发给每个
 * 拿得到 `app` 的单元；旁表只让 `refreshConfig(app)` 这个具名函数能拿到通道。
 */
const configRefreshChannels = new WeakMap<object, ConfigRefreshChannel>()

export function registerConfigRefresh(app: object, channel: ConfigRefreshChannel): void {
  configRefreshChannels.set(app, channel)
}

/** 取某个实例的刷新通道；没装配过（或出 spec 路径）即抛 `CONFIG_UNAVAILABLE` */
export function getConfigRefresh(app: object): ConfigRefreshChannel {
  const channel = configRefreshChannels.get(app)
  if (channel === undefined) {
    throw new SystemError('CONFIG_UNAVAILABLE', undefined, '这个实例不是本框架装配出来的：没有可刷新的配置')
  }
  return channel
}

/** 按**已知键**从配置值里取字段（框架内置单元消费配置的单一入口；不做形状校验） */
export function readConfigKey(config: unknown, key: string): unknown {
  return (config as Record<string, unknown> | undefined)?.[key]
}

/** `resources(ctx)` 入参 */
export interface ResourcesContextParams<Env = object> {
  env: AppEnv<Env>
  log: LoggerLike
  disposer: Disposer
  /** 收集器：`buildResources` 注入，把各资源注册的分类器按注册顺序收起来 */
  registerClassifyError: (classifier: ErrorClassifier) => void
}

export function createResourcesContext<Env = object>(params: ResourcesContextParams<Env>): ResourcesContext<Env> {
  return {
    env: params.env,
    log: params.log,
    disposer: params.disposer,
    registerClassifyError: params.registerClassifyError,
  }
}

/** `config(ctx)` 入参 */
export interface ConfigContextParams<Resources, Env = object> {
  env: AppEnv<Env>
  log: LoggerLike
  disposer: Disposer
  resources: ResourcesView<Resources>
}

export function createConfigContext<Resources, Env = object>(params: ConfigContextParams<Resources, Env>): ConfigContext<Resources, Env> {
  return { env: params.env, log: params.log, disposer: params.disposer, resources: params.resources }
}

/** `clients(ctx)` 入参（与 `services` 同依赖集：`resources` + `config`） */
export interface ClientsContextParams<Resources, Config> {
  log: LoggerLike
  disposer: Disposer
  resources: ResourcesView<Resources>
  configAccess: ConfigAccess<Config>
}

export function createClientsContext<Resources, Config>(params: ClientsContextParams<Resources, Config>): ClientsContext<Resources, Config> {
  return {
    log: params.log,
    disposer: params.disposer,
    resources: params.resources,
    // 稳定 Proxy：`ctx.config.x` 每次都取当前一份（见 `ConfigAccess.view`）
    config: params.configAccess.view,
  }
}

/** `services(ctx)` 入参 */
export interface ServiceContextParams<Resources, Config, Clients> {
  log: LoggerLike
  disposer: Disposer
  resources: ResourcesView<Resources>
  configAccess: ConfigAccess<Config>
  clients: ClientsView<Clients>
}

export function createServiceContext<Resources, Config, Clients>(params: ServiceContextParams<Resources, Config, Clients>): ServiceContext<Resources, Config, Clients> {
  return {
    log: params.log,
    disposer: params.disposer,
    resources: params.resources,
    clients: params.clients,
    // 稳定 Proxy：`ctx.config.x` 每次都取当前一份（见 `ConfigAccess.view`）
    config: params.configAccess.view,
  }
}

/** `middlewares(ctx)` 入参 */
export interface MiddlewareContextParams<Config, Services, Clients> {
  app: AppInstance
  log: LoggerLike
  disposer: Disposer
  services: Awaited<Services>
  configAccess: ConfigAccess<Config>
  clients: ClientsView<Clients>
  /** 收集器：`registerMiddlewares` 注入，把 ready 后要执行的基线任务按登记序收起来 */
  registerReadyTask: (task: () => Promise<void>) => void
  /** 收集器：`registerMiddlewares` 注入，把用例间复位任务按登记序收起来 */
  registerResetTask: (task: () => Promise<void>) => void
}

export function createMiddlewareContext<Config, Services, Clients>(params: MiddlewareContextParams<Config, Services, Clients>): MiddlewareContext<Config, Services, Clients> {
  return {
    app: params.app,
    log: params.log,
    disposer: params.disposer,
    services: params.services,
    clients: params.clients,
    onReady: params.registerReadyTask,
    onReset: params.registerResetTask,
    // 稳定 Proxy：`ctx.config.x` 每次都取当前一份（见 `ConfigAccess.view`）
    config: params.configAccess.view,
  }
}

/** `routers(ctx)` 入参 */
export interface RouterContextParams<Services, Clients> {
  app: AppInstance
  log: LoggerLike
  disposer: Disposer
  services: Awaited<Services>
  clients: ClientsView<Clients>
}

export function createRouterContext<Services, Clients>(params: RouterContextParams<Services, Clients>): RouterContext<Services, Clients> {
  return {
    app: params.app,
    log: params.log,
    disposer: params.disposer,
    services: params.services,
    clients: params.clients,
  }
}
