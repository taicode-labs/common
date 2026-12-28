import type { WebServiceModule, WebViewOf } from '../unit/define.js'
import type { WebAccess } from '../../builtin/auth/index.js'
import type { WebRequestContext, WebRouteMeta } from './guard.js'
import type { WebSearchInput, WebSearchSchema, WebSearchUpdate } from './search.js'
import type { ComponentType, ExoticComponent, ReactNode } from 'react'

/**
 * 统一路由树（设计文档 5.1 / 5.2）：节点只有页面、分组、重定向三种。
 *
 * 页面节点带 `component`，有子路由时组件接收 `children`——**布局不是独立概念**。分组节点
 * 没有自己的视图，只把 children 原样渲染下去；重定向命中后直接跳转。
 *
 * `defineRoute` 调用时还不知道自己挂在哪个父节点下，因此路径拼接、index 位置等父子规则
 * 在装配期由 `planRoutes` 校验。
 */
export type DefaultSearch = Record<string, string | string[]>

/** 路由组件收到的本节点数据；由 `path` / `search` / `loader` 自动推导 */
export interface WebRouteComponentProps<
  Path extends string = string,
  Search = DefaultSearch,
  Data = undefined,
> {
  /** 本节点自己路径里的参数；不含祖先参数 */
  readonly params: Readonly<RouteParams<Path>>
  /** 本节点自己声明的 search；不继承父级 */
  readonly search: Search
  /** 合并更新本节点 search；由路由内核提供，类型从同一份 schema 推导 */
  readonly updateSearch: WebSearchUpdate<Search>
  /** 本节点 loader 的返回值；没有 loader 时是 undefined */
  readonly data: Data
  /** 有子路由时由内核传入的路由出口 */
  readonly children?: ReactNode
}

/** 普通函数组件；内联箭头会直接按这里的 props 做上下文类型 */
export type WebRouteComponent<
  Path extends string = string,
  Search = DefaultSearch,
  Data = undefined,
> = (props: WebRouteComponentProps<Path, Search, Data>) => ReactNode

/** 非函数组件（`React.lazy` / `React.memo` / `forwardRef` 等） */
export type WebRouteExoticComponent<
  Path extends string = string,
  Search = DefaultSearch,
  Data = undefined,
> = ExoticComponent<WebRouteComponentProps<Path, Search, Data>>

export type WebRouteComponentRef<
  Path extends string = string,
  Search = DefaultSearch,
  Data = undefined,
> =
  | WebRouteComponent<Path, Search, Data>
  | WebRouteExoticComponent<Path, Search, Data>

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

/**
 * 动态路由标题的输入。
 *
 * 标题属于路由声明本身，不另建面包屑文案。`params/search` 是本节点自己声明的输入，
 * `data` 是本节点 loader 的结果，`path` 是当前命中的完整地址（不含 query / hash）。
 * `meta` 只属于路由守卫，不进入标题回调。
 */
export interface WebRouteTitleContext<
  Params extends object = Record<string, string | undefined>,
  Search = unknown,
  Data = unknown,
> {
  readonly params: Readonly<Params>
  readonly search: Search
  readonly data: Data
  readonly path: string
}

export type WebRouteTitle<
  Params extends object = Record<string, string | undefined>,
  Search = unknown,
  Data = unknown,
> = string | ((context: WebRouteTitleContext<Params, Search, Data>) => string)

/** 重定向只根据本节点参数、查询与锚点决定目标，不接触匹配对象或守卫配置。 */
export interface WebRouteRedirectContext<
  Params extends object = Record<string, string | undefined>,
  Search = unknown,
> {
  readonly params: Readonly<Params>
  readonly search: Search
  readonly hash: string
}

export type WebRouteRedirect<
  Params extends object = Record<string, string | undefined>,
  Search = unknown,
> = string | ((context: WebRouteRedirectContext<Params, Search>) => string)

export type WebRouteErasedRedirect = string | ((context: never) => string)

/**
 * 声明期 `title` 回调里 `data` 的类型。
 *
 * 路由树会在运行期擦除 loader 泛型，TS 也无法稳定地把同一对象字面量里先写的
 * `title` 和后写的 `loader` 返回值关联起来，因此这里按运行期契约放宽为 `any`。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type WebRouteTitleData = any

/** 树与运行期保存的类型擦除形态；具体节点仍保留 title 回调的精确输入 */
export type WebRouteErasedTitle = string | ((context: never) => string)

export interface WebRouteLoaderContext<
  Uses extends readonly WebServiceModule[] = readonly WebServiceModule[],
  Params extends object = Record<string, string | undefined>,
  Search = DefaultSearch,
