import { createRoot } from 'react-dom/client'

import { startWebApp } from './app.js'

import type { StartWebAppOptions, WebApp, WebAppHandle } from './app.js'
import type { WebModule } from './define.js'
import type { ReactElement } from 'react'

export interface MountWebAppOptions<Env extends object = object> extends StartWebAppOptions<Env> {
  /** 挂载容器（通常是宿主的 `#root`） */
  readonly container: Element | DocumentFragment
}

export interface WebAppMount {
  readonly handle: WebAppHandle
  /** 卸载 React 树并逆序释放全部模块；重复调用无副作用 */
  unmount(): Promise<void>
}

/**
 * 启动并挂载 web 应用 = `startWebApp` + `createRoot`。
 *
 * React 只负责渲染 `react:app` 模块产出的元素；组件拿 service 的方式是「page 模块在
 * create 时闭包传给组件」，这里不做任何全局查找，卸载时也不留下注册表。
 */
export async function mountWebApp<Env extends object = object>(app: WebApp<Env, ReactElement>, options: MountWebAppOptions<Env>): Promise<WebAppMount> {
  const root: WebModule<'react:app', string, ReactElement> | undefined = app.definition.app
  if (root === undefined) {
    throw new Error('[web] mountWebApp 需要 react:app 根模块：在 defineWebApp 里补上 app')
  }

  const handle = await startWebApp(app, { env: options.env })
  const renderer = createRoot(options.container)
  renderer.render(handle.get(root))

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
