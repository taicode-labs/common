/**
 * `boot` 共享内核的类型（server runtime 与 web ServiceRegistry 的公共底座）。
 *
 * 这些类型**不依赖任何环境**：没有 Node API、没有 React / MobX、没有 Fastify。
 * 环境差异由 adapter 提供（server：env/DB/HTTP；web：构建期 env/React）。
 */

/** 内核只要求这两级日志；`@taicode/common-base` 的 `Logger` 与 server 的 `LoggerLike` 都满足 */
export interface BootLogger {
  debug: (fields: unknown, message?: string) => void
  error: (fields: unknown, message?: string) => void
}

/** 模块生命周期：`clean` 只服务于 server 的测试复位，web adapter 可忽略 */
export interface ModuleLifecycle {
  init?(): void | Promise<void>
  clean?(): void | Promise<void>
  dispose?(): void | Promise<void>
}

/** 生命周期执行器看到的模块条目（`name` 只用于日志 / 报错） */
export interface LifecycleEntry extends ModuleLifecycle {
  readonly name: string
}

export type LifecyclePhase = 'init' | 'clean' | 'dispose'

/** 生命周期执行参数 */
export interface LifecycleParams {
  /** 阶段名（如 `stores` / `clients` / `services`）——只用于日志 */
  readonly stage: string
  /** 服务 / 应用名；缺省时日志字段为空字符串 */
  readonly service?: string
  /** 记录型 logger；缺省时不打日志 */
  readonly log?: BootLogger
  /** 该阶段的模块（按声明序） */
  readonly units?: readonly LifecycleEntry[]
}

/**
 * 内核可见的上下文：只暴露「按 token 取已创建的模块」。
 *
 * `create` 里可以用 `ctx.get(token)` 引用前面阶段的产物；不存在「全局容器」，
 * 作用域（scope）本身就是上下文。
 */
export interface BootContext {
  get<Value = unknown>(token: unknown): Value
  has(token: unknown): boolean
}

/** 一个待创建的模块：token 是查找键，`create` 可同步可异步 */
export interface BootModule<Value = unknown> {
  readonly token: unknown
  readonly create: (ctx: BootContext) => Value | Promise<Value>
  readonly lifecycle?: ModuleLifecycle
}

/**
 * 阶段的模块列表：静态数组，或在前序阶段完成后动态产出。
 *
 * 动态形式服务于「模块集合依赖前序产物」的场景（例如 server 的 `clients` 需要 `config`、
 * `services` 需要 `clients`）：阶段按顺序执行，函数拿到已初始化的上下文，返回本阶段模块。
 */
export type BootStageModules = readonly BootModule[] | ((ctx: BootContext) => readonly BootModule[] | Promise<readonly BootModule[]>)

/** 阶段：一组模块；阶段顺序决定 init/clean 顺序，dispose 反向 */
export interface ScopeStage {
  readonly name: string
  readonly modules: BootStageModules
}

export interface BootDefinition {
  readonly stages: readonly ScopeStage[]
}

export type BootScopeState = 'idle' | 'initializing' | 'initialized' | 'disposed'

export interface BootScope extends BootContext {
  readonly state: BootScopeState
  /** 用现成值覆盖 token（相当于 web 的 `useValue` / server 的测试替身） */
  override<Value = unknown>(token: unknown, value: Value): void
  /** 创建子作用域；子作用域先查自己，再回落到父级 */
  child(definition: BootDefinition, options?: BootScopeOptions): BootScope
  /** 按阶段 / 声明序创建并初始化全部模块 */
  init(): Promise<void>
  /** 按阶段 / 声明序执行 `clean`（server 测试复位） */
  clean(): Promise<void>
  /** 按阶段 / 声明序**逆序**执行 `dispose`；单个失败只记日志 */
  dispose(): Promise<void>
}

export interface BootScopeOptions {
  readonly log?: BootLogger
  readonly service?: string
  /** 子作用域的父级；一般通过 `scope.child()` 设置 */
  readonly parent?: BootScope
}

/** `defineModule` 的简写入参 */
export interface BootModuleOptions<Value> {
  readonly token: unknown
  readonly create: (ctx: BootContext) => Value | Promise<Value>
  readonly lifecycle?: ModuleLifecycle
}
