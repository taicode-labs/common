# Web Module Kernel 设计（v2）

状态：设计稿，未实现。

关联分支：`feat/web-module-kernel`（本仓库）、`feat/kernel-pilot`（notice 试点）。

最后更新：2026-11-25。

> 阅读顺序：先看第 1 节决策摘要和第 3 节能力清单，确认方向；实现按第 12 节阶段推进；
> 第 13 节是需要拍板的开放项。

## 1. 决策摘要

| # | 决策 | 内容 | 理由 |
| --- | --- | --- | --- |
| 1 | 路由模型 | 树结构，每个节点自带一个视图组件，`children` 嵌在组件里；没有组件的节点是纯分组，重定向是独立节点 | 布局就是「带 children 的路由」，不再有页面 / 布局两套概念 |
| 2 | 路径拼接 | 顶层绝对路径，子路由相对路径；页面就是自己节点的 `component`，只有没有 `component` 的分组才用 index 子路由承载自己路径的页面 | 只有一套拼接规则，便于校验与报错 |
| 3 | 匹配 | 引擎排名：静态 > 参数 > 可选 > 通配，同分按声明顺序；可选段任意位置；`*` 只在末段 | 可预测，支持 `/:locale?/manage` |
| 4 | 渲染 | 不向业务暴露 `Outlet`，节点组件用 `children` 嵌套；引擎内部映射为 `Outlet` | 组合模型统一，迁移成本低 |
| 5 | 守卫 | 应用级 `guards`，像 server plugin 一样注册一次；读取节点 `meta` 决定行为 | 鉴权集中在一处，新增路由不会漏挂；`AbortSignal` 可取消 |
| 6 | search | `defineSearch` 声明字段，内核同时得到 parse / serialize；每个节点只消费自己声明的 search | query 定义标准化；不引入跨层继承，避免隐式耦合 |
| 7 | URL 契约 | 内核定义 history/hash、query、锚点语义，两种模式同一套 API | 不随底层路由实现漂移，可替换、可测试 |
| 8 | service | 复用现有 `ServiceProvider` / `useService` / `useLocalService` / `useObserver` | notice 页面代码可以先不改 |
| 9 | 生命周期 | `create → init（阻塞）→ 首次提交 → ready（不阻塞）` | 网络预热不拖住首屏，失败不砸应用 |
| 10 | 迁移 | 先桥接 service，再换组合根，逐页平移，最后移除旧的 TanStack 路由声明 | 每一步都可回滚，页面文件基本不动 |
| 11 | 路由引擎 | 以 `@tanstack/react-router` 为引擎，内核只做编译与包装；不引入 Start | 匹配、Link、loader、SSR handler 都是成熟实现，内核契约仍可替换 |
| 12 | SSR 预留 | history 为默认；路由增加 `loader` 与 `head`；守卫新增请求上下文与 `server` 声明 | 本期不做 SSR，但取数、head、鉴权三个落点先固定，避免返工 |
| 13 | 类型推导 | 路由树是唯一类型源；loader data、路由作用域 API、导航目标、router / Link 都从树推导；内核的类型边界停在 route，每个节点只有一个视图组件，组件不接收路由 props | 业务不重复声明类型；组件不背负框架契约，可独立编写与复用 |
| 14 | 数据归属 | params / search / loader data 只属于定义它的节点；不合并、不继承、不设 `parent`；跨层共享走 React Context、完整路径或 service | 边界稳定，类型与运行时一致，避免隐式耦合 |

## 2. 目标与边界

把现有 web module 内核补到能承接 notice console 的规模，同时保持边界：

- **内核负责**：模块依赖图、实例注入、生命周期、释放、HMR 原地更新、路由 DSL 与
  URL 语义。
- **引擎负责**：路由匹配与排名、history、`Link`、search 管道、loader 编排。当前实现是
  `@tanstack/react-router`（5.12），内核只暴露自己的类型与契约。
- **内核不负责**：HTTP 约定、状态库、i18n / 主题。它们通过可选入口或宿主外壳接入。
- **页面不改写**：notice 现有页面继续使用 `useService` / `useLocalService` / `observer`，
  迁移先换组合根，再逐页收口。
- **URL 语义是内核契约**：路径参数、query、锚点、history/hash 两种模式的对外行为由
  内核定义（匹配本身交给引擎，5.12），不随引擎默认值漂移；契约由测试兜底。

## 3. 常规能力清单

这些是业务侧默认就应该具备的能力，不要求每个应用重新发明：

| 能力 | 本设计 | 阶段 |
| --- | --- | --- |
| 路径参数 `:id`、可选 `:locale?`、通配 `*` | 5.2 | 1 |
| 嵌套路由与多层视图 | 5.3 | 1 |
| 重定向、404 | 5.2 / 5.9 | 1.5 |
| query 标准定义、类型化 search、序列化 | 5.5 | 1 |
| 锚点 hash、滚动与焦点 | 5.6 / 5.7 | 1 |
| history / hash 两种部署模式 | 5.6 | 1 |
| `Link`、`navigate`、`back` / `forward` | 5.7 | 1 |
| 应用级守卫、meta 策略、异步取消 | 5.4 | 1.5 |
| 懒加载页面、loading / error / notFound | 5.3 / 5.9 | 1.5 |
| 路由级 `loader` 与页面 head | 5.1 / 5.9 / 5.12 | 1.5 |
| 页面标题、active 状态 | 5.7 / 5.9 | 1 |
| 路由树类型推导、路由作用域 hooks、loader data | 5.13 | 1 |
| HMR 保留父视图 / service / 页面状态 | 5.10 | 1 |
| service 注入、页面级 service | 6 | 2 |
| i18n / 主题 / Toaster 等 Provider | 8.1 | 2 |

## 4. 缺口与方案对照

| # | 缺口 | 方案 |
| --- | --- | --- |
| 1 | 只有扁平 hash 路由，缺参数/search/嵌套/守卫/重定向/locale | 路由 v2：路由树 + 参数 + search + 守卫 + history/hash |
| 2 | 页面拿不到路由参数/search | 路由出口 + 模块 `route` api（`useParams` / `useSearch` / `useRouteData`）+ `useHash` / `useRouteMatch` |
| 3 | 没有路由级鉴权 | 应用级 `guards` + 节点 `meta`，集中声明策略 |
| 4 | client 层无拦截器/错误归一化 | 可选入口 `@taicode/common-web/http` |
| 5 | service 与 MobX 不接 | 复用现有 `ServiceProvider` / `useService` / `useObserver` |
| 6 | 没有页面级 service | 复用 `useLocalService`（注册表由内核自动提供） |
| 7 | Provider/i18n/theme 无法共享 | shell 上下文补 `env`；全局实例做成 service/client；root 出口兜底 |
| 8 | loading/error/notFound 文案硬编码 | 应用级 `ui` 槽位 + 路由级覆盖 |
| 9 | 启动失败只 reject | `mountWebApp` 渲染 `ui.startupError` + `onError` |
| 10 | service 名与 ctx 键绑定 | 可选 `key`（低优先级，阶段 3） |
| 11 | hash/query 语义交给具体路由实现 | 内核定义 URL 契约（5.6），两种模式 API 一致，配一致性测试 |
| 12 | 取数、head、鉴权都绑在浏览器，SSR 无落点 | 路由补 `loader` / `head`，守卫补请求上下文，默认改 history（5.12 / 8.4） |
| 13 | 类型靠手写；页面拿不到 params/search/data；导航目标不校验；v1/v2 两套路由模型并存 | 路由树类型推导链：元组保留 + `RouteEntries` + 路由作用域 API + 类型化导航（5.13） |

## 5. 路由 v2

### 5.1 路由树与 defineRoute

节点只有三种，一个节点只能属于其中一种：

| 节点 | 必填 | 说明 |
| --- | --- | --- |
| 页面（page） | `component` | 渲染该路径的视图；有 `children` 时组件接收 `children`，自己决定包在哪 |
| 分组（group） | `children` | 没有自己的视图，只把 `children` 原样渲染下去 |
| 重定向（redirect） | `redirect` | 命中后直接跳转，不渲染内容 |

**布局不是独立概念**：带 `children` 的页面就是布局，组件把子路由元素作为 `children`
渲染。页面不再需要 index 子路由来承载自己的内容——节点自己的 `component` 就是该路径的
页面。

`WebAppPageRoute` / `WebAppGroupRoute` / `WebAppRedirectRoute` 是**声明类型**：
`defineRoute` 的返回值保留 `Path` / `Children` / `Search` / `Data` / `Uses` 泛型，
`RouteEntries`（5.13.2）从这里推导 fullPath、参数、search 与 loader 数据。

路由数组、编译计划与引擎里存放的是**擦除后的存储类型**：

```ts
/** 与声明类型同形，但 search / loader 的具体泛型已擦除为 unknown */
export interface WebAppTreePageRoute { /* path: string; search?: WebSearchSchema<unknown>; loader?: unknown; ... */ }
export interface WebAppTreeGroupRoute { /* 同上 */ }
export interface WebAppTreeRedirectRoute { /* 同上 */ }

/** 树、planRoutes 与公共入口使用的联合 */
export type WebAppRoute = WebAppTreePageRoute | WebAppTreeGroupRoute | WebAppTreeRedirectRoute

export type DefaultSearch = Record<string, string | string[]>

/**
 * 路由组件：不接收路由 props；有子路由时接收 children，自己决定包在哪（5.3）。
 * 完整定义与 props 形状见 5.13.4。
 */
export type WebPageComponent = ComponentType<{ readonly children?: ReactNode }>

/**
 * 视图模块：`react:page` 层的值，声明自己消费的完整路径。
 * 路由节点必须挂在同一路径上；两者分处不同文件，由装配期校验（5.13.4）。
 */
export interface WebPageModule<Name extends string = string, Path extends string = string> {
  readonly layer: 'react:page'
  readonly name: Name
  readonly path: Path
  /** 仅类型载体（永不赋值） */
  readonly value?: WebPageComponent
}

export type WebPage = WebPageModule<string, string>
export type WebPageLoader = () => Promise<WebPage>

export interface WebRouteBase<
  Path extends string = string,
  Search = DefaultSearch,
  Data = undefined,
  Uses extends readonly WebModule[] = readonly WebModule[],
> {
  /** 顶层以 / 开头；子路由是相对路径；'' 表示 index */
  readonly path: Path
  /** 路由配置：应用级守卫读取它决定行为；root → leaf 合并，同名键就近覆盖 */
  readonly meta?: WebRouteMeta
  /** 文档 head：root → leaf 合并；客户端由内核同步，SSR 由宿主拼进 HTML */
  readonly head?: WebRouteHead
  /**
   * 路由级取数：只服务本节点，结果不向子级继承。
   * 链上 loader 并行执行，全部完成后才提交渲染；子级需要父级数据走 React Context 或完整路径。
   */
  readonly loader?: WebRouteLoader<Uses, Data, RouteParams<Path>, Search>
  readonly error?: WebRouteErrorComponent
  readonly notFound?: WebRouteNotFoundComponent
}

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

export interface WebRouteLoaderContext<
  Uses extends readonly WebModule[] = readonly WebModule[],
  Params extends object = Record<string, string | undefined>,
  Search = DefaultSearch,
> {
  /** 本节点自己的路径参数；不含祖先参数 */
  readonly params: Readonly<Params>
  /** 本节点自己的 search；不继承父级 */
  readonly search: Search
  readonly meta: Readonly<WebRouteMeta>
  readonly services: WebViewOf<Uses, 'service'>
  /** 仅 SSR 时存在，用于读 cookie / header */
  readonly request?: WebRequestContext
  readonly signal: AbortSignal
}

export interface WebRouteLoaderDefinition<
  Uses extends readonly WebModule[] = readonly WebModule[],
  Data = unknown,
  Params extends object = Record<string, string | undefined>,
  Search = DefaultSearch,
> {
  readonly uses: Uses
  readonly load: (context: WebRouteLoaderContext<Uses, Params, Search>) => Data | Promise<Data>
}

export type WebRouteLoader<
  Uses extends readonly WebModule[] = readonly WebModule[],
  Data = unknown,
  Params extends object = Record<string, string | undefined>,
  Search = DefaultSearch,
> =
  | WebRouteLoaderDefinition<Uses, Data, Params, Search>
  | ((context: WebRouteLoaderContext<Uses, Params, Search>) => Data | Promise<Data>)

export interface WebAppPageRoute<
  Path extends string = string,
  Children extends readonly WebAppRoute[] = readonly WebAppRoute[],
  Search = DefaultSearch,
  Data = undefined,
  Uses extends readonly WebModule[] = readonly WebModule[],
> extends WebRouteBase<Path, Search, Data, Uses> {
  readonly title: string
  /** 该路径的视图；有 children 时组件接收 children，自己决定包在哪（5.3） */
  readonly component: WebPage | WebPageLoader
  /** 元组原样保留，只用于推 fullPath 与导航；不推导祖先数据（5.13.2） */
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
  Uses extends readonly WebModule[] = readonly WebModule[],
> extends WebRouteBase<Path, Search, Data, Uses> {
  readonly title?: string
  readonly component?: never
  /** 元组原样保留，只用于推 fullPath 与导航；不推导祖先数据（5.13.2） */
  readonly children: Children
  /** 没有组件时通常只给守卫读；子路由不继承 */
  readonly search?: WebSearchSchema<Search>
}

export interface WebAppRedirectRoute<Path extends string = string> extends WebRouteBase<Path> {
  readonly title: string
  readonly redirect: string | ((match: WebRouteRedirectMatch) => string)
  readonly component?: never
  readonly children?: never
  readonly search?: never
  readonly loader?: never
}
```

`defineRoute` 的输入类型与运行时形状分开，输入保留 `path` 字面量：

