import { z } from 'zod'

import { routerSchema } from '../schema/index.js'

import type { HttpMethod } from '../../design/router.js'
import type { FastifySchema } from 'fastify'

/**
 * 系统路由的**静态描述**：方法 / 路径 / schema。
 *
 * 运行期注册（`index.ts`）与 OpenAPI 文档（`builtin/openapi`）都从这份描述读，
 * 所以系统路由与业务路由在文档里是同一套投影，不存在「运行期有、文档没有」的端点。
 */

function successEnvelope<T extends z.ZodType>(data: T): z.ZodObject<{ status: z.ZodEnum<{ SUCCESS: 'SUCCESS' }>; message: z.ZodString; data: T }> {
  return z.object({
    status: z.enum(['SUCCESS']),
    message: z.string(),
    data,
  })
}

function errorEnvelope(): z.ZodObject<{ status: z.ZodString; message: z.ZodString; data: z.ZodNull }> {
  return z.object({
    status: z.string(),
    message: z.string(),
    data: z.null(),
  })
}

function responseEnvelopeSchema<T extends z.ZodType>(data: T) {
  return {
    200: successEnvelope(data),
    400: errorEnvelope(),
    500: errorEnvelope(),
  }
}

export const RootSchema = routerSchema({
  operationId: 'getRoot',
  summary: '根路由',
  tags: ['系统'],
  description: '服务可用性检查（无需认证）',
  permissions: [],
  response: responseEnvelopeSchema(z.string()),
})

export const HealthCheckSchema = routerSchema({
  operationId: 'healthCheck',
  summary: '健康检查',
  tags: ['系统'],
  description: '检查服务及其依赖是否正常运行（无需认证，用于 k8s readiness/liveness probe）',
  permissions: [],
  response: responseEnvelopeSchema(z.object({ healthy: z.boolean().describe('服务是否健康') })),
})

export const SystemHealthCheckSchema = routerSchema({
  operationId: 'systemHealthCheck',
  summary: '健康检查（API）',
  tags: ['系统'],
  description: '检查服务及其依赖是否正常运行（API 调用版）',
  permissions: [],
  response: responseEnvelopeSchema(z.object({ healthy: z.boolean().describe('服务是否健康') })),
})

export const SystemInfoSchema = routerSchema({
  operationId: 'getSystemInfo',
  summary: '获取系统信息',
  tags: ['系统'],
  description: '获取系统版本、运行时配置等信息（无需认证）',
  permissions: [],
  response: responseEnvelopeSchema(
    z.object({
      version: z
        .object({
          app: z.string().describe('应用版本'),
          name: z.string().describe('应用名称（`identity.service`）'),
          title: z.string().describe('应用标题（`identity.title`）'),
          node: z.string().describe('Node.js 版本'),
          platform: z.string().describe('运行平台'),
          buildTime: z.string().optional().describe('构建时间'),
          gitCommit: z.string().optional().describe('Git 提交哈希'),
        })
        .describe('版本信息'),
      runtime: z
        .object({
          serverUrl: z.string().nullable().describe('服务公网地址'),
          cookieNames: z.array(z.string()).describe('Cookie 名称列表（取自已加载配置的 `server.cookieNames`）'),
        })
        .describe('运行时配置'),
    }),
  ),
})

export const OpenApiSpecSchema = routerSchema({
  operationId: 'getOpenApiDocument',
  summary: '获取 OpenAPI 文档',
  tags: ['系统'],
  description: '返回本服务的 OpenAPI 文档（无需认证，原样返回、不套响应信封）',
  permissions: [],
  response: {
    200: z.unknown(),
  },
})

export interface SystemRouteDescriptor {
  readonly method: HttpMethod
  readonly path: string
  readonly schema: FastifySchema
}

export const SYSTEM_ROUTE_DESCRIPTORS: readonly SystemRouteDescriptor[] = [
  { method: 'GET', path: '/', schema: RootSchema },
  { method: 'GET', path: '/health', schema: HealthCheckSchema },
  { method: 'GET', path: '/system/openapi', schema: OpenApiSpecSchema },
  { method: 'POST', path: '/system/health', schema: SystemHealthCheckSchema },
  { method: 'POST', path: '/system/info', schema: SystemInfoSchema },
]
