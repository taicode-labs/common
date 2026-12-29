/**
 * 权限操作提取（设计 §5.2）——**框架内置**。
 *
 * **唯一来源是 OpenAPI 文档**：文档里的 `paths` 就是本服务对外的完整操作面。权限目录直接
 * 从文档提取，不再自建第二份路由注册表——两套来源必然漂移。
 *
 * `x-roles` 是**角色 key 数组**（来自 `createRouterSchema({ roles })`），不是角色
 * 声明对象：元数据由 `defineServer({ manifest: { roles } })` 声明一次，与操作目录一起上报。
 */

/** OpenAPI 参数目录项；name 来自完整参数声明，required 保留契约语义。 */
export interface PermissionApiParameter {
  name: string
  location: 'path' | 'query' | 'header' | 'cookie'
  required: boolean
  /** OpenAPI 参数 schema 原样保留，便于权限中心展示变量类型约束。 */
  schema: unknown
}

export interface PermissionApiRequestBody {
  required: boolean
  /** 每种媒体类型对应的完整 schema 与顶层变量定义。 */
  content: PermissionApiContent[]
}

export interface PermissionApiVariable {
  /** 顶层字段名。 */
  name: string
  /** 是否属于 schema 的 required 列表。 */
  required: boolean
  /** 字段自己的 schema；本地 `$ref` 已解析，完整原始文档仍按服务单独保存。 */
  schema: unknown
}

export interface PermissionApiContent {
  contentType: string
  /** OpenAPI schema 原样保留。 */
  schema: unknown
  /** 顶层变量定义；数组 schema 取 items 的顶层变量定义。 */
  variables: PermissionApiVariable[]
}

export interface PermissionApiResponse {
  status: string
  description: string
  content: PermissionApiContent[]
}

/** 单条权限接口：路由、参数、请求体和响应全部来自同一份 OpenAPI。 */
export interface PermissionApi {
  operationId: string
  method: string
  path: string
  summary: string
  description: string
  tags: string[]
  /** 该操作要求的角色 key（`x-roles`）；空 = 不自动绑定 */
  permissions: string[]
  pathParameters: PermissionApiParameter[]
  queryParameters: PermissionApiParameter[]
  headerParameters: PermissionApiParameter[]
  cookieParameters: PermissionApiParameter[]
  requestBody: PermissionApiRequestBody | null
  responses: PermissionApiResponse[]
}

/** 从 OpenAPI 文档提取出的接口目录。 */
export interface PermissionCatalog {
  apis: PermissionApi[]
}

interface OpenApiOperationLike {
  operationId?: string
  summary?: string
  description?: string
  tags?: string[]
  'x-roles'?: unknown
  parameters?: unknown
  requestBody?: unknown
  responses?: unknown
}

interface OpenApiSpecLike {
  paths?: Record<string, Record<string, OpenApiOperationLike | undefined> | undefined>
}

/** 把未知形态的 `x-roles` 归一成角色 key 数组（保序去重、丢弃空值） */
function readPermissionKeys(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return []
  }

  const seen = new Set<string>()
  const keys: string[] = []

  for (const item of value) {
    if (typeof item !== 'string' || item === '' || seen.has(item)) {
      continue
    }
    seen.add(item)
    keys.push(item)
  }

  return keys
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

type SchemaResolver = (value: unknown) => unknown

function resolveLocalReference(root: unknown, ref: string): unknown {
  if (!ref.startsWith('#/')) {
    return undefined
  }

  let current = root
  for (const rawToken of ref.slice(2).split('/')) {
    if (!isRecord(current)) {
      return undefined
    }
    const token = decodeURIComponent(rawToken).replaceAll('~1', '/').replaceAll('~0', '~')
    current = current[token]
  }
  return current
}

function createSchemaResolver(root: unknown): SchemaResolver {
  return (value: unknown): unknown => {
    if (!isRecord(value)) {
      return value
    }

    const ref = readString(value.$ref)
    if (ref === undefined) {
      return value
    }

    const resolved = resolveLocalReference(root, ref)
    if (resolved === undefined) {
      return value
    }

    const siblings = Object.fromEntries(Object.entries(value).filter(([key]) => key !== '$ref'))
    return Object.keys(siblings).length === 0
      ? resolved
      : { ...(isRecord(resolved) ? resolved : {}), ...siblings }
  }
}