```ts
export interface WebPageRouteInput<
  Path extends string = string,
  Children extends readonly WebAppRoute[] = readonly WebAppRoute[],
  Search = DefaultSearch,
  Data = undefined,
  Uses extends readonly WebModule[] = readonly WebModule[],
> {
  readonly path: Path
  readonly title: string
  readonly component: WebPage | WebPageLoader
  /** 带 children 即布局：组件接收 children，自己决定包在哪（5.3） */
  readonly children?: Children
  readonly meta?: WebRouteMeta
  readonly head?: WebRouteHead
  readonly loader?: WebRouteLoader<Uses, Data, RouteParams<Path>, Search>
  readonly search?: WebSearchSchema<Search>
  readonly loading?: ReactNode
  readonly error?: WebRouteErrorComponent
  readonly notFound?: WebRouteNotFoundComponent
}

export interface WebGroupRouteInput<
  Path extends string = string,
  Children extends readonly WebAppRoute[] = readonly WebAppRoute[],
  Search = DefaultSearch,
  Data = undefined,
  Uses extends readonly WebModule[] = readonly WebModule[],
> {
  readonly path: Path
  readonly title?: string
  readonly component?: never
  readonly meta?: WebRouteMeta
  readonly head?: WebRouteHead
  readonly loader?: WebRouteLoader<Uses, Data, RouteParams<Path>, Search>
  readonly children: Children
  readonly search?: WebSearchSchema<Search>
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

/** 页面：有自己组件的路由；带 children 时就是布局 */
export function defineRoute<
  const Path extends string,
  const Children extends readonly WebAppRoute[] = [],
  Search = DefaultSearch,
  Data = undefined,
  const Uses extends readonly WebModule[] = readonly WebModule[],
>(
  definition: WebPageRouteInput<Path, Children, Search, Data, Uses>,
): WebAppPageRoute<Path, Children, Search, Data, Uses>

/** 纯分组：没有自己的视图，只把 children 渲染下去 */
export function defineRoute<
  const Path extends string,
  const Children extends readonly WebAppRoute[],
  Search = DefaultSearch,
  Data = undefined,
  const Uses extends readonly WebModule[] = readonly WebModule[],
>(
  definition: WebGroupRouteInput<Path, Children, Search, Data, Uses>,
): WebAppGroupRoute<Path, Children, Search, Data, Uses>

export function defineRoute<const Path extends string>(
  definition: WebRedirectRouteInput<Path>,
): WebAppRedirectRoute<Path>

/** 保留路由数组的元组与字面量；应用入口用它声明整棵树 */
export function defineRoutes<const Routes extends readonly WebAppRoute[]>(
  routes: Routes,
): Routes
```

类型推导的边界：

- 节点自己的 `Params` 由自己的 `path` 字面量推导：`RouteParams<'/manage/users/:id'>`
  得到 `{ id: string }`。节点只消费这份自己的参数；祖先参数不合并，需要时由父级组件
  通过 React Context 提供（5.3 / 5.13.4）。
- `Search` 由本节点 `search` 的泛型推导；没有声明时默认是
  `Record<string, string | string[]>`（`DefaultSearch`），不继承父级。
- `Data` 由本节点 `loader` 的返回类型推导；没有声明时是 `undefined`，不沿用祖先结果。
  视图组件的 `route.useRouteData()` 只取本节点的 `RouteDataOf`（5.13.5）。
- `component` 在路由节点上只保留 `WebPage`（`react:page` 层的视图模块），内核不推导也
  不注入路由 props；模块声明自己消费的完整 `path`，`create` 上下文拿到本节点的 `route`
  API（5.13.4）。有 `children` 时组件接收 `children`，自己决定包在哪。内核的类型边界
  停在 route，组件不进入路由树的类型契约。
- `meta` 是声明式的策略数据，不承载函数；应用级守卫读取它（5.4），页面也能通过
  `useRouteMatch().meta` 读取。`meta` / `head` 的合并属于应用级组合，不受
  “谁定义谁消费”的参数 / search / data 规则影响。
- `head` 同为声明式数据；需要随数据变化的标题走 `loader` 结果，不在组件里改 head。
- `loader` 上下文只包含本节点的 `params` / `search` / `meta` / `services`；没有
  `parent`。子级 loader 需要父级参数时，把该路由的 `path` 写成完整路径；需要父级
  数据时，由父级 loader 取数后通过渲染期 Context 给页面，或使用共享 service（5.13.5）。

约束：

- 顶层 `path` 必须以 `/` 开头；子路由一般写相对路径，也可以写以父路径开头的完整路径
  （`/manage` 下的 `/manage/users`）；不在父路径之下的绝对子路径在装配期报错。
- 顶层 `path: '/'` 是合法的根节点；有 `component` 时它就是站点首页。
- 带 `component` 的节点不接受空路径子路由：它自己的组件就是该路径的页面，子路由只在
  更深一层匹配。唯一的例外是**没有 `component` 的分组**可以用 `path: ''` 声明它自己这条
  路径的视图——典型场景是 `/:locale?` 这类只做包装、本身没有 UI 的分组
  （见 5.4 的示例）。
- 页面与重定向必须有 `title`；纯分组可以省略。
- 完整路径模式（含参数占位）是路由身份，重复直接报错。
- 重定向目标字符串可以自带 `?query` / `#hash`；需要结构化参数时在函数里自行序列化。
- 视图链可以任意层；没有 `component` 的节点直接渲染 `children`（`PassThroughView` 的
  语义）。每个组件只消费它所在节点的 params / search / data，不读取子路由的数据。
- `loader` 只取首屏必需数据；常规页面数据仍走 service，避免两套缓存。链上 loader
  并行执行，各自拿本节点的上下文，结果不向子级继承；失败进入错误槽。
- `head` 与 `meta` 一样从根到叶合并；`head.title` 优先于节点 `title`，叶子就近覆盖。

示例：

```tsx
const manageRoute = defineRoute({
  path: '/manage',
  title: '管理',
  component: dashboardView,   // 渲染 /manage 的内容，并把子路由作为 children
  meta: { requiresAuth: true },
  children: [
    defineRoute({
      path: 'global-variables',
      title: '全局变量',
      component: globalVariablesPage,
      search: globalVariableSearch,
    }),
    defineRoute({ path: 'records', title: '记录', component: recordsPage }),
  ],
})
```

### 5.2 路径语法与匹配

段类型：

- 静态段：`global-variables`
- 参数段：`:id`
- 可选参数段：`:locale?`，可在任意位置；同一路径模式里最多一个
- 通配段：`*`，只允许出现在最后一段，匹配剩余所有段

匹配规则：

1. 路径按 `/` 切段并逐段解码（`decodeURIComponent`），忽略末尾 `/`；由引擎执行，
   内核不二次解码。
2. 匹配交给引擎（5.12），同一父节点下按固定排名挑选：静态段 > 参数段 > 可选参数段 >
   通配段；排名相同时按声明顺序。
3. 不再要求把静态路由写在参数路由之前；但同形的两条路由（例如两个参数路由）仍由声明
   顺序区分，装配期会检出不可达模式并报错。
4. 可选参数段按「跳过优先」处理：`/manage` 命中静态子路由，`/zh-CN/manage` 回退到
   消费 locale 的分支。规则由引擎保证，内核不再额外实现。
5. 命中带 `component` 的节点或重定向即结束；只命中没有 `component` 的分组时视为未找到。
6. 匹配结果保留完整 URL 参数，子节点覆盖同名参数；路由自身消费的 params 只来自自己的
   `path`（5.13），完整参数只给应用级守卫 / shell。
7. `search` 不参与匹配，只参与解析。

匹配结果：

```ts
export type WebRouteMatch = WebRoutePageMatch | WebRouteRedirectMatch

export interface WebRoutePageMatch {
  readonly kind: 'page'
  /** 规范化后的实际 URL path；通配段的具体值也在这里 */
  readonly path: string
  /** 命中的路由模式（fullPath），如 '/manage/users/:id'；类型判别用它 */
  readonly pattern: string
  readonly chain: readonly WebAppRoute[]  // 根 → 叶
  readonly leaf: WebAppPageRoute
  /** 链上 meta 合并结果，同名键就近覆盖 */
  readonly meta: Readonly<WebRouteMeta>
  /** 完整 URL 参数，供守卫 / shell 读取；视图组件 / loader 只拿本节点自己的（5.13） */
  readonly params: Readonly<Record<string, string | undefined>>
  /** 当前叶子自己声明的 search；不合并父级 */
  readonly search: unknown
  /** 当前叶子自己的 loader 结果；没有声明时为 undefined */
  readonly data: unknown
  /** 锚点，已解码且不含 `#`；没有时是 '' */
  readonly hash: string
}

export interface WebRouteRedirectMatch {
  readonly kind: 'redirect'
  /** 规范化后的实际 URL path */
  readonly path: string
  /** 命中的路由模式（fullPath） */
  readonly pattern: string
  readonly chain: readonly WebAppRoute[]
  readonly leaf: WebAppRedirectRoute
  readonly meta: Readonly<WebRouteMeta>
  /** 完整 URL 参数，供重定向函数 / 守卫读取 */
  readonly params: Readonly<Record<string, string | undefined>>
  /** 原始 query；重定向节点不声明 search，也不继承父级 schema */
  readonly search: Readonly<Record<string, string | string[]>>
  readonly hash: string
}

/** 导航摘要：只含无需参数即可导航的叶子，供 shell 的导航使用 */
export interface WebRouteSummary {
  readonly path: string
  readonly title: string
}
```

几个容易踩的点：

- `/manage` 同时可能被 `:locale?` 消费；因为可选段优先跳过，静态子路由 `manage` 会命中，
  而不是把 `manage` 当成 locale。
- 通配段没有参数名，需要具体值时用 `*` 后面剩下的 path（`match.path`）。模式本身用
  `match.pattern`。
- 路由树在装配期编译成引擎的路由树，只做一次；render 期间不再解析路径字符串。

### 5.3 嵌套渲染与状态保留

每个路由节点最多有一个视图组件（`WebPageComponent`），**不向业务引入 `Outlet`**（引擎内部
映射成 `Outlet`，见 5.12）。有子路由的组件接收 `children`，自己决定把它放在哪：
`({ children }) => <aside /><main>{children}</main>` 就是 Outlet 的全部语义。

**布局不是独立概念**：带 `children` 的节点就是布局，它同时是自己的页面；没有 `component`
的分组节点只把 `children` 原样渲染下去。组件不知道子路由是谁，也不读取子级数据；自己的
params / search / data 用模块拿到的 `route` api 读取（5.13.4）；需要向子级共享时用 React
Context（见下）。

#### 从 URL 到元素树

路由树：

```tsx
defineRoute({
  path: '/:locale?',
  title: '控制台',
  component: localeView,
  children: [
    defineRoute({
      path: 'manage',
      title: '管理',
      component: dashboardView,
      meta: { requiresAuth: true },
      children: [
        defineRoute({ path: 'global-variables', title: '全局变量', component: globalVariablesPage }),
        defineRoute({ path: 'records', title: '记录', component: recordsPage }),
      ],
    }),
  ],
})
```

访问 `/zh-CN/manage/global-variables` 时：

1. 匹配得到 `chain = [locale 节点, manage 节点, global-variables 叶子]`；
   应用级 `params = { locale: 'zh-CN' }`，`meta = { requiresAuth: true }`。
   每个节点自己的 params 只含自己的段：locale 是 `{ locale }`，manage 是 `{}`，
   global-variables 是 `{}`。
2. 守卫与 loader 在匹配阶段完成（`beforeLoad` / `loader`），不产生渲染节点；
   提交渲染后，从叶子开始沿链包层：页面 → Suspense → 错误边界 →
   依次套 `manage`、locale 的组件。
3. 最后套上应用 shell，得到（由外向内阅读）：

```
<Shell>                              // 应用外壳，来自 defineWebApp
  <LocaleView>                       // chain[0].component
    <DashboardView>                  // chain[1].component
      <PageErrorBoundary key="/zh-CN/manage/global-variables">
        <Suspense fallback={叶子 loading ?? ui.loading}>
          <GlobalVariablesPage />    // chain[2].component
```

- 组件只收到 `children`，不接收路由 props，不知道子路由是谁，也不读取子级数据；自己节点的
  params / search / data 通过模块的 `route` api 读取（5.13.4）。需要向子级共享自己的
  params / data 时，用 React Context 包住 `children`。
- `/manage` 这个路径自己的视图就是 `dashboardView`，不再需要 `path: ''` 的子路由：
  一个节点一条路径，一个路径一个组件。
- 分组节点（没有 `component`）编译成不带元素的分组，只承载 `title` / `meta` / `search`
  与子级的装配。

#### 跨层传递：React Context

路由参数、search 与 loader data 都只属于定义它的节点，不向下继承。父级节点需要把
自己的值给子级时，在渲染期用 React Context：

```tsx
const ProjectContext = createContext<{ projectId: string } | null>(null)

// 视图模块声明自己的完整路径；create 拿到的 route api 只覆盖本节点
export const projectView = defineWebModule('react:page', {
  name: 'project',
  path: '/projects/:projectId',
  create: ({ route }) => function ProjectView({ children }: WebPageComponentProps) {
    const { projectId } = route.useParams()
    return (
      <ProjectContext.Provider value={{ projectId }}>
        {children}
      </ProjectContext.Provider>
    )
  },
})

export const recordsPage = defineWebModule('react:page', {
  name: 'records',
  path: '/projects/:projectId/records/:id',
  create: ({ route }) => function RecordsPage() {
    const { id } = route.useParams()
    const { projectId } = useProjectContext()
    // id 是自己的；projectId 来自父节点的 Context
    return <RecordsList projectId={projectId} id={id} />
  },
})
```

`route.useParams()` 的类型来自**节点自己的那一段** `path`：`projectView` 的节点是
`/projects/:projectId`，只看到 `projectId`；`recordsPage` 的节点是 `records/:id`，只看到
`id`。模块声明里的完整路径只用于定位节点，不参与参数推导。

边界：

- Context 只在渲染树里存在。**loader 与守卫在渲染前执行，读不到 Context**。
- 子级 loader 需要父级参数时，把该路由的 `path` 写成完整路径（重复父段），让自己的
  `params` 包含它；或者由父级 loader 取数，子页面通过 Context 读；或者用共享 service。
- 守卫是应用级的，直接读完整 `match` 参数，不依赖 Context。

#### 状态保留

React 按「位置 + 组件类型」复用实例；元素树只由声明链决定，所以：

| 操作 | 上层节点组件 | 当前节点组件 | 叶子组件 |
| --- | --- | --- | --- |
| 同一节点内切换子路由 | 保留 | 保留 | 重新挂载 |
| 切到另一个节点（只共享公共祖先） | 保留（公共祖先） | 重新挂载 | 重新挂载 |
| 同一叶子不同参数（`/users/1` → `/users/2`） | 保留 | 保留 | 保留（hooks 更新） |
| 只改 query | 保留 | 保留 | 保留（hooks 更新） |
| 只改锚点 | 保留 | 保留 | 保留 |
| 修改叶子文件（HMR） | 保留 | 保留 | 重新挂载 |
| 修改中间节点文件（HMR） | 保留 | 重新挂载 | 重新挂载 |

同一叶子内切换参数不会重新挂载页面；需要按参数重置内部状态时，把参数放进
`useEffect` 依赖，或在页面组件内部用它做 key。

#### 守卫的位置

守卫编译进引擎的 `beforeLoad`（5.4 / 5.12），不产生渲染节点：

- 守卫与 loader 完成前导航不提交，URL 保持不变；等待期间引擎在命中位置渲染
  `pendingComponent`（叶子的 `loading` ?? 应用 `ui.loading`），外层组件保持挂载。
- 不会出现「外层视图先渲染、页面后判权」的中间态；中间节点只应渲染 chrome 与自己的
  loader 数据，不要读取子页面数据，访问控制一律放在守卫里。

其它约定：

- 页面错误边界按**完整路径**建 key，旧页面的错误不会带到新页面。
- 懒加载失败后，`reset()` 通过递增重试 token 重新触发 import，而不是复用失败的 lazy 记录。
- 中间节点组件自身抛错冒泡到应用级 `ui.error`。

错误兜底查找顺序：

| 错误来源 | 兜底 |
| --- | --- |
| 页面渲染抛错 | 叶子的 `error` ?? 链上最近的 `error` ?? 应用 `ui.error` |
| 守卫抛错 | 同页面渲染错误（错误显示在外层视图内） |
| search 解析抛错 | 同页面渲染错误 |
| 中间节点 / shell 抛错 | 应用 `ui.error` |
| 懒加载 chunk 失败 | 同页面渲染错误，`reset()` 重新加载 |

### 5.4 守卫

守卫是**应用级**的，像 server 的 plugin：在 `defineWebApp` 注册一次，每次导航按注册
顺序执行，读取匹配结果和节点 `meta` 决定是否放行。路由节点上不再挂守卫函数，
只保留声明式的 `meta`。

这样鉴权策略集中在一处，新增路由不会因为忘记挂守卫而漏掉；代价是每次导航都会跑一遍，
所以守卫必须便宜，并用 `meta` 尽早短路。需要页面数据时仍由页面自己的 service 取，
不要放进守卫。守卫是应用级消费者：它读完整 `match.params`，但不继承路由节点的
search / data，也不依赖 React Context（5.13.5）。

```ts
export interface WebRouteMeta {
  /** 需要登录；由鉴权守卫读取 */
  readonly requiresAuth?: boolean
  /** 需要的权限点；由权限守卫读取 */
  readonly permission?: string
}

