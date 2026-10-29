import type { ErrorContext } from '@taicode/common-base'

/**
 * 错误契约（N2 §2.12）。
 *
 * 框架直接提供并导出 `UserError` / `SystemError`：
 * - `status` 是**字面量**（`400` / `500`）—— 映射表写成
 *   `Record<UserError['status'] | SystemError['status'], number>` 时若改错直接编译失败；
 * - `is()` 是**类型守卫**，走 `Symbol.for` 品牌（**不用 `instanceof`**：跨包 / 编译后 / 原型链丢失
 *   都仍然可靠）；品牌与 `@taicode/common-base` 同名，故基座抛出的同类错误同样被识别；
 * - 业务只抛这两个错误，状态码映射由框架固定（`UserError`→400 / `SystemError`→500）。
 *
 * 构造签名保持 `(code, context?, message?)`。
 */

const USER_ERROR_BRAND = Symbol.for('@taicode/common/UserError')
const SYSTEM_ERROR_BRAND = Symbol.for('@taicode/common/SystemError')

function hasBrand(value: unknown, brand: symbol): boolean {
  return typeof value === 'object' && value !== null && (value as Record<symbol, unknown>)[brand] === true
}

export class UserError extends Error {
  /** 类型守卫（`Symbol.for` 品牌，不用 `instanceof`） */
  static is(value: unknown): value is UserError {
    return hasBrand(value, USER_ERROR_BRAND)
  }

  /** 固定 HTTP 状态（字面量类型） */
  readonly status = 400 as const

  public constructor(public readonly type: string, public readonly context?: ErrorContext, message = '') {
    super(message, context)
    this.name = 'UserError'
    Object.defineProperty(this, USER_ERROR_BRAND, { value: true })
  }
}

export class SystemError extends Error {
  /** 类型守卫（`Symbol.for` 品牌，不用 `instanceof`） */
  static is(value: unknown): value is SystemError {
    return hasBrand(value, SYSTEM_ERROR_BRAND)
  }

  /** 固定 HTTP 状态（字面量类型） */
  readonly status = 500 as const

  public constructor(public readonly type: string, public readonly context?: ErrorContext, message = '') {
    super(message, context)
    this.name = 'SystemError'
    Object.defineProperty(this, SYSTEM_ERROR_BRAND, { value: true })
  }
}
