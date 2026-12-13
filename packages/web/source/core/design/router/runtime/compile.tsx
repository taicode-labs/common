import {
  Outlet,
  createRoute,
  redirect as engineRedirect,
  useMatch,
  useRouterState,
} from '@tanstack/react-router'
import { Suspense, createElement, useCallback, useMemo } from 'react'

import { WebErrorBoundary } from './error-boundary.js'
import { logger } from '../../../builtin/logger/index.js'
import { useCore } from './context.js'
import { parseQuery } from '../url.js'
import { isWebAccessDeniedError } from './access-error.js'
import { RouteAccessView } from './access-view.js'

import type { WebAuthService } from '../../../builtin/auth/index.js'
import type { WebGuardTask, WebRequestContext } from '../guard.js'
import type {
  WebAppGroupRoute,
  WebAppPageRoute,
  WebAppRoute,
  WebAppTreePageRoute,
  WebRouteComponentProps,
  WebRouteComponentRef,
  WebRouteErrorComponent,
  WebRoutePageMatch,
  WebRoutePlanNode,
} from '../route.js'
import type { WebSearchPatch, WebSearchSchema, WebSearchUpdateOptions } from '../search.js'
import type { AnyRoute } from '@tanstack/react-router'
import type { ComponentType, ReactElement, ReactNode } from 'react'

export interface CompiledRouteNode {
  readonly plan: WebRoutePlanNode
  /** 页面节点的组件；分组为空。具体泛型已在路由树里擦除，渲染时按节点数据注入 props */
  readonly component?: WebRouteComponentRef<string, unknown, unknown>
  /** 本节点自己声明的 search；不继承父级 */
  readonly search?: WebSearchSchema<unknown>
  /**
   * 有效错误组件：本节点 `error` ?? 链上最近的 `error`。
   *
   * 编译期就算好，只有非空时才挂 `errorComponent`；没有声明的节点交给引擎上冒，
   * 最终由根路由的应用级兜底接管。渲染错误组件时直接用它，不再只读本节点。
   */
  readonly error?: WebRouteErrorComponent
}

export interface RouteStaticData {
  readonly node: CompiledRouteNode
}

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

/** 完整 URL 参数：只去掉非字符串值，不按节点过滤 */
export function allParams(
  params: Readonly<Record<string, unknown>>,
): Readonly<Record<string, string | undefined>> {
  const result: Record<string, string | undefined> = {}
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === 'string') result[key] = value
  }
  return result
}

export function parseSearch(schema: WebSearchSchema<unknown> | undefined, searchStr: string): unknown {
  if (schema === undefined) return {}
  return schema.parse(new URLSearchParams(searchStr))
}

function searchParamsOf(search: Readonly<Record<string, unknown>>): URLSearchParams {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(search)) {
    const values = Array.isArray(value) ? value : [value]
    for (const item of values) {
      if (item === undefined || item === null) continue
      params.append(key, String(item))
    }
  }
  return params
}

function nearestSearchSchema(chain: readonly { readonly search?: WebSearchSchema<unknown> }[]): WebSearchSchema<unknown> | undefined {
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    const schema = chain[index]?.search
    if (schema !== undefined) return schema
  }
  return undefined
}

/** 链上最近的声明（从叶子往上找）；`chain` 是路由本身，含本节点 */
function nearestOnChain<T>(
  chain: readonly WebAppRoute[],
  pick: (route: WebAppRoute) => T | undefined,
): T | undefined {
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    const route = chain[index]
    if (route === undefined) continue
    const value = pick(route)
    if (value !== undefined) return value
  }
  return undefined
}

