/**
 * search schema（设计文档 5.5）：查询参数的解析与序列化由内核定义，不跟随底层路由库。
 *
 * `defineSearch` 同时产出 `parse` 与 `serialize`；路由只负责把 URL 里的 record 交给
 * `parse`，把结构化 search 交给 `serialize`。未知键一律丢弃，解析失败带字段名。
 */
export type WebSearchInput = Readonly<
  Record<string, string | number | boolean | readonly string[] | null | undefined>
>

/** 对当前页面 search 做局部更新；字段名与值由路由 schema 推导 */
export type WebSearchPatch<Search> = Partial<Search>

export interface WebSearchUpdateOptions {
  /** `true` 时替换当前历史记录而不是压栈 */
  readonly replace?: boolean
}

/** 路由组件拿到的 search 更新函数 */
export type WebSearchUpdate<Search> = (
  patch: WebSearchPatch<Search> | ((current: Search) => WebSearchPatch<Search>),
  options?: WebSearchUpdateOptions,
) => void

export interface WebSearchSchema<Search = Record<string, string | string[]>> {
  parse(input: URLSearchParams): Search
  /** 可选：navigate / Link 传入结构化 search 时用它序列化 */
  serialize?(search: Search): WebSearchInput
}

export interface WebSearchField<T> {
  readonly parse: (values: readonly string[]) => T
  readonly serialize: (value: T) => readonly string[]
  readonly optional: boolean
  /** 序列化时等于该值就不写进 URL */
  readonly defaultValue?: T
}

/** 声明了 optional: true 且没有 default 的字段，值类型带上 undefined */
export type FieldValue<T, Options> =
  Options extends { readonly optional: true } ? T | undefined : T

export interface WebStringFieldOptions {
  readonly default?: string
  /** 只接受 true：省略即为必填，没有第三种状态 */
  readonly optional?: true
  readonly trim?: boolean
  readonly allowed?: readonly string[]
}

export interface WebNumberFieldOptions {
  readonly default?: number
  readonly optional?: true
  readonly integer?: boolean
  readonly min?: number
  readonly max?: number
}

export interface WebBooleanFieldOptions {
  readonly default?: boolean
  readonly optional?: true
}

export interface WebEnumFieldOptions<Values extends readonly string[]> {
  readonly default?: Values[number]
  readonly optional?: true
}

export interface WebListFieldOptions<T> {
  readonly default?: readonly T[]
  readonly optional?: true
}

interface DefaultableOptions {
  readonly default?: unknown
  readonly optional?: boolean
}

interface FieldRuntime {
  parse(values: readonly string[]): unknown
  serialize(value: unknown): readonly string[]
  readonly optional: boolean
  readonly defaultValue?: unknown
}

function assertDefaultIsNotOptional(label: string, options: DefaultableOptions): void {
  if (options.default !== undefined && options.optional === true) {
    throw new Error(`[web] searchField.${label} 的 default 与 optional 只能二选一`)
  }
}

function assertSingleValue(label: string, values: readonly string[]): string {
  const value = values[0]
  if (value === undefined || values.length > 1) {
    throw new Error(`searchField.${label} 不接受同名参数出现多次`)
  }
  return value
}

function stringField<Options extends WebStringFieldOptions = WebStringFieldOptions>(options?: Options): WebSearchField<FieldValue<string, Options>> {
  const settings: WebStringFieldOptions = options ?? {}
  assertDefaultIsNotOptional('string', settings)

  return {
    parse(values) {
      let value = assertSingleValue('string', values)
      if (settings.trim === true) value = value.trim()
      if (settings.allowed !== undefined && !settings.allowed.includes(value)) {
        throw new Error(`值 "${value}" 不在允许范围 ${settings.allowed.join(' / ')} 内`)
      }
      return value as FieldValue<string, Options>
    },
    serialize: (value) => [value as string],
    optional: settings.optional === true,
    defaultValue: settings.default as FieldValue<string, Options> | undefined,
  }
}

function numberField<Options extends WebNumberFieldOptions = WebNumberFieldOptions>(options?: Options): WebSearchField<FieldValue<number, Options>> {
  const settings: WebNumberFieldOptions = options ?? {}
  assertDefaultIsNotOptional('number', settings)

  return {
    parse(values) {
      const raw = assertSingleValue('number', values)
      if (raw.trim() === '') throw new Error('值不能为空')
      const value = Number(raw)
      if (!Number.isFinite(value)) throw new Error(`值 "${raw}" 不是数字`)
      if (settings.integer === true && !Number.isInteger(value)) {
        throw new Error(`值 "${raw}" 不是整数`)
      }
      if (settings.min !== undefined && value < settings.min) {
        throw new Error(`值 ${value} 小于下限 ${settings.min}`)
      }
      if (settings.max !== undefined && value > settings.max) {
        throw new Error(`值 ${value} 大于上限 ${settings.max}`)
      }
      return value as FieldValue<number, Options>
    },
    serialize: (value) => [String(value)],
    optional: settings.optional === true,
    defaultValue: settings.default as FieldValue<number, Options> | undefined,
  }
}