> {
  /** 本节点自己的路径参数；不含祖先参数 */
  readonly params: Readonly<Params>
  /** 本节点自己的 search；不继承父级 */
  readonly search: Search
  readonly services: WebViewOf<Uses, 'service'>
  /** 仅 SSR 时存在，用于读 cookie / header */
  readonly request?: WebRequestContext
  readonly signal: AbortSignal
}

export interface WebRouteLoaderDefinition<
  Uses extends readonly WebServiceModule[] = readonly WebServiceModule[],
  Data = unknown,
  Params extends object = Record<string, string | undefined>,
  Search = DefaultSearch,
> {
  readonly uses: Uses
  readonly load: (context: WebRouteLoaderContext<Uses, Params, Search>) => Data | Promise<Data>
}

export type WebRouteLoader<
  Uses extends readonly WebServiceModule[] = readonly WebServiceModule[],
  Data = unknown,
  Params extends object = Record<string, string | undefined>,
  Search = DefaultSearch,
> =
  | WebRouteLoaderDefinition<Uses, Data, Params, Search>
  | ((context: WebRouteLoaderContext<Uses, Params, Search>) => Data | Promise<Data>)

export interface WebRouteBase<
  Path extends string = string,
  Search = DefaultSearch,
  Data = undefined,
  Uses extends readonly WebServiceModule[] = readonly WebServiceModule[],
> {
  /** 顶层以 / 开头；子路由是相对路径（也可以重复写完整路径）；'' 表示 index */
  readonly path: Path
  /** 权限表达式；路由链上按 AND 叠加 */
  readonly access?: WebAccess
  /** 路由配置：应用级守卫读取它决定行为；root → leaf 合并，同名键就近覆盖 */
  readonly meta?: WebRouteMeta
  /** 文档 head：root → leaf 合并；客户端由内核同步，SSR 由宿主拼进 HTML */
  readonly head?: WebRouteHead
  /** 路由级取数：只服务本节点，结果不向子级继承 */
  readonly loader?: WebRouteLoader<Uses, Data, RouteParams<Path>, Search>
  readonly error?: WebRouteErrorComponent
  readonly notFound?: WebRouteNotFoundComponent
}

export interface WebAppPageRoute<
  Path extends string = string,
  Children extends readonly WebAppRoute[] = readonly WebAppRoute[],
  Search = DefaultSearch,
  Data = undefined,
  Uses extends readonly WebServiceModule[] = readonly WebServiceModule[],
> extends WebRouteBase<Path, Search, Data, Uses> {
  readonly title?:
    | string
    | ((context: WebRouteTitleContext<RouteParams<Path>, Search, WebRouteTitleData>) => string)
  /**
   * 该路径的组件：本节点的 params / search / data 通过 props 注入；
   * 有 children 时同时收到路由出口，自己决定包在哪。
   */
  readonly component: WebRouteComponentRef<Path, Search, Data>
  /** 元组原样保留，只用于推 fullPath 与导航；不推导祖先数据 */
  readonly children: Children
  /** 只由本节点的 component 消费；子路由不继承 */
  readonly search?: WebSearchSchema<Search>
  /** 守卫执行与页面 chunk 加载时的占位 */
  readonly loading?: ReactNode
}

export interface WebAppGroupRoute<
  Path extends string = string,
  Children extends readonly WebAppRoute[] = readonly WebAppRoute[],
  Search = DefaultSearch,
  Data = undefined,
  Uses extends readonly WebServiceModule[] = readonly WebServiceModule[],
> extends WebRouteBase<Path, Search, Data, Uses> {
  readonly title?:
    | string
    | ((context: WebRouteTitleContext<RouteParams<Path>, Search, WebRouteTitleData>) => string)
  readonly component?: never
  readonly children: Children
  /** 没有组件时通常只给守卫读；子路由不继承 */
  readonly search?: WebSearchSchema<Search>
}

export interface WebAppRedirectRoute<Path extends string = string> extends WebRouteBase<Path> {
  readonly title: string
  readonly redirect: WebRouteRedirect<RouteParams<Path>, unknown>
  readonly component?: never
  readonly children?: never
  readonly search?: never
  readonly loader?: never
}

/**
 * 路由树里实际存放的节点形状：search / loader / data 的具体泛型已擦除。
 *
 * `defineRoute` 的返回值保留完整泛型（`RouteEntries` 靠它推导），但路由数组、编译计划与
 * 引擎只关心运行期形状。擦除后，带自定义 search / loader 的节点才能放进同一棵树——
 * 否则 `WebSearchSchema<Custom>` 与 `WebSearchSchema<DefaultSearch>` 的返回类型不兼容。
 */
