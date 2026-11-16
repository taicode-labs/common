/**
 * `boot` 生命周期内核的公共类型。
 *
 * 这些类型**不依赖任何环境**：没有 Node API、没有 React / MobX、没有 Fastify。
 * 环境差异由 adapter 提供（server：env/DB/HTTP；web：构建期 env/React）。
 */

/** 内核只要求这两级日志；`@taicode/common-base` 的 `Logger` 与 server 的 `LoggerLike` 都满足 */
export interface BootLogger {
  debug: (fields: unknown, message?: string) => void
  error: (fields: unknown, message?: string) => void
}

/** 模块生命周期：`clean` 只在需要测试复位的场景使用 */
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
