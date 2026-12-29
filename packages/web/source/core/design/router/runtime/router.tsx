import {
  Outlet,
  RouterProvider,
  createBrowserHistory,
  createMemoryHistory,
  createRootRoute,
  createRouter,
  useRouterState,
} from '@tanstack/react-router'
import { useEffect, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'

import { Toaster as StandardToaster } from '../../../../ui/sonner.js'
import { createErrorRuntime, markErrorHandled } from '../../../builtin/errors/index.js'
import { ColorThemeProvider } from '../../../builtin/theme/color-theme.js'
import { ThemeProvider, useTheme } from '../../../builtin/theme/index.js'
import {
  applyRouteHead,
  downloadText,
  environmentLines,
  portalTarget,
  subscribeGlobalErrors,
} from '../../../builtin/platform/host.js'
import { I18nProvider, useI18n } from '../../../builtin/i18n/index.js'
import { createErrorLogFilename, logger } from '../../../builtin/logger/index.js'
import { browserPlatform } from '../../../builtin/platform/index.js'
import { toaster } from '../../../builtin/toast/index.js'
import { InputConfirmProvider } from '../../../../features/input-confirm/provider.js'
import { SigninDialog } from '../../../../features/signin/dialog.js'
import { buildHref, parseQuery, serializeQuery } from '../url.js'
import { CoreContext } from './context.js'
import { ErrorBoundary } from './error-boundary.js'
import { isAccessDeniedError } from './access-error.js'
import { RouteAccessView } from './access-view.js'
import {
  compileList,
  createGuardRunner,
  parseSearch,
  allParams,
} from './compile.js'

import type { LogEntry } from '../../../builtin/logger/index.js'
import type {
  HrefOptions,
  RouteMatchView,
  Router,
  RouterOptions,
  RouterRuntime,
} from '../define.js'
import type {
  CompiledRouteNode,
  RouteStaticData,
} from './compile.js'
import type {
  AppTreePageRoute,
  AppPageRoute,
  RouteMatchTrailEntry,
  RouteHead,
  RoutePlanNode,
  RouteSummary,
} from '../route.js'
import type { SearchInput, SearchSchema } from '../search.js'
import type { AnyRouter } from '@tanstack/react-router'
import type { ReactElement } from 'react'
import type { RuntimeCore } from './context.js'

/**
 * 首次提交信号：effect 依赖 `onCommit`，HMR 换 handle 后新回调会重新触发。
 *
 * StrictMode 会重放 effect，装配器负责幂等。
 */
function FirstCommitSignal({ onCommit }: { readonly onCommit?: () => void }): null {
  useEffect(() => { onCommit?.() }, [onCommit])
  return null
}

const EMPTY_LOGS: readonly LogEntry[] = []

function subscribeLogs(listener: () => void): () => void {
  return logger.subscribe(listener)
}

function readLogs(): readonly LogEntry[] {
  return logger.getEntries()
}

function readServerLogs(): readonly LogEntry[] {
  return EMPTY_LOGS
}

/** 内置 Toaster 跟随内核主题，而不是自己再读一遍系统偏好 */
function DefaultToaster(): ReactElement {
  const theme = useTheme()
  return <StandardToaster theme={theme.resolvedTheme} />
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
        onClick={() => { downloadText(logger.export(environmentLines()), createErrorLogFilename()) }}
        style={{
          padding: '6px 12px',
          border: '1px solid rgb(220 38 38 / 45%)',
          borderRadius: 999,
          background: 'rgb(255 255 255 / 94%)',
          color: '#b91c1c',
          fontSize: 'var(--type-ui-xs)',
          cursor: 'pointer',
          boxShadow: '0 4px 16px rgb(0 0 0 / 12%)',
        }}
      >
        {t('errorLog.download', '下载错误日志')}
      </button>
      <span
        aria-hidden
        style={{ minWidth: 18, padding: '0 5px', borderRadius: 999, background: '#dc2626', color: '#fff', fontSize: 'var(--type-ui-min)', lineHeight: '18px', textAlign: 'center' }}
      >
        {errors}
      </span>
    </div>,
    target,
  )
}

/** 根视图只负责渲染匹配到的路由出口；布局由路由树中的布局节点承担 */
function RootOutletView(): ReactElement {
  return <Outlet />
}

/** 未匹配路径由根路由接管：用内核内置 404 */
function RootNotFoundView(): ReactElement {
  const path = useRouterState({ select: (state) => state.location.pathname })
  return <div className="p-6 text-sm text-muted-foreground">没有这个页面：{path}</div>
}

/** 应用级兜底：整条链都没有声明 `error` 时由根路由接管 */
interface RootErrorViewProps {
  readonly error?: unknown
}

function RootErrorView(props: RootErrorViewProps = {}): ReactElement {
  if (isAccessDeniedError(props.error)) {
    return <RouteAccessView kind={props.error.kind} />
  }
  return <div className="p-6 text-sm text-muted-foreground">页面渲染失败</div>
}