// 业务可以在自己的模块里扩展 meta 字段：
// declare module '@taicode/common-web/core' {
//   interface WebRouteMeta { readonly feature?: string }
// }

export type WebGuardResult =
  | void
  | string
  | {
      readonly to: string
      readonly search?: unknown
      readonly hash?: string
      readonly replace?: boolean
    }

export interface WebGuardContext<Uses extends readonly WebModule[] = []> {
  /** 规范化后的 pathname */
  readonly path: string
  /** 完整匹配：chain / leaf / params / search / hash / meta */
  readonly match: WebRouteMatch
  /** 链上 meta 合并结果，root → leaf 同名键就近覆盖 */
  readonly meta: Readonly<WebRouteMeta>
  readonly params: Readonly<Record<string, string | undefined>>
  readonly search: unknown
  readonly hash: string
  readonly services: WebViewOf<Uses, 'service'>
  /** 仅 SSR 时存在；鉴权读 cookie，不读 localStorage */
  readonly request?: WebRequestContext
  readonly signal: AbortSignal
}

export interface WebRequestContext {
  readonly url: URL
  readonly headers: Readonly<Record<string, string | undefined>>
  readonly cookies: Readonly<Record<string, string | undefined>>
  readonly signal: AbortSignal
}

export type WebGuardFunction<Uses extends readonly WebModule[] = []> =
  (context: WebGuardContext<Uses>) => WebGuardResult | Promise<WebGuardResult>

export interface WebGuardDefinition<Uses extends readonly WebModule[] = []> {
  readonly uses: Uses
  /** SSR 时是否执行；默认 run。skip 只用于依赖浏览器的非访问控制逻辑 */
  readonly server?: 'run' | 'skip'
  readonly run: WebGuardFunction<Uses>
}

export type WebGuard = WebGuardFunction | WebGuardDefinition

export function defineGuard<Uses extends readonly WebModule[] = []>(definition: {
  readonly uses?: Uses
  readonly server?: 'run' | 'skip'
  readonly run: WebGuardFunction<Uses>
}): WebGuardDefinition<Uses>
```

注册与路由配置：

```tsx
const validateLocale = defineGuard({
  uses: [i18n],
  run: ({ params, services }) => {
    const locale = params.locale ?? defaultLocale
    if (!supportedLocales.includes(locale)) return { to: `/${defaultLocale}`, replace: true }
    services.i18n.setLanguage(locale)
  },
})

const requireAuth = defineGuard({
  uses: [account],
  run: async ({ meta, services, signal }) => {
    if (meta.requiresAuth !== true) return
    await services.account.init()
    if (signal.aborted) return
    if (services.account.current === null) {
      return { to: '/login', search: { redirect: currentHref() } }
    }
  },
})

const requirePermission = defineGuard({
  uses: [permission],
  run: async ({ meta, services }) => {
    if (meta.permission === undefined) return
    if (!(await services.permission.check(meta.permission))) return { to: '/forbidden' }
  },
})

export const app = defineWebApp({
  guards: [validateLocale, requireAuth, requirePermission],
  services: [i18n, account, permission],
  routes: [
    defineRoute({
      path: '/:locale?',
      // 纯分组：locale 只由守卫消费，本身没有视图；index 子路由承载这条路径的页面
      children: [
        defineRoute({ path: '', title: '登录', component: loginPage }),
        defineRoute({
          path: 'manage',
          title: '管理',
          component: dashboardView,
          meta: { requiresAuth: true },
          children: [
            defineRoute({
              path: 'global-variables',
              title: '全局变量',
              component: globalVariablesPage,
              meta: { permission: 'global-variable:read' },
            }),
          ],
        }),
      ],
    }),
  ],
})
```

SSR 时 `request` 存在：会话从 cookie 恢复，登录回跳用 `request.url` 生成；客户端
`request` 为 `undefined`，回跳目标用 `currentHref()`。同一份守卫代码两边都能跑。

语义：

- 按 `guards` 的注册顺序执行；返回 `undefined` 放行并继续下一个，返回字符串或 `{ to }`
  立即短路重定向。
- 重定向默认 `replace: true`，可用 `replace: false` 覆盖。
- 抛错进入错误槽，规则见 5.3。
- 所有页面导航都执行；重定向节点本身不执行守卫，跳到目标后按目标路由重新执行。
- 路径或 search 变化时重新执行；hash 单独变化不触发。新导航会 `abort` 上一次守卫的
  `signal`，旧结果丢弃。
- 同一匹配下仅 query 变化时页面保持挂载；守卫在 `beforeLoad` 中重跑，耗时短于引擎的
  `defaultPendingMs`（1000ms）时不显示 loading，只有守卫重定向才离开当前页面。
- 首次进入或路径变化时，守卫与 loader 执行期间在命中位置渲染叶子的 `loading`，没有则
  用应用 `ui.loading`；外层组件保持挂载。
- 守卫在页面 chunk 加载**之前**执行，未通过时不会下载页面代码。
- 守卫通过后才提交导航，地址栏此时才变化；重定向直接替换为目标地址。
- `server: 'skip'` 的守卫在 SSR 时跳过、客户端 hydration 后补跑。这类守卫不得承担
  访问控制，也不得决定页面是否渲染；鉴权守卫必须能读 `request` 并在服务端执行。
- `meta` 从根到叶合并，同名键就近覆盖；子路由可以用 `requiresAuth: false` 在受保护
  分组里开白名单。
- 守卫结果由业务自己缓存；内核不缓存。缓存键至少包含用户与会话版本。
- 重定向链最多 10 跳，超过视为配置错误并进入 error 槽。
- `defineGuard` 的 `uses` 由装配器并入路由层的依赖闭包；同一 service 只构造一次。
  只放鉴权、会话这类轻依赖。
- 单次导航的处理顺序固定为：匹配路径 → 解析 search → 执行守卫 → 执行 loader →
  加载页面 chunk → 提交渲染。search 解析或守卫失败时不会继续往下走。

执行时机：守卫编译进引擎的 `beforeLoad`，导航在守卫与 loader 全部通过后才提交，
地址栏此时才变化。直接访问 URL、前进后退、`Link`、程序化导航走同一条路径；
原开放问题「是否先等守卫再改 URL」因此关闭。

### 5.5 search

query 用内核的 schema 定义，不把校验方式交给底层路由库。`defineSearch` 声明字段，
内核同时得到 `parse` 与 `serialize`；需要完全自定义时仍可直接实现 `WebSearchSchema`。

```ts
export type WebSearchInput = Readonly<
  Record<string, string | number | boolean | readonly string[] | null | undefined>
>

export interface WebSearchSchema<Search = Record<string, string | string[]>> {
  parse(input: URLSearchParams): Search
  /** 可选：navigate / Link 传入结构化 search 时用它序列化 */
  serialize?(search: Search): WebSearchInput
}

export interface WebSearchField<T> {
  readonly parse: (values: readonly string[]) => T
  readonly serialize: (value: T) => readonly string[]
  /** 缺省时允许 undefined；与 default 二选一 */
  readonly optional: boolean
  /** 序列化时等于该值就不写进 URL */
  readonly defaultValue?: T
}

/** 声明了 optional: true 且没有 default 的字段，值类型带上 undefined */
export type FieldValue<T, Options> =
  Options extends { readonly optional: true } ? T | undefined : T

export const searchField: {
  string<Options extends {
    readonly default?: string
    readonly optional?: boolean
    readonly trim?: boolean
    readonly allowed?: readonly string[]
  } = {}>(options?: Options): WebSearchField<FieldValue<string, Options>>

  number<Options extends {
    readonly default?: number
    readonly optional?: boolean
    readonly integer?: boolean
    readonly min?: number
    readonly max?: number
  } = {}>(options?: Options): WebSearchField<FieldValue<number, Options>>

  boolean<Options extends {
    readonly default?: boolean
    readonly optional?: boolean
  } = {}>(options?: Options): WebSearchField<FieldValue<boolean, Options>>

  enum<const Values extends readonly string[], Options extends {
    readonly default?: Values[number]
    readonly optional?: boolean
  } = {}>(values: Values, options?: Options): WebSearchField<FieldValue<Values[number], Options>>

  list<T, Options extends {
    readonly default?: readonly T[]
    readonly optional?: boolean
  } = {}>(field: WebSearchField<T>, options?: Options): WebSearchField<FieldValue<readonly T[], Options>>
}

export type SearchValueOf<Shape extends Record<string, WebSearchField<any>>> = {
  [K in keyof Shape]: Shape[K] extends WebSearchField<infer T> ? T : never
}

/** 异构字段表的存在类型；any 只留在这个内部别名里，公开签名不直接出现 */
type AnySearchField = WebSearchField<any>

export function defineSearch<Shape extends Record<string, AnySearchField>>(
  fields: Shape,
): WebSearchSchema<SearchValueOf<Shape>> & { readonly fields: Shape }
```

`SearchOf<typeof schema>` 取出解析结果类型。带 `default` 的字段推导为非可选类型；
只写 `optional: true` 的字段推导为 `T | undefined`。notice 的列表示例：

```ts
export const globalVariableSearch = defineSearch({
  page: searchField.number({ min: 1, default: 1 }),
  size: searchField.number({ min: 1, max: 200, default: 20 }),
  keyword: searchField.string({ trim: true, optional: true }),
  status: searchField.enum(['all', 'enabled', 'disabled'], { default: 'all' }),
  tags: searchField.list(searchField.string(), { default: [] }),
})

type GlobalVariableSearch = SearchOf<typeof globalVariableSearch>
// { page: number; size: number; keyword: string | undefined;
//   status: 'all' | 'enabled' | 'disabled'; tags: readonly string[] }
```

解析规则：

- 缺省键：有 `default` 取默认值，`optional` 取 `undefined`，两者都没有则解析失败。
- 非 `list` 字段出现多个同名值时解析失败；`list` 按重复键收集，顺序保留。
- 未知键丢弃，不报错；这样旧链接里残留的参数不会让页面失败。
- 值非法（`page=abc`、`size=0`、enum 不在可选值里）解析失败，错误信息带字段名，
  进入该路由的 `error` 槽。
- 没有 `search` 声明时退化为 `Object.fromEntries(input)`，类型是
  `Record<string, string | string[]>`。

序列化规则（`navigate({ search })` / `<Link search>`）：

- `undefined` / `null` 跳过；等于 `default` 的值也跳过，URL 只保留非默认状态。
- 布尔输出 `true` / `false`；数组重复同名字段；顺序按字段声明顺序，生成的链接稳定。
- 目标路由没有声明 `search` 时，按 5.6 的通用规则序列化。

其它约定：

- 任何节点都可以声明 `search`，但只有声明它的节点自己消费（它的视图组件与 loader）；
  子路由不继承，也不解析父级的 schema。子级需要父级筛选值时，由父级视图通过 React
  Context 提供，或子路由自己声明一份。
- 解析结果是稳定引用：URL 不变时 `route.useSearch()` 返回同一个对象；返回的是当前节点
  自己的解析结果。
- `search` 改变不会重新挂载页面，只更新 hooks 与守卫。
- 需要 zod 等外部校验时，写一个薄适配实现 `WebSearchSchema` 即可；内核不绑定具体库。
- 引擎是 TanStack 时（5.12）：路由器级 `parseSearch` 先按 5.6 把 query 解析成通用
  record，路由的 `validateSearch` 再把 record 转成 `URLSearchParams` 交给 `schema.parse`；
  序列化仍在 `navigate` / `Link` 时由内核按 `schema.serialize` 生成，引擎只做管道。

更新 query 的常用写法：

```tsx
create: ({ route }) => function RecordsPage() {
  const search = route.useSearch()
  const navigate = useNavigate()

  return (
    <button
      onClick={() => {
        navigate({
          to: '/manage/records',
          search: { ...search, page: search.page + 1 },
          replace: true,
        })
      }}
    >
      下一页
    </button>
  )
}
```

`Link` / `navigate` 另提供 `preserveSearch: true` 与 `preserveParams: true`，用于「跳到
另一个页面但保留当前筛选 / 当前路径参数」。

### 5.6 URL 契约

这一节是内核自己的契约，**不跟随底层路由库**。无论以后是否替换匹配/渲染实现，URL 的
解析、序列化和 hook 行为都必须满足这里的约定，并由第 11 节的 URL 语义测试兜底。

```ts
export interface WebRouterOptions {
  readonly mode?: 'history' | 'hash'        // 默认 history；hash 仅用于无法配置 SPA fallback 的宿主
  readonly basename?: string                // 子路径部署
  readonly scrollRestoration?: 'auto' | 'manual' // 默认 auto
  readonly focusOnNavigate?: boolean        // 默认 false
}

createWebRouter(routes, options: WebRouterOptions)

