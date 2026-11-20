import { z } from 'zod'

import { compileRouterSchema } from '../../design/router.js'
import { SYSTEM_ROUTE_DESCRIPTORS } from '../system-routes/descriptors.js'

import type { AnyRouter } from '../../design/router.js'
import type { AppIdentity, OpenApiDocument } from '../../design/unit/types.js'
import type { FastifySchema } from 'fastify'

/**
 * OpenAPI 文档的**纯投影**：身份块 + 路由声明 → 文档对象。
 *
 * 不建 Fastify 实例、不读 env / config、不构造任何单元，构建期因此不需要数据库、Redis
 * 或任何运行期配置。业务路由与系统路由读的是同一份 schema（`compileRouterSchema()`），
 * 运行期注册与文档不会出现两套规则。
 */

export interface OpenApiSource {
  readonly app: AppIdentity
  readonly routes: readonly AnyRouter[]
}

type JsonSchema = Record<string, unknown>
type OperationObject = Record<string, unknown>
type OpenApiParameter = Record<string, unknown>

interface RouteSchema extends FastifySchema {
  operationId?: string
  summary?: string
  description?: string
  tags?: readonly string[]
  'x-permissions'?: readonly string[]
}

const OPENAPI_VERSION = '3.0.3'

const STATUS_TEXT: Readonly<Record<number, string>> = {
  200: 'OK',
  201: 'Created',
  400: 'Bad Request',
  500: 'Internal Server Error',
}

function toJsonSchema(schema: z.ZodType, io: 'input' | 'output'): JsonSchema {
  // `target: 'openapi-3.0'` 负责 nullable / exclusiveMinimum 等 3.0 与 JSON Schema 的差异
  const json = z.toJSONSchema(schema, { target: 'openapi-3.0', io, reused: 'inline' }) as JsonSchema
  // OpenAPI 3.0 文档里不出现 `$schema`
  delete json.$schema
  return json
}

/** Fastify 的 `:id` → OpenAPI 的 `{id}`；`*` 通配段保留为 `{wildcard}` */
function toOpenApiPath(path: string): string {
  return path.replace(/:([A-Za-z0-9_]+)/g, '{$1}').replace(/\*/g, '{wildcard}')
}

function pathParameterNames(path: string): string[] {
  return [...path.matchAll(/:([A-Za-z0-9_]+)/g)].map((match) => match[1]!)
}

function objectShape(schema: unknown): Record<string, z.ZodType> | undefined {
  return schema instanceof z.ZodObject ? (schema.shape as Record<string, z.ZodType>) : undefined
}

function toParameter(name: string, location: 'path' | 'query' | 'header', schema: z.ZodType, required: boolean): OpenApiParameter {
  const json = toJsonSchema(schema, 'input')
  const description = schema.description ?? (typeof json.description === 'string' ? json.description : undefined)
  delete json.description

  return {
    name,
    in: location,
    required,
    schema: json,
    ...(description === undefined ? {} : { description }),
  }
}

function pathParameters(path: string, schema: unknown): OpenApiParameter[] {
  const shape = objectShape(schema)
  return pathParameterNames(path).map((name) => {
    const field = shape?.[name]
    return field === undefined
      ? { name, in: 'path', required: true, schema: { type: 'string' } }
      : toParameter(name, 'path', field, true)
  })
}

function objectParameters(schema: unknown, location: 'query' | 'header', unit: string): OpenApiParameter[] {
  if (schema === undefined) {
    return []
  }
  const shape = objectShape(schema)
  if (shape === undefined) {
    throw new Error(`[openapi] ${unit} 必须是 z.object：OpenAPI 的 ${location} 参数按字段展开`)
  }
  return Object.entries(shape).map(([name, field]) => toParameter(name, location, field, !field.isOptional()))
}

function requestBody(schema: unknown): Record<string, unknown> | undefined {
  if (!(schema instanceof z.ZodType)) {
    return undefined
  }
  return {
    required: !schema.isOptional(),
    content: { 'application/json': { schema: toJsonSchema(schema, 'input') } },
  }
}

function responses(schema: unknown): Record<string, unknown> {
  if (schema === undefined) {
    return { '200': { description: STATUS_TEXT[200] } }
  }
  return Object.fromEntries(
    Object.entries(schema as Record<string, z.ZodType>).map(([status, body]) => [
      status,
      {
        description: STATUS_TEXT[Number(status)] ?? '',
        content: { 'application/json': { schema: toJsonSchema(body, 'output') } },
      },
    ]),
  )
}

function toOperation(schema: RouteSchema, path: string): OperationObject {
  const parameters = [
    ...pathParameters(path, schema.params),
    ...objectParameters(schema.querystring, 'query', `${schema.operationId ?? path} 的 querystring`),
    ...objectParameters(schema.headers, 'header', `${schema.operationId ?? path} 的 headers`),
  ]
  const body = requestBody(schema.body)

  return {
    operationId: schema.operationId,
    summary: schema.summary,
    description: schema.description,
    tags: schema.tags,
    'x-permissions': schema['x-permissions'] ?? [],
    ...(parameters.length === 0 ? {} : { parameters }),
    ...(body === undefined ? {} : { requestBody: body }),
    responses: responses(schema.response),
  }
}

function addOperation(paths: Record<string, Record<string, OperationObject>>, method: string, path: string, operation: OperationObject): void {
  const openApiPath = toOpenApiPath(path)
  paths[openApiPath] ??= {}
  paths[openApiPath]![method.toLowerCase()] = operation
}

/** 只读输入：同一份 `Server` 产出的文档是确定的 */
export function buildOpenApi(source: OpenApiSource): OpenApiDocument {
  const paths: Record<string, Record<string, OperationObject>> = {}

  for (const router of source.routes) {
    const definition = router.definition
    addOperation(paths, definition.method, definition.path, toOperation(compileRouterSchema(router) as RouteSchema, definition.path))
  }

  for (const descriptor of SYSTEM_ROUTE_DESCRIPTORS) {
    addOperation(paths, descriptor.method, descriptor.path, toOperation(descriptor.schema as RouteSchema, descriptor.path))
  }

  return {
    openapi: OPENAPI_VERSION,
    info: { title: source.app.title, version: source.app.version },
    servers: [{ url: '/' }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer' },
      },
    },
    security: [{ bearerAuth: [] }],
    paths,
  }
}

interface OpenApiSlot {
  readonly source: OpenApiSource
  document?: OpenApiDocument
}

const OPENAPI_SLOT = Symbol.for('taicode.server/openapi')

/**
 * 把文档来源挂到实例上（Symbol 键，**不进公共契约**）。
 *
 * 运行期 `/system/openapi` 与 auth 的权限目录读的都是这里的同一份文档，所以不再需要
 * `app.swagger()`，文档也不再依赖「装配完成后 Fastify 才能回答」这个时序。
 */
export function attachOpenApiSource(app: unknown, source: OpenApiSource): void {
  Object.defineProperty(app, OPENAPI_SLOT, { value: { source } satisfies OpenApiSlot, enumerable: false, configurable: true })
}

/** 首次读取时构建并缓存；没有挂载时返回 `undefined`（文档路径未装配） */
export function readOpenApiDocument(app: unknown): OpenApiDocument | undefined {
  const slot = (app as Record<symbol, OpenApiSlot | undefined> | undefined)?.[OPENAPI_SLOT]
  if (slot === undefined) {
    return undefined
  }
  slot.document ??= buildOpenApi(slot.source)
  return slot.document
}
