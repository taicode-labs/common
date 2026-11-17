import { registerSystemRoutes } from '../modules/system-routes/index.js'
import { readConfigKey } from '../runtime/config.js'
import { defineModule } from '../runtime/layers.js'

import type { AnyModule } from '@taicode/common-base/app'
import type { AppInstance } from '../fastify.js'
import type { HttpModule } from './standard-plugins.js'

export interface SystemRoutesOptions<Http extends HttpModule = HttpModule, Config extends AnyModule = AnyModule, Health extends readonly AnyModule[] = readonly []> {
  /** 已经装好的最后一个 HTTP 模块 */
  readonly http: Http
  /** config 模块：`/system/info` 在请求期现读 `server` 配置 */
  readonly config: Config
  /** 参与健康检查的 service 模块（遍历其可选的 `health()`） */
  readonly healthServices?: Health
}

/**
 * 系统路由模块：注册框架内置的 5 条端点。
 *
 * 身份块来自 `start` 输入的 `identity`；健康检查遍历 `healthServices` 的模块值；
 * `readConfig` 是**请求期惰性读取**（配置活视图，刷新后即生效）。
 */
export function createSystemRoutesModule<Http extends HttpModule, Config extends AnyModule, const Health extends readonly AnyModule[] = readonly []>(options: SystemRoutesOptions<Http, Config, Health>) {
  const healthServices = options.healthServices ?? ([] as unknown as Health)

  return defineModule('fastify:router', {
    name: 'systemRoutes',
    dependencies: [options.http, options.config, ...healthServices] as [Http, Config, ...Health],
    setup: ({ deps, identity }) => {
      const values = deps as unknown as Record<string, unknown>
      const app = (values[options.http.name] as { fastify: AppInstance }).fastify
      const config = values[options.config.name]

      const services = Object.fromEntries(healthServices.map(module => [module.name, values[module.name]]))

      registerSystemRoutes(app, {
        identity,
        services,
        readConfig: key => readConfigKey(config, key),
      })

      return { value: { fastify: app } as const }
    },
  })
}

export type SystemRoutesModule = ReturnType<typeof createSystemRoutesModule>
