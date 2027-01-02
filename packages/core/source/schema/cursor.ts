// 游标编解码：把「下一批从哪里开始」压成不透明字符串，避免把内部排序字段
// 直接暴露成接口契约。业务只需要 encode 最后一条记录、再 decode 回请求即可。

/** 游标载荷只允许标量；典型内容是唯一键及其排序值。 */
export type CursorPayload = Readonly<Record<string, string | number>>

/** 游标无法解析时抛出，业务层应转换成 400 而不是 500。 */
export class InvalidCursorError extends Error {
  constructor() {
    super('INVALID_CURSOR')
    this.name = 'InvalidCursorError'
  }
}

function isCursorPayload(value: unknown): value is Record<string, string | number> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  return Object.values(value).every(item => typeof item === 'string' || typeof item === 'number')
}

/** 把载荷编码成 base64url 字符串；同一载荷的编码结果稳定可比较。 */
export function encodeCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
}

/** 解码游标；空串、非 base64url、非对象或值类型不合法时抛 `InvalidCursorError`。 */
export function decodeCursor(cursor: string): CursorPayload {
  if (cursor.length === 0) throw new InvalidCursorError()

  try {
    const decoded = Buffer.from(cursor, 'base64url').toString('utf8')
    const parsed: unknown = JSON.parse(decoded)
    if (!isCursorPayload(parsed)) throw new InvalidCursorError()
    return parsed
  } catch (cause) {
    if (cause instanceof InvalidCursorError) throw cause
    throw new InvalidCursorError()
  }
}

/**
 * 解码游标；非法游标返回 `null`，由业务转成 400。
 *
 * 与 `decodeCursorId` 的区别是保留完整载荷，适合需要排序键的服务，
 * 例如 `{ createdTime, id }` 的键值游标。
 */
export function decodeCursorPayload(cursor: string): CursorPayload | null {
  try {
    return decodeCursor(cursor)
  } catch (cause) {
    if (cause instanceof InvalidCursorError) return null
    throw cause
  }
}

/**
 * 解出游标里的唯一键；非法或缺失返回 `null`，由调用方转成 400。
 *
 * 游标只承载定位信息，这里刻意只认 `id`。
 */
export function decodeCursorId(cursor: string): string | null {
  const id = decodeCursorPayload(cursor)?.id
  return typeof id === 'string' && id.length > 0 ? id : null
}

/** 游标分页的行必须带唯一键 `id`，用于生成下一批游标。 */
export type CursorRow = { readonly id: string }

/** 统一的分页结果：`next` 为 `null` 表示没有下一批。 */
export type CursorPage<T> = { list: T[], next: string | null }

type CursorPayloadGetter<T> = (row: T) => CursorPayload

type CursorFetchPage<T> = (take: number) => Promise<readonly T[]>

/**
 * 把「多取一条」的结果切成一批数据 + 下一批游标。
 *
 * `rows` 必须最多是 `size + 1` 条：多出来的那一条只用于判断是否还有下一批，
 * 不返回给调用方。业务不要自己重复这段切片/编码逻辑。
 */
export function toCursorPage<T extends CursorRow>(rows: readonly T[], size: number, getCursorPayload: CursorPayloadGetter<T> = row => ({ id: row.id })): CursorPage<T> {
  const hasMore = rows.length > size
  const list = hasMore ? rows.slice(0, size) : [...rows]
  const last = list.at(-1)

  return {
    list,
    next: hasMore && last ? encodeCursor(getCursorPayload(last)) : null,
  }
}

/**
 * 游标分页的统一下句柄：业务只提供「按 take 查一批」的函数。
 *
 * `fetchPage` 拿到的 `take` 已经包含探测用的那一条，调用方原样传给查询即可，
 * 不要自己再加一。切片、`hasMore` 判断和游标编码都由这里完成。
 */
export async function queryCursorPage<T extends CursorRow>(fetchPage: CursorFetchPage<T>, size: number, getCursorPayload?: CursorPayloadGetter<T>): Promise<CursorPage<T>> {
  const rows = await fetchPage(size + 1)
  return toCursorPage(rows, size, getCursorPayload)
}
