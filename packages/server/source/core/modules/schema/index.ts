import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'

import type { FastifyInstance, FastifySchema } from 'fastify'

/**
 * core `schema`（设计 §5.1）——**框架内置、锁定、不可替换/修改**。
 *
 * 两部分（都参与装配，没有第三部分）：
 * 1. `registerSchema`：装配 `fastify-type-provider-zod` 的 validator / serializer compiler；
 * 2. `installRouteSchemaGuard`：**强制每条路由声明 schema**（`operationId` / `summary` /
 *    `description` / `tags` / `x-permissions` 缺一即启动失败）。
 *
 * 业务侧的工厂不在这个目录：路由声明契约（`routerSchema` + 权限类型）在同目录的
 * `router-schema.js`——它是守卫的对偶（守卫要 `x-permissions`，只有 `routerSchema` 产出它）；
 * 而查询 / 信封形状只是约定、不需要框架强制，放在 `source/schema/`。
 */
export function registerSchema(app: FastifyInstance): void {
  type ValidatorCompiler = Parameters<FastifyInstance['setValidatorCompiler']>[0]
  type SerializerCompiler = Parameters<FastifyInstance['setSerializerCompiler']>[0]

  app.setValidatorCompiler(validatorCompiler as unknown as ValidatorCompiler)
  app.setSerializerCompiler(serializerCompiler as unknown as SerializerCompiler)
}

/** 每条路由必须声明的 schema 字段（与权限目录同源：OpenAPI 文档就是权限目录的唯一来源） */
const REQUIRED_SCHEMA_FIELDS = ['operationId', 'summary', 'description', 'tags', 'x-permissions'] as const

/**
 * 被排除在外的**方法**（结构事实，不是路由声明）。
 *
 * - `HEAD`：Fastify 为 GET 自动派生，schema 与 GET 完全相同，重复校验无意义；
 * - `OPTIONS`：CORS 预检（`@fastify/cors` 注册的 `OPTIONS *`），永远不是业务操作。
 */
const NON_OPERATION_METHODS: ReadonlySet<string> = new Set(['HEAD', 'OPTIONS'])

type SchemaWithMeta = FastifySchema & Partial<Record<(typeof REQUIRED_SCHEMA_FIELDS)[number], unknown>>

/**
 * 强制所有业务路由提供 schema（**注册处即失败**，不给「先跑起来再补」的口子）。
 *
 * 为什么必须硬性：
 *
 * - OpenAPI 文档是**权限目录的唯一来源**（`auth` 的权限自注册直接读文档）。一条路由没
 *   `operationId`，它就在权限系统里**不存在**——表现为「接口永远判不过」，且没有任何报错。
 *   这种失败必须发生在启动期，不能留到线上。
 * - `summary` / `description` / `tags` 是文档可读性的下限；没有它们的文档等于没有文档。
 *
 * ## 为什么没有「声明一个标记就不检查」的入口
 *
 * 守卫要防的就是「路由活着、权限系统里却没有」。任何**按路由声明**的布尔值能放宽它，
 * 都等于把这个洞重新打开，而且是**显式地**打开——比遗漏更危险，因为它看起来像设计。
 *
 * 所以只有两类被排除，且全是方法级的结构事实，路由无法参与决定：
 * `HEAD`（GET 自动派生）与 `OPTIONS`（CORS 预检）。
 *
 * 也没有「不进文档」的隐藏开关：文档就是权限目录，两者不能有分歧。
 */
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
        // `x-permissions: []` 表示显式声明「不自动绑定任何角色」，是合法输入。
        return field === 'x-permissions' ? false : value.length === 0
      }
      return value === ''
    })

    const permissionValue = schema?.['x-permissions']
    const permissionShapeError = missing.length === 0 && !Array.isArray(permissionValue)

    if (missing.length > 0 || permissionShapeError) {
      const missingText = missing.length > 0 ? missing.join(' / schema.') : ''
      const permissionShapeText = permissionShapeError ? 'schema.x-permissions 不是数组' : ''
      const reason = [
        missingText ? `缺少 schema.${missingText}` : '',
        permissionShapeText,
      ].filter(Boolean).join('；')

      throw new Error(
        `[schema] 路由 ${methods.join(',')} ${routeOptions.url} ${reason}：` +
          '所有业务路由都必须用 `routerSchema({ operationId, summary, description, tags, permissions, ... })` 声明，' +
          '权限目录直接由 OpenAPI 文档生成，未声明的路由在权限系统里不存在',
      )
    }
  })
}

export * from './router-schema.js'