// 常规用法不需要直接调 createWebRouter：
defineWebApp({
  router: {
    mode: 'history',
    basename: '/console',
    scrollRestoration: 'auto',
  },
  // clients / services / routes / shell / ui ...
})
```

两种模式暴露完全相同的 API（模块 `route` api / `useHash` / `useRouteMatch`），只有
浏览器地址栏的编码方式不同：

| 模式 | 地址栏形态 | 监听 |
| --- | --- | --- |
| history | `<basename>/manage/users?page=2#profile` | `popstate` |
| hash | `#<basename>/manage/users?page=2#profile` | `hashchange` |

- 默认 history：它是 SSR / SSG 与深链接的前提；hash 只作为无法配置 SPA fallback 的
  过渡模式，新应用不要选。
- hash 模式在 `#` 之后的片段里再出现 `#` 时，第一个是锚点分隔符：路由部分是
  `#<basename>/path?query`，锚点部分是第二个 `#` 之后的内容。这样两种模式都能表达
  完整语义。
- `basename` 在两种模式下都生效：history 模式作用于 pathname，hash 模式作用于 `#`
  之后的路径部分；history 模式要求宿主提供 SPA fallback。
- 同模式 + 同 basename 全局只挂一个监听器，router 实例注册/注销，HMR 重建不会累积监听。
- URL 规范化：去掉末尾 `/`、路径逐段解码一次、query 保持原始顺序。

**query 约定**（两种模式一致）：

- 解析使用 `URLSearchParams`：`+` 与百分号编码按标准解码；同名键出现多次时收成数组
  （只出现一次时仍是字符串），顺序保留。
- 当前节点没有 `search` 声明时，`route.useSearch()` 返回
  `Record<string, string | string[]>`；不会去读父级 schema。
- 序列化规则：目标路由声明了 `search` schema 时按 5.5 的字段规则输出（顺序稳定、
  默认值省略）；没有声明时，`string` / `number` / 布尔按字面量，数组重复同名键，
  `undefined` / `null` 跳过，其余类型抛错（提示显式转字符串）。
- query 不参与路由匹配；改变 query 只重新解析当前节点自己的 search，不重新挂载页面，
  也不重建 router。

**锚点约定**：

- `match.hash` 与 `useHash()` 返回解码后的锚点，不含 `#`；没有锚点时为 `''`。
- 只改锚点（路径与 query 不变）走 `replace`，不新增历史记录。
- 跨路径导航且未显式给 `hash` 时，锚点清空；显式给 `hash` 时使用该锚点。

### 5.7 导航、Link、滚动与焦点

```ts
export interface WebNavigateOptions {
  /** 路由路径模式，如 '/manage/users/:id'；具体地址写法仍兼容 */
  readonly to: string
  /** 目标完整路径的参数；`to` 已是具体地址时可省略。父级段可用 preserveParams 带上 */
  readonly params?: Readonly<Record<string, string>>
  /** 结构化 search：目标路由声明了 search schema 时交给它，否则按 WebSearchInput 规则序列化 */
  readonly search?: unknown
  readonly hash?: string
  readonly replace?: boolean
  /** 保留当前位置的 query；与 search 同时存在时 search 优先 */
  readonly preserveSearch?: boolean
  /** 保留当前 match 的路径参数；与 params 同时存在时 params 优先 */
  readonly preserveParams?: boolean
  /** 保留当前位置的锚点；与 hash 同时存在时 hash 优先 */
  readonly preserveHash?: boolean
  /** auto: 路径变化回顶部；top: 总是回顶部；preserve: 不动 */
  readonly scroll?: 'auto' | 'top' | 'preserve'
}

export type WebNavigateTarget = string | WebNavigateOptions
```

- 上面的字段是运行时契约；类型化签名（`Routes` / `To` 泛型、`params` 与 `search` 从路由树
  推导）见 5.13.6。字符串 `to` 始终保留为逃生口，不参与类型校验。
- `navigate(target)` 用于程序化导航：对象形式 `navigate({ to, ... })` 走类型校验；字符串
  形式 `navigate('/manage/users/1')` 是具体地址，作为逃生口。
- 对象形式的 `to` 是路径模式，`params` 需要覆盖路径里的全部参数；只改子级段时用
  `preserveParams: true` 从当前 match 带上父级段。字符串形式已经是具体地址，不再参与
  `params` 拼接。
- `to` 字符串可以自带 `?query` / `#hash`，与 `search` / `hash` 同时存在时以结构化字段为准；
  `Link` 的 `to` 同理。
- `back()` / `forward()` 走浏览器历史。
- `currentHref()`（独立导入的函数）返回当前完整地址（含 basename、query、锚点），
  用于登录回跳这类需要原样带回的场景；只要 pathname 时用 `router.current()`。
- 滚动规则（`scrollRestoration: 'auto'`）：
  - 路径变化：滚到顶部；若带 `hash` 且元素存在，滚到该元素。
  - 只改 query：保持当前位置。
  - 只改锚点：元素存在则滚到元素，否则保持。
  - `popstate` 前进/后退：恢复保存的滚动位置。
  - 导航显式 `scroll: 'preserve'` 时跳过上述规则。
- 焦点：默认不抢焦点。开启 `focusOnNavigate: true` 后，提交渲染后把焦点移到
  `[data-route-focus]`，没有则 `main` 或 `h1`（`preventScroll: true`）。
- `<Link>`：
  - 渲染真实 `<a href>`，无修饰键左键点击时拦截；`target`、`download`、修饰键、
    跨源地址不拦截。
  - 支持 `to` / `search` / `hash` / `replace` / `preserveSearch` / `preserveParams` /
    `preserveHash` / `exact` / `scroll`。
  - `exact` 为 true 时精确匹配才加 `aria-current="page"`；分组导航默认前缀匹配，
    只加 active 样式，不加 `aria-current`。
  - 外部协议（`http:`、`https:`、`mailto:`、`tel:`、`//`）按普通链接渲染，
    不参与路由匹配。

### 5.8 Hooks 与类型

```ts
export interface WebRouter {
  readonly routes: readonly WebRouteSummary[]
  /** 规范化后的路由 pathname，不含 query / 锚点 */
  current(): string
  /** 当前匹配；未命中时 undefined。同一 URL 下引用稳定 */
  match(): WebRouteMatch | undefined
  subscribe(listener: () => void): () => void
  navigate(target: WebNavigateTarget): void
  back(): void
  forward(): void
}
```

| Hook | 返回 | 说明 |
| --- | --- | --- |
| `useRouter()` | `WebRouter` | 订阅 location；含 `navigate` / `back` / `forward` / `match` |
| `useRouteMatch()` | `WebRouteMatchOf<Routes> \| undefined` | 当前匹配；含 `chain` / `params` / `meta`，类型化联合见 5.13.6 |
| `useRouteMatch().params` | `Record<string, string \| undefined>` | 应用级完整 URL 参数；shell / guard 用 |
| `useHash()` | `string` | 当前锚点 |
| `useNavigate()` | `(target: WebNavigateTarget) => void` | 程序化导航；对象形式受路由树校验 |

这里给的是运行时最小形状；带路由树推导的 `WebRouter<Routes>`、`match()` /
`navigate()` 的类型化签名见 5.13.6。

`router.match()` 与 `useRouteMatch()` 在同一 URL 下返回稳定引用（可直接作为
`useSyncExternalStore` 的快照）；URL 变化才重建 match 对象。

视图组件不接收路由 props。视图模块声明自己消费的完整 `path`，`create` 拿到本节点的
`route` api（5.13.4），组件只从这里读数据；`create` 仍可闭包注入 service。

| 模块 `route` api | 返回 |
| --- | --- |
| `route.useParams()` | 本节点 `path` 推导出的参数；祖先参数不合并 |
| `route.useSearch()` | 本节点 `search` 的解析结果；没有声明时是 `DefaultSearch` |
| `route.useRouteData()` | 本节点 `loader` 的结果；没有声明时为 `undefined` |

```tsx
export const userPage = defineWebModule('react:page', {
  name: 'user',
  path: '/manage/users/:id',
  create: ({ route }) => function UserPage() {
    const { id } = route.useParams()      // { id: string }，不含 locale
    const search = route.useSearch()      // 只含该节点自己的声明
    const data = route.useRouteData()
    return <UserDetail id={id} search={search} data={data} />
  },
})
```

工具类型：

- `RouteParams<Path>`：只按单个路径模式推导（不含祖先参数）。
- `RouteParamsOf<Routes, Path>`：取该节点自己的路径参数；loader 在声明处用
  `RouteParams<Path>`。
- `RouteTargetParamsOf<Routes, Path>`：取完整路径的参数，只用于 `navigate` / `Link`
  构造 URL。
- `RouteSearchOf<Routes, Path>`：取该节点自己声明的 search 解析结果类型；不继承父级。
- `RouteDataOf<Routes, Path>`：取该节点自己 loader 的返回类型；没有声明时为 `undefined`。
- `RoutePath<Routes>`：可作为导航目标的路径模式联合（带 `component` 的节点与重定向）。
  `RoutePagePath<Routes>` 是其中带 `component` 的部分，也是视图模块 `path` 能绑定的全集；
  一个节点一条路径，不存在分组与 index 页面共用同一路径的情况。
- `SearchOf<Schema>`：由 `defineSearch` 的返回值取出解析结果类型。

业务组件一律用模块的 `route` api 读数据，没有「按路径取另一个节点」的入口：谁定义，
谁消费。应用级消费者（shell / 守卫）需要完整 URL 参数时用 `useRouteMatch().params`。

视图模块可以 `import type` 路由文件取 `AppRoutes`，把 `path` 约束成字符串字面量；这是
类型导入，不产生运行期循环依赖。模块 `path` 与路由节点 `fullPath` 的一致性由装配期
校验（5.13.4）。

### 5.9 路由出口与 UI 槽位

```ts
export type WebRouteErrorComponent = ComponentType<{ error: unknown; reset: () => void }>
export type WebRouteNotFoundComponent = ComponentType<{ path: string }>

export interface WebAppUi {
  readonly loading?: ReactNode
  readonly notFound?: WebRouteNotFoundComponent
  readonly error?: WebRouteErrorComponent
  readonly startupError?: ComponentType<{ error: unknown; retry?: () => void }>
}

defineWebApp({ ui: { loading: <RoutePending />, error: RouteError } })
```

- 叶子的 `loading`、链上的 `error` / `notFound` 覆盖应用级槽位。
- 未命中路径：找已匹配到的最深分组，用它的 `notFound`，否则用应用级 `notFound`。
- 错误：叶子的 `error` → 链上最近的 `error` → 应用 `ui.error`。
- 启动失败：`mountWebApp` 捕获后把 `ui.startupError` 渲染进容器（默认纯文本块），
  同时照常 reject 并调用 `onError`，容器不再留白。
- head：`head` 从根到叶合并，`head.title` 覆盖节点 `title`，叶子就近覆盖。
  - 客户端：匹配变化时同步 `document.title` 与 `head.meta`；内核写入的 `<meta>` 带
    `data-route-head` 标记，下次写入前先移除旧标记，不碰宿主的其它标签。
  - 服务端：`renderWebApp` 返回同结构的 head 片段，由宿主拼进 HTML（8.4）。
  - 页面不要在组件里写 `document.title`；需要随数据变化的标题走路由 `loader`，
    或在 shell 里读 `useRouteMatch()`。

### 5.10 HMR 语义

路由树每次装配都会重新求值，但以下规则保证状态尽量保留：

| 改动 | 结果 |
| --- | --- |
| 叶子视图模块文件 | 该节点得到新组件引用，只重新挂载叶子子树 |
| 中间节点视图模块文件 | 重新挂载该节点及其子树 |
| 路由树 / 守卫文件 | router 重建并重新匹配；在途守卫被 abort；组件引用未变则保留实例 |
| service / client 文件 | 模块身份变化，实例重建；依赖它的页面随导入链重新求值 |
| shell 文件 | shell 组件重建，整棵子树重新挂载；service 实例仍复用 |

只有 query / hash 变化时不重新装配，只更新 hooks；它不是 HMR，不走上面的流程。

新装配失败时旧应用继续运行；旧模块在新树提交后按逆拓扑释放。身份未变的模块跳过
`create` / `init` / `ready` 并转交所有权。

### 5.11 兼容性

- 现有扁平路由（绝对路径、无 children）继续有效：每个节点都是合法的顶层节点，
  只是把 `page` 改成 `component`。
- `WebRouter` 保留 `current(): string`，新增 `match()` / `back()` / `forward()`；
  `RouterView` 用 `match()` 做快照，现有 shell 读取 `current()` 的代码不需要改。
- `current()` 只返回规范化后的路由 pathname（不含 query / 锚点；history 模式取自
  `location.pathname`，hash 模式取自 `#` 内的路径部分，两者都已去掉 basename），
  因此可以直接和静态路由的 `route.path` 比较；需要模式时用 `match().pattern`，完整定位
  （params / search / hash）从 `match()` 取。
  只订阅 `current()` 的组件不会因 query / hash 变化而重渲染，需要时订阅 `match()`。
- `router.routes` 继续是可导航的叶子摘要（完整路径 + title）；分组、重定向与带参数 /
  通配段的叶子不出现。
- 匹配与渲染由 `@tanstack/react-router` 承担（5.12）；对外只暴露内核的 route / link
  类型，不导出引擎类型。5.6 的 URL 契约与 hooks 签名不随引擎升级变化。
- 现有 `mountWebApp` / `startWebApp` / `defineWebShell` 的调用方式不变，只增加可选字段。

### 5.12 引擎：TanStack Router

内核不再自己实现匹配与 history。`@tanstack/react-router` 作为引擎，内核保留 DSL 与
契约，两者分工：

| 层 | 负责 |
| --- | --- |
| 内核 | 路由树 DSL（`defineRoute`）、URL 契约（5.6）、`defineSearch`、守卫编排、嵌套渲染（`component` + `children`）、模块图与生命周期 |
| 引擎 | 路由匹配与排名、history 监听、`Link`、search 管道、loader 编排、SSR handler |

不引入 `@tanstack/react-start`。`@tanstack/react-router` 锁到固定 minor，升级单独
评估并跑第 11 节契约测试。

**编译映射**（装配期一次，render 期间不重建）：

