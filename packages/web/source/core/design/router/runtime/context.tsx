import { useRouterState } from '@tanstack/react-router'
import { createContext, useContext, useMemo } from 'react'

import type { WebAuthService } from '../../../builtin/auth/index.js'
import type { ErrorRuntime } from '../../../builtin/errors/index.js'
import type { Platform } from '../../../builtin/platform/index.js'
import type { WebToast } from '../../../builtin/toast/index.js'
import type { AnyWebApp } from '../../app/define.js'
import type { WebCore, WebRouteMatchView, WebRouter } from '../define.js'

/** 装配期的 core：env 与 services 已经确定，但还没和应用定义的类型对上 */
export interface RuntimeCore {
  readonly env: object
  readonly router: WebRouter
  readonly services: Readonly<Record<string, unknown>>
  readonly auth?: WebAuthService
  /** 命中未登录受保护页时是否自动拉起登录弹窗；默认 true */
  readonly authAutoSignin?: boolean
  readonly toaster: WebToast
  /** 标准错误运行时；直接构造测试 core 时可以省略。 */
  readonly errors?: ErrorRuntime
  readonly platform: Platform
}

export const WebCoreContext = createContext<RuntimeCore | null>(null)

/**
 * 在路由组件、布局或任意后代组件里读取 core。
 *
 * ```ts
 * const core = useCore<typeof app>()
 * const todos = core.services.todos
 * ```
 */
export function useCore<App extends AnyWebApp = AnyWebApp>(): WebCore<App> {
  const core = useContext(WebCoreContext)
  if (core === null) {
    throw new Error('[web] useCore 只能在 web 应用内使用')
  }
  // Context 无法按消费者泛型实例化；env 与 services 在装配时已唯一确定，这里的转型是安全的。
  return core as unknown as WebCore<App>
}

/** 内核专用：读取包含 errors / authAutoSignin 的完整运行态，不从公共入口导出。 */
export function useOptionalRuntimeCore(): RuntimeCore | null {
  return useContext(WebCoreContext)
}

/**
 * 读取 core，但在应用外（独立预览、组件单测）返回 null。
 *
 * 仅供内部组装件做「有路由就接管、没有就退回普通 `<a>`」的降级，业务代码仍应使用 `useCore()`。
 */
export function useOptionalCore<App extends AnyWebApp = AnyWebApp>(): WebCore<App> | null {
  return useOptionalRuntimeCore() as WebCore<App> | null
}

/** 直接读取宿主平台：`useCore().platform` 的快捷方式 */
export function usePlatform(): Platform {
  return useCore().platform
}

/** 订阅需要的原始状态字段；它们都是稳定值（字符串 / 对象引用），可以直接交给选择器 */
function useRouteSignals(): readonly unknown[] {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const searchStr = useRouterState({ select: (state) => state.location.searchStr })
  const hash = useRouterState({ select: (state) => state.location.hash })
  const leaf = useRouterState({ select: (state) => state.matches[state.matches.length - 1] })
  return [pathname, searchStr, hash, leaf]
}

/**
 * 响应式读取当前路径（不含查询串与锚点）。
 *
 * 外壳和页面不要自己 `useSyncExternalStore(router.subscribe, router.current)`：
 * 订阅与缓存由内核管理，这个 hook 只在路径真正变化时触发重渲染。
 */
export function useRoutePath(): string {
  return useRouterState({ select: (state) => state.location.pathname })
}

/**
 * 响应式读取当前命中的页面（`router.match()` 的订阅版）。
 *
 * 路径、查询串、锚点或命中的节点变化时重新计算；返回 `WebRouteMatchView`，
 * 与直接调用 `router.match()` 的视图完全一致。
 */
export function useRouteMatch(): WebRouteMatchView | undefined {
  const core = useContext(WebCoreContext)
  if (core === null) {
    throw new Error('[web] useRouteMatch 只能在 web 应用内使用')
  }
  const router = core.router
  const [pathname, searchStr, hash, leaf] = useRouteSignals()
  return useMemo(
    () => router.match(),
    // 原始字段一变，match() 的结果就可能变；leaf 的引用覆盖参数与 loader 数据
    [hash, leaf, pathname, router, searchStr],
  )
}
