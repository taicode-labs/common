import { createRoot } from 'react-dom/client'

import { startWebApp } from './app.js'

import type { StartWebAppOptions, WebApp, WebAppHandle } from './app.js'

export interface MountWebAppOptions<Env extends object = object> extends StartWebAppOptions<Env> {
  /** 挂载容器（通常是宿主的 `#root`） */
  readonly container: Element | DocumentFragment
}

export interface WebAppMount {
  readonly handle: WebAppHandle
  /** 卸载 React 树并逆拓扑序释放全部模块；重复调用无副作用 */
  unmount(): Promise<void>
}

/**
 * 启动并挂载 web 应用 = `startWebApp` + `createRoot`。
 *
 * 根应用由 common 内置：它接收 `defineWebApp` 里的 routes 与 shell，负责路由出口、
 * Suspense 和错误边界。这里只负责把产出的元素挂到容器上。
 */
export async function mountWebApp<Env extends object = object>(app: WebApp<Env>, options: MountWebAppOptions<Env>): Promise<WebAppMount> {
  const routes = app.definition.routes
  if (routes === undefined || routes.length === 0) {
    throw new Error('[web] mountWebApp 需要 routes：在 defineWebApp 里声明至少一条路由')
  }

  const handle = await startWebApp(app, { env: options.env })
  if (handle.root === undefined) {
    throw new Error('[web] startWebApp 没有产出根应用：检查 defineWebApp 的 routes')
  }

  const renderer = createRoot(options.container)
  renderer.render(handle.root)

  let unmounted = false
  return {
    handle,
    async unmount(): Promise<void> {
      if (unmounted) return
      unmounted = true
      renderer.unmount()
      await handle.dispose()
    },
  }
}
