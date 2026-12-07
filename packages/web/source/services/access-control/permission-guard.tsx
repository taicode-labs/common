import type { ReactNode } from 'react'

import { usePermission } from './use-permission.js'

import type { AuthMode, AuthRequirement } from './access-control.js'

export interface PermissionGuardProps {
  readonly permission: AuthRequirement
  readonly mode?: AuthMode
  readonly autoLoad?: boolean
  /** 快照加载期间渲染的内容；默认不渲染 children，避免受保护内容闪现 */
  readonly loadingFallback?: ReactNode
  /** 无权时渲染的内容；默认什么都不渲染 */
  readonly fallback?: ReactNode
  readonly children?: ReactNode
}

/** 组件级权限边界；判定语义与路由守卫共享同一个 auth service */
export function PermissionGuard(props: PermissionGuardProps): ReactNode {
  const result = usePermission(props.permission, {
    mode: props.mode,
    autoLoad: props.autoLoad,
  })

  if (!result.loaded) return props.loadingFallback ?? null
  return result.allowed ? props.children : props.fallback ?? null
}
