import { extractPermissionCatalog } from '../../output/index.js'

import type { AuthConfig, AuthVerifyPayload, AuthVerifyResult, RegisterOpenApiPayload } from '../../output/index.js'

/**
 * demo 的 auth 配置：实现放在独立文件，组合根只登记配置。
 * 没有鉴权中心：任何凭证都解析成同一个演示用户，权限目录只打印不落库。
 */
export const auth = {
  create(ctx) {
    return {
      async verify(payload: AuthVerifyPayload): Promise<AuthVerifyResult> {
        return {
          user: { id: 'demo-user', username: 'demo', roles: ['todo-demo/user'] },
          token: payload.token ?? payload.apiKey ?? 'demo-token',
        }
      },
      async registerOpenApi(payload: RegisterOpenApiPayload): Promise<void> {
        const apis = extractPermissionCatalog(payload.openapi).apis
        ctx.log.info(
          { stage: 'ready', service: payload.openapi['x-service'], version: payload.openapi.info.version, apis: apis.length, roles: payload.roles.length },
          '[demo] OpenAPI 权限契约随启动上报（演示实现：不落库）',
        )
      },
    }
  },
} satisfies AuthConfig