/* -------------------------------------------------------------------------- */
/* 装配                                                                        */
/* -------------------------------------------------------------------------- */

function collectSummaries(plan: readonly RoutePlanNode[]): RouteSummary[] {
  const summaries: RouteSummary[] = []
  const walk = (nodes: readonly RoutePlanNode[]): void => {
    for (const node of nodes) {
      if (node.kind === 'page' && !node.fullPath.includes(':')) {
        const title = (node.route as AppPageRoute).title
        if (typeof title === 'string') summaries.push({ path: node.fullPath, title })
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
 * 路由 `title` 是导航/布局文案，不自动写入 `document.title`；只有显式声明的
 * `head.title` 才接管浏览器标题。应用需要本地化标题时，由布局组件根据命中的
 * `route.title` 自行设置。
 */
function resolveHead(leaf: CompiledRouteNode): RouteHead {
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
function readHead(engine: AnyRouter): RouteHead | undefined {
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
function readMatch(engine: AnyRouter): RouteMatchView | undefined {
  const matches = engine.state.matches
  const leaf = matches[matches.length - 1]
  if (leaf === undefined) return undefined
  const compiled = (leaf.staticData as RouteStaticData | undefined)?.node
  if (compiled === undefined || compiled.plan.kind !== 'page') return undefined
  const location = engine.state.location
  const params = (leaf as { readonly params: Readonly<Record<string, unknown>> }).params
  let search: unknown
  let searchError: unknown
  try {
    search = parseSearch(compiled.search, location.searchStr)
  } catch (error) {
    searchError = error
  }
  const runtimeByRoute = new Map<unknown, {
    readonly data: unknown
    readonly search: unknown
    readonly meta: Readonly<Record<string, unknown>>
  }>()
  for (const match of matches) {
    const node = (match.staticData as RouteStaticData | undefined)?.node
    if (node === undefined) continue
    let nodeSearch: unknown
    try {
      nodeSearch = parseSearch(
        (node.plan.route as { readonly search?: SearchSchema<unknown> }).search,
        location.searchStr,
      )
    } catch {
      nodeSearch = undefined
    }
    runtimeByRoute.set(node.plan.route, {
      data: (match as { readonly loaderData?: unknown }).loaderData,
      search: nodeSearch,
      meta: node.plan.meta,
    })
  }
  const trail: readonly RouteMatchTrailEntry[] = compiled.plan.trail.map((entry) => {
    const runtime = runtimeByRoute.get(entry.route)
    return {
      ...entry,
      search: runtime?.search ?? {},
      data: runtime?.data,
      meta: runtime?.meta ?? {},
    }
  })
  return {
    kind: 'page',
    path: location.pathname,
    pattern: compiled.plan.fullPath,
    href: location.href,
    chain: compiled.plan.chain,
    leaf: compiled.plan.route as AppTreePageRoute,
    trail,
    head: resolveHead(compiled),
    meta: compiled.plan.meta,
    ...(compiled.plan.access === undefined ? {} : { access: compiled.plan.access }),
    params: allParams(params),
    rawSearch: parseQuery(location.searchStr),
    search,
    ...(searchError === undefined ? {} : { searchError }),
    hash: location.hash,
  }
}

function sameMatchInputs(
  current: readonly unknown[],
  previous: readonly unknown[],
  previousLoaderData: readonly unknown[],
): boolean {
  if (current.length !== previous.length) return false
  for (let index = 0; index < current.length; index += 1) {
    if (current[index] !== previous[index]) return false
    if ((current[index] as { readonly loaderData?: unknown }).loaderData !== previousLoaderData[index]) return false
  }
  return true
}

/**
 * 缓存当前 match 快照：同一 URL 与匹配输入下返回同一引用，能够直接交给
 * `useSyncExternalStore`；地址、匹配对象或 loader 数据变化时才重建。
 */
function createMatchReader(engine: AnyRouter): () => RouteMatchView | undefined {
  let initialized = false
  let cachedHref: string | undefined
  let cachedMatches: readonly unknown[] | undefined
  let cachedLoaderData: readonly unknown[] | undefined
  let cachedMatch: RouteMatchView | undefined

  return () => {
    const matches = engine.state.matches as readonly unknown[]
    const href = engine.state.location.href
    if (
      initialized
      && href === cachedHref
      && cachedMatches !== undefined
      && cachedLoaderData !== undefined
      && sameMatchInputs(matches, cachedMatches, cachedLoaderData)
    ) {
      return cachedMatch
    }

    cachedHref = href
    cachedMatches = [...matches]
    cachedLoaderData = matches.map((match) => (match as { readonly loaderData?: unknown }).loaderData)
    cachedMatch = readMatch(engine)
    initialized = true
    return cachedMatch
  }
}

/** 按路径模式填充参数；可选段缺值整段省略，必填段缺值直接报错 */
function fillPathPattern(path: string, params: HrefOptions['params']): string {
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

export function createRouterRuntime(options: RouterOptions): RouterRuntime {
  const errors = options.errors ?? createErrorRuntime({
    ...(options.i18n?.defaultLocale === undefined ? {} : { defaultLocale: options.i18n.defaultLocale }),
    ...(options.i18n?.fallbackLocale === undefined ? {} : { fallbackLocale: options.i18n.fallbackLocale }),
  })
  // 地址策略固定为 history：不带 `#` 的地址是应用的常态，静态托管靠宿主 SPA fallback
  const mode = 'history' as const
  const searchSchemas = new Map<string, SearchSchema<unknown> | undefined>()
  const indexSearches = (nodes: readonly RoutePlanNode[]): void => {
    for (const node of nodes) {
      if (node.kind === 'page') {
        searchSchemas.set(node.fullPath, (node.route as AppPageRoute).search as SearchSchema<unknown> | undefined)
      }
      indexSearches(node.children)
    }
  }
  indexSearches(options.plan)

  /** 把「路径模式 + 结构化参数」折成 location 三要素；search 按节点声明序列化 */
  const resolveTarget = (path: string, hrefOptions: HrefOptions = {}): { path: string; search: string; hash: string } => {
    const pathname = fillPathPattern(path, hrefOptions.params)
    const schema = searchSchemas.get(path)
    const search = hrefOptions.search === undefined
      ? ''
      : serializeQuery(schema?.serialize === undefined
        ? hrefOptions.search as SearchInput
        : schema.serialize(hrefOptions.search))
    const hash = hrefOptions.hash === undefined ? '' : hrefOptions.hash.replace(/^#/, '')
    return { path: pathname, search, hash }
  }
  const summaries = Object.freeze(collectSummaries(options.plan))
  // `url` 存在即本次装配是服务端渲染：用内存 history 复现该 URL，不读浏览器地址栏
  const isServer = options.url !== undefined
  const guardRunner = options.guards === undefined || options.guards.length === 0
    ? undefined
    : createGuardRunner(options.guards, options.services, isServer, options.request, options.auth?.service)
  const platform = options.platform ?? browserPlatform

  const rootRoute = createRootRoute({
    component: RootOutletView,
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
  // 登录成功后自动重试被「未登录」拦下的路由：守卫在拒绝时不写 passed 缓存，
  // invalidate 会重新执行 beforeLoad/loader，用户直接落到原本要访问的页面。
  if (options.auth !== undefined) {
    let authenticated = options.auth.service.authenticated
    options.auth.service.subscribe(() => {
      const next = options.auth!.service.authenticated
      if (!authenticated && next) {
        const denied = engine.state.matches.some(
          (match) => isAccessDeniedError((match as { readonly error?: unknown }).error),
        )
        if (denied) void engine.invalidate()
      }
      authenticated = next
    })
  }
  const startupErrors: unknown[] = []
  const collectStartupError = (error: unknown): void => {
    // 权限拒绝是正常的访问结果，由内置页呈现，不当成启动失败上报
    markErrorHandled(error)
    if (isAccessDeniedError(error)) return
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
        if (options.auth === undefined || options.auth.preload === false) return
        try {
          await options.auth.service.load()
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

  const router: Router = {
    routes: summaries,
    current: () => engine.state.location.pathname,
    match: createMatchReader(engine),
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
    ...(options.auth === undefined
      ? {}
      : { auth: options.auth.service, authAutoSignin: options.auth.autoSignin ?? true }),
    toaster,
    errors,
    platform,
  }
  const hasSignin = core.auth?.signin !== undefined && core.auth.signin !== null
  // 标准应用的公共细节由内核挂一次，应用不参与配置：主题与语言在最外层（页面、布局、
  // 错误页、Toaster 都能用），Toaster 挂在路由树旁边并跟随主题。输入确认与票据登录
  // 也是应用级交互，由根视图挂载；业务只调用 hook，不再重复包 Provider 或渲染弹窗。
  const element = (
    <CoreContext.Provider value={core}>
      <I18nProvider config={options.i18n} platform={platform} onLocaleChange={errors.setLocale}>
        <ColorThemeProvider platform={platform}>
          <ThemeProvider platform={platform}>
            {/* 首次提交后触发 ready；SSR 没有 effect，ready 不会在服务端执行 */}
            <FirstCommitSignal onCommit={options.onFirstCommit} />
            {/* 整个应用（布局、路由出口、Toaster 所在层）也在内核边界内：渲染错误由
                内置兜底页接管，业务不需要自己包 Provider 或错误边界。 */}
            <ErrorBoundary
              onError={(error) => { logger.error('应用渲染失败', error) }}
              fallback={(error) => <RootErrorView error={error} />}
            >
              <InputConfirmProvider>
                <RouterProvider router={engine as never} />
                <DefaultToaster />
                {hasSignin && <SigninDialog />}
              </InputConfirmProvider>
            </ErrorBoundary>
            <ErrorLogDock />
          </ThemeProvider>
        </ColorThemeProvider>
      </I18nProvider>
    </CoreContext.Provider>
  )

  return {
    router,
    element,
    start,
    head: () => readHead(engine),
    get startupErrors() { return Object.freeze([...startupErrors]) },
  }
}
