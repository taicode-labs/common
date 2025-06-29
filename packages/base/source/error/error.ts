/**
 * 错误类型模块
 * key 为错误的类型
 * value 为错误的上下文类型
 * 错误的上下文可以帮助系统更好的理解和处理错误
 * 一般存放的是错误发生时的关键信息，例如请求的路径，参数等等
 * 输入错误时输入的字段信息，校验规则等等
 * 可以通过模块声明合并来定义全局错误类型：
 * 
 * @example
 * ```typescript
 * declare module '@taicode/common-base/error' {
 *   interface UserErrorTypes {
 *     'validation-failed': { field?: string; value?: unknown; rule?: string }
 *     'permission-denied': { resource?: string; action?: string; userId?: string }
 *     'not-found': { id?: string; type?: string; query?: Record<string, unknown> }
 *   }
 *   
 *   interface SystemErrorTypes {
 *     'database-error': { query?: string; table?: string; operation?: string }
 *     'network-error': { url?: string; method?: string; status?: number }
 *     'service-unavailable': { service?: string; endpoint?: string; retryAfter?: number }
 *   }
 * }
 * 
 * // 然后可以这样使用：
 * const userError = new UserError('validation-failed', '邮箱格式无效', { 
 *   field: 'email', 
 *   value: 'invalid-email',
 *   rule: 'email-format'
 * })
 * // 或者省略 message，直接使用 type 作为消息
 * const userError2 = new UserError('validation-failed', undefined, { 
 *   field: 'email', 
 *   value: 'invalid-email',
 *   rule: 'email-format'
 * })
 * const systemError = new SystemError('database-error', '数据库连接失败', { 
 *   table: 'users', 
 *   query: 'SELECT * FROM users',
 *   operation: 'select'
 * })
 * // 或者省略 message
 * const systemError2 = new SystemError('database-error', undefined, { 
 *   table: 'users', 
 *   query: 'SELECT * FROM users',
 *   operation: 'select'
 * })
 * ```
 */

interface ErrorContext {
  /** 导致此错误的原因，通常是另一个错误或异常 */
  cause?: unknown
}

// 全局错误类型接口，可以通过模块声明合并来扩展
// 这里的接口的 value 类型用于定义特定错误类型的上下文信息，extends ErrorContext
export interface UserErrorTypes {}
export interface SystemErrorTypes {}

// 提取错误类型的联合类型，确保只提取 string 类型的 key
export type UserErrorType = keyof UserErrorTypes extends never ? string : Extract<keyof UserErrorTypes, string>
export type SystemErrorType = keyof SystemErrorTypes extends never ? string : Extract<keyof SystemErrorTypes, string>

// 获取特定错误类型的上下文类型
export type UserErrorContext<T extends string> = T extends keyof UserErrorTypes
  ? UserErrorTypes[T] & ErrorContext
  : ErrorContext

export type SystemErrorContext<T extends string> = T extends keyof SystemErrorTypes
  ? SystemErrorTypes[T] & ErrorContext
  : ErrorContext

/** 用户可见的错误 */
export class UserError<T extends UserErrorType = UserErrorType> extends Error {
  constructor(public type: T, public message: string = '', public context?: UserErrorContext<T>) {
    super(message, context)
    this.name = 'UserError'
  }

  static is<T extends UserErrorType = UserErrorType>(error: unknown): error is UserError<T> {
    return error instanceof UserError
  }
}

/** 系统错误 */
export class SystemError<T extends SystemErrorType = SystemErrorType> extends Error {
  constructor(public type: T, public message: string = '', public context?: SystemErrorContext<T>) {
    super(message, context)
    this.name = 'SystemError'
  }

  static is<T extends SystemErrorType = SystemErrorType>(error: unknown): error is SystemError<T> {
    return error instanceof SystemError
  }
}

export class UnknownError extends Error {
  constructor(message: string, public context?: ErrorContext) {
    super(message, context)
    this.name = 'UnknownError'
  }

  static is(error: unknown): error is UnknownError {
    return error instanceof UnknownError
  }
}
