import { defineGuard } from '../../core/guard.js'

import type {
  WebGuardContext,
  WebGuardDefinition,
  WebGuardResult,
} from '../../core/guard.js'
import type { WebServiceModule } from '../../core/define.js'
import type { AccessControl } from './access-control.js'

export interface AccessControlGuardOptions<Control extends WebServiceModule<string, AccessControl>> {
  /** 应用装配的访问控制 service；路由守卫与 React Provider 必须共享同一实例 */
  readonly control: Control
  /** 默认复用缓存；需要强制刷新时改为 `refresh` */
  readonly strategy?: 'cache' | 'refresh'
  /** 无权时由业务决定跳转目标，避免 common 绑定具体站点路由 */
  readonly onDenied: (context: WebGuardContext<[Control]>) => WebGuardResult | Promise<WebGuardResult>
}

/**
 * 创建基于路由 meta 的权限守卫。
 *
 * 路由可声明 `meta.permission`（单键）或 `meta.permissions`（多键），键格式为
 * `service:operationId`。守卫会先等待全局快照加载，再按 `meta.permissionMode`
 * 做 `all` / `any` 判定；快照缺失或加载失败时默认拒绝。
 */
export function createAccessControlGuard<Control extends WebServiceModule<string, AccessControl>>(
  options: AccessControlGuardOptions<Control>,
): WebGuardDefinition<[Control]> {
  const { control, onDenied, strategy = 'cache' } = options

  return defineGuard({
    uses: [control],
    run: async (context) => {
      const requirement = context.meta.permissions ?? context.meta.permission
      if (requirement === undefined) return
      if (Array.isArray(requirement) && requirement.length === 0) return

      const permissions = (context.services as Readonly<Record<string, AccessControl>>)[control.name]
      if (strategy === 'refresh') {
        await permissions.refresh()
      } else {
        await permissions.load()
      }

      if (context.signal.aborted) return
      if (!permissions.allows(requirement, context.meta.permissionMode)) {
        return onDenied(context)
      }
    },
  })
}
