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
 * 创建显式的权限守卫。
 *
 * 标准应用应优先使用 `defineWeb({ accessControl })`：内核会自动预加载快照、注入
 * `useCore().accessControl` 并追加同一个守卫。这个工厂只用于不能使用应用级配置、
 * 需要自行控制守卫顺序的逃生场景。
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
