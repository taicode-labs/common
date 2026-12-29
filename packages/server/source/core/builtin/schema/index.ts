import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'

import type { FastifyInstance, FastifySchema } from 'fastify'

/**
 * schema 契约：zod 的 validator / serializer compiler + 路由 schema 守卫 + `createRouterSchema` 工厂。
 *
 * 守卫强制每条业务路由带齐 `operationId` / `summary` / `description` / `tags` / `x-roles`，
 * 而 `createRouterSchema` 是唯一会产出 `x-roles` 的入口——两者必须同处一份文件。
 */

/** `createRouterSchema()` 产出的元信息形状（业务路由与系统路由共用） */
export interface RouterSchema extends FastifySchema {
  tags: string[]
  summary: string
  operationId: string
  description: string
  'x-roles'?: string[]
}

/**
 * Declaration-merge hook：应用用 `declare module '@taicode/common-server'` 扩展这个接口，
 * 把自己服务角色 key 的联合交给框架（`roles`），`access.roles` 与
 * `defineServer({ manifest: { roles } })` 里写错 key 就会在编译期报错。
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RouterSchemaTypeRegistry {}

/**
 * 平台内置角色 key：**跨服务通用**，任何服务都可以直接引用，不带服务命名空间。
 *
 * - `super-admin`：全权限（权限中心维护内置角色 `超级管理员`，注册操作时自动绑定全量目录）；
 * - `public`：所有已登录用户（全局角色）；
 * - `service`：服务间调用；
 * - `banned`：账号被封禁；
 * - `frozen`：账号欠费。
 *
 * 服务自己的角色必须使用 `<service>/<role>` 形式（见 `assertRoleKey`），
 * 否则 notice 的 `admin` 与 release 的 `admin` 会落到同一个角色上。
 */
export const BUILT_IN_ROLE_KEYS = ['super-admin', 'public', 'service', 'banned', 'frozen'] as const

export type BuiltInRoleKey = (typeof BUILT_IN_ROLE_KEYS)[number]

/** 服务私有角色 key：`<service>/<role>`，service 必须与 `defineServer({ manifest: { identity: { service } } })` 一致 */
export type ServiceScopedRoleKey<Service extends string = string> = `${Service}/${string}`

const SERVICE_ROLE_KEY_PATTERN = /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9._-]*$/

export function isBuiltInRoleKey(key: string): key is BuiltInRoleKey {
  return (BUILT_IN_ROLE_KEYS as readonly string[]).includes(key)
}

export function isServiceScopedRoleKey(key: string): key is ServiceScopedRoleKey {
  return SERVICE_ROLE_KEY_PATTERN.test(key)
}

/**
 * 角色 key 的唯一校验点：内置 key 或**本服务命名空间**下的 `<service>/<role>`。
 *
 * 校验发生在 `defineServer`（`manifest.roles` 与路由 `access.roles` 两处），所以写错的 key
 * 在启动/导入阶段就报错，而不是被权限中心静默跳过后只剩 super-admin 能访问。
 */
export function isRoleKeyForService(service: string, key: string): boolean {
  if (isBuiltInRoleKey(key)) {
    return true
  }

  const prefix = `${service}/`
  return isServiceScopedRoleKey(key) && key.startsWith(prefix) && key.length > prefix.length
}

export function assertRoleKey(service: string, key: string, source: string): void {
  if (isRoleKeyForService(service, key)) {
    return
  }

  throw new Error(
    `[roles] ${source} 的角色 key "${key}" 不合法：` +
      `必须是平台内置 key（${BUILT_IN_ROLE_KEYS.join(' / ')}）或本服务命名空间 "${service}/<role>"`,
  )
}

type ExtendedRoleKey = RouterSchemaTypeRegistry extends { roles: infer Role extends string }
  ? Role extends ServiceScopedRoleKey
    ? Role
    : never
  : ServiceScopedRoleKey

export type RouterRoleKey = BuiltInRoleKey | ExtendedRoleKey

/** 角色 key 数组：映射成 OpenAPI vendor 扩展 `x-roles` */
export type RouterRoles = readonly RouterRoleKey[]

interface RouterSchemaInput extends RouterSchema {
  roles: RouterRoles
}

/**
 * 路由 schema 工厂：四项元信息全部必填，角色声明可为空数组。
 *
 * `roles` 在这里改名为 `x-roles`：这是 OpenAPI 的 vendor 扩展位，文档（`buildOpenApi`）
 * 与权限目录都直接读它。用 `roles` 而不是 `permissions`，是为了和路由的 `access.roles`、
 * `defineServer({ manifest: { roles } })` 以及 `RouterSchemaTypeRegistry.roles` 用同一个词。
 */
export function createRouterSchema<T extends RouterSchemaInput>(
  schema: T & RouterSchemaInput,
): Omit<T, 'roles'> & RouterSchema & { 'x-roles': string[] } {
  if (!schema.operationId) {
    throw new Error('createRouterSchema requires operationId')
  }

  const { roles, ...rest } = schema
  // 拷贝成普通数组：声明的只读性不应带进已生成的 schema
  const result = { ...rest, 'x-roles': [...roles] as string[] }
  return result as unknown as Omit<T, 'roles'> & RouterSchema & { 'x-roles': string[] }
}

/** 装配 zod 的 validator / serializer compiler（与 `registerSchemaContract` 的守卫职责分开） */
export function registerSchemaCompilers(app: FastifyInstance): void {
  type ValidatorCompiler = Parameters<FastifyInstance['setValidatorCompiler']>[0]
  type SerializerCompiler = Parameters<FastifyInstance['setSerializerCompiler']>[0]

  app.setValidatorCompiler(validatorCompiler as unknown as ValidatorCompiler)
  app.setSerializerCompiler(serializerCompiler as unknown as SerializerCompiler)
}

const REQUIRED_SCHEMA_FIELDS = ['operationId', 'summary', 'description', 'tags', 'x-roles'] as const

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
        return field === 'x-roles' ? false : value.length === 0
      }
      return value === ''
    })

    const permissionValue = schema?.['x-roles']
    const permissionShapeError = missing.length === 0 && !Array.isArray(permissionValue)

    if (missing.length > 0 || permissionShapeError) {
      const missingText = missing.length > 0 ? missing.join(' / schema.') : ''
      const permissionShapeText = permissionShapeError ? 'schema.x-roles 不是数组' : ''
      const reason = [missingText ? `缺少 schema.${missingText}` : '', permissionShapeText].filter(Boolean).join('；')

      throw new Error(
        `[schema] 路由 ${methods.join(',')} ${routeOptions.url} ${reason}：` +
          '所有业务路由都必须用 `createRouterSchema({ operationId, summary, description, tags, roles, ... })` 声明',
      )
    }
  })
}
