import swagger from '@fastify/swagger'
import { createJsonSchemaTransform } from 'fastify-type-provider-zod'

import type { FastifyInstance } from 'fastify'

/**
 * core `openapi`（设计 §5.1）——**框架内置、锁定、不可替换/修改**。
 *
 * 只做**文档生成**：`@fastify/swagger` 动态模式（不注册任何 HTTP 路由），`servers: [{ url: '/' }]`
 * （构建期不依赖 env / DB）、`version` 取 `app.version`（必填，无默认）、`securitySchemes.bearerAuth`。
 *
 * 文档的**出口**在系统路由里（`GET /system/openapi`，见 `core/modules/system-routes`）：
 * 文档是服务的一部分元信息，不该单独占一个顶层前缀；也不再需要 UI——
 * `@scalar/fastify-api-reference` 已移除，各仓 console 用自己的 api-gen 消费 spec。
 */

/**
 * 文档出口路径（系统路由之一；`NoLoginRequired`）。
 *
 * `system-routes` 从这里取路径，保证「文档生成」与「文档出口」不会各写一份字符串。
 */
export const OPENAPI_ROUTE_PATH = '/system/openapi'

/** OpenAPI 规范版本（固定，不可配置） */
const OPENAPI_SPEC_VERSION = '3.0.3'

export interface OpenApiCoreOptions {
  title: string
  version: string
}

export async function registerOpenApi(app: FastifyInstance, options: OpenApiCoreOptions): Promise<void> {
  await app.register(swagger, {
    openapi: {
      openapi: OPENAPI_SPEC_VERSION,
      info: {
        title: options.title,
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

  // 确定性冲刷插件队列：让 swagger 的 root `onRoute` 钩子在**任何路由注册之前**就位——
  // 后续 `routers` 阶段注册的路由才会被采集进文档。不得依赖「恰好有 cors 等其它
  // `app.register` 顺带冲刷队列」这种隐式巧合（设计 §5.2 / §10-18）。
  await app.after()

  app.addHook('onListen', () => {
    app.log.info({ docPath: OPENAPI_ROUTE_PATH }, '[openapi] spec ready')
  })
}