| 内核 | 编译结果 |
| --- | --- |
| 顶层 `defineRoute` | 挂在 `createRootRoute` 下的子路由 |
| 带 `component` 的节点 | `createRoute({ path, component, validateSearch, loader })`；有 children 时组件包装成 `<ModuleView><Outlet/></ModuleView>`，`Outlet` 作为 `children` 交给业务组件（5.3） |
| 没有 `component` 的分组 | `createRoute({ path, component: () => <Outlet/> })` |
| `path: '/'` 无段节点 | pathless route（`id`） |
| `path: ''` index（只允许在没有 `component` 的分组下） | 父路由下 `path: '/'` 的 index 子路由 |
| 重定向节点 | `beforeLoad` 内 `throw redirect(...)`，不渲染 |
| 模块 `route` api | 包装层用引擎的 `getRouteApi(id)` 取本节点的 api，注入模块 `create` 上下文；业务组件不接触引擎类型 |
| `meta` / `head` | 挂到路由静态数据；守卫读 `meta`，渲染完成后同步 `head` |
| `search` | 路由 `validateSearch` + 内核注入的 `parseSearch` / `stringifySearch` |
| `guards` | 注入叶子节点的 `beforeLoad`，每次导航只跑一遍；合并后的 `meta` 编译期确定；重定向节点不注入 |
| `error` / `notFound` / `loading` | `errorComponent` / `notFoundComponent` / `pendingComponent` |
| `navigate` / `Link` | 内核包装 `useNavigate` / `Link`，先按 5.6 规范化 URL |
| `basename` | `basepath` |
| `mode: 'history' \| 'hash'` | `createBrowserHistory` / hash history |
| `router.routes` / `match()` | 从引擎路由表与 router state 派生，签名不变（5.8） |

**语义差异**（与 5.2–5.7 的对照，验收时按此确认）：

| 项 | 内核约定 | 采用引擎后 |
| --- | --- | --- |
| 匹配优先级 | 声明顺序 + 回溯 | 引擎排名：静态 > 参数 > 可选 > 通配；同分按声明顺序 |
| 守卫时机 | URL 先变、渲染期 gate 检查 | `beforeLoad` 阻断导航，通过后才提交 URL |
| 可选段 | `:locale?` | 编译为 `{-$locale}` |
| 默认模式 | hash | history（5.6） |
| search 序列化 | 内核 | 仍由内核：`schema.serialize` 在 `navigate` / `Link` 时生成字符串 |
| 重定向环 | 10 跳计数 | 内核在守卫上下文计数，不依赖引擎默认 |
| 未知 search 键 | 丢弃 | `validateSearch` 归一化后丢弃，保持同一行为 |

**渲染组装**：`RouterProvider` 放在 shell 外层，root route 的 component 就是 shell；
`GuardGate` 不再存在。等待守卫 / loader 时引擎在命中位置渲染 `pendingComponent`，
`defaultPendingMs` 保持 1000ms，因此快速的 query-only 重跑不会闪 loading。

**SSR（接口预留，本期不实现）**：服务端用 `createRequestHandler` +
`defaultRenderHandler`，客户端用 `RouterClient` 注水；内核提供 `renderWebApp`
（8.4），loader 数据由引擎脱水，service 快照由内核脱水。

### 5.13 类型架构与推导

类型是内核契约的一部分：路由树是唯一类型源，loader 数据、路由作用域 API、导航目标与
router / Link 都从它推导。业务侧只声明一次路径、search 与 loader，不重复写 interface。
所有推导都遵守同一条归属规则：**谁定义，谁消费**——节点只拿到自己 `path` 的参数、
自己声明的 search、自己 loader 的数据；跨层共享不进入类型系统，走运行期的 React
Context（5.3）或完整的 `path`。

内核的类型边界停在 route：每个节点最多一个 `react:page` 模块，组件不接收路由 props，
也不因接在哪条路由上而改变类型。节点数据通过模块的 `route` api 进入组件；模块声明自己
消费的完整 `path`，两者的对应关系由装配期校验（5.13.4）。

#### 5.13.1 落地状态

| 能力 | 现状 |
| --- | --- |
| 路由模型 | 已统一：`core/index.ts` 只导出 v2 `defineRoute` / `defineRoutes` / `planRoutes`；v1 扁平模型已删除 |
| 路径字面量 | `defineRoute` 用 `const Path` 保留；`RouteParams` / `RouteSearchOf` / `RouteDataOf` 都按字面量推导 |
| 元组 | `defineRoute` 用 `const Children`、`defineRoutes` 用 `const Routes` 保留整棵树；`WebRoutePlanNode` 另存装配期算出的 fullPath 与链 |
| 存储类型 | 树里存 `WebAppTreePageRoute` 等擦除形状（5.1），`defineRoute` 返回值仍带完整泛型 |
| 视图与节点数据 | `definePage` / `defineWebModule('react:page')` 的上下文注入本节点 `route` api（`useParams` / `useSearch` / `useRouteData`）；模块声明的 `path` 与节点 fullPath 在装配期校验（含懒加载） |
| loader 数据 | `loader` 的返回类型进入节点与 `RouteDataOf`；上下文参数、search 都有类型；结果不向子级继承 |
| 导航 | `router.navigate(path: string)` 仍是字符串；类型化 `navigate` / `Link`（P1）未做 |
| 模块取值 | `handle.get` 从模块推导返回值，取错类型编译期报错 |
| env | `defineClient` 的 `Env` 推导到 `defineWebApp` |
| 单节点 search | `defineSearch` 的输出类型可从节点取（`RouteNodeSearchOf<Route>`） |

剩余工作集中在 P1 / P2（5.13.9）：类型化导航与 `WebRouter<Routes>`、`WebApp` 透传
`Routes` 元组、guard meta 泛型、重复模块名类型检查与更严格的 tsconfig 选项。这些都不影响
当前「节点只消费自己定义」的运行时语义。

#### 5.13.2 推导链

```ts
路由树 Routes
  → RouteEntries<Routes>     // 铺平：fullPath、节点自己的 params / search / data
  → RoutePath / RoutePagePath
  → RouteParamsOf / RouteTargetParamsOf / RouteSearchOf / RouteDataOf
  → RouteApi<Path, Entry>    // 模块 create 上下文里的 route api
  → WebRouter / Link / useNavigate
```

`RouteEntries` 是唯一做递归的地方，其他工具类型都从它取；递归只用于拼 `fullPath`，
不再合并祖先的 params / search / data。

```ts
/**
 * 顶层 path: '/' 落成站点根。子级的 '/' 与 '' 都表示「这条路径本身」；
 * 空路径只允许出现在没有 component 的分组下（5.1）
 */
type LeafPath<Parent extends string, Child extends string> =
  Child extends `/${string}` ? Child
  : Child extends '/' ? (Parent extends '' ? '/' : Parent)
  : Child extends '' ? (Parent extends '' ? '/' : Parent)
  : Parent extends '' ? `/${Child}`
  : `${Parent}/${Child}`

/** 未注册具体路由树时的宽泛 entry，避免对 readonly WebAppRoute[] 无限递归 */
type WideEntry =
  | {
      kind: 'page'
      fullPath: string
      ownParams: Record<string, string | undefined>
      targetParams: Record<string, string | undefined>
      search: DefaultSearch
      data: unknown
      route: WebAppTreePageRoute
    }
  | {
      kind: 'redirect'
      fullPath: string
      ownParams: Record<string, string | undefined>
      targetParams: Record<string, string | undefined>
      search: DefaultSearch
      data: undefined
      route: WebAppTreeRedirectRoute
    }
  | {
      kind: 'group'
      fullPath: string
      ownParams: Record<string, string | undefined>
      targetParams: Record<string, string | undefined>
      search: DefaultSearch
      data: undefined
      route: WebAppTreeGroupRoute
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

type RouteEntries<
  Routes extends readonly WebAppRoute[],
  ParentPath extends string = '',
> = readonly WebAppRoute[] extends Routes
  ? WideEntry
  : EntryOf<Routes[number], ParentPath>

type PageEntry<Routes extends readonly WebAppRoute[], Path extends string> =
  Extract<RouteEntries<Routes>, { kind: 'page'; fullPath: Path }>

/** 带 component 的节点路径：视图模块的 `path` 只能落在这里 */
export type RoutePagePath<Routes extends readonly WebAppRoute[]> =
  Extract<RouteEntries<Routes>, { kind: 'page' }>['fullPath']

export type RoutePath<Routes extends readonly WebAppRoute[]> =
  Extract<RouteEntries<Routes>, { kind: 'page' | 'redirect' }>['fullPath']

export type RouteParamsOf<
  Routes extends readonly WebAppRoute[],
  Path extends RoutePagePath<Routes>,
> = PageEntry<Routes, Path> extends { ownParams: infer Params } ? Params : {}

export type RouteTargetParamsOf<
  Routes extends readonly WebAppRoute[],
  Path extends RoutePath<Routes>,
> = Extract<RouteEntries<Routes>, { fullPath: Path }> extends { targetParams: infer Params }
  ? Params
  : {}

export type RouteSearchOf<
  Routes extends readonly WebAppRoute[],
  Path extends RoutePagePath<Routes>,
> = PageEntry<Routes, Path> extends { search: infer Search } ? Search : DefaultSearch

export type RouteDataOf<
  Routes extends readonly WebAppRoute[],
  Path extends RoutePagePath<Routes>,
> = PageEntry<Routes, Path> extends { data: infer Data } ? Data : undefined

/**
 * 模块 `route` api：由装配器按节点注入 `create` 上下文，只暴露该节点自己的定义。
 * 业务代码不自己构造，也没有按路径取另一个节点的入口。
 */
export interface RouteApi<
  Path extends string,
  Entry extends { ownParams: unknown; search: unknown; data: unknown },
> {
  /** 本节点的路由模式（如 '/manage/users/:id'） */
  readonly path: Path
  useParams(): Entry['ownParams']
  useSearch(): Entry['search']
  useRouteData(): Entry['data']
}

/** 按模块声明的 path 取到节点 entry，得到该节点 `route` api 的类型 */
export type RouteApiOf<
  Routes extends readonly WebAppRoute[],
  Path extends RoutePagePath<Routes>,
> = RouteApi<Path, PageEntry<Routes, Path>>

```

`Path` 只用来在 `RouteEntries` 里定位节点；`useParams()` 的类型仍是该节点**自己那段**
`path` 推导出的 `ownParams`（子节点是相对段），不是模块完整路径里的全部段。

```ts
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
          /** 规范化后的实际 URL path；通配段的具体值也在这里 */
          readonly path: string
          /** 命中的路由模式，类型判别用 */
          readonly pattern: Path
          readonly params: Params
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
```

约定：

- `RouteEntries` 只做两件事：拼 `fullPath`、记录节点自己的 `ownParams` / `search` /
  `data`。它不合并祖先参数，也不做最近声明查找。
- `ownParams` 给视图组件、loader 消费；`targetParams` 只给 `navigate` / `Link`
  构造完整 URL。两者分开，避免节点 API 里冒出父级参数。
- `kind: 'page'` 就是「有 `component` 的节点」，包括同时带 `children` 的中间节点；
  `kind: 'group'` 是没有 `component` 的分组。两者的 `fullPath` 不会重合。
- `RoutePath` 是导航目标（带 component 的节点与重定向）；`RoutePagePath` 是其中能绑定
  视图模块的路径，用于把模块 `path` 收窄成字面量联合。没有页面的分组不能作为导航目标，
  也不能承载视图模块。
- `RouteSearchOf` / `RouteDataOf` 只看当前 entry；没有声明时分别是 `DefaultSearch` 与
  `undefined`，不向上找。
- `WebRouteMatchOf` 是应用级 match（shell / guard）：`params` 是完整 URL 参数，便于
  locale 与鉴权；模块的 `RouteApi` 仍只暴露 `ownParams`。这条边界在 5.13.6 与 5.4
  再强调。
- 重定向也进入 `RouteEntries`，但它的 `search` 是 `DefaultSearch`、`data` 是
  `undefined`；重定向函数拿到的是原始 query。
- `RouteEntries` 对元组做 distributive 展开，递归深度等于路由树深度；路由数量不影响
  单条链的推导成本。类型测试里放一棵 30+ 节点的树守住编译时间。
- `RoutePath` 是路径模式联合（如 `'/manage/users/:id'`），不是具体 URL；具体值由
  `params` 补齐（5.13.6）。

#### 5.13.3 路由树保留字面量与元组

5.1 的形状已经按此修订，关键点：

- `WebAppPageRoute` 与 `WebAppGroupRoute` 的 `children` 都是泛型元组，`defineRoute`
  两处重载都使用 `const Children`。
- 两类节点的 `Search` / `Data` 都由 `search` / `loader` 推导；未声明时分别是
  `DefaultSearch` 与 `undefined`，不用 `never` 哨兵，也不向上查找。
- `defineRoutes` 保留整棵树的元组；应用入口用它声明 `routes`，不要直接写
  `readonly WebAppRoute[]`。
- 树里存擦除泛型后的 `WebAppTree*` 形状（5.1）；声明处由 `defineRoute` 返回精确类型，
  `RouteEntries` 从声明处推导。
- `WebApp` / handle 目前不带 `Routes` 泛型，类型化导航留到 P1。
- 公共入口只导出 v2：`defineRoute` / `defineRoutes` / `planRoutes` 来自 `core/route.ts`；
  v1 扁平路由与页面模型已删除，不存在兼容层。

#### 5.13.4 内核只管理到 route

视图组件需要 `params` / `search` / `data`，中间节点还需要 `children`。这些信息只有在整棵树
确定后才能算全。把组件 props 纳入路由树的类型契约，会让「路由 → 组件 → 路由」形成类型环，
也要靠擦除 / 断言才能挂上去；更重要的是组件被迫背负框架契约，无法独立编写与复用。

内核因此**只管理到 route**：路由节点保存视图模块，模块自己声明消费的完整 `path`，
`create` 拿到本节点的 `route` api。组件与路由树之间只有这一条类型联系。

```ts
/** 视图组件：不接收路由 props；有子路由时接收 children（5.3） */
export interface WebPageComponentProps {
  readonly children?: ReactNode
}
// WebPageComponent = ComponentType<WebPageComponentProps>：定义见 5.1

/** react:page 的 create 上下文：本节点的 route api 由装配器注入（RegisteredRoutes 见 5.13.6） */
export type PageDefinitionContext<
  Path extends string,
  Uses extends readonly WebModule[],
> = PageContextFor<Uses> & { readonly route: RouteApiOf<RegisteredRoutes, Path> }

/** react:page 重载：比通用定义多一个 path */
export function defineWebModule<
  const Name extends string,
  const Path extends RoutePagePath<RegisteredRoutes>,
  const Uses extends readonly WebModule[] = [],
>(
  layer: 'react:page',
  definition: {
    readonly name: Name
    /** 本模块消费的完整路径；必须与路由节点的 fullPath 一致（装配期校验） */
    readonly path: Path
    readonly uses?: Uses
    create(ctx: PageDefinitionContext<Path, Uses>): WebPageComponent
  },
): WebPageModule<Name, Path>
```

普通页面用 `definePage`：直接写 `render`，少一层「组件工厂」，不需要手写
`WebPageComponent`。

