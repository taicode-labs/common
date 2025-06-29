/**
 * 错误类型模块
 * 
 * 可以通过模块声明合并来定义全局错误类型：
 * 
 * @example
 * ```typescript
 * declare module '@taicode/common-base/error' {
 *   interface UserErrorTypes {
 *     'validation-failed': { field?: string; value?: unknown }
 *     'permission-denied': { resource?: string; action?: string }
 *     'not-found': { id?: string; type?: string }
 *   }
 *   
 *   interface SystemErrorTypes {
 *     'database-error': { query?: string; table?: string }
 *     'network-error': { url?: string; status?: number }
 *     'service-unavailable': { service?: string; retryAfter?: number }
 *   }
 * }
 * 
 * // 然后可以这样使用：
 * const userError = new UserError('validation-failed', '输入参数无效', { 
 *   field: 'email', 
 *   value: 'invalid-email' 
 * })
 * const systemError = new SystemError('database-error', '数据库连接失败', { 
 *   table: 'users', 
 *   query: 'SELECT * FROM users' 
 * })
 * ```
 */

interface ErrorOptions {
  cause?: unknown
}

// 全局错误类型接口，可以通过模块声明合并来扩展
// 这里的接口的 value 类型用于定义特定错误类型的额外选项，extends ErrorOptions
export interface UserErrorTypes {}
export interface SystemErrorTypes {}

// 提取错误类型的联合类型，确保只提取 string 类型的 key
type UserErrorType = keyof UserErrorTypes extends never ? string : Extract<keyof UserErrorTypes, string>
type SystemErrorType = keyof SystemErrorTypes extends never ? string : Extract<keyof SystemErrorTypes, string>

// 获取特定错误类型的选项类型
type UserErrorOptions<T extends string> = T extends keyof UserErrorTypes 
  ? UserErrorTypes[T] & ErrorOptions 
  : ErrorOptions

type SystemErrorOptions<T extends string> = T extends keyof SystemErrorTypes 
  ? SystemErrorTypes[T] & ErrorOptions 
  : ErrorOptions

/** 用户可见的错误 */
export class UserError<T extends string = UserErrorType> extends Error {
  constructor(public type: T, public message: string, options?: UserErrorOptions<T>) {
    super(message, options)
    this.name = 'UserError'
  }

  static is<T extends string = UserErrorType>(error: unknown): error is UserError<T> {
    return error instanceof UserError
  }
}

/** 系统错误 */
export class SystemError<T extends string = SystemErrorType> extends Error {
  constructor(public type: T, public message: string, options?: SystemErrorOptions<T>) {
    super(message, options)
    this.name = 'SystemError'
  }

  static is<T extends string = SystemErrorType>(error: unknown): error is SystemError<T> {
    return error instanceof SystemError
  }
}

export class UnknownError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'UnknownError'
  }

  static is(error: unknown): error is UnknownError {
    return error instanceof UnknownError
  }
}