export interface WebAppTreePageRoute {
  readonly path: string
  readonly title?: WebRouteErasedTitle
  /** 擦除后的组件引用；编译期按节点声明的 props 渲染，不再保留具体泛型 */
  readonly component: unknown
  readonly children: readonly WebAppRoute[]
  readonly access?: WebAccess
  readonly meta?: WebRouteMeta
  readonly head?: WebRouteHead
  readonly loader?: unknown
  readonly search?: WebSearchSchema<unknown>
  readonly loading?: ReactNode
  readonly error?: WebRouteErrorComponent
  readonly notFound?: WebRouteNotFoundComponent
}

export interface WebAppTreeGroupRoute {
  readonly path: string
  readonly title?: WebRouteErasedTitle
  readonly component?: never
  readonly children: readonly WebAppRoute[]
  readonly access?: WebAccess
  readonly meta?: WebRouteMeta
  readonly head?: WebRouteHead
  readonly loader?: unknown
  readonly search?: WebSearchSchema<unknown>
  readonly error?: WebRouteErrorComponent
  readonly notFound?: WebRouteNotFoundComponent
}

export interface WebAppTreeRedirectRoute {
  readonly path: string
  readonly title: string
  readonly redirect: WebRouteErasedRedirect
  readonly component?: never
  readonly children?: never
  readonly access?: WebAccess
  readonly meta?: WebRouteMeta
  readonly head?: WebRouteHead
  readonly loader?: never
  readonly search?: never
  readonly error?: WebRouteErrorComponent
  readonly notFound?: WebRouteNotFoundComponent
}

export type WebAppRoute = WebAppTreePageRoute | WebAppTreeGroupRoute | WebAppTreeRedirectRoute

interface WebPageRouteBaseInput<
  Path extends string,
  Children extends readonly WebAppRoute[],
  Search,
  Data,
  Uses extends readonly WebServiceModule[],
> {
  readonly path: Path
  /**
   * 面包屑与文档标题都用它；函数形态可在运行期读取本节点的 loader `data`。
   *
   * `data` 的类型放宽为 `any`：路由树在运行期会擦除 loader 泛型，且 TS 对同一对象
   * 字面量里 `title` / `loader` 的先后顺序很敏感。需要精确类型时，可给回调参数显式
   * 标注 `WebRouteTitleContext`。
   */
  readonly title?: WebRouteTitle<RouteParams<Path>, Search, WebRouteTitleData>
  /** 带 children 即布局：组件额外收到 children，自己决定包在哪 */
  readonly children?: Children
  /** 权限表达式；路由链上的 access 按 AND 叠加 */
  readonly access?: WebAccess
  readonly meta?: WebRouteMeta
  readonly head?: WebRouteHead
  readonly loader?: WebRouteLoader<Uses, Data, RouteParams<Path>, Search>
  readonly search?: WebSearchSchema<Search>
  readonly loading?: ReactNode
  readonly error?: WebRouteErrorComponent
  readonly notFound?: WebRouteNotFoundComponent
}

/**
 * 组件的 props 与 `path` / `search` / `loader` 共用同一组泛型：内联箭头靠上下文类型，
 * 单独声明的组件可以标注 `WebRouteComponentProps`；两边不一致时在 `component` 处报错。
 */
export interface WebPageRouteInput<
  Path extends string = string,
  Children extends readonly WebAppRoute[] = readonly WebAppRoute[],
  Search = DefaultSearch,
  Data = undefined,
  Uses extends readonly WebServiceModule[] = readonly WebServiceModule[],
> extends WebPageRouteBaseInput<Path, Children, Search, Data, Uses> {
  readonly component: WebRouteComponent<Path, Search, Data>
}

/** 懒加载 / memo 等 React 组件对象；与普通函数组件分开重载，保证箭头组件仍有上下文类型 */
export interface WebExoticPageRouteInput<
  Path extends string = string,
  Children extends readonly WebAppRoute[] = readonly WebAppRoute[],
  Search = DefaultSearch,
  Data = undefined,
  Uses extends readonly WebServiceModule[] = readonly WebServiceModule[],
> extends WebPageRouteBaseInput<Path, Children, Search, Data, Uses> {
  readonly component: WebRouteExoticComponent<Path, Search, Data>
}

export interface WebGroupRouteInput<
  Path extends string = string,
  Children extends readonly WebAppRoute[] = readonly WebAppRoute[],
  Search = DefaultSearch,
  Data = undefined,
  Uses extends readonly WebServiceModule[] = readonly WebServiceModule[],
> {
  readonly path: Path
  readonly title?: WebRouteTitle<RouteParams<Path>, Search, WebRouteTitleData>
  readonly component?: never
  readonly children: Children
  readonly access?: WebAccess
  readonly meta?: WebRouteMeta
  readonly head?: WebRouteHead
  readonly loader?: WebRouteLoader<Uses, Data, RouteParams<Path>, Search>
  readonly search?: WebSearchSchema<Search>
  readonly error?: WebRouteErrorComponent
  readonly notFound?: WebRouteNotFoundComponent
}

