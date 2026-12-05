import { auth, defineService, extractPermissionCatalog } from '../../output/index.js'

import type { AuthVerifyPayload, AuthVerifyResult, RegisterOpenApiPayload } from '../../output/index.js'

/**
 * demo 的 `auth` 能力接管：演示「能力单元 + override」的形状。
 *
 * `override: auth` 让 `create` 的返回类型直接由能力契约推出（`AuthService`），不需要再写
 * 一遍接口；`name` 只是日志标签，视图键仍然是 `auth`（`ctx.services.auth`）。
 *
 * demo 没有鉴权中心：任何凭证都解析成同一个演示用户，权限目录只打印不落库。
 */
export const demoAuthService = defineService({
  name: 'demoAuth',
  override: auth,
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
})
