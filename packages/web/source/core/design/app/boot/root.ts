import { createConfiguredAuthGuard } from '../auth.js'
import { defineWebModule } from '../../unit/define.js'
import { resolveGuard } from '../../router/guard.js'
import { createWebRouter } from '../../router/runtime/router.js'

import type { WebAuthService } from '../../../builtin/auth/index.js'
import type { Platform } from '../../../builtin/platform/index.js'
import type { ErrorRuntime, ErrorSource } from '../../../builtin/errors/index.js'
import type { AnyWebAppDefinition } from '../define.js'
import type {
  WebRootModule,
  WebServiceModule,
} from '../../unit/define.js'
import type { WebGuardTask, WebRequestContext } from '../../router/guard.js'
import type {
  WebRouterFactory,
  WebRouterRuntime,
  WebShell,
} from '../../router/define.js'
import type { WebRouteLoaderDefinition, WebRoutePlanNode } from '../../router/route.js'
import type { ReactElement } from 'react'

/**
 * common 内置的 router 与根应用：把 routes 与可选的 shell 组合成 React 元素。
 *
 * router 不是公开层，用户不再传 `react:router` 模块；需要替换成 react-router 等实现时，
 * 后续再用高级逃生口承载。
 */
export interface ShellState {
  shell?: WebShell
}

/** create 时把 router 运行时回填给装配器；SSR 读 head 用 */
export interface RuntimeState {
  runtime?: WebRouterRuntime
}

/** router 的依赖：全部已登记的 service + loader / 守卫里声明过的 service */
function routerUsesOf(plan: readonly WebRoutePlanNode[], services: readonly WebServiceModule[], guards: readonly WebGuardTask[], auth: WebServiceModule<string, WebAuthService> | undefined): readonly WebServiceModule[] {
  const uses = new Set<WebServiceModule>(services)
  if (auth !== undefined) uses.add(auth)
  const walk = (nodes: readonly WebRoutePlanNode[]): void => {
    for (const node of nodes) {
      const loader = node.route.loader
      if (loader !== null && loader !== undefined && typeof loader !== 'function') {
        for (const module of (loader as WebRouteLoaderDefinition).uses) {
          if (module.layer === 'service') uses.add(module as WebServiceModule)
        }
      }
      walk(node.children)
    }
  }
  walk(plan)
  for (const guard of guards) {
    for (const module of guard.uses) {
      if (module.layer === 'service') uses.add(module as WebServiceModule)
    }
  }
  return [...uses]
}

export interface RootModuleOptions {
  readonly definition: AnyWebAppDefinition
  readonly plan: readonly WebRoutePlanNode[]
  readonly env: object
  readonly platform: Platform
  /** 身份未变时沿用的 shell 组件；省略表示重新创建 */
  readonly reuseShell?: WebShell
  /** create 时把实际使用的 shell 组件回填给装配器，下一次更新可以继续沿用 */
  readonly shellState: ShellState
  /** create 时回填 router 运行时 */
  readonly runtimeState: RuntimeState
  /** SSR / SSG：内存 history 的起始 URL 与请求上下文 */
  readonly url?: string
  readonly request?: WebRequestContext
  /** 收集根应用 init 期间被错误边界接管的错误 */
  readonly startupErrors: unknown[]
  /** 首屏 loader / 守卫错误同时交给应用级错误策略 */
  readonly reportError: (source: ErrorSource, error: unknown) => void
  /** 所有页面、action 与全局异常共享的错误运行时 */
  readonly errors: ErrorRuntime
  /** 根应用首次提交后通知装配器执行 ready 阶段 */
  readonly onFirstCommit: () => void
}

export function createRootModule(options: RootModuleOptions): WebRootModule<'app', ReactElement> | undefined {
  const { definition, plan, env, platform, reuseShell, shellState, runtimeState, url, request, startupErrors, reportError, errors, onFirstCommit } = options
  if (plan.length === 0) return undefined

  const auth = definition.auth
  const configuredGuards = auth === undefined
    ? definition.guards ?? []
    : [...(definition.guards ?? []), createConfiguredAuthGuard(auth)]
  const guards = Object.freeze(configuredGuards.map((guard) => resolveGuard(guard)))
  const routerUses = routerUsesOf(plan, definition.services ?? [], guards, auth?.service)

  const routerModule = defineWebModule<'react:router', 'router', WebRouterFactory, typeof routerUses>('react:router', {
    name: 'router',
    uses: routerUses,
    create: ({ services }) => (shell) => createWebRouter({
      plan,
      services: services as unknown as Readonly<Record<string, unknown>>,
      env,
      platform,
      shell,
      guards,
      ...(auth === undefined
        ? {}
        : {
            auth: {
              service: services[auth.service.name] as WebAuthService,
              preload: auth.preload,
              autoSignin: auth.autoSignin,
            },
          }),
      ...(definition.i18n === undefined ? {} : { i18n: definition.i18n }),
      errors,
      ...(url === undefined ? {} : { url }),
      ...(request === undefined ? {} : { request }),
      onFirstCommit,
    }),
    // 路由模块没有自己的初始化；这个空 init 的语义是「等依赖的 service 全部 init 完」。
    // 根应用的 init 依赖它，首次 loader 因而不会跑在未初始化的 service 上。
    init: () => undefined,
  })

  const shell = definition.shell
  const uses = [routerModule, ...(shell?.uses ?? [])] as const
  let runtime: WebRouterRuntime | undefined

  return defineWebModule<'react:app', 'app', ReactElement, typeof uses>('react:app', {
    name: 'app',
    uses,
    create: ({ routers, services }) => {
      const shellComponent = shell === undefined ? undefined : (reuseShell ?? shell.create({ services }))
      shellState.shell = shellComponent
      runtime = routers.router(shellComponent)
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
