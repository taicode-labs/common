import { registerCookie } from '../modules/cookie/index.js'
import { registerRequestContext } from '../modules/context/index.js'
import { registerOpenApi } from '../modules/openapi/index.js'
import { registerRequestId } from '../modules/request-id/index.js'
import { registerResponse } from '../modules/response/index.js'
import { installRouteSchemaGuard, registerSchema } from '../modules/schema/index.js'
import { readConfigKey } from '../runtime/config.js'
import { defineModule } from '../runtime/layers.js'

import type { AnyModule } from '@taicode/common-base/app'
import type { AppInstance } from '../fastify.js'
import type { ErrorClassifier } from '../modules/response/index.js'
import type { EnvModule } from './env.js'
import type { FastifyModule } from './fastify.js'

/** core 模块对外暴露的值 */
export interface CoreHandle {
  readonly fastify: AppInstance
  /**
   * 写入本次装配收集到的错误分类器（`start` 完成后调用一次）。
   *
   * 响应层在注册时已经拿到闭包读取器，因此之后写入即可生效；分类器按模块名收集，
   * 响应层不依赖任何模块名以外的约定。
   */
  setClassifiers(classifiers: Readonly<Record<string, ErrorClassifier | undefined>>): void
}

export interface CoreModuleOptions<Env = object, Config extends AnyModule = AnyModule> {
  /** 宿主实例模块（`createFastifyModule`） */
  readonly fastify: FastifyModule<Env>
  readonly env: EnvModule<Env>
  /** config 模块；cookie / 请求期配置读取走它的活视图 */
  readonly config: Config
}

/**
 * core 模块：在已创建的 Fastify 宿主上按**固定序**注册框架内置能力。
 *
 * 注册序（不可替换）：schema 契约 + 路由守卫 → requestContext → cookie → response →
 * OpenAPI → requestId。全部为框架内置能力，不暴露选项面；`request.ctx` 的装配也在这一步
 * 完成（类型增强因此总有运行期对应物）。**构造期不读配置**（cookie 的 domain 在请求期惰性
 * 读取）。
 *
 * 错误分类器在 `start()` 之后由 `setClassifiers` 注入；响应层的 handler 在请求期才执行，
 * 因此不存在「分类器还没写进来」的窗口。
 */
export function createCoreModule<Env = object, Config extends AnyModule = AnyModule>(options: CoreModuleOptions<Env, Config>) {
  return defineModule('fastify:plugin', {
    name: 'core',
    // 元组类型保留每个模块的 `name` 字面量：依赖闭包的 `values` 靠它才有精确类型
    dependencies: [options.fastify, options.env, options.config] as [FastifyModule<Env>, EnvModule<Env>, Config],
    setup: async ({ deps, identity }) => {
      const app = deps.fastify
      let classifyStoreError: ErrorClassifier | undefined

      // `config` 是泛型依赖：通用键索引在泛型体内不收敛，按名取一次即可
      const readConfig = (key: string): unknown => readConfigKey((deps as unknown as Record<string, unknown>).config, key)

      registerSchema(app)
      installRouteSchemaGuard(app)
      registerRequestContext(app)
      registerCookie(app, { env: deps.env, readConfig })
      registerResponse(app, {
        classifyStoreError: error => classifyStoreError?.(error) ?? null,
      })
      await registerOpenApi(app, { title: identity.title, version: identity.version })
      registerRequestId(app)

      return {
        value: {
          fastify: app,
          setClassifiers(classifiers): void {
            classifyStoreError = combineClassifiers(classifiers)
          },
        } satisfies CoreHandle,
      }
    },
  })
}

export type CoreModule<Env = object> = ReturnType<typeof createCoreModule<Env>>

/**
 * 多个分类器合成一个：按注册顺序串成链，返回第一个非 `null`（短路）。
 *
 * 范式：一个模块一个分类器，各管各的错误域，认领不了就返回 `null` 交给下一个。
 * 零个 → `undefined`（响应层落 `UNKNOWN_ERROR` 兜底）。
 */
function combineClassifiers(classifiers: Readonly<Record<string, ErrorClassifier | undefined>>): ErrorClassifier | undefined {
  const list = Object.values(classifiers).filter((classifier): classifier is ErrorClassifier => classifier !== undefined)

  if (list.length === 0) {
    return undefined
  }
  if (list.length === 1) {
    return list[0]
  }
  return (error: unknown) => {
    for (const classifier of list) {
      const result = classifier(error)
      if (result !== null) {
        return result
      }
    }
    return null
  }
}
