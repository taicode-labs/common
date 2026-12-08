import { Fragment, cloneElement, isValidElement } from 'react'

import { usePermissions } from './use-permission.js'

import type { WebAccess } from './index.js'
import type { ReactElement, ReactNode } from 'react'

export interface PermissionGuardProps {
  readonly access: WebAccess
  /**
   * 无权限时的处理方式：
   * - `hide`（默认）：不渲染 children；
   * - `disable`：渲染 children，但把单一子元素标记为 `disabled`（表单控件 / 按钮）。
   *   子元素不是单一元素时退化成不可交互的包裹层。
   */
  readonly mode?: 'hide' | 'disable'
  /** 快照加载期间渲染的内容；默认不渲染 children，避免受保护内容闪现 */
  readonly loadingFallback?: ReactNode
  /** 无权时渲染的内容；默认什么都不渲染 */
  readonly fallback?: ReactNode
  readonly children?: ReactNode
}

/** 给单一子元素注入 disabled；无法安全注入时用不可交互的包裹层兜底 */
function renderDisabled(children: ReactNode): ReactNode {
  if (isValidElement(children) && children.type !== Fragment) {
    return cloneElement(children as ReactElement<{ disabled?: boolean; 'aria-disabled'?: boolean }>, {
      disabled: true,
      'aria-disabled': true,
    })
  }
  return (
    <span aria-disabled="true" className="pointer-events-none opacity-50">
      {children}
    </span>
  )
}

/** 组件级权限边界；判定语义与路由守卫、菜单共享同一个 auth service */
export function PermissionGuard(props: PermissionGuardProps): ReactNode {
  const permissions = usePermissions()

  if (!permissions.loaded) return props.loadingFallback ?? null
  if (permissions.allows(props.access)) return props.children
  if (props.mode === 'disable') return renderDisabled(props.children)
  return props.fallback ?? null
}
