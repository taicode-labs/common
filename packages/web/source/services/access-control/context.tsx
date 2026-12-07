import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'

import { useOptionalCore } from '../../core/router.js'
import type { WebAuthService } from '../../core/access-control.js'

const AuthContext = createContext<WebAuthService | null>(null)

export type AuthProviderProps = {
  /** 应用自己持有并配置好的 auth service；守卫与组件必须拿到同一个对象 */
  service: WebAuthService
  children?: ReactNode
}

/**
 * 把 auth service 注入 React 树。
 * 标准应用由 `defineWeb({ auth })` 注入；这个 Provider 只用于独立预览和组件测试。
 */
export function AuthProvider(props: AuthProviderProps) {
  return (
    <AuthContext.Provider value={props.service}>
      {props.children}
    </AuthContext.Provider>
  )
}

/**
 * 读取当前应用的 auth service。
 *
 * 标准应用由 `defineWeb({ auth })` 注入 core，无需再包 Provider；独立预览或组件单测
 * 仍可用 `AuthProvider` 覆盖。需要随加载结果重渲染时用 `useServiceState(auth)` 订阅。
 */
export function useAuth(): WebAuthService {
  const provided = useContext(AuthContext)
  const core = useOptionalCore()
  const auth = provided ?? core?.auth

  if (auth === undefined) {
    throw new Error('useAuth 需要 defineWeb({ auth }) 或 AuthProvider')
  }

  return auth
}

export type AccessControlProviderProps = {
  /** @deprecated 使用 `AuthProvider` 的 `service` */
  control: WebAuthService
  children?: ReactNode
}

/** @deprecated 使用 `AuthProvider` */
export function AccessControlProvider(props: AccessControlProviderProps) {
  return <AuthProvider service={props.control}>{props.children}</AuthProvider>
}

/** @deprecated 使用 `useAuth` */
export const useAccessControl = useAuth