export function servicesFor(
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
  const { router } = useCore()
  // 引擎的泛型需要整棵注册过的路由树，这里只用到最近匹配的少量字段，直接按形状取。
  const match = useMatch({
    select: (item: { readonly params: unknown; readonly loaderData?: unknown }) => ({
      params: item.params as Readonly<Record<string, unknown>>,
      data: item.loaderData,
    }),
  } as never) as { readonly params: Readonly<Record<string, unknown>>; readonly data: unknown }
  const searchStr = useRouterState({ select: (state) => state.location.searchStr })
  // 同一 searchStr 下 props.search 保持引用稳定；解析失败照旧抛给本节点的错误边界
  const search = useMemo(() => parseSearch(compiled.search, searchStr), [compiled.search, searchStr])
  const updateSearch = useCallback((
    patch: WebSearchPatch<unknown> | ((current: unknown) => WebSearchPatch<unknown>),
    options?: WebSearchUpdateOptions,
  ) => {
    const current = parseSearch(compiled.search, searchStr)
    const nextPatch = typeof patch === 'function' ? patch(current) : patch
    router.navigate(compiled.plan.fullPath, {
      params: match.params as Readonly<Record<string, string | number | undefined>>,
      search: { ...(current as Record<string, unknown>), ...nextPatch },
      replace: options?.replace === true,
    })
  }, [compiled.plan.fullPath, compiled.search, match.params, router, searchStr])
  const Component = compiled.component
  if (Component === undefined) {
    throw new Error(`[web] 页面路由 "${compiled.plan.fullPath}" 没有绑定组件`)
  }
  // 节点自己声明的 loading 优先，没有时用内核内置加载态
  const fallback = (compiled.plan.route as WebAppPageRoute).loading ?? DEFAULT_LOADING
  const hasChildren = compiled.plan.children.length > 0
  const props = {
    params: pickParams(match.params, compiled.plan.ownParamKeys),
    search,
    updateSearch,
    data: match.data,
    ...(hasChildren ? { children: createElement(Outlet) } : {}),
  } as WebRouteComponentProps<string, unknown, unknown>

  const content = (
    <Suspense fallback={fallback}>
      {createElement(Component as ComponentType<WebRouteComponentProps<string, unknown, unknown>>, props)}
    </Suspense>
  )
  // 内核给节点自动挂错误边界：有效组件在编译期算好（本节点 ?? 链上最近），渲染错误
  // 停在最近的声明者；没有声明时不挂，交给上层的应用级边界。
  const errorComponent = compiled.error
  if (errorComponent === undefined) return content
  return (
    <WebErrorBoundary
      onError={(error) => { logger.error(`页面渲染失败：${compiled.plan.fullPath}`, error) }}
      fallback={(error, reset) => createElement(errorComponent, { error, reset })}
    >
      {content}
    </WebErrorBoundary>
  )
}

/** 分组没有自己的视图，只把 children 渲染下去 */
function GroupOutletView(): ReactElement {
  return <Outlet />
}

/** 页面渲染错误：渲染编译期算出的有效组件（本节点 ?? 链上最近） */
export function RouteErrorView(props: { readonly error: unknown; readonly reset?: () => void }): ReactElement {
  const compiled = useNode()
  // 守卫拒绝（未登录 / 无权限）：渲染内核内置说明页，不落到业务的渲染错误组件
  if (isWebAccessDeniedError(props.error)) {
    return <RouteAccessView kind={props.error.kind} />
  }
  const Component = compiled.error
  if (Component !== undefined) {
    return createElement(Component, { error: props.error, reset: props.reset ?? (() => {}) })
  }
  return <div className="p-6 text-sm text-muted-foreground">页面渲染失败</div>
}

