import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'

import { useOptionalAuth } from './context.js'

import type {
  AuthMode,
  AuthRequirement,
} from './service.js'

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

export interface OptionalPermissionChecker extends PermissionChecker {
  /** 当前应用是否配置了 auth service */
  readonly available: boolean
}

/**
 * 订阅可选的应用级权限快照。
 *
 * 菜单等公共组件可能运行在没有 auth 的独立预览里；没有 auth 时保持可用并返回
 * `available: false`，标准页面仍应使用 `usePermissions()`。
 */
export function useOptionalPermissions(options: UsePermissionsOptions = {}): OptionalPermissionChecker {
  const auth = useOptionalAuth()
  const subscribe = useCallback(
    (listener: () => void) => auth?.subscribe(listener) ?? (() => {}),
    [auth],
  )
  const snapshot = useCallback(() => auth?.snapshot() ?? null, [auth])
  useSyncExternalStore(subscribe, snapshot, snapshot)

  const autoLoad = options.autoLoad ?? true
  useEffect(() => {
    if (!autoLoad || auth === null) return
    void auth.load().catch(() => {})
  }, [auth, autoLoad])

  const allows = useCallback(
    (requirement: AuthRequirement, mode: AuthMode = 'all') => (
      auth?.allows(requirement, mode) ?? false
    ),
    [auth],
  )

  const refresh = useCallback(
    () => auth?.refresh() ?? Promise.resolve(),
    [auth],
  )

  const available = auth !== null
  const loaded = auth?.ready ?? false
  const loading = auth?.loading ?? false

  return useMemo(() => ({
    available,
    loaded,
    loading,
    allows,
    refresh,
  }), [allows, available, loaded, loading, refresh])
}

/** 订阅全局权限快照，并返回同步判定函数 */
export function usePermissions(options: UsePermissionsOptions = {}): PermissionChecker {
  const permissions = useOptionalPermissions(options)
  if (!permissions.available) {
    throw new Error('usePermissions 需要 defineWeb({ auth }) 注入应用级 auth service')
  }
  return permissions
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
