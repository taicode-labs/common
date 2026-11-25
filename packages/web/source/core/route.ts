import type { WebPage, WebPageLoader } from './app.js'
import type { WebModule, WebViewOf } from './define.js'
import type { WebRouteMeta, WebRequestContext } from './guard.js'
import type { WebSearchSchema } from './search.js'
import type { WebLayout } from './router.js'
import type { ComponentType, ReactNode } from 'react'

/**
 * 路由树 v2（设计文档 5.1 / 5.2）：节点只有叶子、分组、重定向三种。
 *
 * 这一层只声明契约与装配期的静态校验；编译成引擎路由树在阶段 1。`defineRoute` 调用时
 * 还不知道自己挂在哪个父节点下，因此路径的前导 `/`、index 子路由数量等父子规则留给装配期。
 */
export type WebRouteErrorComponent = ComponentType<{ error: unknown; reset: () => void }>
export type WebRouteNotFoundComponent = ComponentType<{ path: string }>

export interface WebRouteHead {
  /** 覆盖节点 title */
  readonly title?: string
  readonly description?: string
  readonly meta?: ReadonlyArray<{
    readonly name?: string
    readonly property?: string
    readonly content: string
  }>
}

export interface WebRouteLoaderContext<Uses extends readonly WebModule[] = []> {
  readonly params: Readonly<Record<string, string | undefined>>
  readonly search: unknown
  readonly meta: Readonly<WebRouteMeta>
  readonly services: WebViewOf<Uses, 'service'>
  /** 仅 SSR 时存在，用于读 cookie / header */
  readonly request?: WebRequestContext
  readonly signal: AbortSignal
  /** 父级 loader 的结果；根节点为 undefined */
  readonly parent: unknown
}

export interface WebRouteLoaderDefinition<Uses extends readonly WebModule[] = []> {
  readonly uses: Uses
  readonly load: (context: WebRouteLoaderContext<Uses>) => unknown | Promise<unknown>
}

export type WebRouteLoader<Uses extends readonly WebModule[] = []> =
  | WebRouteLoaderDefinition<Uses>
  | ((context: WebRouteLoaderContext<Uses>) => unknown | Promise<unknown>)

export interface WebRouteBase<Path extends string = string> {
  /** 顶层以 / 开头；子路由是相对路径；'' 表示 index */
  readonly path: Path
  /** 路由配置：应用级守卫读取它决定行为；root → leaf 合并，同名键就近覆盖 */
  readonly meta?: WebRouteMeta
  /** 文档 head：root → leaf 合并；客户端由内核同步，SSR 由宿主拼进 HTML */
  readonly head?: WebRouteHead
  /** 路由级取数：链上 loader 并行执行，全部完成后才提交渲染 */
  readonly loader?: WebRouteLoader | WebRouteLoaderDefinition
  readonly error?: WebRouteErrorComponent
  readonly notFound?: WebRouteNotFoundComponent
}

export interface WebAppLeafRoute<
  Path extends string = string,
  Search = Record<string, string | string[]>,
> extends WebRouteBase<Path> {
  readonly title: string
  readonly page: WebPage | WebPageLoader
  readonly layout?: WebLayout
  /** 本节点及子孙可用的 search 解析；从叶子向上找最近的声明 */
  readonly search?: WebSearchSchema<Search>
  /** 守卫执行与页面 chunk 加载时的占位 */
  readonly loading?: ReactNode
  readonly children?: never
}

export interface WebAppGroupRoute<Path extends string = string> extends WebRouteBase<Path> {
  readonly title?: string
  readonly layout?: WebLayout
  readonly children: readonly WebAppRoute[]
  /** 分组自己不消费 search，不约束解析结果类型 */
  readonly search?: WebSearchSchema<unknown>
  readonly page?: never
}

export interface WebAppRedirectRoute<Path extends string = string> extends WebRouteBase<Path> {
  readonly title: string
  readonly redirect: string | ((match: WebRouteRedirectMatch) => string)
  readonly page?: never
  readonly children?: never
  readonly search?: never
  readonly loader?: never
}

export type WebAppRoute = WebAppLeafRoute | WebAppGroupRoute | WebAppRedirectRoute

export interface WebLeafRouteInput<
  Path extends string = string,
  Search = Record<string, string | string[]>,
> {
  readonly path: Path
  readonly title: string
  readonly page: WebPage | WebPageLoader
  readonly layout?: WebLayout
  readonly meta?: WebRouteMeta
  readonly head?: WebRouteHead
  readonly loader?: WebRouteLoader | WebRouteLoaderDefinition
  readonly search?: WebSearchSchema<Search>
  readonly loading?: ReactNode
  readonly error?: WebRouteErrorComponent
  readonly notFound?: WebRouteNotFoundComponent
}

export interface WebGroupRouteInput<Path extends string = string> {
  readonly path: Path
  readonly title?: string
  readonly layout?: WebLayout
  readonly meta?: WebRouteMeta
  readonly head?: WebRouteHead
  readonly loader?: WebRouteLoader | WebRouteLoaderDefinition
  readonly children: readonly WebAppRoute[]
  readonly search?: WebSearchSchema<unknown>
  readonly error?: WebRouteErrorComponent
  readonly notFound?: WebRouteNotFoundComponent
}

