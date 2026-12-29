export type FormValidationResult<E extends string> = E | undefined | Promise<E | undefined>
export type FormValidator<T extends object, K extends keyof T, E extends string> = (field: T[K], form: T) => FormValidationResult<E>
