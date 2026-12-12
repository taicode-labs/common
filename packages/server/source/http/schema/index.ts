// 接口形状约定出口（`@taicode/common-server` 的 `schema` 部分，由 `source/index.ts` 原样转出）。
//
// 这一层**不是 `core`**：它不含任何运行时机制，也不参与装配——只是给业务仓一组
// 「大家都这么写」的 zod 工厂。判据很简单：
//
// - 需要框架替你**强制**的东西（schema 守卫、validator/serializer、权限目录）在 `core`；
// - 只是「照抄一份省点事」的东西在这里。
//
// 所以业务完全可以不用这里的任何一个函数，自己写 zod schema 不会导致任何机制失效——
// 这也正是它不该待在 `core` 里的原因（`core` 的语义是「不可替换」）。
//
// `responseDataSchema` 不对外：它是 `responseSchema` 内部拼 `200/400/500` 的积木，
// 业务侧永远只需要整条 `responseSchema`——放出来只会让人写出「只有 200 一个键」的半截响应。

export {
  cursorPagingSchema,
  cursorQueryParamsSchema,
  cursorQueryResultSchema,
  fuzzQueryParamsSchema,
  fuzzQueryResultSchema,
  listParamsSchema,
  listResultSchema,
  pagingSchema,
  queryParamsSchema,
  queryResultSchema,
  rangeQueryParamsSchema,
  rangeQueryResultSchema,
  sortSchema,
  statisticQueryParamsSchema,
  statisticQueryResultSchema,
} from './query.js'

export {
  decodeCursor,
  decodeCursorId,
  decodeCursorPayload,
  encodeCursor,
  InvalidCursorError,
  queryCursorPage,
  toCursorPage,
} from './cursor.js'
export type { CursorPayload } from './cursor.js'

export { responseSchema } from './response.js'

export type { QueryParamsSchemaOptions } from './query.js'

export {
  resolveCanSubmit,
  setupCheckRequestSchema,
  setupCheckResultSchema,
  setupCheckSummarySchema,
  setupFieldKindSchema,
  setupFieldOptionSchema,
  setupFieldRuleSchema,
  setupFieldSchema,
  setupIssueSchema,
  setupIssueSeveritySchema,
  setupManifestSchema,
  setupSectionSchema,
} from './setup.js'