export interface WebRedirectRouteInput<Path extends string = string> {
  readonly path: Path
  readonly title: string
  readonly redirect: WebRouteRedirect<RouteParams<Path>, unknown>
  readonly access?: WebAccess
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
  readonly leaf: WebAppTreePageRoute
  /** 链上 meta 合并结果，同名键就近覆盖 */
  readonly meta: Readonly<WebRouteMeta>
  /** 链上 access 合并结果（AND） */
  readonly access?: WebAccess
  readonly params: Readonly<Record<string, string | undefined>>
  /** 原始 query；不经过叶子 schema */
  readonly rawSearch: WebSearchInput
  readonly search: unknown
  /** 锚点，已解码且不含 `#`；没有时是 '' */
  readonly hash: string
}

export interface WebRouteRedirectMatch {
  readonly kind: 'redirect'
  readonly path: string
  readonly chain: readonly WebAppRoute[]
  readonly leaf: WebAppTreeRedirectRoute
  readonly meta: Readonly<WebRouteMeta>
  readonly access?: WebAccess
  readonly params: Readonly<Record<string, string | undefined>>
  /** 原始 query；重定向节点不声明 search 时仍可读取 */
  readonly rawSearch: WebSearchInput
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

/* -------------------------------------------------------------------------- */
/* 推导链：Routes → RouteEntries → 路径 / 参数 / search / data                 */
/* -------------------------------------------------------------------------- */

/**
 * 顶层 path: '/' 落成站点根。子级的 '' 与 '/' 都表示「这条路径本身」（index）；
 * 更长的绝对路径原样覆盖父级（允许子级重复写完整路径）。
 */
type LeafPath<Parent extends string, Child extends string> =
  Child extends '' ? (Parent extends '' ? '/' : Parent)
    : Child extends '/' ? (Parent extends '' ? '/' : Parent)
      : Child extends `/${string}` ? Child
        : Parent extends '' ? `/${Child}`
          : `${Parent}/${Child}`

/** 未注册具体路由树时的宽泛 entry，避免对 readonly WebAppRoute[] 无限递归 */
type WideEntry =
  | {
      kind: 'page'
      fullPath: string
      ownParams: Record<string, string | undefined>
      targetParams: Record<string, string | undefined>
      search: WebSearchInput
      data: unknown
      route: WebAppTreePageRoute
    }
  | {
      kind: 'group'
      fullPath: string
      ownParams: Record<string, string | undefined>
      targetParams: Record<string, string | undefined>
      search: WebSearchInput
      data: undefined
      route: WebAppTreeGroupRoute
    }
  | {
      kind: 'redirect'
      fullPath: string
      ownParams: Record<string, string | undefined>
      targetParams: Record<string, string | undefined>
      search: WebSearchInput
      data: undefined
      route: WebAppTreeRedirectRoute
    }

type EntryOf<Route, ParentPath extends string> =
  Route extends WebAppPageRoute<infer Path, infer Children, infer Search, infer Data>
    ? {
        kind: 'page'
        fullPath: LeafPath<ParentPath, Path>
        ownParams: RouteParams<Path>
        targetParams: RouteParams<LeafPath<ParentPath, Path>>
        search: Search
        data: Data
        route: Route
      } | RouteEntries<Children, LeafPath<ParentPath, Path>>
    : Route extends WebAppGroupRoute<infer Path, infer Children, infer Search, infer Data>
      ? {
          kind: 'group'
          fullPath: LeafPath<ParentPath, Path>
          ownParams: RouteParams<Path>
          targetParams: RouteParams<LeafPath<ParentPath, Path>>
          search: Search
          data: Data
          route: Route
        } | RouteEntries<Children, LeafPath<ParentPath, Path>>
      : Route extends WebAppRedirectRoute<infer Path>
        ? {
            kind: 'redirect'
            fullPath: LeafPath<ParentPath, Path>
            ownParams: RouteParams<Path>
            targetParams: RouteParams<LeafPath<ParentPath, Path>>
            search: DefaultSearch
            data: undefined
            route: Route
          }
        : never

export type RouteEntries<
  Routes extends readonly WebAppRoute[],
  ParentPath extends string = '',
> = readonly WebAppRoute[] extends Routes
  ? WideEntry
  : EntryOf<Routes[number], ParentPath>

type PageEntry<Routes extends readonly WebAppRoute[], Path extends string> =
  Extract<RouteEntries<Routes>, { kind: 'page'; fullPath: Path }>

/** 带 component 的节点路径 */
export type RoutePagePath<Routes extends readonly WebAppRoute[]> =
  Extract<RouteEntries<Routes>, { kind: 'page' }>['fullPath']

export type RoutePath<Routes extends readonly WebAppRoute[]> =
  Extract<RouteEntries<Routes>, { kind: 'page' | 'redirect' }>['fullPath']

export type RouteParamsOf<
  Routes extends readonly WebAppRoute[],
  Path extends RoutePagePath<Routes>,
> = PageEntry<Routes, Path> extends { ownParams: infer Params } ? Params : Record<string, never>

export type RouteTargetParamsOf<
  Routes extends readonly WebAppRoute[],
  Path extends RoutePath<Routes>,
> = Extract<RouteEntries<Routes>, { fullPath: Path }> extends { targetParams: infer Params }
  ? Params
  : Record<string, never>

export type RouteSearchOf<
  Routes extends readonly WebAppRoute[],
  Path extends RoutePagePath<Routes>,
> = PageEntry<Routes, Path> extends { search: infer Search } ? Search : DefaultSearch

/** 有必填键的参数对象不能省略；全可选或没有参数时可以省略 `params` */
type HasRequiredKey<T> = Record<string, never> extends T ? never : T

type TargetParamsField<Params> = [HasRequiredKey<Params>] extends [never]
  ? { readonly params?: Params }
  : { readonly params: Params }

type TargetSearchOf<Routes extends readonly WebAppRoute[], Path extends string> =
  Path extends RoutePagePath<Routes> ? RouteSearchOf<Routes, Path> : DefaultSearch

/**
 * 导航目标：`Link` / `useNavigate` / `router.href` / `router.navigate` 共用同一份形状。
 *
 * `to` 是路由声明的路径模式（可以带 `:id` 占位），参数按模式推导：路径里有必填段时
 * `params` 必填，全可选或没有参数时可以省略。
 */
export type WebRouteTarget<Routes extends readonly WebAppRoute[]> =
  RoutePath<Routes> extends infer Path extends string
    ? {
        readonly to: Path
        readonly search?: TargetSearchOf<Routes, Path>
        readonly hash?: string
        /** `true` 时用替换而不是压栈 */
        readonly replace?: boolean
      } & TargetParamsField<RouteTargetParamsOf<Routes, Path>>
    : never

export type RouteDataOf<
  Routes extends readonly WebAppRoute[],
  Path extends RoutePagePath<Routes>,
> = PageEntry<Routes, Path> extends { data: infer Data } ? Data : undefined

/** 应用级 match：params 是完整 URL 参数；search / data 是叶子自己的 */
export type WebRouteMatchOf<Routes extends readonly WebAppRoute[]> =
  Extract<RouteEntries<Routes>, { kind: 'page' }> extends infer Entry
    ? Entry extends {
        readonly fullPath: infer Path extends string
        readonly targetParams: infer Params
        readonly search: infer Search
        readonly data: infer Data
        readonly route: infer Route
      }
      ? {
          readonly kind: 'page'
          readonly path: string
          readonly pattern: Path
          readonly params: Params
          readonly rawSearch: WebSearchInput
          readonly search: Search
          readonly data: Data
          readonly route: Route
        }
      : never
    : never

/** 单个节点的 search 输出类型；树级入口用 RouteSearchOf<Routes, Path> */
export type RouteNodeSearchOf<Route> =
  Route extends { readonly search?: infer Schema }
    ? Schema extends WebSearchSchema<infer Search> ? Search : DefaultSearch
    : DefaultSearch

/* -------------------------------------------------------------------------- */
/* defineRoute                                                                 */
/* -------------------------------------------------------------------------- */

type WebPageRouteDefinition<
  Path extends string,
  Children extends readonly WebAppRoute[],
  Search,
  Data,
  Uses extends readonly WebServiceModule[],
> = WebPageRouteInput<Path, Children, Search, Data, Uses>

type WebExoticPageRouteDefinition<
  Path extends string,
  Children extends readonly WebAppRoute[],
  Search,
  Data,
  Uses extends readonly WebServiceModule[],
> = WebExoticPageRouteInput<Path, Children, Search, Data, Uses>

type WebGroupRouteDefinition<
  Path extends string,
  Children extends readonly WebAppRoute[],
  Search,
  Data,
  Uses extends readonly WebServiceModule[],
> = WebGroupRouteInput<Path, Children, Search, Data, Uses>

/** 运行时统一按「字段都可能缺」的形状检查，分支判断完再断言成对应节点类型 */
interface AnyRouteInput {
  readonly path: string
  readonly title?: WebRouteErasedTitle
  readonly component?: unknown
  readonly redirect?: WebRouteErasedRedirect
  readonly children?: readonly WebAppRoute[]
  readonly access?: unknown
  readonly meta?: WebRouteMeta
  readonly head?: WebRouteHead
  /** 运行期只做形状检查；具体类型由各重载保证 */
  readonly loader?: unknown
  readonly search?: unknown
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
  if (
    definition.title === undefined
    || (typeof definition.title === 'string' && definition.title === '')
    || (typeof definition.title !== 'string' && typeof definition.title !== 'function')
  ) {
    throw new Error(`[web] 路由 "${path}" 缺少 title`)
  }
}

function assertOptionalTitle(path: string, definition: AnyRouteInput): void {
  if (
    definition.title !== undefined
    && typeof definition.title !== 'string'
    && typeof definition.title !== 'function'
  ) {
    throw new Error(`[web] 路由 "${path}" 的 title 必须是字符串或函数`)
  }
  if (definition.title === '') {
    throw new Error(`[web] 路由 "${path}" 的 title 不能为空字符串`)
  }
}

function assertComponent(path: string, definition: AnyRouteInput): void {
  const value = definition.component
  const isExotic = value !== null
    && typeof value === 'object'
    && '$$typeof' in value
  if (typeof value !== 'function' && !isExotic) {
    throw new Error(`[web] 路由 "${path}" 的 component 必须是 React 组件或 React.lazy 的结果`)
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

function assertAccess(path: string, definition: AnyRouteInput): void {
  const value = definition.access
  if (value === undefined) return
  if (typeof value === 'string') return
  if (Array.isArray(value)) return
  if (value !== null && typeof value === 'object' && Array.isArray((value as { anyOf?: unknown }).anyOf)) return
  throw new Error(`[web] 路由 "${path}" 的 access 必须是权限键、权限数组或 { anyOf }`)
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
  const uses = (value as { uses?: unknown }).uses
  if (uses !== undefined && !Array.isArray(uses)) {
    throw new Error(`[web] 路由 "${path}" 的 loader.uses 必须是数组（没有依赖就省略）`)
  }
  for (const module of (uses ?? []) as readonly ({ layer?: unknown; name?: unknown } | null | undefined)[]) {
    if (module?.layer !== 'service') {
      throw new Error(`[web] 路由 "${path}" 的 loader.uses 只接受 service 模块，收到 ${String(module?.layer)} "${String(module?.name)}"`)
    }
  }
}

function assertChildren(path: string, children: readonly WebAppRoute[], indexAllowed: boolean): void {
  let indexCount = 0
  for (const child of children) {
    if (!isDeclaredRoute(child)) {
      throw new Error(`[web] 路由 "${path}" 的 children 里有未经 defineRoute 声明的节点`)
    }
    if (child.path === '' || child.path === '/') {
      indexCount += 1
      if (!indexAllowed) {
        throw new Error(`[web] 路由 "${path}" 有 component，子路由不能再声明 path: '' 或 '/': 该节点自己就是这条路径`)
      }
    }
  }
  if (indexCount > 1) {
    throw new Error(`[web] 路由 "${path}" 有多个 index 子路由（path: '' 或 '/'）；index 最多一条`)
  }
}

function isIndexPath(path: string): boolean {
  return path === '' || path === '/'
}

/**
 * 声明一条路由。
 *
 * 三种形态由字段区分：带 `children` 是页面（有 component）或分组（没有 component），
 * 带 `redirect` 是重定向。父子关系相关的规则（顶层必须以 `/` 开头、index 位置）在
 * `defineRoute` 与装配期两处校验。
 */
export function defineRoute<
  const Path extends string,
  const Children extends readonly WebAppRoute[] = [],
  Search = DefaultSearch,
  Data = undefined,
  Uses extends readonly WebServiceModule[] = [],
>(definition: WebPageRouteDefinition<Path, Children, Search, Data, Uses>): WebAppPageRoute<Path, Children, Search, Data, Uses>

export function defineRoute<
  const Path extends string,
  const Children extends readonly WebAppRoute[] = [],
  Search = DefaultSearch,
  Data = undefined,
  Uses extends readonly WebServiceModule[] = [],
>(definition: WebExoticPageRouteDefinition<Path, Children, Search, Data, Uses>): WebAppPageRoute<Path, Children, Search, Data, Uses>

export function defineRoute<
  const Path extends string,
  const Children extends readonly WebAppRoute[] = readonly WebAppRoute[],
  Search = DefaultSearch,
  Data = undefined,
  Uses extends readonly WebServiceModule[] = [],
>(definition: WebGroupRouteDefinition<Path, Children, Search, Data, Uses>): WebAppGroupRoute<Path, Children, Search, Data, Uses>

export function defineRoute<const Path extends string>(definition: WebRedirectRouteInput<Path>): WebAppRedirectRoute<Path>

// 实现签名不参与对外类型：重载各自收窄到对应节点，返回值只在本文件内部使用。
export function defineRoute(definition: AnyRouteInput): never {
  assertRouteObject(definition)
  assertPath(definition)

  const path = definition.path

  if (definition.children !== undefined) {
    if (!Array.isArray(definition.children)) {
      throw new Error(`[web] 路由 "${path}" 的 children 必须是路由数组`)
    }
    if (definition.redirect !== undefined) {
      throw new Error(`[web] 路由 "${path}" 同时声明了 children 与 redirect；重定向必须有独立节点`)
    }

    assertOptionalTitle(path, definition)
    assertSearch(path, definition)
    assertMeta(path, definition)
    assertAccess(path, definition)
    assertLoader(path, definition)

    const hasComponent = definition.component !== undefined
    if (hasComponent) {
      assertComponent(path, definition)
    }
    assertChildren(path, definition.children, !isIndexPath(path))

    const route = Object.freeze({
      ...definition,
      children: Object.freeze([...definition.children]),
    }) as unknown as WebAppRoute
    declaredRoutes.add(route)
    return route as never
  }

  if (definition.redirect !== undefined) {
    if (definition.component !== undefined) {
      throw new Error(`[web] 路由 "${path}" 同时声明了 redirect 与 component`)
    }
    assertTitle(path, definition)
    if (typeof definition.redirect !== 'string' && typeof definition.redirect !== 'function') {
      throw new Error(`[web] 路由 "${path}" 的 redirect 只接受字符串或函数`)
    }
    if (typeof definition.redirect === 'string' && definition.redirect === '') {
      throw new Error(`[web] 路由 "${path}" 的 redirect 目标不能为空`)
    }
    assertMeta(path, definition)
    assertAccess(path, definition)

    const route = Object.freeze({ ...definition }) as unknown as WebAppRedirectRoute
    declaredRoutes.add(route)
    return route as never
  }

  if (definition.component === undefined) {
    throw new Error(`[web] 路由 "${path}" 需要 component、children 或 redirect 之一`)
  }
  assertTitle(path, definition)
  assertComponent(path, definition)
  assertSearch(path, definition)
  assertMeta(path, definition)
  assertAccess(path, definition)
  assertLoader(path, definition)

  const route = Object.freeze({ ...definition, children: Object.freeze([]) }) as unknown as WebAppPageRoute
  declaredRoutes.add(route)
  return route as never
}

/* -------------------------------------------------------------------------- */
/* planRoutes：装配期把路由树折成编译计划                                       */
/* -------------------------------------------------------------------------- */

export interface WebRoutePlanNode {
  readonly kind: 'page' | 'group' | 'redirect'
  readonly route: WebAppRoute
  /** 根 → 本节点 */
  readonly fullPath: string
  /** 根 → 本节点，供面包屑等外壳能力直接消费 */
  readonly trail: readonly WebRouteTrailEntry[]
  /** 相对父节点的路径；'/' 表示 index */
  readonly relative: string
  /** 只来自本节点 path 的参数名（不含祖先） */
  readonly ownParamKeys: readonly string[]
  /** root → 本节点，含自己 */
  readonly chain: readonly WebAppRoute[]
  /** 链上 meta 合并结果，同名键就近覆盖 */
  readonly meta: Readonly<WebRouteMeta>
  /** 链上 access 合并结果（AND）；未声明时为 undefined */
  readonly access?: WebAccess
  readonly children: readonly WebRoutePlanNode[]
}

export interface WebRouteTrailEntry {
  /** 根 → 本节点的完整路径模式，可用于 router.href */
  readonly path: string
  readonly title?: WebRouteErasedTitle
  readonly kind: WebRoutePlanNode['kind']
  readonly route: WebAppRoute
}

/** 当前命中时每一级路由节点自己的运行期输入；面包屑按声明树逐级消费 */
export interface WebRouteMatchTrailEntry extends WebRouteTrailEntry {
  readonly search: unknown
  readonly data: unknown
  readonly meta: Readonly<WebRouteMeta>
}

function routeKindOf(route: WebAppRoute): WebRoutePlanNode['kind'] {
  if ('redirect' in route && route.redirect !== undefined) return 'redirect'
  return route.component === undefined ? 'group' : 'page'
}

function fullPathOf(parentPath: string, path: string): string {
  if (path === '' || path === '/') return parentPath === '' ? '/' : parentPath
  if (path.startsWith('/')) return path
  return parentPath === '' ? `/${path}` : `${parentPath}/${path}`
}

function relativePathOf(parentPath: string, path: string, fullPath: string): string {
  if (path === '' || path === '/') return '/'
  if (parentPath === '') return fullPath
  if (fullPath === parentPath) return '/'
  if (!fullPath.startsWith(`${parentPath}/`)) {
    throw new Error(`[web] 路由 "${path}" 的绝对路径 "${fullPath}" 不在父路径 "${parentPath}" 之下：子路由请写相对路径，或写以父路径开头的完整路径`)
  }
  return fullPath.slice(parentPath.length)
}

function paramKeysOf(path: string): readonly string[] {
  const keys: string[] = []
  for (const segment of path.split('/')) {
    const matched = /^:([^/?]+)\??$/.exec(segment)
    if (matched !== null && matched[1] !== undefined) keys.push(matched[1])
  }
  return Object.freeze(keys)
}

function mergedMeta(parent: Readonly<WebRouteMeta>, own: WebRouteMeta | undefined): Readonly<WebRouteMeta> {
  if (own === undefined) return parent
  return Object.freeze({ ...parent, ...own })
}

/** 路由链上的 access 按 AND 叠加：父子都声明时合并成数组 */
function mergedAccess(parent: WebAccess | undefined, own: WebAccess | undefined): WebAccess | undefined {
  if (own === undefined) return parent
  if (parent === undefined) return own
  return Object.freeze([parent, own])
}

/**
 * 把路由树折成编译计划：算 fullPath、相对路径、参数名、meta 与链路，同时校验顶层规则
 * （以 `/` 开头、路径不重复）和只有装配期才知道的父子规则。
 *
 * 纯函数，不碰 React 或引擎；`router.tsx` 只负责把计划编译成引擎路由。
 */
export function planRoutes(routes: readonly WebAppRoute[]): readonly WebRoutePlanNode[] {
  /** 按 fullPath 统一登记：页面、分组、重定向互相冲突都要在装配期报错 */
  const byPath = new Map<string, { readonly route: WebAppRoute; readonly kind: WebRoutePlanNode['kind'] }>()

  const walk = (list: readonly WebAppRoute[], parentPath: string, parentChain: readonly WebAppRoute[], parentMeta: Readonly<WebRouteMeta>, parentAccess: WebAccess | undefined, parentTrail: readonly WebRouteTrailEntry[]): readonly WebRoutePlanNode[] => {
    const nodes: WebRoutePlanNode[] = []
    for (const route of list) {
      if (!isDeclaredRoute(route)) {
        throw new Error('[web] 路由树里存在未经 defineRoute 声明的节点')
      }
      if (parentPath === '' && !route.path.startsWith('/')) {
        throw new Error(`[web] 顶层路由 "${route.path}" 必须以 / 开头（子路由才用相对路径）`)
      }
      const kind = routeKindOf(route)
      const fullPath = fullPathOf(parentPath, route.path)
      const relative = relativePathOf(parentPath, route.path, fullPath)

      const existing = byPath.get(fullPath)
      if (existing !== undefined && existing.route !== route) {
        // 分组与它自己的 index 页面共享路径是正常结构（分组只负责装配 children）
        const indexUnderGroup = parentPath !== '' && existing.kind === 'group' && kind === 'page' && relative === '/'
        // 布局页与自己的 index 页面共享路径同样是正常结构（布局负责外壳，index 负责内容）
        const indexUnderLayout = parentPath !== '' && existing.kind === 'page' && kind === 'page' && relative === '/'
        if (!indexUnderGroup && !indexUnderLayout) {
          if (existing.kind === 'page' && kind === 'page') {
            throw new Error(`[web] 页面路径 "${fullPath}" 重复：一条路径只能由一个页面节点承载`)
          }
          throw new Error(`[web] 路径 "${fullPath}" 被 ${existing.kind} 与 ${kind} 同时占用：一条路径只能由一个节点承载（分组下的 index 页面除外）`)
        }
      }
      byPath.set(fullPath, { route, kind })

      const ownChildren: readonly WebAppRoute[] = kind === 'redirect'
        ? []
        : (route as WebAppTreePageRoute | WebAppTreeGroupRoute).children
      if (kind === 'group' && ownChildren.length === 0) {
        throw new Error(`[web] 分组 "${fullPath}" 没有子路由；分组只负责把 children 渲染下去`)
      }

      const chain = Object.freeze([...parentChain, route])
      const meta = mergedMeta(parentMeta, route.meta)
      const access = mergedAccess(parentAccess, route.access)
      const trailEntry: WebRouteTrailEntry = Object.freeze({
        path: fullPath,
        ...(('title' in route && route.title !== undefined) ? { title: route.title } : {}),
        kind,
        route,
      })
      const trail = Object.freeze([...parentTrail, trailEntry])
      const children = walk(ownChildren, fullPath, chain, meta, access, trail)

      nodes.push(Object.freeze({
        kind,
        route,
        fullPath,
        trail,
        relative,
        ownParamKeys: paramKeysOf(route.path),
        chain,
        meta,
        ...(access === undefined ? {} : { access }),
        children: Object.freeze(children),
      }))
    }
    return Object.freeze(nodes)
  }

  return walk(routes, '', Object.freeze([]), Object.freeze({}), undefined, Object.freeze([]))
}