/** 路径没匹配上时 TanStack 交给就近节点；节点声明了 notFound 就用它，否则内置文案 */
export function RouteNotFoundView(): ReactElement {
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

export function compileList(
  plan: readonly WebRoutePlanNode[],
  services: Readonly<Record<string, unknown>>,
  parent: AnyRoute,
  guardRunner: GuardRunner | undefined,
  request: WebRequestContext | undefined,
): AnyRoute[] {
  return plan.map((node) => compileNode(node, services, parent, guardRunner, request))
}

function compileNode(
  node: WebRoutePlanNode,
  services: Readonly<Record<string, unknown>>,
  parent: AnyRoute,
  guardRunner: GuardRunner | undefined,
  request: WebRequestContext | undefined,
): AnyRoute {
  const route = node.route
  // 错误边界按「叶子 → 链上最近 → 根兜底」回退：先算本节点的有效组件，没有就不挂
  // errorComponent，让引擎把错误交给链上最近的声明者。
  const error = nearestOnChain(node.chain, (item) => item.error)
  // 声明了 access 的节点需要在本级接住守卫抛出的「拒绝」错误，才能把内置页渲染在
  // 布局出口里；否则会被冒泡到根级、连外壳一起替换掉。
  const needsAccessBoundary = node.access !== undefined
  const options: Record<string, unknown> = {
    getParentRoute: () => parent,
    path: enginePathOf(node.relative),
    ...(error === undefined && !needsAccessBoundary ? {} : { errorComponent: RouteErrorView }),
  }

  if (node.kind === 'page') {
    const page = route as WebAppPageRoute
    const compiled: CompiledRouteNode = {
      plan: node,
      component: page.component as unknown as WebRouteComponentRef<string, unknown, unknown>,
      search: page.search as WebSearchSchema<unknown> | undefined,
      ...(error === undefined ? {} : { error }),
    }
    options.staticData = { node: compiled } satisfies RouteStaticData
    options.component = RouteNodeView
    options.notFoundComponent = RouteNotFoundView
    if (page.loader !== undefined) {
      applyLoader(options, node, page.loader, services, request)
    }
    if (guardRunner !== undefined) {
      options.beforeLoad = (context: GuardBeforeLoadContext) => guardRunner(node, compiled, context)
    }
    const route_ = createRoute(options as never) as unknown as AnyRoute
    const children = compileList(node.children, services, route_, guardRunner, request)
    if (children.length > 0) route_.addChildren(children)
    return route_
  }

  if (node.kind === 'group') {
    const group = route as WebAppGroupRoute
    options.staticData = {
      node: { plan: node, ...(error === undefined ? {} : { error }) } satisfies CompiledRouteNode,
    } satisfies RouteStaticData
    options.component = GroupOutletView
    options.notFoundComponent = RouteNotFoundView
    if (group.loader !== undefined) {
      applyLoader(options, node, group.loader, services, request)
    }
    const route_ = createRoute(options as never) as unknown as AnyRoute
    const children = compileList(node.children, services, route_, guardRunner, request)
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
          ...(node.access === undefined ? {} : { access: node.access }),
          params: pickParams(context.params, node.ownParamKeys),
          rawSearch: parseQuery(context.location.searchStr),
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

/**
 * 把 loader 绑定到节点自己的 search。
 *
 * TanStack 只用 `loaderDeps` 的哈希判断同路径匹配是否复用了上一份 loaderData。
 * 路由自己的 search schema 才是 loader 实际消费的输入，因此这里按该 schema 归一化
 * 后的结果作为依赖：query 真正影响当前节点时重新执行 loader，无关字段变化不触发。
 */
function applyLoader(
  options: Record<string, unknown>,
  node: WebRoutePlanNode,
  source: NonNullable<WebAppPageRoute['loader']>,
  services: Readonly<Record<string, unknown>>,
  request: WebRequestContext | undefined,
): void {
  options.loader = createLoader(node, source, services, request)
  const schema = ownSearchOf(node)
  if (schema === undefined) return
  options.loaderDeps = ({ search }: { readonly search: unknown }) => {
    if (search === null || typeof search !== 'object' || Array.isArray(search)) return {}
    return parseSearch(schema, searchParamsOf(search as Readonly<Record<string, unknown>>).toString())
  }
}

function createLoader(
  node: WebRoutePlanNode,
  source: NonNullable<WebAppPageRoute['loader']>,
  services: Readonly<Record<string, unknown>>,
  request: WebRequestContext | undefined,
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
      ...(request === undefined ? {} : { request }),
      signal: context.abortController.signal,
    }
    return isFunction ? source(loaderContext as never) : definition?.load(loaderContext as never)
  }
}

/** `beforeLoad` 里用得到的引擎上下文；只按形状取，避免把引擎泛型带进内核 */
interface GuardBeforeLoadContext {
  readonly location: {
    readonly pathname: string
    readonly searchStr: string
    readonly hash: string
  }
  readonly matches: readonly {
    readonly staticData?: unknown
    readonly params?: Readonly<Record<string, unknown>>
  }[]
  readonly abortController: AbortController
  readonly preload: boolean
}

export type GuardRunner = (
  node: WebRoutePlanNode,
  compiled: CompiledRouteNode,
  context: GuardBeforeLoadContext,
) => Promise<void>

/**
 * 把应用级守卫编译进页面的 `beforeLoad`。
 *
 * 守卫是应用级的（设计文档 5.4）：只挂在页面上、只由真正命中的叶子执行，父节点的
 * `beforeLoad` 在同一次导航里可能先跑过，但那时看到的不是最终匹配。重定向节点不跑
 * 守卫——跳到目标后按目标路由重新执行。
 *
 * 同一个目标位置在一次导航里会被引擎加载多次（首屏预载、`RouterProvider` 挂载、
 * `replace` 触发的 history 回调），而守卫带副作用（请求、跳转），因此按「叶子 + 位置」
 * 去重：同一位置在成功执行后不再重复执行，位置真正变化后自然重新执行。
 *
 * 返回字符串或 `{ to }` 立即短路重定向，默认 `replace: true`；抛错交给本节点的错误
 * 边界（与页面渲染错误同一套兜底）。
 *
 * SSR 时 `request` 可见；声明 `server: 'skip'` 的守卫不执行（它们只用于依赖浏览器的
 * 非鉴权逻辑，客户端 hydration 后会补跑）。
 */
export function createGuardRunner(
  guards: readonly WebGuardTask[],
  services: Readonly<Record<string, unknown>>,
  auth: WebAuthService | undefined,
  isServer: boolean,
  request: WebRequestContext | undefined,
): GuardRunner {
  let passed: { readonly compiled: CompiledRouteNode; readonly location: string } | undefined
  let inFlight: { readonly compiled: CompiledRouteNode; readonly location: string; readonly task: Promise<void> } | undefined

  // 去重键不含锚点：hash 单独变化不重新执行守卫（5.4）。引擎会为锚点变化重走 beforeLoad，
  // 但鉴权只看路径与 query，重复跑一遍没有意义。
  const locationOf = (context: GuardBeforeLoadContext): string =>
    `${context.location.pathname}${context.location.searchStr}`

  return async (node, compiled, context) => {
    // 预加载（hover / prefetch）不跑守卫；真正导航时引擎会重新走 beforeLoad
    if (context.preload) return
    const leaf = context.matches[context.matches.length - 1]
    // 只有命中的叶子页面执行；同一导航里父节点的 beforeLoad 直接放行
    if ((leaf?.staticData as RouteStaticData | undefined)?.node !== compiled) return

    const location = locationOf(context)
    if (passed?.compiled === compiled && passed.location === location) return
    if (inFlight?.compiled === compiled && inFlight.location === location) return inFlight.task

    const task = (async (): Promise<void> => {
      const params = allParams(leaf?.params ?? {})
      let search: unknown
      try {
        search = parseSearch(compiled.search, context.location.searchStr)
      } catch {
        // search 解析失败交给页面渲染时的错误边界，守卫拿不到解析结果
        search = undefined
      }
      const match: WebRoutePageMatch = {
        kind: 'page',
        path: context.location.pathname,
        chain: node.chain,
        leaf: node.route as WebAppTreePageRoute,
        meta: node.meta,
        ...(node.access === undefined ? {} : { access: node.access }),
        params,
        rawSearch: parseQuery(context.location.searchStr),
        search,
        hash: context.location.hash,
      }
      const signal = context.abortController.signal

      for (const guard of guards) {
        if (signal.aborted) return
        if (isServer && guard.server === 'skip') continue
        const result = await guard.run({
          path: context.location.pathname,
          match,
          meta: node.meta,
          ...(node.access === undefined ? {} : { access: node.access }),
          params,
          search,
          hash: context.location.hash,
          services: servicesFor(guard, services),
          ...(auth === undefined ? {} : { auth }),
          ...(request === undefined ? {} : { request }),
          signal,
        } as never)
        if (signal.aborted) return

        if (typeof result === 'string') {
          throw engineRedirect({ href: result, replace: true })
        }
        if (result !== undefined && result !== null) {
          throw engineRedirect({
            to: result.to,
            ...(result.search === undefined ? {} : { search: result.search as never }),
            ...(result.hash === undefined ? {} : { hash: result.hash }),
            replace: result.replace ?? true,
          })
        }
      }
    })()

    inFlight = { compiled, location, task }
    try {
      await task
      passed = { compiled, location }
    } finally {
      if (inFlight?.task === task) inFlight = undefined
    }
  }
}
