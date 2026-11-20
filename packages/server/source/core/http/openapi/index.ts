import swagger from '@fastify/swagger'
import { createJsonSchemaTransform } from 'fastify-type-provider-zod'

import type { FastifyInstance } from 'fastify'

const OPENAPI_SPEC_VERSION = '3.0.3'

export interface OpenApiOptions {
  title: string
  version: string
}

/**
 * 只做文档生成：`@fastify/swagger` 动态模式，不注册任何 HTTP 路由。
 *
 * `servers` 固定 `/`：构建期不依赖 env / DB。
 */
export async function registerOpenApi(app: FastifyInstance, options: OpenApiOptions): Promise<void> {
  await app.register(swagger, {
    openapi: {
      openapi: OPENAPI_SPEC_VERSION,
      info: {
        title: options.title,
        version: options.version,
      },
      servers: [{ url: '/' }],
      components: {
        securitySchemes: {
          bearerAuth: { type: 'http', scheme: 'bearer' },
        },
      },
      security: [{ bearerAuth: [] }],
    },
    transform: createJsonSchemaTransform({ skipList: [] }),
  })

  // 确定性冲刷插件队列：swagger 的 root `onRoute` 必须在任何路由注册之前就位
  await app.after()
}
