interface ErrorOptions {
  cause?: unknown
}

/** 用户可见的错误 */
export class UserError<T extends string> extends Error {
  constructor(public type: T, public message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'UserError'
  }

  static is<T extends string>(error: unknown): error is UserError<T> {
    return error instanceof UserError
  }
}

/** 系统错误 */
export class SystemError<T extends string> extends Error {
  constructor(public type: T, public message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'SystemError'
  }

  static is<T extends string>(error: unknown): error is SystemError<T> {
    return error instanceof SystemError
  }
}

export class UnknownError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'UnknownError'
  }

  static is(error: unknown): boolean {
    return error instanceof UnknownError
  }
}
