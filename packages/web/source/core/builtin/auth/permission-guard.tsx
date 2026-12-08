import type { ReactNode } from 'react'

import { usePermissions } from './use-permission.js'

import type { WebAccess } from './index.js'

export interface PermissionGuardProps {
  readonly access: WebAccess
  /** 快照加载期间渲染的内容；默认不渲染 children，避免受保护内容闪现 */
  readonly loadingFallback?: ReactNode
  /** 无权时渲染的内容；默认什么都不渲染 */
  readonly fallback?: ReactNode
  readonly children?: ReactNode
}

/** 组件级权限边界；判定语义与路由守卫、菜单共享同一个 auth service */
export function PermissionGuard(props: PermissionGuardProps): ReactNode {
  const permissions = usePermissions()

  if (!permissions.loaded) return props.loadingFallback ?? null
  return permissions.allows(props.access) ? props.children : props.fallback ?? null
}
