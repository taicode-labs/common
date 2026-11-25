import { Component, Suspense, createElement, useSyncExternalStore } from 'react'

import type { ComponentType, ErrorInfo, ReactElement, ReactNode } from 'react'

export interface WebLayoutProps {
  readonly children: ReactNode
}

/**
 * 路由布局：包在页面外层。
 *
 * 多条路由共用同一个组件引用时，切换路由会保留它的实例与 state；换成另一个布局才会重新挂载。
 */
export type WebLayout = ComponentType<WebLayoutProps>

/** 渲染用的路由条目：页面已经解析成组件，懒加载在 `defineWebApp` 时包成 `lazy()` */
interface RouterEntry {
  readonly path: string
  readonly title: string
  readonly page: ComponentType
  readonly layout?: WebLayout
}

/** common 内置路由需要的最小能力；替换成 react-router 等实现时保持这个形状即可 */
export interface WebRouter {
  readonly routes: readonly RouterEntry[]
  current(): string
  subscribe(listener: () => void): () => void
  navigate(path: string): void
}

export interface WebShellProps {
  readonly router: WebRouter
  readonly children: ReactNode
}

/** 可选的应用外壳：布局、导航、全局 Provider 都放在这里，页面内容通过 children 传入 */
export type WebShell = ComponentType<WebShellProps>

function readPath(): string {
  if (typeof window === 'undefined') return '/'
  const path = window.location.hash.replace(/^#/, '')
  return path === '' ? '/' : path
}

/**
 * hashchange 只监听一次：路由会在 HMR 里反复重建，每个 router 各挂一个监听会越积越多。
 */
const hashListeners = new Set<() => void>()
let hashListening = false

function subscribeHash(listener: () => void): () => void {
  hashListeners.add(listener)
  if (!hashListening && typeof window !== 'undefined') {
    hashListening = true
    window.addEventListener('hashchange', () => {
      for (const item of hashListeners) item()
    })
  }
  return () => { hashListeners.delete(listener) }
}

/** 最小 hash 路由；不绑定具体路由库，装配器只依赖 `WebRouter` 接口 */
export function createHashRouter(routes: readonly RouterEntry[]): WebRouter {
  return {
    routes,
    current: readPath,
    subscribe: subscribeHash,
    navigate(path) {
      if (typeof window !== 'undefined') window.location.hash = path
    },
  }
}

interface PageErrorBoundaryProps {
  readonly children: ReactNode
}

interface PageErrorBoundaryState {
  readonly failed: boolean
}

class PageErrorBoundary extends Component<PageErrorBoundaryProps, PageErrorBoundaryState> {
  state: PageErrorBoundaryState = { failed: false }

  static getDerivedStateFromError(): PageErrorBoundaryState {
    return { failed: true }
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('[web] 页面渲染失败', error, info)
  }

  render(): ReactNode {
    return this.state.failed ? <div className="p-6 text-sm text-muted-foreground">页面渲染失败</div> : this.props.children
  }
}

interface RouterViewProps {
  readonly router: WebRouter
  /** 页面 chunk 加载时的占位内容 */
  readonly fallback?: ReactNode
}

/** 没有声明 layout 的路由用它兜底；模块级引用保证切换时类型稳定 */
function PassThroughLayout(params: WebLayoutProps): ReactNode {
  return params.children
}

/** 路由出口：订阅当前路径，渲染命中的页面，并统一处理 lazy 加载与渲染错误 */
function RouterView(props: RouterViewProps): ReactElement {
  const { router, fallback = <div className="p-6 text-sm text-muted-foreground">加载中…</div> } = props
  const path = useSyncExternalStore(router.subscribe, router.current)
  const route = router.routes.find((item) => item.path === path)
  const Layout = route?.layout ?? PassThroughLayout

  return (
    <Layout>
      <PageErrorBoundary key={path}>
        <Suspense fallback={fallback}>
          {route === undefined
            ? <div className="p-6 text-sm text-muted-foreground">没有这个页面：{path}</div>
            : createElement(route.page)}
        </Suspense>
      </PageErrorBoundary>
    </Layout>
  )
}

interface WebAppRootProps {
  readonly router: WebRouter
  readonly shell?: WebShell
}

/** common 内置的根应用：路由出口 + 可选外壳；`mountWebApp` 只负责挂载它的返回值 */
export function WebAppRoot(props: WebAppRootProps): ReactElement {
  const view = <RouterView router={props.router} />
  if (props.shell === undefined) return view
  return createElement(props.shell, { router: props.router, children: view })
}
