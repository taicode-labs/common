import {
  Outlet,
  RouterProvider,
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  redirect as engineRedirect,
  useMatch,
  useRouterState,
} from '@tanstack/react-router'
import { Suspense, createContext, createElement, useContext } from 'react'

import type { WebServiceModule, WebViewOf } from './define.js'
import type { WebApp, WebAppEnv, WebAppServices } from './app.js'
import type {
  WebAppGroupRoute,
  WebAppPageRoute,
  WebAppRoute,
  WebRouteComponentProps,
  WebRouteComponentRef,
  WebRoutePlanNode,
  WebRouteSummary,
} from './route.js'
import type { WebSearchSchema } from './search.js'
import type { AnyRoute, AnyRouter } from '@tanstack/react-router'
import type { ComponentType, ReactElement, ReactNode } from 'react'

/** common 内置路由需要的最小能力；替换成其它引擎时保持这个形状即可 */
export interface WebRouter {
  /** 无需参数即可导航的页面摘要，供 shell 生成导航 */
  readonly routes: readonly WebRouteSummary[]
  /** 当前路径（不含 basepath、查询串与锚点） */
  current(): string
  /** 当前命中的页面节点；没有匹配或仍停在重定向时是 undefined */
  match(): WebRouteMatchView | undefined
  subscribe(listener: () => void): () => void
  navigate(path: string): void
  back(): void
  forward(): void
}

/** `router.match()` 的视图：参数已按节点自己的路径过滤，search 已解析 */
export interface WebRouteMatchView {
  readonly path: string
  readonly chain: readonly WebAppRoute[]
  readonly meta: Readonly<Record<string, unknown>>
  readonly params: Readonly<Record<string, string | undefined>>
  readonly search: unknown
  readonly hash: string
}

export interface WebShellProps {
  readonly router: WebRouter
  readonly children: ReactNode
}

/** 可选的应用外壳：布局、导航、全局 Provider 都放在这里，页面内容通过 children 传入 */
export type WebShell = ComponentType<WebShellProps>

/**
 * 路由组件能拿到的完整 core：应用级 env、路由器，以及按模块名索引的 service 映射。
 *
 * `services` 的键来自 `defineWebApp({ services })`，页面用 `core.services.todos` 直接取；
 * 模块层只开放 service，client 不暴露给页面。
 */
export interface WebCore<
  Env extends object = object,
  Services extends readonly WebServiceModule[] = readonly WebServiceModule[],
> {
  readonly env: Env
  readonly router: WebRouter
  readonly services: WebViewOf<Services, 'service'>
}

/** `typeof app` 对应的 core：env 与 services 都从应用定义推导 */
export type WebAppCore<App extends WebApp> = WebCore<WebAppEnv<App>, WebAppServices<App>>

const WebCoreContext = createContext<WebCore | null>(null)

/**
 * 在路由组件、布局或任意后代组件里读取 core。
 *
 * ```ts
 * const core = useWebCore<typeof app>()
 * const todos = core.services.todos
 * ```
 */
export function useWebCore<App extends WebApp = WebApp>(): WebAppCore<App> {
  const core = useContext(WebCoreContext)
  if (core === null) {
    throw new Error('[web] useWebCore 只能在 web 应用内使用')
  }
  // Context 无法按消费者泛型实例化；env 与 services 在装配时已唯一确定，这里的转型是安全的。
  return core as unknown as WebAppCore<App>
}

export interface WebRouterOptions {
  readonly plan: readonly WebRoutePlanNode[]
  readonly services: Readonly<Record<string, unknown>>
  readonly env: object
  readonly shell?: WebShell
}

/** 装配器的 router 模块值：外壳要到 app 模块 create 时才知道，所以延后一步 */
export type WebRouterFactory = (shell?: WebShell) => WebRouterRuntime

export interface WebRouterRuntime {
  readonly router: WebRouter
  readonly element: ReactElement
  /** 首次匹配已经写入引擎状态；挂载前 await 它，避免先渲染空树再补内容 */
  readonly ready: Promise<void>
}

/* -------------------------------------------------------------------------- */
/* 编译期节点与根上下文                                                        */
/* -------------------------------------------------------------------------- */

interface CompiledRouteNode {
  readonly plan: WebRoutePlanNode
  /** 页面节点的组件；分组为空。具体泛型已在路由树里擦除，渲染时按节点数据注入 props */
  readonly component?: WebRouteComponentRef<string, unknown, unknown>
  /** 本节点自己声明的 search；不继承父级 */
  readonly search?: WebSearchSchema<unknown>
}

