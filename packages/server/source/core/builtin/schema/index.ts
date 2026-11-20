import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'

import type { FastifyInstance, FastifySchema } from 'fastify'

/**
 * schema 契约：zod 的 validator / serializer compiler + 路由 schema 守卫 + `routerSchema` 工厂。
 *
 * 守卫强制每条业务路由带齐 `operationId` / `summary` / `description` / `tags` / `x-permissions`，
 * 而 `routerSchema` 是唯一会产出 `x-permissions` 的入口——两者必须同处一份文件。
 */

/** `routerSchema()` 产出的元信息形状（业务路由与系统路由共用） */
export interface RouterSchema extends FastifySchema {
  tags: string[]
  summary: string
  operationId: string
  description: string
  'x-permissions'?: string[]
}

// Declaration-merge hook: downstream services augment this interface with their role-key union.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RouterSchemaTypeRegistry {}

export type BuiltInPermissionKey = 'public' | 'service' | 'banned' | 'frozen'

type ExtendedPermissionItem = RouterSchemaTypeRegistry extends { permissions: infer Permission extends string }
  ? Permission
  : (string & {})

export type RouterPermissionItem = BuiltInPermissionKey | ExtendedPermissionItem

/** 角色 key 数组：映射成 OpenAPI vendor 扩展 `x-permissions` */
export type RouterPermission = readonly RouterPermissionItem[]

interface RouterSchemaInput extends RouterSchema {
  permissions: RouterPermission
}

/**
 * 路由 schema 工厂：四项元信息全部必填，权限声明可为空数组。
 *
 * `permissions` 在这里改名为 `x-permissions`：这是 OpenAPI 的 vendor 扩展位，
 * 文档（`buildOpenApi`）与权限目录都直接读它。
 */
export function routerSchema<T extends RouterSchemaInput>(
  schema: T & RouterSchemaInput,
): Omit<T, 'permissions'> & RouterSchema & { 'x-permissions': string[] } {
  if (!schema.operationId) {
    throw new Error('routerSchema requires operationId')
  }

  const { permissions, ...rest } = schema
  // 拷贝成普通数组：声明的只读性不应带进已生成的 schema
  const result = { ...rest, 'x-permissions': [...permissions] as string[] }
  return result as unknown as Omit<T, 'permissions'> & RouterSchema & { 'x-permissions': string[] }
}

/** 装配 zod 的 validator / serializer compiler（与 `registerSchemaContract` 的守卫职责分开） */
export function registerSchemaCompilers(app: FastifyInstance): void {
  type ValidatorCompiler = Parameters<FastifyInstance['setValidatorCompiler']>[0]
  type SerializerCompiler = Parameters<FastifyInstance['setSerializerCompiler']>[0]

  app.setValidatorCompiler(validatorCompiler as unknown as ValidatorCompiler)
  app.setSerializerCompiler(serializerCompiler as unknown as SerializerCompiler)
}

const REQUIRED_SCHEMA_FIELDS = ['operationId', 'summary', 'description', 'tags', 'x-permissions'] as const

const NON_OPERATION_METHODS: ReadonlySet<string> = new Set(['HEAD', 'OPTIONS'])

type SchemaWithMeta = FastifySchema & Partial<Record<(typeof REQUIRED_SCHEMA_FIELDS)[number], unknown>>

/** 所有业务路由必须在注册处带齐 schema 元信息；`HEAD` / `OPTIONS` 是结构方法，跳过 */
export function installRouteSchemaGuard(app: FastifyInstance): void {
  app.addHook('onRoute', (routeOptions) => {
    const methods = Array.isArray(routeOptions.method) ? routeOptions.method : [routeOptions.method]
    if (methods.every((method) => NON_OPERATION_METHODS.has(method))) {
      return
    }

    const schema = routeOptions.schema as SchemaWithMeta | undefined
    const missing = REQUIRED_SCHEMA_FIELDS.filter((field) => {
      const value = schema?.[field]
      if (value === undefined || value === null) {
        return true
      }
      if (Array.isArray(value)) {
        return field === 'x-permissions' ? false : value.length === 0
      }
      return value === ''
    })

    const permissionValue = schema?.['x-permissions']
    const permissionShapeError = missing.length === 0 && !Array.isArray(permissionValue)

    if (missing.length > 0 || permissionShapeError) {
      const missingText = missing.length > 0 ? missing.join(' / schema.') : ''
      const permissionShapeText = permissionShapeError ? 'schema.x-permissions 不是数组' : ''
      const reason = [missingText ? `缺少 schema.${missingText}` : '', permissionShapeText].filter(Boolean).join('；')

      throw new Error(
        `[schema] 路由 ${methods.join(',')} ${routeOptions.url} ${reason}：` +
          '所有业务路由都必须用 `routerSchema({ operationId, summary, description, tags, permissions, ... })` 声明',
      )
    }
  })
}