export interface WebRedirectRouteInput<Path extends string = string> {
  readonly path: Path
  readonly title: string
  readonly redirect: string | ((match: WebRouteRedirectMatch) => string)
  readonly meta?: WebRouteMeta
  readonly head?: WebRouteHead
  readonly error?: WebRouteErrorComponent
  readonly notFound?: WebRouteNotFoundComponent
}

export interface WebRoutePageMatch {
  readonly kind: 'page'
  readonly path: string
  /** 根 → 叶 */
  readonly chain: readonly WebAppRoute[]
  readonly leaf: WebAppLeafRoute
  /** 链上 meta 合并结果，同名键就近覆盖 */
  readonly meta: Readonly<WebRouteMeta>
  readonly params: Readonly<Record<string, string | undefined>>
  readonly search: unknown
  /** 锚点，已解码且不含 `#`；没有时是 '' */
  readonly hash: string
}

export interface WebRouteRedirectMatch {
  readonly kind: 'redirect'
  readonly path: string
  readonly chain: readonly WebAppRoute[]
  readonly leaf: WebAppRedirectRoute
  readonly meta: Readonly<WebRouteMeta>
  readonly params: Readonly<Record<string, string | undefined>>
  /** 由链上最近的 search 声明解析；redirect 节点自身不能声明 search */
  readonly search: unknown
  readonly hash: string
}

export type WebRouteMatch = WebRoutePageMatch | WebRouteRedirectMatch

/** 导航摘要：只含无需参数即可导航的叶子，供 shell 的导航使用 */
export interface WebRouteSummary {
  readonly path: string
  readonly title: string
}

/** 单段路径里的参数占位：`:id` 必填，`:id?` 可选；其余段不贡献参数 */
type ParamOfSegment<Segment extends string> =
  Segment extends `:${infer Name}?`
    ? { [K in Name]?: string }
    : Segment extends `:${infer Name}`
      ? { [K in Name]: string }
      : never

type SegmentUnion<Path extends string> =
  Path extends `${infer Head}/${infer Rest}` ? Head | SegmentUnion<Rest> : Path

type UnionToIntersection<Union> =
  (Union extends unknown ? (argument: Union) => void : never) extends (argument: infer Intersection) => void
    ? Intersection
    : never

type Simplify<Value> = { [Key in keyof Value]: Value[Key] }

type ParamUnion<Path extends string> =
  [ParamOfSegment<SegmentUnion<Path>>] extends [never]
    ? unknown
    : ParamOfSegment<SegmentUnion<Path>>

/** 只按单个路径模式推导参数，不含祖先参数 */
export type RouteParams<Path extends string> = Simplify<UnionToIntersection<ParamUnion<Path>>>

type DefaultSearch = Record<string, string | string[]>

export type RouteSearchOf<Route> =
  Route extends { readonly search?: infer Schema }
    ? Schema extends WebSearchSchema<infer Search> ? Search : DefaultSearch
    : DefaultSearch

/** 运行时统一按「字段都可能缺」的形状检查，分支判断完再断言成对应节点类型 */
interface AnyRouteInput {
  readonly path: string
  readonly title?: string
  readonly page?: WebPage | WebPageLoader
  readonly redirect?: string | ((match: WebRouteRedirectMatch) => string)
  readonly children?: readonly WebAppRoute[]
  readonly layout?: WebLayout
  readonly meta?: WebRouteMeta
  readonly head?: WebRouteHead
  readonly loader?: WebRouteLoader | WebRouteLoaderDefinition
  readonly search?: WebSearchSchema<unknown>
  readonly loading?: ReactNode
  readonly error?: WebRouteErrorComponent
  readonly notFound?: WebRouteNotFoundComponent
}

const declaredRoutes = new WeakSet<object>()

function isDeclaredRoute(value: unknown): value is WebAppRoute {
  return value !== null && typeof value === 'object' && declaredRoutes.has(value)
}

function describeValue(value: unknown): string {
  return value === null ? 'null' : typeof value
}

function assertRouteObject(definition: unknown): asserts definition is AnyRouteInput {
  if (definition === null || typeof definition !== 'object') {
    throw new Error(`[web] defineRoute 需要定义对象，收到 ${describeValue(definition)}`)
  }
}

function assertPath(definition: AnyRouteInput): void {
  if (typeof definition.path !== 'string') {
    throw new Error(`[web] defineRoute 的 path 必须是字符串，收到 ${describeValue(definition.path)}`)
  }
}

function assertTitle(path: string, definition: AnyRouteInput): void {
  if (typeof definition.title !== 'string' || definition.title === '') {
    throw new Error(`[web] 路由 "${path}" 缺少 title`)
  }
}

