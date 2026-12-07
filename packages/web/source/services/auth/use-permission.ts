import { useCallback, useEffect } from 'react'

import { useServiceState } from '../../core/builtin/state/use-service-state.js'
import { useAuth } from './context.js'

import type {
  AuthMode,
  AuthRequirement,
} from './auth.js'

export interface UsePermissionsOptions {
  /** 首次挂载时主动补一次全局快照加载，默认开启 */
  readonly autoLoad?: boolean
}

export interface PermissionChecker {
  readonly loaded: boolean
  readonly loading: boolean
  readonly allows: (requirement: AuthRequirement, mode?: AuthMode) => boolean
  readonly refresh: () => Promise<void>
}

/** 订阅全局权限快照，并返回同步判定函数 */
export function usePermissions(options: UsePermissionsOptions = {}): PermissionChecker {
  const auth = useAuth()
  useServiceState(auth)

  const autoLoad = options.autoLoad ?? true
  useEffect(() => {
    if (!autoLoad) return
    void auth.load().catch(() => {})
  }, [auth, autoLoad])

  const allows = useCallback(
    (requirement: AuthRequirement, mode: AuthMode = 'all') => (
      auth.allows(requirement, mode)
    ),
    [auth],
  )

  const refresh = useCallback(() => auth.refresh(), [auth])

  return {
    loaded: auth.ready,
    loading: auth.loading,
    allows,
    refresh,
  }
}

export interface UsePermissionOptions extends UsePermissionsOptions {
  readonly mode?: AuthMode
}

export interface PermissionResult {
  readonly allowed: boolean
  readonly loaded: boolean
  readonly loading: boolean
  readonly refresh: () => Promise<void>
}

/** 检查一项或一组接口权限；快照未加载完成时 `allowed` 为 false */
export function usePermission(requirement: AuthRequirement, options: UsePermissionOptions = {}): PermissionResult {
  const permissions = usePermissions({ autoLoad: options.autoLoad })
  return {
    allowed: permissions.allows(requirement, options.mode),
    loaded: permissions.loaded,
    loading: permissions.loading,
    refresh: permissions.refresh,
  }
}
