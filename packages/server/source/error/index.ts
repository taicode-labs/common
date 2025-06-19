export class UserError<T extends string> extends Error {
  public parent: unknown = null
  constructor(public type: T, message?: string) {
    super(message)
  }

  static is<T extends string>(error: unknown): error is UserError<T> {
    return error instanceof UserError
  }
}

export class ServiceError<T extends string = 'UNKNOWN_ERROR'> extends Error {
  constructor(private error: unknown, public type: T | 'UNKNOWN_ERROR' = 'UNKNOWN_ERROR', message?: string) {
    super(
      (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string')
        ? error.message
        : message
    )
  }

  static is<T extends string = 'UNKNOWN_ERROR'>(error: unknown): error is ServiceError<T> {
    return error instanceof ServiceError
  }
}
