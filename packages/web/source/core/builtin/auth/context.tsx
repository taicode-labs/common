import { useOptionalRuntimeCore } from '../../design/router/runtime/context.js'

import type { WebAuthService } from './index.js'
import type { AnyWebApp, WebAppAuthService } from '../../design/app/define.js'

/**
 * 读取应用级 auth service；没有配置 `defineWeb({ auth })` 时返回 null。
 *
 * auth 实例由 core context 注入，不再额外维护一套 AuthProvider。
 */
export function useOptionalAuth(): WebAuthService | null
export function useOptionalAuth<App extends AnyWebApp>(): WebAppAuthService<App> | null
export function useOptionalAuth<App extends AnyWebApp>(): WebAppAuthService<App> | WebAuthService | null {
  return useOptionalRuntimeCore()?.auth ?? null
}

/**
 * 读取应用级 auth service。
 *
 * 标准应用由 `defineWeb({ auth })` 注入；独立组件必须放在应用树内，或通过测试应用
 * 装配同一个 service。
 */
export function useAuth(): WebAuthService
export function useAuth<App extends AnyWebApp>(): WebAppAuthService<App>
export function useAuth<App extends AnyWebApp>(): WebAppAuthService<App> | WebAuthService {
  const auth = useOptionalAuth<App>()
  if (auth === null) {
    throw new Error('useAuth 需要 defineWeb({ auth }) 注入应用级 auth service')
  }
  return auth
}