function booleanField<Options extends WebBooleanFieldOptions = WebBooleanFieldOptions>(options?: Options): WebSearchField<FieldValue<boolean, Options>> {
  const settings: WebBooleanFieldOptions = options ?? {}
  assertDefaultIsNotOptional('boolean', settings)

  return {
    parse(values) {
      const raw = assertSingleValue('boolean', values)
      if (raw === 'true') return true as FieldValue<boolean, Options>
      if (raw === 'false') return false as FieldValue<boolean, Options>
      throw new Error(`值 "${raw}" 只能是 true / false`)
    },
    serialize: (value) => [value === true ? 'true' : 'false'],
    optional: settings.optional === true,
    defaultValue: settings.default as FieldValue<boolean, Options> | undefined,
  }
}

function enumField<const Values extends readonly string[], Options extends WebEnumFieldOptions<Values> = WebEnumFieldOptions<Values>>(values: Values, options?: Options): WebSearchField<FieldValue<Values[number], Options>> {
  const settings: WebEnumFieldOptions<Values> = options ?? {}
  assertDefaultIsNotOptional('enum', settings)

  return {
    parse(input) {
      const value = assertSingleValue('enum', input)
      if (!values.includes(value as Values[number])) {
        throw new Error(`值 "${value}" 不在可选范围 ${values.join(' / ')} 内`)
      }
      return value as FieldValue<Values[number], Options>
    },
    serialize: (value) => [value as Values[number]],
    optional: settings.optional === true,
    defaultValue: settings.default as FieldValue<Values[number], Options> | undefined,
  }
}

function listField<T, Options extends WebListFieldOptions<T> = WebListFieldOptions<T>>(field: WebSearchField<T>, options?: Options): WebSearchField<FieldValue<readonly T[], Options>> {
  const settings: WebListFieldOptions<T> = options ?? {}
  assertDefaultIsNotOptional('list', settings)

  return {
    parse: (values) => values.map((value) => field.parse([value])) as FieldValue<readonly T[], Options>,
    serialize: (value) => (value as readonly T[]).flatMap((item) => field.serialize(item)),
    optional: settings.optional === true,
    defaultValue: settings.default as FieldValue<readonly T[], Options> | undefined,
  }
}

export const searchField = {
  string: stringField,
  number: numberField,
  boolean: booleanField,
  enum: enumField,
  list: listField,
}

type AnySearchField = {
  readonly parse: (values: readonly string[]) => unknown
  readonly serialize: (value: never) => readonly string[]
  readonly optional: boolean
  readonly defaultValue?: unknown
}

export type SearchValueOf<Shape extends Record<string, AnySearchField>> = {
  [K in keyof Shape]: Shape[K] extends WebSearchField<infer T> ? T : never
}

export type SearchOf<Schema> = Schema extends WebSearchSchema<infer Search> ? Search : never

export interface WebSearchDefinition<Shape extends Record<string, AnySearchField>>
  extends WebSearchSchema<SearchValueOf<Shape>> {
  readonly fields: Shape
  /** defineSearch 总会提供序列化，这里收窄成必选 */
  serialize(search: SearchValueOf<Shape>): WebSearchInput
}

function isSameValue(left: unknown, right: unknown): boolean {
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => Object.is(item, right[index]))
  }
  return Object.is(left, right)
}

/**
 * 声明一份 search schema。
 *
 * - 缺省键：有 default 取默认值，optional 取 undefined，两者都没有则解析失败；
 * - 非 list 字段出现多个同名值解析失败，list 按重复键收集；
 * - 未知键丢弃；解析失败的错误信息带字段名。
 */
export function defineSearch<Shape extends Record<string, AnySearchField>>(
  fields: Shape,
): WebSearchDefinition<Shape> {
  const runtime = fields as Record<string, FieldRuntime>

  const schema = {
    fields,
    parse(input: URLSearchParams): SearchValueOf<Shape> {
      const result: Record<string, unknown> = {}

      for (const key of Object.keys(runtime)) {
        const field = runtime[key]
        if (field === undefined) continue

        const values = input.getAll(key)
        if (values.length === 0) {
          if (field.defaultValue !== undefined) {
            result[key] = field.defaultValue
          } else if (field.optional) {
            result[key] = undefined
          } else {
            throw new Error(`[web] search 缺少必填字段 "${key}"`)
          }
          continue
        }

        try {
          result[key] = field.parse(values)
        } catch (cause) {
          const detail = cause instanceof Error ? cause.message : String(cause)
          throw Object.assign(new Error(`[web] search 字段 "${key}" 解析失败：${detail}`), { cause })
        }
      }

      return result as SearchValueOf<Shape>
    },
    serialize(search: SearchValueOf<Shape>): WebSearchInput {
      const record = search as Record<string, unknown>
      const result: Record<string, string | number | boolean | readonly string[]> = {}

      for (const key of Object.keys(runtime)) {
        const field = runtime[key]
        if (field === undefined) continue

        const value = record[key]
        if (value === undefined || value === null) continue
        if (field.defaultValue !== undefined && isSameValue(value, field.defaultValue)) continue

        let values: readonly string[]
        try {
          values = field.serialize(value as never)
        } catch (cause) {
          const detail = cause instanceof Error ? cause.message : String(cause)
          throw Object.assign(new Error(`[web] search 字段 "${key}" 序列化失败：${detail}`), { cause })
        }

        if (values.length === 0) continue
        result[key] = values.length === 1 ? values[0] as string : values
      }

      return result
    },
  }

  return Object.freeze(schema) as WebSearchDefinition<Shape>
}