```ts
/** definePage 的 render 上下文：create 上下文 + 子路由内容 */
export type WebPageRenderContext<
  Path extends string,
  Uses extends readonly WebModule[] = [],
> = PageDefinitionContext<Path, Uses> & { readonly children?: ReactNode }

export function definePage<
  const Name extends string,
  const Path extends RoutePagePath<RegisteredRoutes>,
  const Uses extends readonly WebModule[] = [],
>(
  definition: {
    readonly name: Name
    readonly path: Path
    readonly uses?: Uses
    render(context: WebPageRenderContext<Path, Uses>): ReactNode
  },
): WebPageModule<Name, Path>
```

`render` 在页面组件内部执行，hooks 与普通组件一致；`children` 只在节点有子路由时传入。

```tsx
// pages/records/page.tsx
export const recordsPage = definePage({
  name: 'records',
  path: '/manage/records',
  uses: [records],
  render: ({ route, services }) => {
    const search = route.useSearch()    // 本节点的 Search
    const data = route.useRouteData()   // 本节点 loader 的返回类型
    return <RecordsList items={services.records.items} search={search} data={data} />
  },
})
```

带子路由的中间节点（布局）是同一件事，只是多收一个 `children`：

```tsx
// pages/layouts/page.tsx
export const sharedLayoutPage = definePage({
  name: 'layouts-shared',
  path: '/layouts/shared',
  render: ({ children }) => <SharedLayout>{children}</SharedLayout>,
})
```

需要更多控制（比如 `create` 里做一次性准备工作，或复用已有实例）时用完整形式：

```tsx
// views/dashboard.tsx
export const dashboardView = defineWebModule('react:page', {
  name: 'dashboard',
  path: '/manage',
  create: ({ route }) => function DashboardView({ children }: WebPageComponentProps) {
    const { tab } = route.useSearch()
    // params / search / data 都是 /manage 节点自己的；子级数据不在这里
    return <section data-tab={tab}>{children}</section>
  },
})
```

**为什么不会形成类型环**：`RouteApiOf` 的泛型来自 `RouteEntries`，而 `RouteEntries` 只读
路由节点上的 `path` / `search` / `loader`，不读组件类型；模块 `path` 引用 `AppRoutes`
只用于节点 `RouteApi` 的实例化，属于类型导入，运行期没有环。

**已知边界**：`defineRoute` 调用处只能看到子路由的相对 `path`，`fullPath` 要整棵树拼
出来，所以模块 `path` 与节点 `fullPath` 的相等关系无法在类型层比较。装配期校验两者，
不一致直接报错，不会静默渲染错数据；类型层保证的是「模块声明的路径上能取到的数据一定是
那个节点的数据」。

#### 5.13.5 loader 数据

`WebRouteLoader` 增加 `Data` 泛型，`loader` 的返回类型进入路由节点：

```ts
export type WebRouteLoader<
  Uses extends readonly WebModule[] = readonly WebModule[],
  Data = unknown,
  Params extends object = Record<string, string | undefined>,
  Search = DefaultSearch,
> =
  | WebRouteLoaderDefinition<Uses, Data, Params, Search>
  | ((context: WebRouteLoaderContext<Uses, Params, Search>) => Data | Promise<Data>)
```

- 页面 / 分组输入里的 `loader` 上下文用本节点的 `RouteParams<Path>` 与 `Search`，所以
  `params.id`、`search.page` 在声明处就有类型。
- 输出节点保留 `Data`；`RouteDataOf<Routes, Path>` 只取该节点自己的 loader 结果。没有
  loader 就是 `undefined`，**不继承父级**。
- `RouteEntries` 不向下传 `Data`；模块的 `route.useRouteData()` 只看本节点。
- 没有 `parent`。子级需要父级数据时只有三条路：
  1. 父级 loader 取数，父级视图用 Context 把 `data` 提供给子页面；
  2. 子级路由把 `path` 写成完整路径（重复父段），让自己的 loader 直接拿到参数；
  3. 放进共享 service。
- loader 与 page 的 `data` 类型都由 `defineRoute` 的返回值捕获，声明处不需要再写泛型。

#### 5.13.6 导航、router 与 Link

`WebNavigateOptions` 的类型化形式从路由树取目标：

```ts
type RequiredKeys<Value> = {
  [Key in keyof Value]-?: {} extends Pick<Value, Key> ? never : Key
}[keyof Value]

type NavigateParams<Params extends object> = [RequiredKeys<Params>] extends [never]
  ? { readonly params?: Readonly<Params> }
  :
    | { readonly params: Readonly<Params> }
    | { readonly params?: Partial<Readonly<Params>>; readonly preserveParams: true }

type NavigateSearch<Search> = [RequiredKeys<Search>] extends [never]
  ? { readonly search?: Partial<Readonly<Search>>; readonly preserveSearch?: boolean }
  :
    | { readonly search: Readonly<Search> }
    | { readonly search?: Partial<Readonly<Search>>; readonly preserveSearch: true }

type RouteNavigateSearch<
  Routes extends readonly WebAppRoute[],
  To extends RoutePath<Routes>,
> = To extends RoutePagePath<Routes> ? RouteSearchOf<Routes, To> : DefaultSearch

export type WebNavigateOptions<
  Routes extends readonly WebAppRoute[] = RegisteredRoutes,
  To extends RoutePath<Routes> = RoutePath<Routes>,
> = {
  readonly to: To
  readonly hash?: string
  readonly replace?: boolean
  readonly preserveParams?: boolean
  readonly preserveHash?: boolean
  readonly scroll?: 'auto' | 'top' | 'preserve'
} & NavigateParams<RouteTargetParamsOf<Routes, To>>
  & NavigateSearch<RouteNavigateSearch<Routes, To>>

export type WebNavigateTarget<Routes extends readonly WebAppRoute[] = RegisteredRoutes> =
  | string
  | WebNavigateOptions<Routes>

export interface WebRouter<Routes extends readonly WebAppRoute[] = RegisteredRoutes> {
  readonly routes: readonly WebRouteSummary[]
  current(): string
  match(): WebRouteMatchOf<Routes> | undefined
  subscribe(listener: () => void): () => void
  navigate<To extends RoutePath<Routes>>(options: WebNavigateOptions<Routes, To>): void
  navigate(target: string): void
  href<To extends RoutePath<Routes>>(options: WebNavigateOptions<Routes, To>): string
  back(): void
  forward(): void
}
```

- `params` 的类型是目标 `fullPath` 的全部参数（`RouteTargetParamsOf`），不是
  `RouteApi.useParams()` 里的 `ownParams`。目标需要参数时 `params` 必填；也可以传
  `preserveParams: true`，从当前 match 的完整参数里取目标需要的键，未提供的键仍由
  `params` 局部覆盖。
- `search` 按输出类型的必填键判断：没有必填字段时可以省略或只传局部；存在必填字段时
  必须给全量 `RouteSearchOf`，或传 `preserveSearch: true` 继承当前 match 再局部覆盖。
  注意 `defineSearch` 的 `default` 不会体现在输出类型里，这类字段目前仍算必填（保守
  策略，P1 再用 schema 元信息收紧）。`RouteNavigateSearch` 让重定向目标退回原始 query。
- 对象形式 `navigate({ to: '/manage/users/:id', params: { id } })` 会校验 `to` 是否在
  `RoutePath<Routes>` 里、`params` 是否齐全、`search` 是否只含声明过的键。`params` 与
  `to` 分开，避免在字符串模板里手写参数。
- 字符串形式保留为逃生口，不参与校验；迁移期用它保持旧调用可用。
- `Link` 接受同样的 `to` / `params` / `search` / `preserveParams` / `preserveSearch`，
  组合规则与 `navigate` 一致；`href` 返回按 5.6 规范化后的完整地址。
- `WebRouteMatchOf<Routes>` 是 `RouteEntries` 里页面 entry 按 `fullPath` 的联合；用
  `match.pattern` 收窄后，`params` / `search` / `data` 一起收窄。`match.path` 是具体
  URL，`match.pattern` 才是路由模式。这里的 `params` 是完整 URL 参数，供 shell / guard
  使用；视图组件自己的参数仍走模块的 `route.useParams()`。
- `useNavigate<Routes>()` 返回类型化的 `navigate`；视图模块不用它也可以，`route` api
  只提供取数，导航仍走 `navigate` / `Link`。

模块的 `route` api（定义见 5.13.2）由装配器按节点注入，业务侧拿到的类型就是本节点的：

```tsx
create: ({ route }) => function RecordsPage() {
  const params = route.useParams()    // 本节点 path 推导出的参数，不含祖先
  const search = route.useSearch()    // SearchOf<typeof recordsSearch>
  const data = route.useRouteData()   // 本节点 loader 的结果
  // …
}
```

没有「按路径取另一个节点的 api」这种入口：每个模块只可能在它声明的 `path` 上渲染，
`create` 拿到的就是那个节点的 api。

路由树的注册入口：

```ts
export interface WebAppRegister {}

export type RegisteredRoutes = WebAppRegister extends {
  readonly routes: infer Routes extends readonly WebAppRoute[]
}
  ? Routes
  : readonly WebAppRoute[]
```

应用在 `routes.ts` 里做一次 `declare module` 合并；视图模块的 `path`、`Link`、
`useNavigate`、`WebRouter` 默认取 `RegisteredRoutes`。库代码和测试显式传 `Routes`，
不依赖全局增强。同仓多个应用时用独立 tsconfig，避免声明合并互相覆盖。

#### 5.13.7 应用与模块装配

```ts
export interface WebAppDefinition<
  Clients extends readonly WebClientModule[] = readonly WebClientModule[],
  Services extends readonly WebServiceModule[] = readonly WebServiceModule[],
> {
  readonly clients?: Clients
  readonly services?: Services
  /** 路由树由 defineRoutes 声明；装配期折成 WebRoutePlanNode 计划并校验 */
  readonly routes?: readonly WebAppRoute[]
  readonly shell?: WebShellFactory
}

export function defineWebApp<
  const Clients extends readonly WebClientModule[] = [],
  const Services extends readonly WebServiceModule[] = [],
>(definition: WebAppDefinition<Clients, Services>): WebApp<DefinitionEnv<Clients>>
```

- `WebApp<Env>` 保留 `Env` 幻影字段；应用定义本身不可变、无状态，每次装配都从它重新开始。
- 路由树的字面量元组保留在 `defineRoutes` 的返回值上，供 `RouteEntries` 推导（页面模块
  `route` api 的类型就是这样来的）。`WebApp` / handle 目前不携带 `Routes` 泛型，
  `handle.router` 是宽泛的 `WebRouter`；类型化导航目标属于 P1（5.13.9）。
- `handle.get` 从模块取值，而不是由调用方指定：

```ts
type ModuleValue<Module> =
  Module extends WebModule<WebLayer, string, infer Value, object> ? Value : never

get<Module extends WebModule>(module: Module): ModuleValue<Module>
```

- `Uses` 的 `WebViewOf`、`Env` 的 `UnionToIntersection` 已经可用，保持；
  `WebModuleUses` 收窄为 `readonly WebModule[]`，不再用 `any`。
- 重复模块名目前只在运行期覆盖；P2 加 `UniqueModuleNames<Modules>` 约束（类型级检查
  放在 `defineWebApp` / `defineWebShell` 入口，内部用 `never` 品牌报错，不增加运行期）。
- `WebSearchField` 的 `any` 只保留在内部 `AnySearchField` 存在类型里；公开签名不出现
  `any`。异构字段表用 `readonly AnySearchField[]`，`SearchValueOf` 仍从
  `WebSearchField<infer T>` 推导。

#### 5.13.8 类型测试与编译选项

- 类型断言目前与行为测试放在一起（`route.test.ts` 里的 `expectType` / `@ts-expect-error`，
  以及各模块测试对 `create` 上下文的推断）；`pnpm typecheck` 负责整体类型检查，
  `pnpm test:ci` 负责行为，两者都进 CI。
- 已覆盖：`path` 字面量、`children` / `routes` 元组、`RouteParams` 只含当前节点
  （必填与可选参数）、`RouteSearchOf<Routes, Path>` 取叶子声明且无声明时退回 `DefaultSearch`、
  自定义 search 节点能放进同一棵树、`defineRoute` / `defineRoutes` / `planRoutes` 的校验。
- 待补：`navigate` / `Link` 的错误目标、`handle.get` 的负例、重复模块名的类型级检查
  （随 P1 / P2 一起做）。
- `tsconfig` 仍是 `strict: true`；`noUncheckedIndexedAccess`、
  `exactOptionalPropertyTypes`、`noImplicitOverride` 等更严格选项尚未开启，等路由可选
  字段与导航类型稳定后单独一轮处理，避免与功能改动混在一起。

#### 5.13.9 优先级

| 优先级 | 内容 | 主要文件 | 状态 |
| --- | --- | --- | --- |
| P0 | 统一路由模型（page / group / redirect）；公共入口只导出 v2；`children` / `routes` 元组；`Data` 泛型；`RouteEntries` / `RoutePath` / `RoutePagePath` / `RouteParamsOf` / `RouteTargetParamsOf` / `RouteSearchOf` / `RouteDataOf`；`RouteApi` / `RouteApiOf` 与 react:page 重载；`definePage`；`defineRoutes`；装配期校验模块 `path` 与 `fullPath` | `core/route.ts`、`core/app.ts`、`core/index.ts`、`core/define.ts` | 已完成；`pnpm typecheck` / `test:ci` / demo 构建通过 |
| P1 | 类型化 `WebRouter` / `Link` / `useNavigate` / `href`；`params` / `search` / `preserveParams` / `preserveSearch`；`WebApp` 透传 `Routes`；handle 的 `router` 类型 | `core/router.tsx`、`core/app.ts`、`core/route.ts` | 未开始；当前 `navigate(path: string)` |
| P2 | guard meta 泛型与类型化 `to`；重复模块名类型级检查；`noUncheckedIndexedAccess` / `exactOptionalPropertyTypes` | `core/app.ts`、`core/define.ts`、`tsconfig.json` | 部分：`handle.get` 已从模块推导；其余未开始 |

## 6. Service 与生命周期

### 6.1 复用现有 ServiceProvider

common-web 已有基于类注册表的 `ServiceProvider` / `useService` / `useLocalService` /
`useObserver`。内核不重造状态层，而是把内核 service 实例注册进这套注册表：

```ts
export const account = defineMobxService(AccountService, { name: 'account' })
```

依赖 client / 其它 service 时加 `uses`，并在 `create` 里从 `context.clients` / `context.services` 取值。

根应用自动把声明了 `provider` 的实例包进注册表：

