import { useOptionalRuntimeCore } from '../../design/router/runtime/context.js'

import type { AuthService } from './index.js'
import type { AnyApp, AppAuthService } from '../../design/app/define.js'

/**
 * 读取应用级 auth service；没有配置 `modules.auth` 时返回 null。
 *
 * auth 实例由 core context 注入，不再额外维护一套 AuthProvider。
 */
export function useOptionalAuth(): AuthService | null
export function useOptionalAuth<App extends AnyApp>(): AppAuthService<App> | null
export function useOptionalAuth<App extends AnyApp>(): AppAuthService<App> | AuthService | null {
  return useOptionalRuntimeCore()?.auth ?? null
}

/**
 * 读取应用级 auth service。
 *
 * 标准应用通过 `defineApp({ modules: { auth } })` 注入；独立组件必须放在
 * 应用树内，或通过测试应用装配同一个 service。
 */
export function useAuth(): AuthService
export function useAuth<App extends AnyApp>(): AppAuthService<App>
export function useAuth<App extends AnyApp>(): AppAuthService<App> | AuthService {
  const auth = useOptionalAuth<App>()
  if (auth === null) {
    throw new Error('useAuth 需要在 defineApp 的 modules.auth 中登记 auth service')
  }
  return auth
}
