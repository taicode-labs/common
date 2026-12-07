import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'

import { useOptionalCore } from '../../core/design/router/runtime/context.js'
import type { WebAuthService } from '../../core/builtin/auth/index.js'
import type { AnyWebApp, WebAppAuthService } from '../../core/design/app/define.js'

const AuthContext = createContext<WebAuthService | null>(null)

export type AuthProviderProps<User = unknown> = {
  /** 应用自己持有并配置好的 auth service；守卫与组件必须拿到同一个对象 */
  service: WebAuthService<User>
  children?: ReactNode
}

/**
 * 把 auth service 注入 React 树。
 * 标准应用由 `defineWeb({ auth })` 注入；这个 Provider 只用于独立预览和组件测试。
 */
export function AuthProvider<User>(props: AuthProviderProps<User>) {
  return (
    <AuthContext.Provider value={props.service as WebAuthService}>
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
export function useAuth(): WebAuthService
export function useAuth<App extends AnyWebApp>(): WebAppAuthService<App>
export function useAuth<App extends AnyWebApp>(): WebAppAuthService<App> | WebAuthService {
  const provided = useContext(AuthContext)
  const core = useOptionalCore<App>()
  const auth = provided ?? core?.auth

  if (auth === undefined) {
    throw new Error('useAuth 需要 defineWeb({ auth }) 或 AuthProvider')
  }

  return auth as WebAppAuthService<App> | WebAuthService
}
