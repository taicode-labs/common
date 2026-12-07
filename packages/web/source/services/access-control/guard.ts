import { defineGuard } from '../../core/guard.js'

import type {
  WebGuardContext,
  WebGuardDefinition,
  WebGuardResult,
} from '../../core/guard.js'
import type { WebServiceModule } from '../../core/define.js'
import type { WebAuthService } from '../../core/access-control.js'

export interface AuthGuardOptions<Service extends WebServiceModule<string, WebAuthService>> {
  /** 应用装配的 auth service；路由守卫与 React context 必须共享同一实例 */
  readonly service: Service
  /** 默认复用缓存；需要强制刷新时改为 `refresh` */
  readonly strategy?: 'cache' | 'refresh'
  /** 无权时由业务决定跳转目标，避免 common 绑定具体站点路由 */
  readonly onDenied: (context: WebGuardContext<[Service]>) => WebGuardResult | Promise<WebGuardResult>
}

/**
 * 创建显式的权限守卫。
 *
 * 标准应用应优先使用 `defineWeb({ auth })`：内核会自动预加载快照、注入
 * `useCore().auth` 并追加同一个守卫。这个工厂只用于不能使用应用级配置、
 * 需要自行控制守卫顺序的逃生场景。
 */
export function createAuthGuard<Service extends WebServiceModule<string, WebAuthService>>(
  options: AuthGuardOptions<Service>,
): WebGuardDefinition<[Service]> {
  const { service, onDenied, strategy = 'cache' } = options

  return defineGuard({
    uses: [service],
    run: async (context) => {
      const requirement = context.meta.permissions ?? context.meta.permission
      if (requirement === undefined) return
      if (Array.isArray(requirement) && requirement.length === 0) return

      const auth = (context.services as Readonly<Record<string, WebAuthService>>)[service.name]
      if (strategy === 'refresh') {
        await auth.refresh()
      } else {
        await auth.load()
      }

      if (context.signal.aborted) return
      if (!auth.allows(requirement, context.meta.permissionMode)) {
        return onDenied(context)
      }
    },
  })
}

export type AccessControlGuardOptions<Service extends WebServiceModule<string, WebAuthService>> = Omit<AuthGuardOptions<Service>, 'service'> & {
  /** @deprecated 使用 `service` */
  control: Service
}

/** @deprecated 使用 `createAuthGuard` */
export function createAccessControlGuard<Service extends WebServiceModule<string, WebAuthService>>(
  options: AccessControlGuardOptions<Service>,
): WebGuardDefinition<[Service]> {
  return createAuthGuard({
    service: options.control,
    onDenied: options.onDenied,
    ...(options.strategy === undefined ? {} : { strategy: options.strategy }),
  })
}
