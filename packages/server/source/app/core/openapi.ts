import scalar from '@scalar/fastify-api-reference'
import swagger from '@fastify/swagger'
import { createJsonSchemaTransform } from 'fastify-type-provider-zod'

import type { FastifyInstance } from 'fastify'

/**
 * core `openapi`（设计 §5.1）——**框架内置、锁定、不可替换/修改**。
 *
 * `@fastify/swagger` + `@scalar/fastify-api-reference`；`/reference` 与 `/reference/openapi.json`；
 * `servers: [{ url: '/' }]`（构建期不依赖 env / DB）；`version` 取 `ServerConfig.version`（必填，无默认）；
 * `securitySchemes.bearerAuth`；`onListen` 打印实际地址。
 */

export const DOC_ROUTE_PREFIX = '/reference'
export const DOC_SPEC_ROUTE = '/reference/openapi.json'
export const OPENAPI_SPEC_VERSION = '3.0.3'

export interface OpenApiCoreOptions {
  title: string
  description: string
  version: string
}

export async function registerOpenApi(app: FastifyInstance, options: OpenApiCoreOptions): Promise<void> {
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

  // 确定性冲刷插件队列：让 swagger / scalar 的插件体在**任何路由注册之前**执行完——
  // @fastify/swagger 经 fastify-plugin 在 root 上挂 `onRoute` 钩子，只有它先就位，
  // 后续 `routers` 阶段注册的路由才会被采集进文档。不得依赖「恰好有 cors 等其它
  // `app.register` 顺带冲刷队列」这种隐式巧合（设计 §5.2 / §10-18）。
  await app.after()

  app.addHook('onListen', () => {
    app.log.info({ docPath: DOC_SPEC_ROUTE }, '[openapi] api reference ready')
  })
}
