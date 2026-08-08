export type FormValidateResult<E extends string> = E | undefined | Promise<E | undefined>
export type FormValidate<T extends object, K extends keyof T, E extends string> = (field: T[K], form: T) => FormValidateResult<E>