function assertOptionalTitle(path: string, definition: AnyRouteInput): void {
  if (definition.title !== undefined && typeof definition.title !== 'string') {
    throw new Error(`[web] 路由 "${path}" 的 title 必须是字符串`)
  }
}

function assertLayout(path: string, layout: unknown): void {
  if (layout !== undefined && typeof layout !== 'function') {
    throw new Error(`[web] 路由 "${path}" 的 layout 只接受组件（省略表示不加布局）`)
  }
}

function assertPage(path: string, definition: AnyRouteInput): void {
  const value = definition.page
  const isModule = value !== null
    && typeof value === 'object'
    && (value as { layer?: unknown }).layer === 'react:page'
  if (typeof value !== 'function' && !isModule) {
    throw new Error(`[web] 路由 "${path}" 的 page 只接受 react:page 模块或懒加载函数`)
  }
}

function assertSearch(path: string, definition: AnyRouteInput): void {
  const value = definition.search
  if (value === undefined) return
  if (value === null || typeof value !== 'object' || typeof (value as { parse?: unknown }).parse !== 'function') {
    throw new Error(`[web] 路由 "${path}" 的 search 必须是 WebSearchSchema（含 parse 函数）`)
  }
}

function assertMeta(path: string, definition: AnyRouteInput): void {
  const value = definition.meta
  if (value !== undefined && (value === null || typeof value !== 'object' || Array.isArray(value))) {
    throw new Error(`[web] 路由 "${path}" 的 meta 必须是对象`)
  }
}

function assertLoader(path: string, definition: AnyRouteInput): void {
  const value = definition.loader
  if (value === undefined) return
  if (typeof value === 'function') return
  const isDefinition = value !== null
    && typeof value === 'object'
    && typeof (value as { load?: unknown }).load === 'function'
  if (!isDefinition) {
    throw new Error(`[web] 路由 "${path}" 的 loader 只接受函数或 { uses, load } 定义`)
  }
}

/**
 * 声明一条路由。
 *
 * 三种形态由字段区分：带 `children` 是分组，带 `redirect` 是重定向，其余是叶子。
 * 父子关系相关的规则（顶层必须以 `/` 开头、index 子路由唯一）留给装配期。
 */
export function defineRoute<const Path extends string, Search = Record<string, string | string[]>>(
  definition: WebLeafRouteInput<Path, Search>,
): WebAppLeafRoute<Path, Search>

export function defineRoute<const Path extends string>(
  definition: WebGroupRouteInput<Path>,
): WebAppGroupRoute<Path>

export function defineRoute<const Path extends string>(
  definition: WebRedirectRouteInput<Path>,
): WebAppRedirectRoute

export function defineRoute(definition: AnyRouteInput): WebAppRoute {
  assertRouteObject(definition)
  assertPath(definition)

  const path = definition.path

  if (definition.children !== undefined) {
    if (!Array.isArray(definition.children)) {
      throw new Error(`[web] 路由 "${path}" 的 children 必须是路由数组`)
    }
    if (definition.page !== undefined) {
      throw new Error(`[web] 路由 "${path}" 同时声明了 children 与 page；分组不能渲染页面`)
    }
    if (definition.redirect !== undefined) {
      throw new Error(`[web] 路由 "${path}" 同时声明了 children 与 redirect；重定向必须有独立节点`)
    }

    assertOptionalTitle(path, definition)
    assertLayout(path, definition.layout)
    assertSearch(path, definition)
    assertMeta(path, definition)
    assertLoader(path, definition)

    for (const child of definition.children) {
      if (!isDeclaredRoute(child)) {
        throw new Error(`[web] 路由 "${path}" 的 children 里有未经 defineRoute 声明的节点`)
      }
    }

    const route = Object.freeze({
      ...definition,
      children: Object.freeze([...definition.children]),
    }) as unknown as WebAppGroupRoute
    declaredRoutes.add(route)
    return route
  }

  if (definition.redirect !== undefined) {
    if (definition.page !== undefined) {
      throw new Error(`[web] 路由 "${path}" 同时声明了 redirect 与 page`)
    }
    assertTitle(path, definition)
    if (typeof definition.redirect !== 'string' && typeof definition.redirect !== 'function') {
      throw new Error(`[web] 路由 "${path}" 的 redirect 只接受字符串或函数`)
    }
    if (typeof definition.redirect === 'string' && definition.redirect === '') {
      throw new Error(`[web] 路由 "${path}" 的 redirect 目标不能为空`)
    }
    assertMeta(path, definition)

    const route = Object.freeze({ ...definition }) as unknown as WebAppRedirectRoute
    declaredRoutes.add(route)
    return route
  }

  if (definition.page === undefined) {
    throw new Error(`[web] 路由 "${path}" 需要 page、children 或 redirect 之一`)
  }
  assertTitle(path, definition)
  assertPage(path, definition)
  assertLayout(path, definition.layout)
  assertSearch(path, definition)
  assertMeta(path, definition)
  assertLoader(path, definition)

  const route = Object.freeze({ ...definition }) as unknown as WebAppLeafRoute
  declaredRoutes.add(route)
  return route
}