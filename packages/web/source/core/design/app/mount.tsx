import { createRoot } from 'react-dom/client'

import { startWebApp } from './boot/assemble.js'

import type { AnyWebApp } from './define.js'
import type { StartWebAppOptions, WebAppHandle } from './boot/assemble.js'

export interface MountWebAppOptions<Env extends object = object> extends Omit<StartWebAppOptions<Env>, 'previous'> {
  /** 挂载容器（通常是宿主的 `#root`） */
  readonly container: Element | DocumentFragment
}

export interface WebAppMount<Env extends object = object> {
  /** 当前生效的装配结果；`update` 之后会换成新的 */
  readonly handle: WebAppHandle
  /**
   * 用新的应用定义替换当前应用（HMR 用）。
   *
   * 新定义先完成装配，再一次性把 React 树切过去，最后释放旧模块；装配失败时旧应用继续
   * 运行。身份未变的模块（client / service / shell）沿用旧实例，因此 service 状态与
   * shell / layout 的 state 会保留；路由组件按 React 位置与类型复用。多次调用按顺序串行执行。
   */
  update(app: AnyWebApp<Env>): Promise<void>
  /** 卸载 React 树并逆拓扑序释放全部模块；重复调用无副作用 */
  unmount(): Promise<void>
}

/**
 * 启动并挂载 web 应用 = `startWebApp` + `createRoot`。
 *
 * 根应用由 common 内置：它接收 `defineWeb` 里的 routes 与 shell，负责路由出口、
 * Suspense 和错误边界。这里只负责把产出的元素挂到容器上。
 */
export async function mountWebApp<Env extends object = object>(app: AnyWebApp<Env>, options: MountWebAppOptions<Env>): Promise<WebAppMount<Env>> {
  const routes = app.definition.routes
  if (routes === undefined || routes.length === 0) {
    throw new Error('[web] mountWebApp 需要 routes：在 defineWeb 里声明至少一条路由')
  }

  const first = await startWebApp(app, { env: options.env })
  if (first.root === undefined) {
    throw new Error('[web] startWebApp 没有产出根应用：检查 defineWeb 的 routes')
  }

  let current = first
  const renderer = createRoot(options.container)
  renderer.render(first.root)

  let unmounted = false
  /** 串行化 update；失败的调用不能卡住后续更新 */
  let queue: Promise<void> = Promise.resolve()

  return {
    get handle(): WebAppHandle {
      return current
    },
    update(nextApp: AnyWebApp<Env>): Promise<void> {
      const run = queue.then(async () => {
        if (unmounted) return

        const next = await startWebApp(nextApp, { env: options.env, previous: current })
        if (next.root === undefined) {
          await next.dispose().catch(() => {})
          throw new Error('[web] startWebApp 没有产出根应用：检查 defineWeb 的 routes')
        }

        const previous = current
        current = next
        renderer.render(next.root)
        await previous.dispose()
      })
      queue = run.catch(() => {})
      return run
    },
    async unmount(): Promise<void> {
      if (unmounted) return
      unmounted = true
      await queue
      renderer.unmount()
      await current.dispose()
    },
  }
}