interface RouteStaticData {
  readonly node: CompiledRouteNode
}

interface RootConfig {
  readonly router: WebRouter
  readonly shell?: WebShell
}

const RootConfigContext = createContext<RootConfig | null>(null)

const DEFAULT_LOADING: ReactNode = <div className="p-6 text-sm text-muted-foreground">加载中…</div>

/* -------------------------------------------------------------------------- */
/* 路径折算                                                                    */
/* -------------------------------------------------------------------------- */

/** `:id` → `$id`，`:id?` → `{-$id}`，其余原样 */
function enginePathOf(relative: string): string {
  if (relative === '/') return '/'
  return relative
    .split('/')
    .map((segment) => {
      const optional = /^:([^/?]+)\?$/.exec(segment)
      if (optional !== null && optional[1] !== undefined) return `{-$${optional[1]}}`
      const required = /^:([^/?]+)$/.exec(segment)
      if (required !== null && required[1] !== undefined) return `$${required[1]}`
      return segment
    })
    .join('/')
}

function pickParams(
  params: Readonly<Record<string, unknown>>,
  keys: readonly string[],
): Readonly<Record<string, string | undefined>> {
  const result: Record<string, string | undefined> = {}
  for (const key of keys) {
    const value = params[key]
    if (typeof value === 'string') result[key] = value
  }
  return result
}

function parseSearch(schema: WebSearchSchema<unknown> | undefined, searchStr: string): unknown {
  if (schema === undefined) return {}
  return schema.parse(new URLSearchParams(searchStr))
}

function nearestSearchSchema(chain: readonly { readonly search?: WebSearchSchema<unknown> }[]): WebSearchSchema<unknown> | undefined {
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    const schema = chain[index]?.search
    if (schema !== undefined) return schema
  }
  return undefined
}

function servicesFor(
  source: { readonly uses: readonly { readonly layer: string; readonly name: string }[] },
  services: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const view: Record<string, unknown> = {}
  for (const module of source.uses) {
    if (module.layer === 'service') view[module.name] = services[module.name]
  }
  return view
}

/* -------------------------------------------------------------------------- */
/* 稳定视图                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * 所有页面节点共用的组件。
 *
 * 节点差异全部走 `staticData`：HMR 重建路由树时组件引用不变，React 才能按类型复用
 * 实例——页面组件的 state 因此只在它自己的类型变化时丢失。
 */
function RouteNodeView(): ReactElement {
  const compiled = useNode()
  // 引擎的泛型需要整棵注册过的路由树，这里只用到最近匹配的少量字段，直接按形状取。
  const match = useMatch({
    select: (item: { readonly params: unknown; readonly loaderData?: unknown }) => ({
      params: item.params as Readonly<Record<string, unknown>>,
      data: item.loaderData,
    }),
  } as never) as { readonly params: Readonly<Record<string, unknown>>; readonly data: unknown }
  const searchStr = useRouterState({ select: (state) => state.location.searchStr })
  const Component = compiled.component
  if (Component === undefined) {
    throw new Error(`[web] 页面路由 "${compiled.plan.fullPath}" 没有绑定组件`)
  }
  const fallback = (compiled.plan.route as WebAppPageRoute).loading ?? DEFAULT_LOADING
  const hasChildren = compiled.plan.children.length > 0
  const props = {
    params: pickParams(match.params, compiled.plan.ownParamKeys),
    search: parseSearch(compiled.search, searchStr),
    data: match.data,
    ...(hasChildren ? { children: createElement(Outlet) } : {}),
  } as WebRouteComponentProps<string, unknown, unknown>

  return (
    <Suspense fallback={fallback}>
      {createElement(Component as ComponentType<WebRouteComponentProps<string, unknown, unknown>>, props)}
    </Suspense>
  )
}

/** 分组没有自己的视图，只把 children 渲染下去 */
function GroupOutletView(): ReactElement {
  return <Outlet />
}

/** 根视图：外壳包住路由出口；外壳为空时直接渲染出口 */
function RootShellView(): ReactElement {
  const config = useContext(RootConfigContext)
  if (config === null) throw new Error('[web] 根视图缺少应用上下文')
  if (config.shell === undefined) return <Outlet />
  return createElement(config.shell, { router: config.router, children: createElement(Outlet) })
}

