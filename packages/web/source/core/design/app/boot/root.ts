import {
  createConfiguredAuthGuard,
} from '../auth.js'
import { authModuleOf } from '../auth.js'
import { defineModule } from '../../unit/define.js'
import { resolveGuard } from '../../router/guard.js'
import { createRouterRuntime } from '../../router/runtime/router.js'

import type { AuthService } from '../../../builtin/auth/index.js'
import type { Platform } from '../../../builtin/platform/index.js'
import type { ErrorRuntime, ErrorSource } from '../../../builtin/errors/index.js'
import type { AnyAppDefinition } from '../define.js'
import type {
  RootModule,
  ServiceModule,
} from '../../unit/define.js'
import type { GuardTask, RequestContext } from '../../router/guard.js'
import type {
  RouterFactory,
  RouterRuntime,
} from '../../router/define.js'
import type { RouteLoaderDefinition, RoutePlanNode } from '../../router/route.js'
import type { ReactElement } from 'react'

/**
 * common 内置的 router 与根应用：把 routes 与可选的 shell 组合成 React 元素。
 *
 * router 不是公开层，用户不再传 `react:router` 模块；需要替换成 react-router 等实现时，
 * 后续再用高级逃生口承载。
 */
/** create 时把 router 运行时回填给装配器；SSR 读 head 用 */
export interface RuntimeState {
  runtime?: RouterRuntime
}

/** router 的依赖：全部已登记的 service + loader / 守卫里声明过的 service */
function routerUsesOf(plan: readonly RoutePlanNode[], services: readonly ServiceModule[], guards: readonly GuardTask[], auth: ServiceModule<string, AuthService> | undefined): readonly ServiceModule[] {
  const uses = new Set<ServiceModule>(services)
  if (auth !== undefined) uses.add(auth)
  const walk = (nodes: readonly RoutePlanNode[]): void => {
    for (const node of nodes) {
      const loader = node.route.loader
      if (loader !== null && loader !== undefined && typeof loader !== 'function') {
        for (const module of (loader as RouteLoaderDefinition).uses) {
          if (module.layer === 'service') uses.add(module as ServiceModule)
        }
      }
      walk(node.children)
    }
  }
  walk(plan)
  for (const guard of guards) {
    for (const module of guard.uses) {
      if (module.layer === 'service') uses.add(module as ServiceModule)
    }
  }
  return [...uses]
}

export interface RootModuleOptions {
  readonly definition: AnyAppDefinition
  readonly plan: readonly RoutePlanNode[]
  readonly env: object
  readonly platform: Platform
  /** create 时回填 router 运行时 */
  readonly runtimeState: RuntimeState
  /** SSR / SSG：内存 history 的起始 URL 与请求上下文 */
  readonly url?: string
  readonly request?: RequestContext
  /** 收集根应用 init 期间被错误边界接管的错误 */
  readonly startupErrors: unknown[]
  /** 首屏 loader / 守卫错误同时交给应用级错误策略 */
  readonly reportError: (source: ErrorSource, error: unknown) => void
  /** 所有页面、action 与全局异常共享的错误运行时 */
  readonly errors: ErrorRuntime
  /** 根应用首次提交后通知装配器执行 ready 阶段 */
  readonly onFirstCommit: () => void
}

export function createRootModule(options: RootModuleOptions): RootModule<'app', ReactElement> | undefined {
  const { definition, plan, env, platform, runtimeState, url, request, startupErrors, reportError, errors, onFirstCommit } = options
  if (plan.length === 0) return undefined

  const authConfig = definition.config?.auth
  const authModule = authModuleOf(authConfig)
  const configuredGuards = authConfig === undefined
    ? definition.layers.guards ?? []
    : [...(definition.layers.guards ?? []), createConfiguredAuthGuard(authConfig)]
  const guards = Object.freeze(configuredGuards.map((guard) => resolveGuard(guard)))
  const routerUses = routerUsesOf(plan, definition.layers.services ?? [], guards, authModule)

  const routerModule = defineModule<'react:router', 'router', RouterFactory, typeof routerUses>('react:router', {
    name: 'router',
    uses: routerUses,
    create: ({ services }) => (shell) => createRouterRuntime({
      plan,
      services: services as unknown as Readonly<Record<string, unknown>>,
      env,
      platform,
      shell,
      guards,
      ...(authConfig === undefined || authModule === undefined
        ? {}
        : {
            auth: {
              service: services[authModule.name] as AuthService,
              preload: authConfig.preload,
              autoSignin: authConfig.autoSignin,
            },
          }),
      ...(definition.config?.i18n === undefined ? {} : { i18n: definition.config.i18n }),
      errors,
      ...(url === undefined ? {} : { url }),
      ...(request === undefined ? {} : { request }),
      onFirstCommit,
    }),
    // 路由模块没有自己的初始化；这个空 init 的语义是「等依赖的 service 全部 init 完」。
    // 根应用的 init 依赖它，首次 loader 因而不会跑在未初始化的 service 上。
    init: () => undefined,
  })

  const shell = definition.config?.shell
  const uses = [routerModule] as const
  let runtime: RouterRuntime | undefined

  return defineModule<'react:app', 'app', ReactElement, typeof uses>('react:app', {
    name: 'app',
    uses,
    create: ({ routers }) => {
      runtime = routers.router(shell)
      runtimeState.runtime = runtime
      return runtime.element
    },
    // 首次路由匹配放在 init：此时依赖的 service 都已 init，loader 才能读到初始化后的数据。
    init: async () => {
      await runtime?.start()
      if (runtime === undefined) return
      for (const error of runtime.startupErrors) {
        startupErrors.push(error)
        reportError('route', error)
      }
    },
  })
}