```tsx
<ServiceProvider services={[
  { provide: AccountService, useValue: accountInstance },
  { provide: NoticeService, useValue: noticeInstance },
]}>
  {shell ? <Shell>{routerView}</Shell> : routerView}
</ServiceProvider>
```

要点：

- `ServiceProvider` 必须包住 shell 与路由出口；页面里的 `useService` / `useLocalService`
  都依赖它。
- `services` 数组在应用装配期构造一次并保持引用稳定，避免注册表反复重建。
- 值注入条目 `{ provide, useValue }` 会被 `InitService` 跳过，初始化由内核生命周期负责。
- 守卫不读 React 上下文；它通过模块 `ctx.services` 取值。
- notice 现有页面里的 `useService(AccountService)`、`useLocalService(HomePageService)`、
  `observer` 全部照常工作，**页面代码可以先不改**。

### 6.2 defineMobxService

```ts
export function defineMobxService<
  Name extends string = string,
  Instance extends Service = Service,
  Uses extends readonly WebModule[] = [],
>(
  provider: new (...args: never[]) => Instance,
  options?: {
    readonly name?: Name
    readonly uses?: Uses
    readonly create?: (context: ServiceContextFor<Uses>) => Instance | Promise<Instance>
    readonly init?: (service: Instance) => boolean | Promise<boolean>
    readonly ready?: (service: Instance) => void | Promise<void>
    readonly dispose?: (service: Instance) => void | Promise<void>
  },
): WebServiceModule<Name, Instance> & { readonly provider: typeof provider }
```

约定：

- `provider` 必填，供注册表按类查找；`name` 默认取类名。它作为只读字段冻结在模块对象上，
  装配器从模块读取后生成 `{ provide, useValue }`；`uses` 仍收在内部定义里，供依赖闭包使用。
- `create` 默认 `new provider()`；需要注入 client 时显式写。
- 默认把 `Service.init()` 映射到 **ready** 阶段，不阻塞首屏：notice 的 `init()` 会发请求
  （`AccountService.refresh()`），阻塞启动会在后端不可用时卡住整页。
- 需要阻塞时显式声明 `init: (service) => service.init()`；内核 `await` 并校验 boolean。
  此时不再把 `Service.init()` 映射到 ready，避免调用两次。
- 显式 `ready` 优先于默认映射；显式 `init` + 默认 ready 映射不会同时生效。
- `dispose` 默认调用 `service.dispose?.()`。
- 非 MobX 的 service 继续用 `defineService` + `useServiceState`。

### 6.3 生命周期与失败语义

| 阶段 | 时机 | 阻塞渲染 | 失败处理 |
| --- | --- | --- | --- |
| `create` | 装配期，依赖完成后创建 | 是 | 启动失败：`ui.startupError` + `onError` + reject |
| `init` | 依赖 `create` 完成后 | 是 | 同上 |
| `ready` | 首次 React 提交后 | 否 | `onError`；`handle.ready` resolve |
| `dispose` | 卸载或 HMR 替换后 | — | 逐个执行，聚合错误，不阻断其他模块 |

- `create` / `init` 按依赖拓扑执行；同层允许并行，实现可以先串行。
- `init` 只做依赖就绪（读 token、建连接），必须快；网络预热放 `ready`。
- `ready` 由内核根包装组件的首次 `useEffect` 触发（保证 DOM 已提交），不是
  `renderer.render` 返回后立刻触发；重复触发幂等。
- `handle.ready: Promise<void>` 在 ready 阶段完成后 resolve；失败只上报，不让应用崩溃。
- `dispose` 按逆拓扑执行，`unmount()` 重复调用无副作用。
- HMR 沿用的模块跳过 `create` / `init` / `ready`，所有权转交给新 handle。
- React StrictMode 不会重复执行模块的 `create` / `init`；`ready` 由 effect 触发，可能被
  调用两次，内核按幂等处理。`useLocalService` 的 `init()` 可能被调用两次，服务自身必须
  幂等或共享 in-flight Promise。
- `WebModuleDefinition` 增加可选 `ready`，`CompiledWebModuleDefinition` 同步保存；
  `defineMobxService` 只是把它与 `Service.init()` 的默认映射包了一层。

### 6.4 页面级 service

- `useLocalService(Class)` 在组件内创建局部实例，随组件卸载丢弃；注册表层级由
  `ServiceProvider` 提供。
- 局部 service 的 `init()` 在 effect 里执行；抛错会进入最近的错误边界。
- 页面级 service 适合表单、筛选器等页面私有状态；跨页面共享的状态放内核 service。
- StrictMode 下组件会挂载两次，局部 service 的创建与 init 必须可重复。
- `useObserver(service, selector)` 继续用于 MobX 服务；非 MobX 用 `createServiceStore()`。

```ts
const store = createServiceStore({ page: 1, total: 0 })
store.snapshot()            // { page: 1, total: 0 }
store.set({ page: 2, total: 0 })
store.update((state) => ({ ...state, total: 10 }))
store.subscribe(listener)   // 返回取消订阅函数
```

`snapshot()` 在状态未变时返回同一引用，可以直接交给 `useServiceState(store)`。

### 6.5 service 命名

阶段 3 可选：`defineService` 增加 `key`，`ctx.services` 用 `key` 作键，`name` 只做诊断与
同层重名检查，解决 `services['global-variable']` 只能写字符串索引的问题。低优先级。

## 7. Client 层（可选）

内核不规定 client 形态。新增可选入口 `@taicode/common-web/http`：

```ts
const http = defineHttpClient({
  baseUrl: env.apiBaseUrl,
  credentials: 'include',
  timeoutMs: 15_000,
  onUnauthorized: async ({ request, client }) => {
    await refreshSession()
    return client.replay(request)
  },
})

http.get<T>(path) / http.post<T>(path, body) / http.request(...)
```

包含：

- JSON / 文本解析、非 2xx 统一抛 `HttpError { status, code, body, request }`。
- 请求 / 响应拦截器。
- `AbortSignal` 透传与超时。
- 鉴权刷新用 `onUnauthorized` 返回重试描述；single-flight 留在业务侧。

notice 迁移初期继续用生成的 API client，client 层后置。

## 8. 外壳、根与挂载

应用定义补齐为：

```ts
export interface WebAppDefinition<
  Clients extends readonly WebClientModule[] = readonly WebClientModule[],
  Services extends readonly WebServiceModule[] = readonly WebServiceModule[],
  Routes extends readonly WebAppRoute[] = readonly WebAppRoute[],
> {
  readonly clients?: Clients
  readonly services?: Services
  /** 应用级守卫，按注册顺序执行；uses 并入路由层依赖闭包 */
  readonly guards?: readonly WebGuard[]
  /** 保留传入的元组；定义形如 defineRoutes([...])，不要标注成 readonly WebAppRoute[] */
  readonly routes?: Routes
  readonly shell?: WebShellFactory
  readonly router?: WebRouterOptions
  readonly ui?: WebAppUi
  readonly root?: (context: WebRootContext) => ReactElement
}
```

### 8.1 shell 上下文

`WebShellDefinition` 的 `create` 上下文补 `env`：

```ts
export const shell = defineWebShell<[typeof i18n], AppEnv>({
  uses: [i18n],
  create: ({ services, env }) => function Shell({ router, children }) {
    return (
      <I18nextProvider i18n={services.i18n.instance}>
        <ThemeProvider>
          <Toaster />
          {children}
        </ThemeProvider>
      </I18nextProvider>
    )
  },
})
```

- i18n / 主题这类全局实例做成 client 或 service；shell 只负责包 Provider。
- 需要路由的 Provider（如登录弹窗）从 `router` prop 拿实例，或在组件内用 hooks。
- shell 用 `useRouteMatch()` 可读取 locale、标题、导航 active 状态。

### 8.2 root 出口

高级场景（需要在 shell 之外再加 Provider）提供：

```ts
export interface WebRootContext<Env extends object = object> {
  readonly router: WebRouter
  readonly services: Readonly<Record<string, unknown>>
  readonly env: Env
  /** 「shell（若声明）+ RouterView」的组合 */
  readonly content: ReactNode
}

defineWebApp({
  root: ({ content }) => <CustomProvider>{content}</CustomProvider>,
})
```

root 只负责最外层包装，不参与 shell 复用与根元素复用；路由、守卫、嵌套视图链仍由内核提供。

### 8.3 挂载选项

```ts
mountWebApp(app, {
  container,
  env,
  strict: true,                  // 默认 false；notice 显式开启
  onError: (error) => { console.error(error) },
})
```

- 启动失败时渲染 `ui.startupError` 并调用 `onError`，容器不再留白。
- `update(app)` 串行执行；装配失败时旧应用继续运行，新模块被释放。
- `unmount()` 卸载 React 树并逆拓扑释放模块。

### 8.4 服务端渲染（预留，未实现）

本期不做 SSR，但装配与渲染已按 per-request 设计。`startWebApp` 每次调用建立完整模块
图，可直接用于一次请求；`renderWebApp` 在它之上补三件事：

```ts
renderWebApp(app, { request, env }): Promise<{
  html: string
  status: number
  headers: Record<string, string>
  head: WebRouteHead
  dehydrated: unknown   // service 快照 + loader 数据
}>
```

- 服务端入口用 TanStack 的 `createRequestHandler` + `defaultRenderHandler`；客户端用
  `RouterClient` 注水，不引入 Start。
- `request` 透传给守卫与 loader；请求结束触发 `AbortSignal`，与客户端导航取消同一套
  语义。
- `useServiceState` 等订阅必须提供 `getServerSnapshot`，初始值取自 `dehydrated`；
  否则 SSR 会直接抛错（当前缺口清单见 4）。
- SSG：按编译后的路由表枚举静态路径，逐个调用同一个 `renderWebApp`，写出 HTML；
  带用户态的页面不参与枚举。

## 9. 公共 API 变更

> 本节是路由 v2 的**目标公共面**；截至本次迁移，已落地的是 `defineRoute` / `defineRoutes` /
> `planRoutes`、`definePage`、`react:page` 的 `route` api 与 loader 类型推导。
> `Link` / `useNavigate` / `defineGuard` / 类型化 `WebRouter` 等仍属 P1 / P2，
> 实际导出以 `core/index.ts` 为准，落地状态见 5.13.1。

新增（向后兼容）：

- `defineRoute` 支持 `children` / `meta` / `head` / `loader` / `search` / `redirect` /
  `loading` / `error` / `notFound`；新增 `defineGuard`、`defineSearch`、`searchField`。
- `defineGuard` 增加 `server: 'run' | 'skip'`；守卫与 loader 上下文增加 `request`。
- `createWebRouter`、`Link`、`useRouter`、`useRouteMatch`、`useHash`、`useNavigate`、
  `currentHref`；`react:page` 模块 `create` 上下文新增的 `route` api
  （`useParams` / `useSearch` / `useRouteData`）。
- 类型 API：`defineRoutes`、`WebPageComponent` / `WebPageComponentProps`、
  `WebAppRegister`、`RoutePath`、`RoutePagePath`、`RouteParamsOf`、
  `RouteTargetParamsOf`、`RouteSearchOf<Routes, Path>`、`RouteDataOf`、`RouteApi`、
  `RouteApiOf`；`WebRouter<Routes>`、`WebNavigateOptions<Routes, To>`、
  `Link` 的 `params` / `search` / `preserveParams` / `preserveSearch`。
- `defineWebApp` / `startWebApp` / `mountWebApp` 的 `Routes` 元组透传；
  `WebApp<Env, Routes>`；`handle.get` 从模块推导返回值。
- `renderWebApp`（阶段 5，未实现）。
- 运行期依赖 `@tanstack/react-router`（引擎，固定 minor），不依赖 Start。
- `defineWebApp({ guards, ui, router, root })`、`mountWebApp({ strict, onError })`。
- `defineMobxService`、`createServiceStore`、模块 `ready`、`handle.ready`。
- 可选入口 `@taicode/common-web/http`。

行为变化：

- 守卫从路由节点移到应用级 `guards`；`defineRoute` 不再接受 `guard`，改用 `meta`。
- `loading` 只在带 `component` 的节点上生效；分组与重定向的 loading 由应用
  `ui.loading` 兜底。
- `defineRoute` 的 `title` 对分组变为可选；带 `component` 的节点与重定向仍必填。
- `path: ''` 只允许出现在没有 `component` 的分组下（index 子路由）；合法性在装配期按
  父子关系校验。
- 默认路由模式从 hash 改为 history；`hash` 作为显式可选。
- 匹配优先级由声明顺序改为引擎排名（静态 > 参数 > 可选 > 通配，同分按声明顺序）。
- 守卫从渲染期 gate 改为导航期 `beforeLoad`：通过后才提交 URL。
- `WebRouter` 增加 `match()`、`back()`、`forward()`；`current()` 保留，但只返回 pathname。
- `navigate` 接受 `to` 加 `params` / `search` / `hash` / `replace` / `preserveParams` /
  `preserveSearch` / `preserveHash` / `scroll` 选项；`params` 是目标 fullPath 的全部参数，
  `search` 是目标节点自己的声明。字符串调用保持兼容，但对象形式才做类型校验。
- `router.routes` 变为扁平页面摘要（静态、无参数的页面路径）；分组与重定向不出现。
- `defineWebShell` 增加第二个泛型 `Env`（默认 `object`），现有调用不需要改。
- 视图是 `react:page` 模块，模块多声明一个完整 `path`，`create` 上下文多一个 `route`
  api；组件不接收路由 props，有子路由时接收 `children`。内核不推导、不注入组件 props。
- `WebPageComponent = ComponentType<{ readonly children?: ReactNode }>`；不再有单独的
  布局类型，带 `children` 的节点就是布局（5.3）。
- `loader` 的返回类型进入 `RouteDataOf`；`route.useRouteData()` 不再需要显式泛型。loader
  上下文删除 `parent`，只含当前节点的 params / search；结果不向子级继承。
- 单节点辅助 `RouteSearchOf<Route>` 改名为 `RouteNodeSearchOf<Route>`；树级入口是
  `RouteSearchOf<Routes, Path>`。`route.useParams` / `route.useSearch` /
  `route.useRouteData` 一律只含当前节点，不再合并祖先。
- `defineRoute` / `defineRoutes` 只来自 v2 路由模块；`app.ts` 的 v1 路由与页面类型移除。

没有移除：`mountWebApp`、`startWebApp`、`useServiceState` 继续可用；旧扁平路由按第 10
节迁移清单平移。

## 10. notice 迁移方案

### 10.1 目标形态

```tsx
export const app = defineWebApp({
  clients: [http],
  services: [account, globalVariable, eventClass, emailProvider, template],
  guards: [validateLocale, requireAuth, requirePermission],
  router: { mode: 'history', scrollRestoration: 'auto' },
  shell,
  ui: {
    loading: <RoutePending />,
    notFound: NotFoundPage,
    error: RouteError,
    startupError: StartupError,
  },
  routes: [localeRoute],
})
```

