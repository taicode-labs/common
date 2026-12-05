import { z } from 'zod'
import { createDocument } from 'zod-openapi'

import { compileRouterSchema, toAccessControls } from '../../design/router.js'
import { SYSTEM_ROUTE_DESCRIPTORS } from '../system-routes/descriptors.js'

import type { AnyRouter, HttpMethod } from '../../design/router.js'
import type { AppIdentity, OpenApiDocument } from '../../design/unit/types.js'
import type { RouterSchema } from '../schema/index.js'
import type { ZodObjectInput, ZodOpenApiObject, ZodOpenApiOperationObject, ZodOpenApiOverrideContext, ZodOpenApiParameters, ZodOpenApiPathsObject, ZodOpenApiResponseObject } from 'zod-openapi'

/**
 * OpenAPI 文档的**纯投影**：身份块 + 路由声明 → 文档对象。
 *
 * 不建 Fastify 实例、不读 env / config、不构造任何单元，构建期因此不需要数据库、Redis
 * 或任何运行期配置。业务路由与系统路由读的是同一份 schema（`compileRouterSchema()`），
 * 运行期注册与文档不会出现两套规则。
 *
 * 装配交给 `zod-openapi`：schemas / parameters / requestBody / responses / components 的
 * 结构与 3.0/3.1 差异由它处理，这里只负责把 `Router` 投影成它的入参形状。
 */

export interface OpenApiSource {
  readonly app: AppIdentity
  readonly routes: readonly AnyRouter[]
}

const STATUS_TEXT: Readonly<Record<number, string>> = {
  200: 'OK',
  201: 'Created',
  400: 'Bad Request',
  500: 'Internal Server Error',
}

/** Fastify 的 `:id` / `:id(\\d+)` → OpenAPI 的 `{id}`；`*` 通配段保留为 `{wildcard}` */
function toOpenApiPath(path: string): string {
  return path.replace(/:([A-Za-z0-9_]+)(?:\([^)]*\))?/g, '{$1}').replace(/\*/g, '{wildcard}')
}

function toResponses(schema: unknown): Record<string, ZodOpenApiResponseObject> {
  if (schema === undefined) {
    return { '200': { description: STATUS_TEXT[200]! } }
  }
  return Object.fromEntries(
    Object.entries(schema as Record<string, z.ZodType>).map(([status, body]) => [
      status,
      {
        description: STATUS_TEXT[Number(status)] ?? '',
        content: { 'application/json': { schema: body } },
      },
    ]),
  )
}

function toOperation(schema: RouterSchema, publicRoute: boolean): ZodOpenApiOperationObject {
  const requestParams: ZodOpenApiParameters = {
    ...(schema.params === undefined ? {} : { path: schema.params as ZodObjectInput }),
    ...(schema.querystring === undefined ? {} : { query: schema.querystring as ZodObjectInput }),
    ...(schema.headers === undefined ? {} : { header: schema.headers as ZodObjectInput }),
  }
  const body = schema.body instanceof z.ZodType ? schema.body : undefined

  return {
    operationId: schema.operationId,
    summary: schema.summary,
    description: schema.description,
    tags: schema.tags === undefined ? undefined : [...schema.tags],
    'x-roles': schema['x-roles'] === undefined ? [] : [...schema['x-roles']],
    // 全局 security 只表达默认值；免登录路由必须显式覆盖成空
    ...(publicRoute ? { security: [] } : {}),
    ...(Object.keys(requestParams).length === 0 ? {} : { requestParams }),
    ...(body === undefined ? {} : { requestBody: { required: !body.isOptional(), content: { 'application/json': { schema: body } } } }),
    responses: toResponses(schema.response),
  }
}

function addOperation(paths: ZodOpenApiPathsObject, method: HttpMethod, path: string, operation: ZodOpenApiOperationObject): void {
  const openApiPath = toOpenApiPath(path)
  const pathItem = (paths[openApiPath] ??= {}) as Record<string, ZodOpenApiOperationObject>
  pathItem[method.toLowerCase()] = operation
}

/**
 * `z.null()` 在 3.0 下会被转成 `{ type: 'string', nullable: true, enum: [null] }`，
 * 类型信息是错的；3.0 没有 null 类型，只能退化成「可空、不限类型」。
 */
function normalizeNull(context: ZodOpenApiOverrideContext): void {
  const { jsonSchema, zodSchema } = context
  if (zodSchema._zod.def.type !== 'null') {
    return
  }
  delete jsonSchema.type
  delete jsonSchema.enum
  jsonSchema.nullable = true
}

/** 只读输入：同一份 `Server` 产出的文档是确定的 */
export function buildOpenApi(source: OpenApiSource): OpenApiDocument {
  const paths: ZodOpenApiPathsObject = {}

  for (const router of source.routes) {
    const definition = router.definition
    const publicRoute = toAccessControls(definition.access).includes('NoLoginRequired')
    addOperation(paths, definition.method, definition.path, toOperation(compileRouterSchema(router) as RouterSchema, publicRoute))
  }

  for (const descriptor of SYSTEM_ROUTE_DESCRIPTORS) {
    addOperation(paths, descriptor.method, descriptor.path, toOperation(descriptor.schema, descriptor.accessControls.includes('NoLoginRequired')))
  }

  const document: ZodOpenApiObject = {
    openapi: '3.0.3',
    info: { title: source.app.title, version: source.app.version },
    'x-service': source.app.service,
    servers: [{ url: '/' }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer' },
      },
    },
    security: [{ bearerAuth: [] }],
    paths,
  }

  return {
    ...createDocument(document, { override: normalizeNull }),
    'x-service': source.app.service,
  } as unknown as OpenApiDocument
}

interface OpenApiSlot {
  readonly source: OpenApiSource
  document?: OpenApiDocument
}

const OPENAPI_SLOT = Symbol.for('taicode/server/openapi')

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
