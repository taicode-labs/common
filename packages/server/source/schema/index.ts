import { FastifySchema } from 'fastify'
import { z, ZodEnum, ZodType } from 'zod'
import { serviceError, userError } from '@helpers/error'

export function queryResultSchema<T extends ZodType>(t: T) {
  return z.object({
    total: z.number(),
    list: z.array(t)
  })
}

export function queryResponseSchema<T extends ZodType>(t: T) {
  return responseSchema(queryResultSchema(t))
}

export function listResponseSchema<T extends ZodType>(t: T) {
  return queryResponseSchema(t)
}

export function pagingSchema() {
  return z.object({
    size: z.number().max(100),
    index: z.number().min(1)
  })
}

export function sortSchema<T extends ZodEnum<[string, ...string[]]>>(t: T) {
  return z.array(z.object({
    key: t,
    order: z.enum(['ASC', 'DESC'])
  }))
}

export function queryBodySchema<F extends ZodType, E extends ZodEnum<[string, ...string[]]>>(f: F, e?: E) {
  return z.object({
    filter: f,
    paging: pagingSchema(),
    sort: e ? sortSchema(e) : z.undefined(),
    // range: z.tuple([z.string().date(), z.string().date()]).optional(),
  })
}

export function fuzzQueryBodySchema<F extends ZodType>(f: F) {
  return z.object({
    filter: f,
    paging: pagingSchema()
  })
}

const SuccessResponseSchema = z.object({
  data: z.unknown(),
  message: z.string(),
  status: z.enum(['SUCCESS']),
})

export type SuccessResponse = z.TypeOf<typeof SuccessResponseSchema>

export const UserErrorSchema = z.enum(userError)
export const ServiceErrorSchema = z.enum(serviceError)

/**
 * 为什么 responseSchema 的 status 只能是 SUCCESS
 * 在 RouteHandler 中，任何错误只能通过 throw UserErrorResponse 来抛出，这么做有以下好处：
 * 1. 足够小的接口可以限制 RouteHandler 实现更加一致
 * 2. throw UserErrorResponse 可以更好的跟踪错误调用栈
 */
export function responseSchema<T extends ZodType>(t: T) {
  const successSchema = z.object({
    ...SuccessResponseSchema.shape,
    data: t,
  })
  const userErrorSchema = z.object({
    message: z.string(),
    status: UserErrorSchema,
  })
  const serviceErrorSchema = z.object({
    message: z.string(),
    status: ServiceErrorSchema,
  })

  return {
    '2XX': successSchema,
    '4XX': userErrorSchema,
    '5XX': serviceErrorSchema,
  } as const
}

export function routerSchema<T extends FastifySchema>(schema: T & { operationId: string }): T {
  return {
    ...schema
  } satisfies FastifySchema
}

export type ResponseData = z.TypeOf<ReturnType<typeof responseSchema>['2XX']>