function RootNotFoundView(): ReactElement {
  const path = useRouterState({ select: (state) => state.location.pathname })
  return <div className="p-6 text-sm text-muted-foreground">没有这个页面：{path}</div>
}

/** 页面渲染错误：优先用节点声明的 error 组件 */
function RouteErrorView(props: { readonly error: unknown; readonly reset?: () => void }): ReactElement {
  const compiled = useNode()
  const Component = compiled.plan.route.error
  if (Component !== undefined) {
    return createElement(Component, { error: props.error, reset: props.reset ?? (() => {}) })
  }
  return <div className="p-6 text-sm text-muted-foreground">页面渲染失败</div>
}

/** 路径没匹配上时 TanStack 交给就近节点；这里统一按当前路径展示 */
function RouteNotFoundView(): ReactElement {
  const compiled = useNode()
  const path = useRouterState({ select: (state) => state.location.pathname })
  const Component = compiled.plan.route.notFound
  if (Component !== undefined) return createElement(Component, { path })
  return <div className="p-6 text-sm text-muted-foreground">没有这个页面：{path}</div>
}

function useNode(): CompiledRouteNode {
  return useMatch({
    select: (item: { readonly staticData: unknown }) => (item.staticData as RouteStaticData).node,
  } as never) as CompiledRouteNode
}

/* -------------------------------------------------------------------------- */
/* 编译                                                                        */
/* -------------------------------------------------------------------------- */

function compileList(
  plan: readonly WebRoutePlanNode[],
  services: Readonly<Record<string, unknown>>,
  parent: AnyRoute,
): AnyRoute[] {
  return plan.map((node) => compileNode(node, services, parent))
}

function compileNode(
  node: WebRoutePlanNode,
  services: Readonly<Record<string, unknown>>,
  parent: AnyRoute,
): AnyRoute {
  const route = node.route
  const options: Record<string, unknown> = {
    getParentRoute: () => parent,
    path: enginePathOf(node.relative),
  }

  if (node.kind === 'page') {
    const page = route as WebAppPageRoute
    const compiled: CompiledRouteNode = {
      plan: node,
      component: page.component as unknown as WebRouteComponentRef<string, unknown, unknown>,
      search: page.search as WebSearchSchema<unknown> | undefined,
    }
    options.staticData = { node: compiled } satisfies RouteStaticData
    options.component = RouteNodeView
    options.errorComponent = RouteErrorView
    options.notFoundComponent = RouteNotFoundView
    if (page.loader !== undefined) {
      options.loader = createLoader(node, page.loader, services)
    }
    const route_ = createRoute(options as never) as unknown as AnyRoute
    const children = compileList(node.children, services, route_)
    if (children.length > 0) route_.addChildren(children)
    return route_
  }

  if (node.kind === 'group') {
    const group = route as WebAppGroupRoute
    options.staticData = { node: { plan: node } satisfies CompiledRouteNode } satisfies RouteStaticData
    options.component = GroupOutletView
    options.errorComponent = RouteErrorView
    options.notFoundComponent = RouteNotFoundView
    if (group.loader !== undefined) {
      options.loader = createLoader(node, group.loader, services)
    }
    const route_ = createRoute(options as never) as unknown as AnyRoute
    const children = compileList(node.children, services, route_)
    route_.addChildren(children)
    return route_
  }

  options.staticData = { node: { plan: node } satisfies CompiledRouteNode } satisfies RouteStaticData
  options.beforeLoad = (context: {
    readonly params: Readonly<Record<string, unknown>>
    readonly location: {
      readonly pathname: string
      readonly searchStr: string
      readonly hash: string
    }
  }): void => {
    const redirect = route as { readonly redirect: string | ((match: unknown) => string) }
    const target = typeof redirect.redirect === 'function'
      ? redirect.redirect({
          kind: 'redirect',
          path: context.location.pathname,
          chain: node.chain,
          leaf: redirect,
          meta: node.meta,
          params: pickParams(context.params, node.ownParamKeys),
          search: parseSearch(nearestSearchSchema(node.chain), context.location.searchStr),
          hash: context.location.hash,
        })
      : redirect.redirect
    throw engineRedirect({ href: target })
  }
  return createRoute(options as never) as unknown as AnyRoute
}

