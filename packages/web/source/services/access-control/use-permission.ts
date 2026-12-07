import { useCallback, useEffect } from 'react'

import { useServiceState } from '../../core/use-service-state.js'
import { useAccessControl } from './context.js'

import type {
  AccessMode,
  AccessRequirement,
} from './access-control.js'

export interface UsePermissionsOptions {
  /** 首次挂载时主动补一次全局快照加载，默认开启 */
  readonly autoLoad?: boolean
}

export interface PermissionChecker {
  readonly loaded: boolean
  readonly loading: boolean
  readonly allows: (requirement: AccessRequirement, mode?: AccessMode) => boolean
  readonly refresh: () => Promise<void>
}

/** 订阅全局权限快照，并返回同步判定函数 */
export function usePermissions(options: UsePermissionsOptions = {}): PermissionChecker {
  const accessControl = useAccessControl()
  useServiceState(accessControl)

  const autoLoad = options.autoLoad ?? true
  useEffect(() => {
    if (!autoLoad) return
    void accessControl.load().catch(() => {})
  }, [accessControl, autoLoad])

  const allows = useCallback(
    (requirement: AccessRequirement, mode: AccessMode = 'all') => (
      accessControl.allows(requirement, mode)
    ),
    [accessControl],
  )

  const refresh = useCallback(() => accessControl.refresh(), [accessControl])

  return {
    loaded: accessControl.inited,
    loading: accessControl.loading,
    allows,
    refresh,
  }
}

export interface UsePermissionOptions extends UsePermissionsOptions {
  readonly mode?: AccessMode
}

export interface PermissionResult {
  readonly allowed: boolean
  readonly loaded: boolean
  readonly loading: boolean
  readonly refresh: () => Promise<void>
}

/** 检查一项或一组接口权限；快照未加载完成时 `allowed` 为 false */
export function usePermission(requirement: AccessRequirement, options: UsePermissionOptions = {}): PermissionResult {
  const permissions = usePermissions({ autoLoad: options.autoLoad })
  return {
    allowed: permissions.allows(requirement, options.mode),
    loaded: permissions.loaded,
    loading: permissions.loading,
    refresh: permissions.refresh,
  }
}
