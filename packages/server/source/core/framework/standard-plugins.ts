import { SystemError } from '@taicode/common-base'

import { authPlugin } from '../../plugins/auth/index.js'
import { corsPlugin } from '../../plugins/cors/index.js'
import { createRateLimitService, rateLimitPlugin } from '../../plugins/request-limit/index.js'
import { normalizeLogger } from '../logger.js'
import { readConfigKey } from '../runtime/config.js'
import { defineModule } from '../runtime/layers.js'

import type { AnyModule, Module } from '@taicode/common-base/app'
import type { AppInstance } from '../fastify.js'
import type { LoggerLike } from '../logger.js'
import type { AuthClient } from '../modules/auth-provider/index.js'

/** 任何「value 带 `fastify`」的 HTTP 模块；业务路由只依赖这一个入口 */
export type HttpModule = Module<any, any, string, { readonly fastify: AppInstance }, readonly AnyModule[], any> // eslint-disable-line @typescript-eslint/no-explicit-any

export type AuthModule = Module<any, any, string, AuthClient, readonly AnyModule[], any> // eslint-disable-line @typescript-eslint/no-explicit-any

export interface StandardPluginsOptions<Http extends HttpModule = HttpModule, Config extends AnyModule = AnyModule, Auth extends AuthModule = AuthModule> {
  /** 已经装好的最后一个 HTTP 模块（通常是 `core`） */
  readonly http: Http
  /** config 模块：限流规则与 cookie 名在请求期从活视图现读 */
  readonly config: Config
  /** 鉴权能力的模块值（契约 `AuthClient`）；缺省 → 告警并跳过 `auth` */
  readonly auth?: Auth
  /** 是否安装 CORS；默认 `true` */
  readonly cors?: boolean
}

/**
 * 标准插件模块：**框架自己装，业务不用装**。
 *
 * 三条内置项各有不同的「用户供给」：
 *
 * - `cors`：零供给、零配置（`credentials: true`）。
 * - `auth`：业务供给**一个模块值**（契约 `AuthClient`）。缺省时只告警跳过；形状非法时抛
 *   `SystemError`——装了一个坏掉的鉴权实现比没装更危险。
 * - `requestLimit`：零供给；规则来自 config 的 `rateLimit` 键（全局默认）+ 路由声明
 *   `config.rateLimit`（整条覆盖默认）。计数状态归本模块实例：`clean` 归零、`dispose` 释放
 *   定时器，不再需要框架级旁表。
 *
 * 顺序固定 `cors → auth → requestLimit`：CORS 预检不必再花一次鉴权 / 计数；限流键要读
 * `request.user`，必须看到**已解析的身份**。
 */
export function createStandardPluginsModule<Http extends HttpModule, Config extends AnyModule, Auth extends AuthModule = never>(options: StandardPluginsOptions<Http, Config, Auth>) {
  // 私有服务模块：调用者只给 `standardPlugins`，依赖闭包自己把它带进来
  const rateLimit = createRateLimitModule(options.config)

  return defineModule('fastify:plugin', {
    name: 'standardPlugins',
    // 元组类型保留每个模块的 `name` 字面量：依赖闭包的 `values` 靠它才有精确类型
    dependencies: (options.auth === undefined ? [options.http, options.config, rateLimit] : [options.http, options.config, options.auth, rateLimit]) as [Http, Config, ...Auth[], typeof rateLimit],
    setup: async ({ deps, log, identity }) => {
      const logger = normalizeLogger(log)
      const values = deps as unknown as Record<string, unknown>
      const app = (values[options.http.name] as { fastify: AppInstance }).fastify
      const config = values[options.config.name]

      if (options.cors !== false) {
        await app.register(corsPlugin)
      }

      const auth = resolveAuthClient(options.auth === undefined ? undefined : values[options.auth.name], logger)
      if (auth !== undefined) {
        await app.register(authPlugin, {
          client: auth,
          config,
          identity,
          roles: identity.roles ?? [],
        })
      }

      await app.register(rateLimitPlugin, { service: deps.rateLimit })

      return { value: { fastify: app } as const }
    },
  })
}

export type StandardPluginsModule = ReturnType<typeof createStandardPluginsModule>

/**
 * 限流服务模块——**私有**，不对外导出。
 *
 * 计数状态与生命周期都归它自己（`clean` / `dispose` 由内核按模块调用），`standardPlugins`
 * 只负责把插件装到宿主上。这就是「`fastify:plugin` 依赖一个自己的、不外露的 service」：
 * 分层仍然成立（service 层 → config 层），调用者却不必在根列表里再写一遍。
 */
function createRateLimitModule<Config extends AnyModule>(config: Config) {
  return defineModule('service', {
    name: 'rateLimit',
    dependencies: [config] as [Config],
    setup: ({ deps, log }) => {
      // 传**读取器**而不是值：配置会在运行期整体替换，传值等于把默认规则冻结在装配那一刻
      const service = createRateLimitService({
        readDefaultRule: () => readConfigKey((deps as unknown as Record<string, unknown>)[config.name], 'rateLimit'),
        log: normalizeLogger(log),
      })

      return {
        value: service,
        clean: () => service.clean(),
        dispose: () => service.dispose(),
      }
    },
  })
}

/**
 * 从模块值解析鉴权能力。
 *
 * **缺席不致命**：不是每个服务都对外提供需要鉴权的接口，测试里的轻量装配也不该被迫造一个
 * `AuthClient`。缺的时候告警一次并跳过 `auth`——但不会静默放行：告警文本明确写出
 * 「带凭证的请求不会被校验」。
 *
 * **形状不对致命**：存在却不像 `AuthClient`，是装配错误（多半是拼错模块或把别的服务命名成
 * `auth`）。这时抛错而不是降级。
 */
function resolveAuthClient(auth: unknown, log: LoggerLike): AuthClient | undefined {
  if (auth === undefined || auth === null || auth === false) {
    log.warn('[auth] 未提供 auth 模块：跳过鉴权插件，带凭证的请求不会被校验（公开接口不受影响）')
    return undefined
  }

  const candidate = auth as Partial<AuthClient>
  if (typeof candidate !== 'object' || typeof candidate.verify !== 'function') {
    throw new SystemError(
      'INTERNAL_SERVER_ERROR',
      undefined,
      '[auth] auth 模块值必须实现 AuthClient（verify + registerPermissionOperations）；请检查该模块的 value',
    )
  }

  if (typeof candidate.registerPermissionOperations !== 'function') {
    throw new SystemError(
      'INTERNAL_SERVER_ERROR',
      undefined,
      '[auth] auth 模块值缺少 registerPermissionOperations：权限目录无法自注册（契约见 core/modules/auth-provider）',
    )
  }

  return candidate as AuthClient
}
