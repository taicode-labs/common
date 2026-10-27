import scalar from '@scalar/fastify-api-reference'
import swagger from '@fastify/swagger'
import { createJsonSchemaTransform } from 'fastify-type-provider-zod'

import type { FastifyInstance } from 'fastify'

/**
 * core `openapi`（设计 §5.1）——**框架内置、锁定、不可替换/修改**。
 *
 * `@fastify/swagger` + `@scalar/fastify-api-reference`；`/reference` 与 `/reference/openapi.json`；
 * `servers: [{ url: '/' }]`（构建期不依赖 env / DB）；`version` 取 `ServerConfig.version`；
 * `securitySchemes.bearerAuth`；`onListen` 打印实际地址。
 */

export const DOC_ROUTE_PREFIX = '/reference'
export const DOC_SPEC_ROUTE = '/reference/openapi.json'
export const DEFAULT_VERSION = '0.0.0'
export const OPENAPI_SPEC_VERSION = '3.0.3'

export interface OpenApiCoreOptions {
  title: string
  description: string
  version: string
}

export function registerOpenApi(app: FastifyInstance, options: OpenApiCoreOptions): void {
  app.register(swagger, {
    openapi: {
      openapi: OPENAPI_SPEC_VERSION,
      info: {
        title: options.title,
        description: options.description,
        version: options.version,
      },
      // 构建期不依赖 env / DB（设计 §5.1 / §3.2 规则 A/B）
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

  app.register(scalar, { routePrefix: DOC_ROUTE_PREFIX })

  app.addHook('onListen', () => {
    app.log.info({ docPath: DOC_SPEC_ROUTE }, '[openapi] api reference ready')
  })
}
