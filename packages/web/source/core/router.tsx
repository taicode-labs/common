import {
  Outlet,
  RouterProvider,
  createBrowserHistory,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  redirect as engineRedirect,
  useMatch,
  useRouterState,
} from '@tanstack/react-router'
import { Suspense, createContext, createElement, useCallback, useContext, useEffect, useMemo, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'

import { WebErrorBoundary } from './error-boundary.js'

import { Toaster as StandardToaster } from '../ui/sonner.js'
import { WebColorThemeProvider } from './color-theme.js'
import {
  applyRouteHead,
  downloadText,
  environmentLines,
  portalTarget,
  subscribeGlobalErrors,
} from './host.js'
import { WebI18nProvider, useI18n } from './i18n.js'
import { errorLogFilename, logger } from './logger.js'
import { browserPlatform } from './platform.js'
import { WebThemeProvider, useTheme } from './theme.js'
import { toaster } from './toast.js'
import { buildHref, parseQuery, serializeQuery } from './url.js'

import type { WebAccessControl } from './access-control.js'
import type { WebViewOf } from './define.js'
import type { WebGuardTask, WebRequestContext } from './guard.js'
import type { WebI18nConfig } from './i18n.js'
import type { WebLogEntry } from './logger.js'
import type { Platform } from './platform.js'
import type { WebToast } from './toast.js'
import type { WebRouterMode } from './url.js'
import type { WebApp, WebAppEnv, WebAppServices } from './app.js'
import type {
  WebAppGroupRoute,
  WebAppPageRoute,
  WebAppRoute,
  WebAppTreePageRoute,
  WebRouteComponentProps,
  WebRouteComponentRef,
  WebRouteErrorComponent,
  WebRouteHead,
  WebRoutePageMatch,
  WebRoutePlanNode,
  WebRouteSummary,
  WebRouteTrailEntry,
} from './route.js'
import type { WebSearchInput, WebSearchPatch, WebSearchSchema, WebSearchUpdateOptions } from './search.js'
import type { AnyRoute, AnyRouter } from '@tanstack/react-router'
import type { ComponentType, ReactElement, ReactNode } from 'react'

/** 生成地址时的结构化参数：`path` 里对应的 `:name` / `:name?` 占位由 params 填充 */
export interface WebHrefOptions {
  /** 填充路径参数；缺失必填段会抛错，缺失可选段会整段省略 */
  readonly params?: Readonly<Record<string, string | number | undefined>>
  /** 结构化查询；节点声明了 search 时按它的 serialize 写回 URL */
  readonly search?: unknown
  /** 锚点：不带 `#` */
  readonly hash?: string
}

export interface WebNavigateOptions extends WebHrefOptions {
  /** `true` 时替换当前历史记录而不是压栈（登录重定向等） */
  readonly replace?: boolean
}

/** common 内置路由需要的最小能力；替换成其它引擎时保持这个形状即可 */
export interface WebRouter {
  /** 无需参数即可导航的页面摘要，供 shell 生成导航 */
  readonly routes: readonly WebRouteSummary[]
  /** 当前路径（不含 basepath、查询串与锚点） */
  current(): string
  /** 当前命中的页面节点；没有匹配或仍停在重定向时是 undefined */
  match(): WebRouteMatchView | undefined
  subscribe(listener: () => void): () => void
  /**
   * 生成可以直接写进 `<a href>` 的地址。
   *
   * hash 模式返回 `#/x?...`，history 模式返回 `/x?...`；`Link` 用它保证中键 / 新标签页
   * 打开的地址与 `navigate` 一致。
   */
  href(path: string, options?: WebHrefOptions): string
  navigate(path: string, options?: WebNavigateOptions): void
  back(): void
  forward(): void
}

/**
 * `router.match()` 的视图：应用级查询，`params` 是完整 URL 参数（含祖先节点声明的参数），
 * 与 `WebRouteMatchOf` 的类型承诺一致。
 *
 * 它是只读查询，渲染期会被每帧调用，所以不抛错：叶子节点的 search 解析失败时
 * `search` 为 undefined，原因放在 `searchError` 里，由调用方决定怎么展示。
 */
export interface WebRouteMatchView {
  readonly path: string
  readonly chain: readonly WebAppRoute[]
  /** 根 → 叶子的完整路径与展示元数据，面包屑可直接消费 */
  readonly trail: readonly WebRouteTrailEntry[]
  readonly meta: Readonly<Record<string, unknown>>
  /** 完整 URL 参数；节点自己只消费 `ownParamKeys` 的部分 */
  readonly params: Readonly<Record<string, string | undefined>>
  /** 原始 query；不经过叶子 schema，供面包屑等应用级消费者保留跨页上下文 */
  readonly rawSearch: WebSearchInput
  /** 叶子节点声明的 search 的解析结果；解析失败时为 undefined */
  readonly search: unknown
  /** 叶子 search 解析失败时的错误；解析成功时不存在 */
  readonly searchError?: unknown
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
 * 泛型参数就是 `defineWeb` 的产物：页面写 `useCore<typeof app>()`，env 与 services
 * 都从应用定义推导。`services` 的键来自 `defineWeb` 的 `services` 槽位；模块层只开放
 * service，client 不暴露给页面。
 */
export interface WebCore<App extends WebApp = WebApp> {
  readonly env: WebAppEnv<App>
  readonly router: WebRouter
  readonly services: WebViewOf<WebAppServices<App>, 'service'>
  /** `defineWeb({ accessControl })` 注入的应用级权限快照 */
  readonly accessControl?: WebAccessControl
  /**
   * 统一 toast：与 service / client 模块在 `create` 里拿到的 `toaster` 是同一实例。
   *
   * ```ts
   * const core = useCore<typeof app>()
   * core.toaster.info('已保存')
   * ```
   */
  readonly toaster: WebToast
  /**
   * 宿主平台：存储、请求与日志出口。
   *
   * 浏览器里是默认实现；迁移到别的 web 容器时替换 `defineWeb` 的第一个参数。
   */
  readonly platform: Platform
}

/** 装配期的 core：env 与 services 已经确定，但还没和应用定义的类型对上 */
interface RuntimeCore {
  readonly env: object
  readonly router: WebRouter
  readonly services: Readonly<Record<string, unknown>>
  readonly accessControl?: WebAccessControl
  readonly toaster: WebToast
  readonly platform: Platform
}

const WebCoreContext = createContext<RuntimeCore | null>(null)

/**
 * 在路由组件、布局或任意后代组件里读取 core。
 *
 * ```ts
 * const core = useCore<typeof app>()
 * const todos = core.services.todos
 * ```
 */
export function useCore<App extends WebApp = WebApp>(): WebCore<App> {
  const core = useContext(WebCoreContext)
  if (core === null) {
    throw new Error('[web] useCore 只能在 web 应用内使用')
  }
  // Context 无法按消费者泛型实例化；env 与 services 在装配时已唯一确定，这里的转型是安全的。
  return core as unknown as WebCore<App>
}

/**
 * 读取 core，但在应用外（独立预览、组件单测）返回 null。
 *
 * 仅供内部组装件做「有路由就接管、没有就退回普通 `<a>`」的降级，业务代码仍应使用 `useCore()`。
 */
export function useOptionalCore<App extends WebApp = WebApp>(): WebCore<App> | null {
  return useContext(WebCoreContext) as WebCore<App> | null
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

export interface WebRouterOptions {
  readonly plan: readonly WebRoutePlanNode[]
  readonly services: Readonly<Record<string, unknown>>
  readonly env: object
  readonly shell?: WebShell
  /** 应用级守卫；已归一化（函数形态统一成 `{ uses, run }`） */
  readonly guards?: readonly WebGuardTask[]
  /** 应用级权限快照与启动策略，由 `defineWeb({ accessControl })` 注入 */
  readonly accessControl?: WebAccessControlRuntime
  /** 语言包声明；不传时 `t(key, fallback)` 直接返回兜底文案 */
  readonly i18n?: WebI18nConfig
  /** 宿主平台；省略时使用浏览器默认实现 */
  readonly platform?: Platform
  /**
   * SSR / SSG：用内存 history 从该 URL 开始，不读浏览器地址栏。
   *
   * 省略时使用 hash history（浏览器）。同时存在即表示本次装配是服务端渲染：
   * `server: 'skip'` 的守卫不执行。
   */
  readonly url?: string
  /** SSR / SSG：透传给守卫与 loader 的请求上下文 */
  readonly request?: WebRequestContext
  /**
   * 首次 React 提交后通知装配器执行 `ready` 阶段。
   *
   * 依赖在 effect 里触发：SSR 不执行 effect，`ready` 因而只属于浏览器侧。
   */
  readonly onFirstCommit?: () => void
}

export interface WebAccessControlRuntime {
  readonly controller: WebAccessControl
  readonly preload?: boolean
}

/**
 * 首次提交信号：effect 依赖 `onCommit`，HMR 换 handle 后新回调会重新触发。
 *
 * StrictMode 会重放 effect，装配器负责幂等。
 */
function FirstCommitSignal({ onCommit }: { readonly onCommit?: () => void }): null {
  useEffect(() => { onCommit?.() }, [onCommit])
  return null
}

const EMPTY_LOGS: readonly WebLogEntry[] = []

function subscribeLogs(listener: () => void): () => void {
  return logger.subscribe(listener)
}

function readLogs(): readonly WebLogEntry[] {
  return logger.getEntries()
}

function readServerLogs(): readonly WebLogEntry[] {
  return EMPTY_LOGS
}

/**
 * 错误日志下载入口：出现过 error / fatal 时固定在右下角。
 *
 * 文本包含内存日志与运行环境（URL、UA、语言、视口），用户可以直接附进工单；
 * 服务端渲染不显示，注水后才订阅，避免首屏闪烁与失配。
 */
function ErrorLogDock(): ReactElement | null {
  const entries = useSyncExternalStore(subscribeLogs, readLogs, readServerLogs)
  const { t } = useI18n()

  useEffect(() => subscribeGlobalErrors((error, kind) => {
    logger.error(kind === 'error' ? '未捕获错误' : '未处理的 Promise 拒绝', error)
  }), [])

  const errors = entries.filter((entry) => entry.level === 'error' || entry.level === 'fatal').length
  if (errors === 0) return null
  // 渲染层仍是 React DOM；没有 DOM（SSR、小程序）时不挂载
  const target = portalTarget()
  if (target === null) return null

  // 挂到 body：外壳若带 transform，fixed 会被困在容器里；也避免污染应用根节点的文本
  return createPortal(
    <div style={{ position: 'fixed', right: 16, bottom: 16, zIndex: 2147483000, display: 'flex', alignItems: 'center', gap: 8 }}>
      <button
        type="button"
        onClick={() => { downloadText(logger.export(environmentLines()), errorLogFilename()) }}
        style={{
          padding: '6px 12px',
          border: '1px solid rgb(220 38 38 / 45%)',
          borderRadius: 999,
          background: 'rgb(255 255 255 / 94%)',
          color: '#b91c1c',
          fontSize: 12,
          cursor: 'pointer',
          boxShadow: '0 4px 16px rgb(0 0 0 / 12%)',
        }}
      >
        {t('errorLog.download', '下载错误日志')}
      </button>
      <span
        aria-hidden
        style={{ minWidth: 18, padding: '0 5px', borderRadius: 999, background: '#dc2626', color: '#fff', fontSize: 11, lineHeight: '18px', textAlign: 'center' }}
      >
        {errors}
      </span>
    </div>,
    target,
  )
}

/** 装配器的 router 模块值：外壳要到 app 模块 create 时才知道，所以延后一步 */
export type WebRouterFactory = (shell?: WebShell) => WebRouterRuntime

export interface WebRouterRuntime {
  readonly router: WebRouter
  readonly element: ReactElement
  /**
   * 首次加载时被吞掉的 loader 错误。
   *
   * 首屏错误已经由路由错误边界渲染，`start()` 不会 reject；错误本身留在这里，供
   * `WebAppHandle.startupErrors` 暴露给宿主（上报、测试断言）。
   */
  readonly startupErrors: readonly unknown[]
  /**
   * 当前命中的文档 head（root → leaf 合并）；没有命中页面时 undefined。
   *
   * 浏览器里由内核同步到 document；SSR / SSG 由宿主拼进返回的 HTML。
   */
  head(): WebRouteHead | undefined
  /**
   * 启动首次匹配并把结果写入引擎状态；由根应用在 init 阶段调用（此时依赖的 service 已
   * init，loader 才能读到初始化后的数据）。重复调用返回同一个 promise。
   */
  start(): Promise<void>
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
  /**
   * 有效错误组件：本节点 `error` ?? 链上最近的 `error`。
   *
   * 编译期就算好，只有非空时才挂 `errorComponent`；没有声明的节点交给引擎上冒，
   * 最终由根路由的应用级兜底接管。渲染错误组件时直接用它，不再只读本节点。
   */
  readonly error?: WebRouteErrorComponent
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

/** 内置 Toaster 跟随内核主题，而不是自己再读一遍系统偏好 */
function DefaultToaster(): ReactElement {
  const theme = useTheme()
  return <StandardToaster theme={theme.resolvedTheme} />
}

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
function allParams(
  params: Readonly<Record<string, unknown>>,
): Readonly<Record<string, string | undefined>> {
  const result: Record<string, string | undefined> = {}
  for (const [key, value] of Object.entries(params)) {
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

/** 根视图：外壳包住路由出口；外壳为空时直接渲染出口 */
function RootShellView(): ReactElement {
  const config = useContext(RootConfigContext)
  if (config === null) throw new Error('[web] 根视图缺少应用上下文')
  if (config.shell === undefined) return <Outlet />
  return createElement(config.shell, { router: config.router, children: createElement(Outlet) })
}

/** 未匹配路径由根路由接管：用内核内置 404 */
function RootNotFoundView(): ReactElement {
  const path = useRouterState({ select: (state) => state.location.pathname })
  return <div className="p-6 text-sm text-muted-foreground">没有这个页面：{path}</div>
}

/** 页面渲染错误：渲染编译期算出的有效组件（本节点 ?? 链上最近） */
function RouteErrorView(props: { readonly error: unknown; readonly reset?: () => void }): ReactElement {
  const compiled = useNode()
  const Component = compiled.error
  if (Component !== undefined) {
    return createElement(Component, { error: props.error, reset: props.reset ?? (() => {}) })
  }
  return <div className="p-6 text-sm text-muted-foreground">页面渲染失败</div>
}

/** 应用级兜底：整条链都没有声明 `error` 时由根路由接管 */
function RootErrorView(): ReactElement {
  return <div className="p-6 text-sm text-muted-foreground">页面渲染失败</div>
}

/** 路径没匹配上时 TanStack 交给就近节点；节点声明了 notFound 就用它，否则内置文案 */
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
  const options: Record<string, unknown> = {
    getParentRoute: () => parent,
    path: enginePathOf(node.relative),
    ...(error === undefined ? {} : { errorComponent: RouteErrorView }),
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
      options.loader = createLoader(node, page.loader, services, request)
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
      options.loader = createLoader(node, group.loader, services, request)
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

type GuardRunner = (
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
 * 非访问控制逻辑，客户端 hydration 后会补跑）。
 */
function createGuardRunner(
  guards: readonly WebGuardTask[],
  services: Readonly<Record<string, unknown>>,
  accessControl: WebAccessControl | undefined,
  isServer: boolean,
  request: WebRequestContext | undefined,
): GuardRunner {
  let passed: { readonly compiled: CompiledRouteNode; readonly location: string } | undefined
  let inFlight: { readonly compiled: CompiledRouteNode; readonly location: string; readonly task: Promise<void> } | undefined

  // 去重键不含锚点：hash 单独变化不重新执行守卫（5.4）。引擎会为锚点变化重走 beforeLoad，
  // 但访问控制只看路径与 query，重复跑一遍没有意义。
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
          params,
          search,
          hash: context.location.hash,
          services: servicesFor(guard, services),
          ...(accessControl === undefined ? {} : { accessControl }),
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

/* -------------------------------------------------------------------------- */
/* 文档 head                                                                   */
/* -------------------------------------------------------------------------- */

interface HeadMetaEntry {
  readonly name?: string
  readonly property?: string
  readonly content: string
}

/**
 * root → leaf 合并 `head`。
 *
 * 路由 `title` 是导航/外壳文案，不自动写入 `document.title`；只有显式声明的
 * `head.title` 才接管浏览器标题。应用需要本地化标题时，由 shell 根据命中的
 * `route.title` 自行设置。
 */
function resolveHead(leaf: CompiledRouteNode): WebRouteHead {
  let title: string | undefined
  let description: string | undefined
  const metas = new Map<string, HeadMetaEntry>()
  for (const route of leaf.plan.chain) {
    const head = route.head
    if (head === undefined) continue
    if (head.title !== undefined) title = head.title
    if (head.description !== undefined) description = head.description
    for (const entry of head.meta ?? []) {
      metas.set(entry.name === undefined ? `property:${entry.property ?? ''}` : `name:${entry.name}`, entry)
    }
  }
  return {
    ...(title === undefined ? {} : { title }),
    ...(description === undefined ? {} : { description }),
    meta: [...metas.values()],
  }
}

/** 当前命中的文档 head；没有命中页面（或停在重定向）时 undefined */
function readHead(engine: AnyRouter): WebRouteHead | undefined {
  const matches = engine.state.matches
  const leaf = matches[matches.length - 1]
  const compiled = (leaf?.staticData as RouteStaticData | undefined)?.node
  return compiled === undefined ? undefined : resolveHead(compiled)
}

/**
 * 把当前命中的 `head` 写入宿主：title、description 与自定义 meta。
 *
 * 写入方负责清理上一次的结果，因此导航、重定向与 404 不会留下残留。
 */
function syncDocumentHead(engine: AnyRouter): void {
  applyRouteHead(readHead(engine))
}

/** 当前命中：应用级视图，参数取完整 URL 参数，search 失败不抛 */
function readMatch(engine: AnyRouter): WebRouteMatchView | undefined {
  const matches = engine.state.matches
  const leaf = matches[matches.length - 1]
  if (leaf === undefined) return undefined
  const compiled = (leaf.staticData as RouteStaticData | undefined)?.node
  if (compiled === undefined || compiled.plan.kind !== 'page') return undefined
  const params = (leaf as { readonly params: Readonly<Record<string, unknown>> }).params
  let search: unknown
  let searchError: unknown
  try {
    search = parseSearch(compiled.search, engine.state.location.searchStr)
  } catch (error) {
    searchError = error
  }
  return {
    path: engine.state.location.pathname,
    chain: compiled.plan.chain,
    trail: compiled.plan.trail,
    meta: compiled.plan.meta as Readonly<Record<string, unknown>>,
    params: allParams(params),
    rawSearch: parseQuery(engine.state.location.searchStr),
    search,
    ...(searchError === undefined ? {} : { searchError }),
    hash: engine.state.location.hash,
  }
}

/** 按路径模式填充参数；可选段缺值整段省略，必填段缺值直接报错 */
function fillPathPattern(path: string, params: WebHrefOptions['params']): string {
  const filled: string[] = []

  for (const segment of path.split('/')) {
    const optional = /^:([^/?]+)\?$/.exec(segment)
    if (optional !== null) {
      const value = params?.[optional[1] as string]
      if (value === undefined || value === '') continue
      filled.push(encodeURIComponent(String(value)))
      continue
    }

    const required = /^:([^/?]+)$/.exec(segment)
    if (required !== null) {
      const value = params?.[required[1] as string]
      if (value === undefined || value === '') {
        throw new Error(`[web] 路由 "${path}" 缺少必填参数 "${required[1]}"`)
      }
      filled.push(encodeURIComponent(String(value)))
      continue
    }

    filled.push(segment)
  }

  const joined = filled.join('/')
  return joined === '' ? '/' : joined
}

export function createWebRouter(options: WebRouterOptions): WebRouterRuntime {
  // 地址策略固定为 history：不带 `#` 的地址是应用的常态，静态托管靠宿主 SPA fallback
  const mode: WebRouterMode = 'history'
  const searchSchemas = new Map<string, WebSearchSchema<unknown> | undefined>()
  const indexSearches = (nodes: readonly WebRoutePlanNode[]): void => {
    for (const node of nodes) {
      if (node.kind === 'page') {
        searchSchemas.set(node.fullPath, (node.route as WebAppPageRoute).search as WebSearchSchema<unknown> | undefined)
      }
      indexSearches(node.children)
    }
  }
  indexSearches(options.plan)

  /** 把「路径模式 + 结构化参数」折成 location 三要素；search 按节点声明序列化 */
  const resolveTarget = (path: string, hrefOptions: WebHrefOptions = {}): { path: string; search: string; hash: string } => {
    const pathname = fillPathPattern(path, hrefOptions.params)
    const schema = searchSchemas.get(path)
    const search = hrefOptions.search === undefined
      ? ''
      : serializeQuery(schema?.serialize === undefined
        ? hrefOptions.search as WebSearchInput
        : schema.serialize(hrefOptions.search))
    const hash = hrefOptions.hash === undefined ? '' : hrefOptions.hash.replace(/^#/, '')
    return { path: pathname, search, hash }
  }
  const summaries = Object.freeze(collectSummaries(options.plan))
  // `url` 存在即本次装配是服务端渲染：用内存 history 复现该 URL，不读浏览器地址栏
  const isServer = options.url !== undefined
  const guardRunner = options.guards === undefined || options.guards.length === 0
    ? undefined
    : createGuardRunner(options.guards, options.services, options.accessControl?.controller, isServer, options.request)
  const platform = options.platform ?? browserPlatform

  const rootRoute = createRootRoute({
    component: RootShellView,
    // 应用级兜底：链上没有任何 `error` 声明时，错误一路冒到这里
    errorComponent: RootErrorView,
    notFoundComponent: RootNotFoundView,
  })
  const children = compileList(options.plan, options.services, rootRoute, guardRunner, options.request)
  if (children.length > 0) rootRoute.addChildren(children)

  const engine = createRouter({
    routeTree: rootRoute,
    // 渲染期语义（loader 错误交给 errorComponent 而不是抛出、`<Outlet />` 读提交后的
    // matches）由引擎的 isServer 决定。显式传，不依赖打包条件与 NODE_ENV，SSR 才能在
    // 测试环境与生产环境表现一致。
    isServer,
    history: options.url === undefined
      ? createBrowserHistory()
      : createMemoryHistory({ initialEntries: [options.url] }),
    parseSearch: (raw: string) => Object.fromEntries(new URLSearchParams(raw)),
    // 引擎把返回值直接拼在 pathname 后面，`?` 要由这里补上
    stringifySearch: (search: Record<string, unknown>) => {
      const query = new URLSearchParams(search as Record<string, string>).toString()
      return query === '' ? '' : `?${query}`
    },
  } as never) as unknown as AnyRouter

  const listeners = new Set<() => void>()
  const notify = (): void => { for (const listener of listeners) listener() }
  engine.subscribe('onResolved', () => {
    notify()
    syncDocumentHead(engine)
  })
  const startupErrors: unknown[] = []
  const collectStartupError = (error: unknown): void => {
    if (startupErrors.includes(error)) return
    startupErrors.push(error)
    logger.error(`路由启动失败：${engine.state.location.pathname}`, error)
  }
  // HMR update 会复用同一位置的 RouterProvider 实例，TanStack 不会再对新 router 做首次
  // 加载；先自己加载完再交给 React，挂载时才能直接复用原来的页面实例（而不是先卸载空树）。
  let started: Promise<void> | undefined
  const start = (): Promise<void> => {
    started ??= Promise.resolve()
      .then(async () => {
        if (options.accessControl === undefined || options.accessControl.preload === false) return
        try {
          await options.accessControl.controller.load()
        } catch (error) {
          // 全局预加载失败不能阻断路由匹配；权限守卫仍会在需要时重试并接管拒绝流程。
          collectStartupError(error)
        }
      })
      .then(() => engine.load({ sync: true }))
      // beforeLoad（守卫）抛错会 reject；页面照常由错误边界渲染，错误留给宿主观察
      .catch((error: unknown) => { collectStartupError(error) })
      .then(() => {
        // loader 抛错由引擎记在 match 上并正常 resolve，同样要交给宿主
        for (const match of engine.state.matches) {
          const error = (match as { readonly error?: unknown }).error
          if (error !== undefined) collectStartupError(error)
        }
        syncDocumentHead(engine)
      })
    return started
  }

  const router: WebRouter = {
    routes: summaries,
    current: () => engine.state.location.pathname,
    match: () => readMatch(engine),
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    href(path, hrefOptions) {
      const target = resolveTarget(path, hrefOptions)
      return buildHref(mode, target)
    },
    navigate(path, navigateOptions) {
      const target = resolveTarget(path, navigateOptions)
      const search = target.search === '' ? '' : `?${target.search}`
      const hash = target.hash === '' ? '' : `#${encodeURIComponent(target.hash)}`
      engine.navigate({
        href: `${target.path}${search}${hash}`,
        ...(navigateOptions?.replace === true ? { replace: true } : {}),
      } as never)
    },
    back() {
      engine.history.back()
    },
    forward() {
      engine.history.forward()
    },
  }

  const core: RuntimeCore = {
    env: options.env,
    router,
    services: options.services,
    ...(options.accessControl === undefined ? {} : { accessControl: options.accessControl.controller }),
    toaster,
    platform,
  }
  // 标准应用的公共细节由内核挂一次，应用不参与配置：主题与语言在最外层（页面、外壳、
  // 错误页、Toaster 都能用），Toaster 挂在路由树旁边并跟随主题。
  const element = (
    <WebCoreContext.Provider value={core}>
      <WebI18nProvider config={options.i18n} platform={platform}>
        <WebColorThemeProvider platform={platform}>
          <WebThemeProvider platform={platform}>
            <RootConfigContext.Provider value={{ router, shell: options.shell }}>
              {/* 首次提交后触发 ready；SSR 没有 effect，ready 不会在服务端执行 */}
              <FirstCommitSignal onCommit={options.onFirstCommit} />
              {/* 整个应用（外壳、路由出口、Toaster 所在层）也在内核边界内：渲染错误由
                  内置兜底页接管，业务不需要自己包 Provider 或错误边界。 */}
              <WebErrorBoundary
                onError={(error) => { logger.error('应用渲染失败', error) }}
                fallback={() => <RootErrorView />}
              >
                <RouterProvider router={engine as never} />
                <DefaultToaster />
              </WebErrorBoundary>
              <ErrorLogDock />
            </RootConfigContext.Provider>
          </WebThemeProvider>
        </WebColorThemeProvider>
      </WebI18nProvider>
    </WebCoreContext.Provider>
  )

  return {
    router,
    element,
    start,
    head: () => readHead(engine),
    get startupErrors() { return Object.freeze([...startupErrors]) },
  }
}