function readSchemaVariables(value: unknown, resolveSchema: SchemaResolver, seen: ReadonlySet<unknown> = new Set()): PermissionApiVariable[] {
  const schema = resolveSchema(value)
  if (!isRecord(schema) || seen.has(schema)) {
    return []
  }

  const nextSeen = new Set(seen)
  nextSeen.add(schema)

  if (schema.type === 'array' && schema.items !== undefined) {
    return readSchemaVariables(schema.items, resolveSchema, nextSeen)
  }

  const variables = new Map<string, PermissionApiVariable>()
  const required = new Set(
    Array.isArray(schema.required)
      ? schema.required.filter((item): item is string => typeof item === 'string' && item !== '')
      : [],
  )

  if (isRecord(schema.properties)) {
    for (const [name, propertySchema] of Object.entries(schema.properties)) {
      variables.set(name, {
        name,
        required: required.has(name),
        schema: resolveSchema(propertySchema),
      })
    }
  }

  for (const keyword of ['allOf', 'oneOf', 'anyOf'] as const) {
    const variants = schema[keyword]
    if (!Array.isArray(variants)) continue
    for (const variant of variants) {
      for (const variable of readSchemaVariables(variant, resolveSchema, nextSeen)) {
        variables.set(variable.name, variable)
      }
    }
  }

  return [...variables.values()]
}

function readContent(value: unknown, resolveSchema: SchemaResolver): PermissionApiContent[] {
  if (!isRecord(value)) {
    return []
  }

  const content: PermissionApiContent[] = []
  for (const [contentType, mediaType] of Object.entries(value)) {
    if (!isRecord(mediaType)) {
      continue
    }
    content.push({
      contentType,
      schema: mediaType.schema,
      variables: readSchemaVariables(mediaType.schema, resolveSchema),
    })
  }
  return content
}

function readParameters(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) {
    return []
  }
  return value.filter(isRecord)
}

function readParameterCatalog(pathParameters: readonly Record<string, unknown>[], operationParameters: readonly Record<string, unknown>[], location: PermissionApiParameter['location']): PermissionApiParameter[] {
  const result: PermissionApiParameter[] = []

  for (const parameter of [...pathParameters, ...operationParameters]) {
    if (parameter.in !== location) {
      continue
    }
    const name = readString(parameter.name)
    if (name === undefined) {
      continue
    }
    result.push({
      name,
      location,
      required: parameter.required === true,
      schema: parameter.schema,
    })
  }

  return result
}

function readRequestBody(value: unknown, resolveSchema: SchemaResolver): PermissionApiRequestBody | null {
  if (!isRecord(value)) {
    return null
  }
  return {
    required: value.required === true,
    content: readContent(value.content, resolveSchema),
  }
}

function readResponses(value: unknown, resolveSchema: SchemaResolver): PermissionApiResponse[] {
  if (!isRecord(value)) {
    return []
  }

  return Object.entries(value).map(([status, responseValue]) => {
    const response = isRecord(responseValue) ? responseValue : {}
    return {
      status,
      description: readString(response.description) ?? '',
      content: readContent(response.content, resolveSchema),
    }
  })
}

/**
 * 只做**结构提取**：operationId 去重与稳定排序是对外契约的决定，由 `auth` 在提交前统一做。
 */
export function extractPermissionCatalog(openApiSpec: unknown): PermissionCatalog {
  const spec = (openApiSpec ?? {}) as OpenApiSpecLike
  const apis: PermissionApi[] = []
  const resolveSchema = createSchemaResolver(openApiSpec)

  for (const [path, pathItem] of Object.entries(spec.paths ?? {})) {
    const pathParameters = readParameters((pathItem as { parameters?: unknown } | undefined)?.parameters)

    for (const [method, operation] of Object.entries(pathItem ?? {})) {
      if (!operation?.operationId) {
        continue
      }

      const operationParameters = readParameters(operation.parameters)
      apis.push({
        operationId: operation.operationId,
        method: method.toUpperCase(),
        path,
        summary: operation.summary ?? '',
        description: operation.description ?? '',
        tags: operation.tags ?? [],
        permissions: readPermissionKeys(operation['x-roles']),
        pathParameters: readParameterCatalog(pathParameters, operationParameters, 'path'),
        queryParameters: readParameterCatalog(pathParameters, operationParameters, 'query'),
        headerParameters: readParameterCatalog(pathParameters, operationParameters, 'header'),
        cookieParameters: readParameterCatalog(pathParameters, operationParameters, 'cookie'),
        requestBody: readRequestBody(operation.requestBody, resolveSchema),
        responses: readResponses(operation.responses, resolveSchema),
      })
    }
  }

  return { apis }
}