function ownSearchOf(node: WebRoutePlanNode): WebSearchSchema<unknown> | undefined {
  return (node.route as { readonly search?: WebSearchSchema<unknown> }).search
}

function createLoader(
  node: WebRoutePlanNode,
  source: NonNullable<WebAppPageRoute['loader']>,
  services: Readonly<Record<string, unknown>>,
): (context: {
  readonly params: Readonly<Record<string, unknown>>
  readonly abortController: AbortController
  readonly location: { readonly searchStr: string }
}) => unknown {
  const isFunction = typeof source === 'function'
  const definition = isFunction ? undefined : source
  const uses: readonly { readonly layer: string; readonly name: string }[] = definition?.uses ?? []
  return (context) => {
    const loaderContext = {
      params: pickParams(context.params, node.ownParamKeys),
      search: parseSearch(ownSearchOf(node), context.location.searchStr),
      meta: node.meta,
      services: servicesFor({ uses }, services),
      signal: context.abortController.signal,
    }
    return isFunction ? source(loaderContext as never) : definition?.load(loaderContext as never)
  }
}

/* -------------------------------------------------------------------------- */
/* 装配                                                                        */
/* -------------------------------------------------------------------------- */

function collectSummaries(plan: readonly WebRoutePlanNode[]): WebRouteSummary[] {
  const summaries: WebRouteSummary[] = []
  const walk = (nodes: readonly WebRoutePlanNode[]): void => {
    for (const node of nodes) {
      if (node.kind === 'page' && !node.fullPath.includes(':')) {
        summaries.push({ path: node.fullPath, title: (node.route as WebAppPageRoute).title })
      }
      walk(node.children)
    }
  }
  walk(plan)
  return summaries
}

/** 当前命中：参数与 search 都按叶子节点自己的声明解读 */
function readMatch(engine: AnyRouter): WebRouteMatchView | undefined {
  const matches = engine.state.matches
  const leaf = matches[matches.length - 1]
  if (leaf === undefined) return undefined
  const compiled = (leaf.staticData as RouteStaticData | undefined)?.node
  if (compiled === undefined || compiled.plan.kind !== 'page') return undefined
  return {
    path: engine.state.location.pathname,
    chain: compiled.plan.chain,
    meta: compiled.plan.meta as Readonly<Record<string, unknown>>,
    params: pickParams(
      (leaf as { readonly params: Readonly<Record<string, unknown>> }).params,
      compiled.plan.ownParamKeys,
    ),
    search: parseSearch(compiled.search, engine.state.location.searchStr),
    hash: engine.state.location.hash,
  }
}

export function createWebRouter(options: WebRouterOptions): WebRouterRuntime {
  const summaries = Object.freeze(collectSummaries(options.plan))

  const rootRoute = createRootRoute({
    component: RootShellView,
    notFoundComponent: RootNotFoundView,
  })
  const children = compileList(options.plan, options.services, rootRoute)
  if (children.length > 0) rootRoute.addChildren(children)

  const engine = createRouter({
    routeTree: rootRoute,
    history: createHashHistory(),
    parseSearch: (raw: string) => Object.fromEntries(new URLSearchParams(raw)),
    stringifySearch: (search: Record<string, unknown>) => new URLSearchParams(search as Record<string, string>).toString(),
  } as never) as unknown as AnyRouter

  const listeners = new Set<() => void>()
  const notify = (): void => { for (const listener of listeners) listener() }
  engine.subscribe('onResolved', notify)
  // HMR update 会复用同一位置的 RouterProvider 实例，TanStack 不会再对新 router 做首次
  // 加载；先自己加载完再交给 React，挂载时才能直接复用原来的页面实例（而不是先卸载空树）。
  const ready = engine.load({ sync: true }).catch(() => {})

  const router: WebRouter = {
    routes: summaries,
    current: () => engine.state.location.pathname,
    match: () => readMatch(engine),
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    navigate(path) {
      engine.navigate({ to: path } as never)
    },
    back() {
      engine.history.back()
    },
    forward() {
      engine.history.forward()
    },
  }

  const core: WebCore = { env: options.env, router, services: options.services }
  const element = (
    <WebCoreContext.Provider value={core}>
      <RootConfigContext.Provider value={{ router, shell: options.shell }}>
        <RouterProvider router={engine as never} />
      </RootConfigContext.Provider>
    </WebCoreContext.Provider>
  )

  return { router, element, ready }
}