- 组合根集中声明 client / service / guard / route 树 / shell。
- locale 是顶层分组；登录、管理、404 都挂在它下面。
- 鉴权与权限策略集中在 `guards`；路由树只写 `meta`。
- 页面文件保持现有写法，先不动 `useService` / `useLocalService` / `observer`。

### 10.2 notice 现有用法 → 内核写法

notice 当前直接写 TanStack 文件路由；迁移后只写内核 DSL，DSL 到引擎的编译见 5.12。

| 当前（TanStack） | 迁移后（内核） |
| --- | --- |
| `rootRoute` | 应用根（`defineWebApp` 的 shell + ui） |
| `'/{-$locale}'` | `defineRoute({ path: '/:locale?', children })`；locale 由全局 `validateLocale` 守卫处理 |
| `/manage` + `Outlet` | `defineRoute({ path: 'manage', title, component: dashboardView, meta: { requiresAuth: true }, children })`；组件把 `children` 放在原 `Outlet` 的位置 |
| `indexRoute` | `defineRoute({ path: '', title, component })`，只挂在没有 `component` 的分组下 |
| `validateSearch` | `search: defineSearch({ ... })`（或自定义 `parse` / `serialize`） |
| `beforeLoad` | 应用级 `guards` 读取 `meta`，由内核编译进 `beforeLoad` |
| `redirect` | 守卫返回值 |
| `notFoundComponent` | 节点 `notFound` 或 `ui.notFound` |
| `defaultPendingComponent` | `ui.loading` 或叶子 `loading` |
| `errorComponent` | 节点 `error` 或 `ui.error` |
| `Link` / `useNavigate` | `Link` / `useNavigate` |
| `useParams` / `useSearch` | 模块的 `route.useParams()` / `route.useSearch()`（只返回当前节点自己的定义） |
| `useRouterState` | `useRouteMatch` / `router.subscribe` |
| `createFileRoute` | 视图模块不变（多声明 `path`）；路由树集中声明，后续可再拆分 |

`guards.ts` 里的 `ROUTE_POLICIES` 改成「路由写 `meta` + 一个全局权限守卫」；
缓存逻辑保留在守卫内部：

```tsx
// 路由侧：只声明策略
defineRoute({
  path: 'global-variables',
  title: '全局变量',
  component: globalVariablesPage,
  search: globalVariableSearch,
  meta: { requiresAuth: true, permission: 'global-variable:read' },
})

// 守卫侧：注册一次，按 meta 执行
const requirePermission = defineGuard({
  uses: [permission],
  run: async ({ meta, services }) => {
    if (meta.permission === undefined) return
    const allowed = await services.permission.check(meta.permission)
    if (!allowed) return { to: '/forbidden' }
  },
})

defineWebApp({ guards: [validateLocale, requireAuth, requirePermission], ... })
```

### 10.3 守卫与 locale

- `validateLocale`：全局守卫，支持的 locale 才放行；非法前缀重定向到默认 locale
  （`replace`）；无前缀按默认 locale 处理，不强制补前缀。校验通过后直接切 i18n 语言。
- locale 分组没有自己的视图，只负责包装与 index 页面装配；页面里的语言相关文案继续走
  i18next。
- 登录重定向保留 `redirect` query，登录成功后回到原地址；守卫里用 `currentHref()`
  生成，避免只带路径丢掉 query / hash。
- 权限由 `meta.permission` 驱动，权限守卫只在 `defineWebApp` 注册一次；新增路由只需在
  路由树上写 `meta`，不会漏掉鉴权。
- 守卫缓存放模块级 Map / MobX service，键包含用户与会话版本；登出时清空。

### 10.4 迁移步骤与回滚

| 步骤 | 内容 | 验收 | 回滚 |
| --- | --- | --- | --- |
| 0 | 记录现有路由、URL 形态、权限矩阵、关键截图；跑现有 e2e | 基线可重复 | — |
| 1 | 加 `defineMobxService` 包装与 ServiceProvider 桥接；试点页不改页面代码 | 试点页数据、HMR、错误态正常 | 保留旧入口 |
| 2 | 新入口（独立 html 或独立 build）只放 shell + 3 条路由 | 直接访问、刷新、locale、404 正常 | 删新入口即可 |
| 3 | 全量平移路由树；页面文件不动；新入口跑通全路由 | 10.6 清单通过 | 继续用旧入口 |
| 4 | 切换默认入口；移除 `createFileRoute` 文件路由与旧路由声明（引擎保留）；配置 SPA fallback | 生产预发冒烟通过 | 回退构建产物与入口 |

- 迁移期间两个入口并存，部署互不影响。
- 路由树集中在一个文件起步，页面仍按原目录组织；稳定后再按业务域拆分。
- 引擎的 pending / error / notFound 由内核映射（5.12），与旧应用默认值不完全一致，
  差异记录在 10.5，验收时逐项确认。

### 10.5 风险与对策

| 风险 | 对策 |
| --- | --- |
| 迁移期出现两套守卫时机 | 统一到 `beforeLoad`（5.4）；行为测试覆盖直接访问、前进后退、Link、登录重定向 |
| search 校验差异（zod coerce vs URLSearchParams） | 用 `defineSearch` 的字段统一 coerce；对空值、数组、非法值建用例 |
| locale 可选段与静态路由冲突 | 可选段优先跳过，静态路由仍写在参数路由之前；加 `/manage`、`/zh-CN/manage`、`/xx/manage` 用例 |
| history 模式需要 SPA fallback | 预发先验证；未配置前用 hash 模式或保持旧入口 |
| 重定向循环 | 10 跳上限 + 守卫单测 |
| StrictMode 下局部 service 初始化两次 | service 的 init 幂等 / 共享 in-flight |
| 滚动与锚点行为变化 | 验收时覆盖返回列表页、深链接、锚点跳转 |
| 页面依赖 TanStack 上下文 | 先保留页面文件，用 hooks 垫片或组合根适配，逐页替换 |
| 页面 / loader 依赖祖先 params / search | 语义已收窄为当前节点；迁移时把需要的段写进自己的 `path`，或由父级视图通过 Context 提供 |
| 引擎排名与旧声明顺序不一致 | 按 5.2 的排名用例覆盖可选段与静态/参数冲突；不可达模式装配期报错 |
| 引擎 minor 升级改变行为 | 锁定 minor，升级前跑第 11 节契约测试 |

### 10.6 验收清单

- 全部路由直接访问、刷新、前进后退正常。
- `/`、`/zh-CN`、`/en-US`、非法 locale、无 locale 行为符合预期。
- 未登录、已登录、无管理权限、权限过期四种状态。
- search 合法/非法/缺省/数组/编码字符。
- 404、页面错误、守卫错误、chunk 加载失败、启动失败。
- head：title 与 meta 随路由变化，切换后不残留上一次写入的标签。
- loader：直接访问与客户端导航都能取到数据，失败进入错误槽；每个节点只拿到自己的
  data，子级不继承。
- 嵌套视图的状态保留、页面切换不闪烁；中间节点只拿到自己节点的 params / search / data，
  跨层共享通过 Context。
- HMR：改叶子、中间节点、service、shell 分别符合 5.10。
- i18n、主题、Toaster、移动端导航。

## 11. 测试计划

- **匹配**：静态/参数/可选/通配/index、尾斜杠、解码、声明顺序、重复路径、只命中分组、
  可选段跳过与消费的回退、静态子路由优先于可选段消费。
- **引擎编译**：`defineRoute` 编译结果、pathless 分组、index、重定向、`beforeLoad`
  顺序与取消、`validateSearch` 往返、`head` 合并与客户端同步、loader 顺序与失败。
- **守卫**：全局注册顺序、meta 合并与短路、放行、重定向（replace）、抛错、异步取消、
  search 变化重跑、query 变化不重挂页面、重定向循环、chunk 加载前执行。
- **渲染**：嵌套视图 DOM、同节点内切换保留父视图 state、换中间节点重挂、index 路由、
  `/` 根节点、同一路径切参数保留页面、未找到、懒加载 fallback、错误边界 reset。
- **search**：当前节点自己的声明、`defineSearch` 的 default / optional / enum / list、
  多值报错、未知键丢弃、serialize 省略默认值、解析失败进 error 槽、引用稳定；子路由不
  读取父级 schema。
- **导航**：history/hash、basename、Link 修饰键、前进后退、外部链接不拦截、
  `aria-current`、preserveParams / preserveSearch / preserveHash。
- **URL 契约**：同一组路径在两种模式下得出相同的 match（params/search/hash）；
  query 同名键、编码字符、空值、数组；只改 query 不重挂页面；只改锚点走 replace；
  跨路径清空锚点；锚点解码。
- **滚动 / 焦点**：路径变化回顶部、query 保持、popstate 恢复、hash 元素滚动、
  `focusOnNavigate`。
- **HMR**：改叶子保留父视图/shell/service；改中间节点只重挂该子树；改 routes 结构；
  改 service 重建实例；改 shell 重挂整树。
- **生命周期**：create/init/ready 顺序、失败语义、dispose 逆序、HMR 跳过阶段、
  StrictMode 幂等。
- **类型**（`tsc --noEmit`）：`path` 字面量、`children` / `routes` 元组、`RouteParamsOf`
  只含当前节点、`RouteTargetParamsOf` 含完整路径、`RouteSearchOf` / `RouteDataOf` 不取
  祖先、模块 `route` api 的节点隔离、
  `navigate` / `Link` 的错误 `to` / 缺参数 / 缺 search / `preserveParams` /
  `preserveSearch`、`handle.get`、重复模块名、`WebAppRegister` 注册与显式泛型两条路径；
  负例用 `@ts-expect-error`。
- **兼容**：迁移后的运行时测试通过；扁平路由 demo 行为不变；v2 路由可从公共入口导入。
- **迁移冒烟**：notice 试点页 + console 全路由按 10.6 清单。

## 12. 实施计划

| 阶段 | 内容 | 退出标准 |
| --- | --- | --- |
| 0 | 契约与类型骨架：URL 语义测试、统一路由模型（page / group / redirect）、`defineRoute` 字面量/元组、`RouteEntries` 与 `RouteApi` 类型测试、引擎编译映射与排名用例 | 契约测试先红后绿；类型示例可编译；公共入口只暴露新模型 |
| 1 | 路由编译层：树模型 → 引擎路由树、嵌套渲染（component + children）、`route` api 注入、类型化导航/Link、默认 history、滚动/焦点、模块 `path` 装配期校验 | demo 有嵌套示例；运行时与类型测试通过；每个视图模块能拿到自己节点的 params/search/data |
| 1.5 | 全局守卫（`beforeLoad`）、`defineSearch`、redirect、`loader`、`head`、UI 槽位、叶子 loading/error | 守卫、search、loader、head 测试通过；notice 路由可平移到测试桩 |
| 2 | ServiceProvider 桥接、`defineMobxService`、`ready`、`createServiceStore`、shell env | notice 试点页不改页面代码可跑；生命周期测试通过 |
| 3 | 可选 `http`、启动失败界面、`strict/onError`、service `key` | 独立入口构建通过；文档与示例补齐 |
| 4 | notice 正式迁移 | 10.6 全量通过；旧路由声明移除，引擎保留 |
| 5 | SSR / SSG（未排期）：`renderWebApp`、请求上下文、注水、静态枚举 | 首屏 SSR 与静态产出符合 8.4 |

规模预估：阶段 1 约 600–800 行实现 + 同等测试（匹配与 history 由引擎承担）；阶段 1.5
约 400 行；阶段 2 约 200 行；阶段 3 的 http 约 200 行。

## 13. 开放问题

1. ~~守卫执行时机~~：已由 5.4 / 5.12 改为 `beforeLoad` 阻断导航，关闭。
2. **守卫是否需要阶段**：目前只有注册顺序。是否要区分「locale 这类必须在最前」与
   「鉴权」等阶段？（推荐先用注册顺序 + meta 短路，出现真实冲突再引入阶段。）
3. ~~路由级 loader~~：已加入 `loader` 槽位（5.1），本期只做客户端执行；loader 只取
   首屏必需数据，常规取数仍走 service。
4. **service `key`**：阶段 3 是否值得做，还是接受 `services['x-y']` 写法？
5. **导航分组摘要**：`router.routes` 只暴露叶子；侧边栏分组标题是否要另给一份树摘要
   （如 `router.tree`）？（推荐阶段 1 先不做，shell 需要时再加。）
6. **滚动默认值**：`scrollRestoration: 'auto'` 是否符合 notice 的列表页习惯？
   （推荐按 5.7 实现，迁移验收时确认。）
7. **焦点托管**：`focusOnNavigate` 默认关闭，是否需要默认开启以满足无障碍要求？
8. **`ready` 失败面**：是否需要在 handle 上追加 `readyErrors`，方便宿主展示降级提示？
9. **SSR / SSG 启动时机**：先做静态页（SSG）还是直接 SSR？决定阶段 5 的排期。
10. **hash 模式保留范围**：只作为无法配置 SPA fallback 的过渡，还是长期支持？影响 5.6
    的测试覆盖。
11. **引擎版本策略**：锁 minor + 升级跑契约测试是否足够，还是需要更贴 latest？
12. ~~视图模块与路由的绑定校验~~：内核只管理到 route，不引入 `definePages` 这类页面
    注册表——页面就是模块，绑定发生在装配期：模块 `path` 与节点 `fullPath` 不一致直接
    报错。类型层不比较两者（`defineRoute` 调用处看不到 `fullPath`），关闭。
13. **全局注册 vs 显式泛型**：`WebAppRegister` 让视图模块的 `path`、`Link`、
    `useNavigate` 自动取路由树；同仓多应用需要拆 tsconfig。是否接受全局增强？
    （推荐应用侧使用，库 / 测试显式传 `Routes`。）
14. ~~loader 的祖先上下文~~：按「谁定义谁消费」，loader 只拿当前节点上下文，不提供祖先
    params / search / data；跨层用完整路径、Context 或 service，关闭。`parent` 字段删除。
15. **严格编译选项**：`exactOptionalPropertyTypes` 与 `noUncheckedIndexedAccess` 的
    上线顺序；`target: es2017` 与 `lib: ES2022` 是否对齐？
16. **导航 search 的必填元信息**：`defineSearch` 的 `default` / `optional` 目前不进
    `WebSearchSchema` 类型，导航时无法判断哪些字段可省略。是否给 schema 增加 required
    键的幻影字段，让 `navigate` / `Link` 只要求真正必填的字段？（推荐 P1；当前保守，
    有 default 的字段也要求传入。）
