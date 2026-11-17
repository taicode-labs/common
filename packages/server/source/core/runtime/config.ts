import { SystemError } from '@taicode/common-base'

/**
 * `config` 模块的**读取能力**（不是容器）。
 *
 * 模块图的消费者需要的是「能不能读、读到什么」，不是「一个有 `current` 字段的箱子」——
 * 后者会把**写入**也一并交给每个拿到值的模块。因此这里只暴露读：`read()`（未产出即抛）与
 * `view`（稳定活视图）。
 *
 * 写入通道是**私有 Symbol**（本文件内、不导出）：调用方连键名都写不出来，只能通过
 * `provideConfig()` 写，而它只被 config 模块（首次加载 / 定时刷新）调用。
 *
 * **值是可变槽位**：刷新时 `provideConfig()` 用新值整体替换旧值（引用级原子替换，永不出现
 * `undefined` 中间态）。
 *
 * 因此对外给消费方的**不是**这个槽位，而是 `view`——一个**稳定的、按路径解析的深层 Proxy**：
 * 每一次属性读（不管嵌套多深）都从槽位重新解析当前值。这样连「`config` 被解构成局部变量 /
 * 传进构造函数存起来」的写法也仍然读到最新一份（getter 只覆盖这一层；只要有
 * 任何一层被抓成对象，就必须靠代理按路径重解析，否则整体替换后它是旧的）。
 */
export interface ConfigAccess<Config> {
  /** 读配置；未产出时抛 `SystemError('CONFIG_UNAVAILABLE')` */
  read(): Awaited<Config>
  /**
   * **稳定引用**的**深层**活视图（Proxy）：任意深度上的一次读都回到槽位取当前值。
   *
   * 因此 `const { webhook } = config` 这种解构也**不会**失效——`webhook` 是一个按路径解析的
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

/** `util.inspect` 的钩子；不装这个 `console.log(config)` 只会打出 `{}`（目标对象是空的） */
const CONFIG_VIEW_INSPECT = Symbol.for('nodejs.util.inspect.custom')

const readonlyWrite = (): never => {
  throw new TypeError('config 是只读活视图：请写回配置源，而不是写 config')
}

/** 视图 Proxy → access 的旁表，供 {@link readConfigKey} 从活视图反查当前值 */
const configAccesses = new WeakMap<object, ConfigAccess<unknown>>()

export function createConfigAccess<Config>(): ConfigAccess<Config> {
  let value: Awaited<Config> | undefined

  const read = (): Awaited<Config> => {
    if (value === undefined) {
      throw new SystemError(
        'CONFIG_UNAVAILABLE',
        undefined,
        '配置尚未就绪：config 模块必须先完成首次加载，消费者不得在模块构造期读配置',
      )
    }
    return value
  }

  /**
   * 按**路径**解析当前值：每次陷阱都从 `read()` 重新走一遍。
   *
   * 这是「解构也安全」的全部秘密——代理只记路径、不记对象。若像朴素深代理那样把创建时的
   * 原始对象闭包进去，整体替换配置后旧闭包仍是旧对象。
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

  /** 路径 → 代理。同一路径恒回同一个代理，`config.webhook === config.webhook` 成立 */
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

  // 根节点必须先建（配置尚未就绪时也要有稳定引用），按「配置是对象」取 `{}` 为目标
  const root = createNode([], {})
  nodes.set(pathKey([]), root)
  const view = root as Awaited<Config>

  const access: WritableConfigAccess<Config> = {
    read,
    view,
    [CONFIG_WRITE](next: Awaited<Config>): void {
      value = next
    },
  }

  configAccesses.set(root, access as ConfigAccess<unknown>)

  return access
}

/** 写入 `config` 产物（唯一的写入口：由 config 模块调用） */
export function provideConfig<Config>(access: ConfigAccess<Config>, value: Awaited<Config>): void {
  const write = (access as WritableConfigAccess<Config>)[CONFIG_WRITE]
  if (write === undefined) {
    throw new Error('[config] 非法写入：`ConfigAccess` 只能由 `createConfigAccess()` 产出')
  }
  write(value)
}

/**
 * 按**已知键**从配置活视图里取字段（框架内置模块消费配置的单一入口）。
 *
 * 通过旁表拿到 access，读的始终是**当前那份**配置；传进来的若不是活视图（例如文档 / 测试
 * 直接给了一个普通对象），退化为普通属性读，不做形状校验。
 */
export function readConfigKey(config: unknown, key: string): unknown {
  if (config === null || typeof config !== 'object') {
    return undefined
  }
  const current = configAccesses.get(config)?.read() ?? config
  return (current as Record<string, unknown>)[key]
}
