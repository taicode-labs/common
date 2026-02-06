/**
 * 错误类型模块
 * 
 * 提供两种错误类型：
 * - UserError: 用户可见的错误（如验证失败、权限不足等）
 * - SystemError: 系统内部错误（如数据库错误、网络错误等）
 * 
 * **错误类型命名规范**：推荐使用全大写、下划线分割的风格（如 `VALIDATION_FAILED`）
 * 
 * @example
 * ```typescript
 * // 1. 使用 define 方法定义类型安全的错误类
 * const MyUserError = UserError.define({
 *   'VALIDATION_FAILED': {} as { field?: string; value?: unknown },
 *   'PERMISSION_DENIED': {} as { resource?: string; action?: string },
 *   'NOT_FOUND': {} as { id?: string; type?: string }
 * })
 * 
 * // type 会被自动推导和限制
 * const error = new MyUserError('VALIDATION_FAILED', {
 *   field: 'email',
 *   value: 'invalid@'
 * }, '验证失败')
 * 
 * // 获取所有定义的错误类型
 * console.log(MyUserError.types) // ['VALIDATION_FAILED', 'PERMISSION_DENIED', 'NOT_FOUND']
 * 
 * // 2. 直接使用基础错误类
 * const error2 = new UserError('CUSTOM_ERROR', undefined, '自定义错误')
 * const error3 = new SystemError('DATABASE_ERROR', undefined, '数据库错误')
 * 
 * // 3. 使用类型守卫检查错误
 * if (MyUserError.is(error)) {
 *   console.log(error.type, error.context)
 * }
 * ```
 */

/**
 * 错误上下文接口
 * 可以通过交叉类型扩展自定义属性
 */
export interface ErrorContext {
  /** 导致此错误的原因 */
  cause?: unknown
  /** 允许扩展其他属性 */
  [key: string]: unknown
}

/**
 * 用于标识 UserError 实例的品牌标记
 * 使用 Symbol.for 确保跨模块/编译后仍可正确识别
 */
const USER_ERROR_BRAND = Symbol.for('@taicode/common/UserError')

/**
 * 用于标识 SystemError 实例的品牌标记
 * 使用 Symbol.for 确保跨模块/编译后仍可正确识别
 */
const SYSTEM_ERROR_BRAND = Symbol.for('@taicode/common/SystemError')

/** 品牌标记检查辅助函数 */
function hasBrand(value: unknown, brand: symbol): boolean {
  return typeof value === 'object' && value !== null && (value as Record<symbol, unknown>)[brand] === true
}

/**
 * 用户可见的错误
 * 用于表示用户操作导致的错误，如验证失败、权限不足等
 */
export class UserError<T extends string = string> extends Error {
  constructor(
    public type: T,
    public context?: ErrorContext,
    public message: string = ''
  ) {
    super(message, context)
    this.name = 'UserError'
    Object.defineProperty(this, USER_ERROR_BRAND, { value: true })
  }

  static is<T extends string = string>(error: unknown): error is UserError<T> {
    return hasBrand(error, USER_ERROR_BRAND)
  }

  /**
   * 定义一个绑定了特定错误类型的 UserError 类
   * @param errorTypes 错误类型定义对象，key 为错误类型，value 为上下文类型
   * @returns 返回绑定了特定类型的 UserError 类
   */
  static define<Types extends Record<string, ErrorContext>>(errorTypes: Types) {
    type BoundType = Extract<keyof Types, string>
    const BOUND_BRAND = Symbol()

    return class BoundUserError extends Error {
      public readonly type: BoundType
      public readonly context?: Types[BoundType]

      /** 获取所有定义的错误类型 */
      static readonly types = Object.keys(errorTypes) as BoundType[]

      constructor(
        type: BoundType,
        context?: Types[BoundType],
        message: string = ''
      ) {
        super(message, context)
        this.name = 'UserError'
        this.type = type
        this.context = context
        Object.defineProperty(this, USER_ERROR_BRAND, { value: true })
        Object.defineProperty(this, BOUND_BRAND, { value: true })
      }

      static is(error: unknown): error is BoundUserError {
        return hasBrand(error, BOUND_BRAND)
      }
    }
  }
}

/**
 * 系统内部错误
 * 用于表示系统层面的错误，如数据库错误、网络错误等
 */
export class SystemError<T extends string = string> extends Error {
  constructor(
    public type: T,
    public context?: ErrorContext,
    public message: string = ''
  ) {
    super(message, context)
    this.name = 'SystemError'
    Object.defineProperty(this, SYSTEM_ERROR_BRAND, { value: true })
  }

  static is<T extends string = string>(error: unknown): error is SystemError<T> {
    return hasBrand(error, SYSTEM_ERROR_BRAND)
  }

  /**
   * 定义一个绑定了特定错误类型的 SystemError 类
   * @param errorTypes 错误类型定义对象，key 为错误类型，value 为上下文类型
   * @returns 返回绑定了特定类型的 SystemError 类
   */
  static define<Types extends Record<string, ErrorContext>>(errorTypes: Types) {
    type BoundType = Extract<keyof Types, string>
    const BOUND_BRAND = Symbol()

    return class BoundSystemError extends Error {
      public readonly type: BoundType
      public readonly context?: Types[BoundType]

      /** 获取所有定义的错误类型 */
      static readonly types = Object.keys(errorTypes) as BoundType[]

      constructor(
        type: BoundType,
        context?: Types[BoundType],
        message: string = ''
      ) {
        super(message, context)
        this.name = 'SystemError'
        this.type = type
        this.context = context
        Object.defineProperty(this, SYSTEM_ERROR_BRAND, { value: true })
        Object.defineProperty(this, BOUND_BRAND, { value: true })
      }

      static is(error: unknown): error is BoundSystemError {
        return hasBrand(error, BOUND_BRAND)
      }
    }
  }
}
