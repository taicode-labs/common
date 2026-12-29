# Web Module Kernel 设计（v2）

状态：P0 已落地（五层内核：store / client / service / router / app、统一路由树、节点 props、
`useCore`、应用级守卫、`head` 同步、
`handle.startupErrors`、`StatefulService` 自动释放、按依赖逐个推进的模块调度）；标准应用能力
（错误边界与 Suspense、`toaster`、主题、i18n、日志与错误日志下载）已落地并作为 `core`
API 导出（8.5）。
SSR / SSG 的首屏渲染已落地：`renderApp(app, platform, { url, env, headers?, signal? })` 装配一次、
跑守卫与 loader、输出 HTML 与合并后的 `head`（8.4）；客户端注水与 service 快照脱水
尚未实现。`ready` 生命周期阶段已落地（首次 React 提交后执行、不阻塞首屏，失败进
`handle.readyErrors`）；类型化导航已落地，`App` 透传 `Routes` 仍待做（5.13.9）。

实现状态以 `packages/web/source/core/` 与对应测试为准；本文描述契约与设计理由。
notice 试点中确认的 client 注入、异步查询、错误策略等结论已并入第 1 节决策表。

最后更新：2026-12-27。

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
| 7 | URL 契约 | 内核定义 history 地址、query、锚点语义，统一一套 API | 不随底层路由实现漂移，可替换、可测试 |
| 8 | service 订阅 | service 自己持有状态并实现 `subscribe` / `snapshot`，组件用 `useServiceState`（内部 `useSyncExternalStore`）订阅；不引入 ServiceProvider / 注册表 / useService / useLocalService / useObserver，也不依赖任何状态库 | 契约只有一条，service 是普通对象，可独立测试 |
| 9 | 生命周期 | `create → init（阻塞）→ 首次提交 → ready（不阻塞）`；ready 失败只记录，不砸应用 | 每个节点在依赖就绪时立即推进，慢初始化不拖住无关模块；首屏后的预热不阻塞渲染 |
| 10 | 迁移 | 先换组合根与路由树，再逐页把 service 取值与订阅切到 props + `useServiceState`，最后移除旧的 TanStack 路由声明 | 每一步都可回滚，路由先动、页面逐个改 |
| 11 | 路由引擎 | 以 `@tanstack/react-router` 为引擎，内核只做编译与包装；不引入 Start | 匹配、Link、loader、SSR handler 都是成熟实现，内核契约仍可替换 |
| 12 | SSR / SSG | `renderApp(app, platform, { url, env, headers?, signal? })`：按 URL 用内存 history 装配，守卫与 loader 拿到请求上下文，输出 HTML 与合并后的 `head`；`server: 'skip'` 的守卫在服务端跳过；客户端注水与 service 脱水属后续能力 | 取数、head、鉴权三个落点已经打通，宿主只负责套 HTML 模板与状态码 |
| 13 | 类型推导 | 路由树是唯一类型源；loader data、节点 props、导航目标、router / Link 都从树推导；内核的类型边界停在 route，组件通过 props 拿本节点的 `params` / `search` / `data`，通过 `useCore()` 拿完整 core | 业务不重复声明类型；组件不承担模块生命周期，可独立编写与在路由下任意层级复用 |
| 14 | 数据归属 | params / search / loader data 只属于定义它的节点；不合并、不继承、不设 `parent`；跨层共享走 React Context、完整路径或 service | 边界稳定，类型与运行时一致，避免隐式耦合 |
| 15 | 组件契约 | 公共业务组件只声明所需 service 接口，业务实现后经 props 传入；组件包不携带业务实现类 | 组件与业务解耦，同一组件可接不同认证 / 数据系统 |
| 16 | 标准应用能力 | 错误边界 / Suspense、`toaster`、主题、i18n、日志由内核按默认值挂载并作为 `core` 公开 API 提供；应用不提供 UI 配置，只在组件里调 hook（i18n 语言包除外） | 每个应用都要用的横切能力只实现一次；错误页、根布局、页面共享同一套主题、语言与日志 |
| 17 | 页面状态归属 | 不提供页面级 service：业务逻辑一律做成全局 service，页面只消费全局 service，并用自己的 React state 管理纯 UI 状态（弹窗、选中、表单草稿） | service 生命周期只有一条（跟应用走），不引入挂载级实例带来的 StrictMode / 缓存语义分叉；页面保持可独立编写 |
| 18 | client 注入 | client 模块是唯一 import 生成 SDK 的地方，对外只导出绑定好本次实例的函数；`create` 上下文补 `fetch`（`ctx.platform.fetch`），全局配置随装配创建并在可选 `dispose` 里撤销 | 模块级单例 SDK 不支持重复装配；请求出口必须能随宿主替换 |
| 19 | service 读 env | `env` 加进 service 的 `inputs`，`defineService` 声明 `Env` 并参与 `AppEnv` 合并 | env 是注入配置而非宿主能力，三层读法应一致 |
| 20 | 错误运行时 | client 只抛结构化错误；框架直接识别 common 原始错误并翻译，应用 policy 只声明跨页面例外规则 | 展示决策不该写在 transport 或页面；不再增加一层派生错误模型 |
| 21 | 异步查询 | 不新增内核层：`services/cached-fetch` 提供 `CachedFetchService` 基类，service 按需继承 | TTL、并发合并与迟到请求保护可复用，内核契约仍只有 `subscribe` / `snapshot` |
| 22 | store 可选 | 单点持久化直接用 `platform.storage`；需要共享、前缀 / TTL / 命名规范时才封装 store | 不为一次读写强加一个模块 |

> 18–22 是按 notice 试点反馈确认的方向。其中 18 / 19 / 20 已实现（client 的 `ctx.fetch` 输入、service 读 `env`
> 与 `DefinitionEnv` 合并、`defineApp` 的 `runtime.error.policy` 应用级错误策略）；21 由
> `services/cached-fetch` 落地；22 是使用约定，无需额外实现。落地以代码为准。

## 2. 目标与边界

把现有 web module 内核补到能承接 notice console 的规模，同时保持边界：

- **内核负责**：模块依赖图、实例注入、生命周期、释放、HMR 原地更新、路由 DSL 与
  URL 语义。
- **引擎负责**：路由匹配与排名、history、`Link`、search 管道、loader 编排。当前实现是
  `@tanstack/react-router`（`~1.170.x`，以 `packages/web/package.json` 的锁定为准），
  内核只暴露自己的类型与契约。
- **内核负责标准应用的公共能力**：错误边界与 Suspense、`toaster`、主题、i18n、日志
  由内核统一挂载并提供 API（8.5），应用只写配置、调 hook，不各自再接一套 Provider。
- **内核不负责**：HTTP 约定、状态库。前者由业务 client 模块用生成 SDK 或
  `ctx.fetch` 组装，当前不提供内置 `@taicode/common-web/http` 入口；后者由 service
  内部自行选择，内核只认 `subscribe` / `snapshot`。
- **异步查询是工具，不是内核层**：TTL 缓存、同 key 在途去重与迟到请求保护由
  `@taicode/common-web/services` 的 `CachedFetchService` 提供；业务 service 继承它并实现
  `fetch()`，列表分页等模型仍由业务自己声明（6.2）。
- **服务取值靠 props，不靠容器**：页面组件从节点 props 或 `useCore().services` 取
  service 实例，状态订阅走 `useServiceState`；没有 Provider、注册表或全局查找。
- **组件契约在组件侧**：公共业务组件只声明自己需要的 service 接口，业务实现后经 props
  注入（6.5）；组件包不包含业务实现，也不猜测业务的领域模型。
- **不依赖状态库**：内核只认 `subscribe` / `snapshot`；common-web 不再依赖 MobX 等
  状态库，业务可在自己的 service 内部使用（6.1）。
- **URL 语义是内核契约**：路径参数、query、锚点、history 地址的对外行为由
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
| history 地址（宿主 SPA fallback） | 5.6 | 1 |
| `Link`、`navigate`、`back` / `forward` | 5.7 | 1 |
| 应用级守卫、meta 策略、异步取消 | 5.4 | 1.5 |
| 懒加载页面、loading / error / notFound | 5.3 / 5.9 | 1.5 |
| 路由级 `loader` 与页面 head | 5.1 / 5.9 / 5.12 | 1.5 |
| 页面标题、active 状态 | 5.7 / 5.9 | 1 |
| 路由树类型推导、路由作用域 hooks、loader data | 5.13 | 1 |
| HMR 保留父视图 / service / 页面状态 | 5.10 | 1 |
| 全局 service 注入与页面消费（不做页面级 service） | 6 | 2 |
| 错误边界三级回退（本节点 / 祖先 / 应用） | 5.9 / 8.5 | 2 |
| 内置 Suspense（配 `React.lazy`）、内核内部错误边界 | 8.5 | 2 |
| 统一 `toaster`（组件走 `useCore().toaster`，模块走 ctx） | 8.5 | 2 |
| 标准错误运行时（直接识别 common 错误、目录、默认消费与跳转） | 8.5 | 已完成第一版 |
| 异步查询基类（TTL / 同 key 在途去重 / 迟到请求保护，供 service 继承） | 6.2 / `services/cached-fetch` | 已完成 |
| 主题（light / dark / system）与 `useTheme` | 8.5 | 2 |
| i18n（JSON 语言包、按需加载、类型化 `t`）与 `useI18n` | 8.5 | 2 |
| 公共 `logger`（transport 扩展）与错误日志下载入口 | 8.5 | 2 |

## 4. 缺口与方案对照

| # | 缺口 | 方案 |
| --- | --- | --- |
| 1 | 只有扁平 hash 路由，缺参数/search/嵌套/守卫/重定向/locale | 路由 v2：路由树 + 参数 + search + 守卫 + history 地址 |
| 2 | 页面拿不到路由参数/search | 路由组件按节点声明接收 `params` / `search` / `data` props，任意后代用 `useCore()` 取 core；另有 `useRoutePath` / `useRouteMatch` |
| 3 | 没有路由级鉴权 | 应用级 `guards` + 节点 `meta`，集中声明策略 |
| 4 | client 层无拦截器/错误归一化 | 由业务 client 模块封装，框架提供 `ctx.fetch`；不提供内置 http 入口 |
| 5 | service 与 React 没有统一订阅契约 | service 实现 `subscribe` / `snapshot`，组件用 `useServiceState`（`useSyncExternalStore`）；不引入 Provider / 注册表 |
| 6 | 页面私有状态没有归属约定 | 明确**不做**页面级 service（6.4）：业务一律做成全局 service，页面只消费全局 service + 自己的 React UI 状态；不提供 `useLocalService` |
| 7 | Provider/i18n/theme 无法共享 | 内核自动挂载主题 / i18n Provider，并导出 `useTheme` / `useI18n`（8.5）；其余全局实例做成 service/client；布局与页面通过 `useCore()` 读取 `env`；root 出口兜底 |
| 8 | loading/error/notFound 文案硬编码 | 内核内置兜底页 + 路由级覆盖 |
| 9 | 启动失败只 reject | 首屏 beforeLoad / loader 的错误记进 `handle.startupErrors`；页面照常由错误边界渲染 |
| 10 | service 名与 ctx 键绑定 | 可选 `key`（低优先级，阶段 3） |
| 11 | hash/query 语义交给具体路由实现 | 内核定义 URL 契约（5.6），地址形态固定 history，配语义测试 |
| 12 | 取数、head、鉴权都绑在浏览器，SSR 无落点 | 路由补 `loader` / `head`，守卫补请求上下文；`renderApp` 用内存 history 按 URL 装配并输出 HTML（5.12 / 8.4） |
| 13 | 类型靠手写；页面拿不到 params/search/data；导航目标不校验；v1/v2 两套路由模型并存 | 路由树类型推导链：元组保留 + `RouteEntries` + 节点 props + core context + 类型化导航（5.13） |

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

`AppPageRoute` / `AppGroupRoute` / `AppRedirectRoute` 是**声明类型**：
`defineRoute` 的返回值保留 `Path` / `Children` / `Search` / `Data` / `Uses` 泛型，
`RouteEntries`（5.13.2）从这里推导 fullPath、参数、search 与 loader 数据。

路由数组、编译计划与引擎里存放的是**擦除后的存储类型**：

```ts
/** 与声明类型同形，但 search / loader 的具体泛型已擦除为 unknown */
export interface AppTreePageRoute { /* path: string; search?: SearchSchema<unknown>; loader?: unknown; ... */ }
export interface AppTreeGroupRoute { /* 同上 */ }
export interface AppTreeRedirectRoute { /* 同上 */ }

/** 树、内部路由计划与运行期使用的联合 */
export type AppRoute = AppTreePageRoute | AppTreeGroupRoute | AppTreeRedirectRoute

export type SearchRecord = Record<string, string | string[]>

/**
 * 路由组件收到的本节点数据：由本节点的 `path` / `search` / `loader` 自动推导。
 * 有子路由时额外收到 `children`，自己决定包在哪（5.3）。
 */
export interface RouteComponentProps<
  Path extends string = string,
  Search = SearchRecord,
  Data = undefined,
> {
  readonly params: Readonly<RouteParams<Path>>
  readonly search: Search
  readonly data: Data
  readonly children?: ReactNode
}

export type RouteComponent<Path, Search, Data> =
  (props: RouteComponentProps<Path, Search, Data>) => ReactNode

/** React.lazy / memo / forwardRef 等组件对象 */
export type RouteExoticComponent<Path, Search, Data> =
  ExoticComponent<RouteComponentProps<Path, Search, Data>>

export type RouteComponentType<Path, Search, Data> =
  | RouteComponent<Path, Search, Data>
  | RouteExoticComponent<Path, Search, Data>

export interface RouteBase<
  Path extends string = string,
  Search = SearchRecord,
  Data = undefined,
  Uses extends readonly ServiceModule[] = readonly ServiceModule[],
> {
  /** 顶层以 / 开头；子路由是相对路径；'' 表示 index */
  readonly path: Path
  /** 路由配置：应用级守卫读取它决定行为；root → leaf 合并，同名键就近覆盖 */
  readonly meta?: RouteMeta
  /** 文档 head：root → leaf 合并；客户端由内核同步，SSR 由宿主拼进 HTML */
  readonly head?: RouteHead
  /**
   * 路由级取数：只服务本节点，结果不向子级继承。
   * 链上 loader 并行执行，全部完成后才提交渲染；子级需要父级数据走 React Context 或完整路径。
   */
  readonly loader?: RouteLoader<Uses, Data, RouteParams<Path>, Search>
  readonly error?: RouteErrorComponent
  readonly notFound?: RouteNotFoundComponent
}

export interface RouteHead {
  /** 覆盖节点 title */
  readonly title?: string
  readonly description?: string
  readonly meta?: ReadonlyArray<{
    readonly name?: string
    readonly property?: string
    readonly content: string
  }>
}

export interface RouteLoaderContext<
  Uses extends readonly ServiceModule[] = readonly ServiceModule[],
  Params extends object = Record<string, string | undefined>,
  Search = SearchRecord,
> {
  /** 本节点自己的路径参数；不含祖先参数 */
  readonly params: Readonly<Params>
  /** 本节点自己的 search；不继承父级 */
  readonly search: Search
  readonly services: ViewOf<Uses, 'service'>
  /** 仅 SSR 时存在，用于读 cookie / header */
  readonly request?: RequestContext
  readonly signal: AbortSignal
}

export interface RouteLoaderDefinition<
  Uses extends readonly ServiceModule[] = readonly ServiceModule[],
  Data = unknown,
  Params extends object = Record<string, string | undefined>,
  Search = SearchRecord,
> {
  /** 依赖的 service 模块；没有依赖时省略 */
  readonly uses?: Uses
  readonly load: (context: RouteLoaderContext<Uses, Params, Search>) => Data | Promise<Data>
}

export type RouteLoader<
  Uses extends readonly ServiceModule[] = readonly ServiceModule[],
  Data = unknown,
  Params extends object = Record<string, string | undefined>,
  Search = SearchRecord,
> =
  | RouteLoaderDefinition<Uses, Data, Params, Search>
  | ((context: RouteLoaderContext<Uses, Params, Search>) => Data | Promise<Data>)

export interface RouteRedirectContext<
  Params extends object = Record<string, string | undefined>,
  Search = unknown,
> {
  /** 规范化后的实际 URL path */
  readonly path: string
  readonly params: Readonly<Params>
  /** 原始 query；不经过任何 search schema */
  readonly rawSearch: SearchInput
  readonly search: Search
  readonly hash: string
}

export type RouteRedirect<Params extends object = Record<string, string | undefined>, Search = unknown> =
  | string
  | ((context: RouteRedirectContext<Params, Search>) => string)

export interface AppPageRoute<
  Path extends string = string,
  Children extends readonly AppRoute[] = readonly AppRoute[],
  Search = SearchRecord,
  Data = undefined,
  Uses extends readonly ServiceModule[] = readonly ServiceModule[],
> extends RouteBase<Path, Search, Data, Uses> {
  readonly title: string
  /** 该路径的组件；params / search / data 由本节点注入，有 children 时同时收到路由出口（5.3） */
  readonly component: RouteComponentType<Path, Search, Data>
  /** 元组原样保留，只用于推 fullPath 与导航；不推导祖先数据（5.13.2） */
  readonly children: Children
  /** 只由本节点的 component 消费；子路由不继承 */
  readonly search?: SearchSchema<Search>
  /** 守卫执行与页面 chunk 加载时的占位 */
  readonly loading?: ReactNode
}

export interface AppGroupRoute<
  Path extends string = string,
  Children extends readonly AppRoute[] = readonly AppRoute[],
  Search = SearchRecord,
  Data = undefined,
  Uses extends readonly ServiceModule[] = readonly ServiceModule[],
> extends RouteBase<Path, Search, Data, Uses> {
  readonly title?: string
  readonly component?: never
  /** 元组原样保留，只用于推 fullPath 与导航；不推导祖先数据（5.13.2） */
  readonly children: Children
  /** 没有组件时通常只给守卫读；子路由不继承 */
  readonly search?: SearchSchema<Search>
}

export interface AppRedirectRoute<Path extends string = string> extends RouteBase<Path> {
  readonly title: string
  readonly redirect: RouteRedirect<RouteParams<Path>, unknown>
  readonly component?: never
  readonly children?: never
  readonly search?: never
  readonly loader?: never
}
```

`defineRoute` 的输入类型与运行时形状分开，输入保留 `path` 字面量：

```ts
export interface AppPageRouteInput<
  Path extends string = string,
  Children extends readonly AppRoute[] = readonly AppRoute[],
  Search = SearchRecord,
  Data = undefined,
  Uses extends readonly ServiceModule[] = readonly ServiceModule[],
> {
  readonly path: Path
  readonly title: string
  /** props 与 path / search / loader 共用泛型；内联箭头靠上下文类型，单独声明的组件标注 `RouteComponentProps` */
  readonly component: RouteComponent<Path, Search, Data>
  /** 带 children 即布局：组件接收 children，自己决定包在哪（5.3） */
  readonly children?: Children
  readonly meta?: RouteMeta
  readonly head?: RouteHead
  readonly loader?: RouteLoader<Uses, Data, RouteParams<Path>, Search>
  readonly search?: SearchSchema<Search>
  readonly loading?: ReactNode
  readonly error?: RouteErrorComponent
  readonly notFound?: RouteNotFoundComponent
}

export interface AppGroupRouteInput<
  Path extends string = string,
  Children extends readonly AppRoute[] = readonly AppRoute[],
  Search = SearchRecord,
  Data = undefined,
  Uses extends readonly ServiceModule[] = readonly ServiceModule[],
> {
  readonly path: Path
  readonly title?: string
  readonly component?: never
  readonly meta?: RouteMeta
  readonly head?: RouteHead
  readonly loader?: RouteLoader<Uses, Data, RouteParams<Path>, Search>
  readonly children: Children
  readonly search?: SearchSchema<Search>
  readonly error?: RouteErrorComponent
  readonly notFound?: RouteNotFoundComponent
}

export interface AppRedirectRouteInput<Path extends string = string> {
  readonly path: Path
  readonly title: string
  readonly redirect: RouteRedirect<RouteParams<Path>, unknown>
  readonly meta?: RouteMeta
  readonly head?: RouteHead
  readonly error?: RouteErrorComponent
  readonly notFound?: RouteNotFoundComponent
}

/** 页面：有自己组件的路由；带 children 时就是布局 */
export function defineRoute<
  const Path extends string,
  const Children extends readonly AppRoute[] = [],
  Search = SearchRecord,
  Data = undefined,
  const Uses extends readonly ServiceModule[] = readonly ServiceModule[],
>(
  definition: AppPageRouteInput<Path, Children, Search, Data, Uses>,
): AppPageRoute<Path, Children, Search, Data, Uses>

/** 页面：React.lazy / memo / forwardRef 等组件对象 */
export function defineRoute<
  const Path extends string,
  const Children extends readonly AppRoute[] = [],
  Search = SearchRecord,
  Data = undefined,
  const Uses extends readonly ServiceModule[] = readonly ServiceModule[],
>(
  definition: AppExoticPageRouteInput<Path, Children, Search, Data, Uses>,
): AppPageRoute<Path, Children, Search, Data, Uses>

/** 纯分组：没有自己的视图，只把 children 渲染下去 */
export function defineRoute<
  const Path extends string,
  const Children extends readonly AppRoute[],
  Search = SearchRecord,
  Data = undefined,
  const Uses extends readonly ServiceModule[] = readonly ServiceModule[],
>(
  definition: AppGroupRouteInput<Path, Children, Search, Data, Uses>,
): AppGroupRoute<Path, Children, Search, Data, Uses>

export function defineRoute<const Path extends string>(
  definition: AppRedirectRouteInput<Path>,
): AppRedirectRoute<Path>
```

路由树就是 `defineRoute` 返回值的普通数组，没有额外的 `defineRoutes` 包装：

```ts
export const routes = [
  defineRoute({
    path: '/',
    title: '蓄能',
    component: UserWorkspaceRoute,
    children: [
      defineRoute({ path: 'activity', title: '活动', component: ActivityPage }),
      defineRoute({ path: 'projects', title: '项目', component: ProjectsPage }),
    ],
  }),
  defineRoute({
    path: '/manage',
    title: '管理',
    component: DashboardRoute,
    children: [
      defineRoute({ path: 'users', title: '用户', component: UsersPage }),
      defineRoute({
        path: 'users/detail',
        title: '用户详情',
        search: userDetailSearch,
        component: UserDetailPage,
      }),
    ],
  }),
]

const app = defineApp({ modules: { routes } })
```

每个 `defineRoute` 的返回值都带着自己的字面量与泛型；`defineApp` 与内部路由规划器按
`readonly AppRoute[]` 接收，`RouteEntries` 从元素类型推导，不需要再保留外层元组。

类型推导的边界：

- 节点自己的 `Params` 由自己的 `path` 字面量推导。例如 locale 包装节点
  `RouteParams<'/:locale?'>` 得到 `{ locale?: string }`。节点只消费这份自己的参数；
  祖先参数不合并，需要时由父级组件通过 React Context 提供（5.3 / 5.13.4）。
- `Search` 由本节点 `search` 的泛型推导；没有声明时默认是
  `Record<string, string | string[]>`（`SearchRecord`），不继承父级。
- `Data` 由本节点 `loader` 的返回类型推导；没有声明时是 `undefined`，不沿用祖先结果。
  组件的 `data` prop 只取本节点的 `RouteDataOf`（5.13.5）。
- `component` 的 props 与本节点的 `path` / `search` / `loader` 共用同一组泛型：内联箭头
  直接得到上下文类型，单独声明或懒加载的组件可以标注 `RouteComponentProps`；两边不
  一致时在 `component` 处报错（5.13.4）。有 `children` 时组件接收 `children`，自己决定
  包在哪。内核的类型边界停在 route，组件不是模块，也没有模块生命周期。
- `meta` 是声明式的策略数据，不承载函数；应用级守卫读取它（5.4），页面也能通过
  `useRouteMatch().meta` 读取。`meta` / `head` 的合并属于应用级组合，不受
  “谁定义谁消费”的参数 / search / data 规则影响。
- `head` 同为声明式数据；需要随数据变化的标题走 `loader` 结果，不在组件里改 head。
- `loader` 上下文只包含本节点的 `params` / `search` / `services` / `request` /
  `signal`，`uses` 只接受 service 模块；不读取 `meta`，也没有 `parent`。子级 loader
  需要父级参数时，把该路由的 `path` 写成完整路径；需要父级数据时，由父级 loader
  取数后通过渲染期 Context 给页面，或使用共享 service（5.13.5）。

约束：

- 顶层 `path` 必须以 `/` 开头；子路由一般写相对路径，也可以写以父路径开头的完整路径
  （`/manage` 下的 `/manage/users`）；不在父路径之下的绝对子路径在装配期报错。
- 用户态在 `/` 下，管理态在 `/manage/*` 下；两棵路由树使用不同页面壳。业务实体 ID
  不进入 path，详情和动态上下文使用静态子路径 + typed search，例如
  `/manage/users/detail?userId=42`。path 参数只用于 locale、公开稳定 slug 等全局
  URL 结构。完整规则见 `product/specs/web-route-architecture.md`。
- 顶层 `path: '/'` 是合法的根节点；有 `component` 时它就是站点首页。
- 带 `component` 的节点不接受空路径子路由：它自己的组件就是该路径的页面，子路由只在
  更深一层匹配。唯一的例外是**没有 `component` 的分组**可以用 `path: ''` 声明它自己这条
  路径的视图——典型场景是 `/:locale?` 这类只做包装、本身没有 UI 的分组
  （见 5.4 的示例）。
- 页面与重定向必须有 `title`；纯分组可以省略。
- 完整路径模式（含参数占位）是路由身份，重复直接报错。
- 重定向目标字符串可以自带 `?query` / `#hash`；需要结构化参数时在函数里自行序列化。
- 组件链可以任意层；没有 `component` 的节点直接渲染 `children`（`PassThroughView` 的
  语义）。每个组件只通过 props 消费它所在节点的 params / search / data，不读取子路由的
  数据；需要 core 里的其它东西时用 `useCore()`。
- `loader` 只取首屏必需数据；常规页面数据仍走 service，避免两套缓存。链上 loader
  并行执行，各自拿本节点的上下文，结果不向子级继承；失败进入错误槽。
- `head` 与 `meta` 一样从根到叶合并；`head.title` 优先于节点 `title`，叶子就近覆盖。

示例：

```tsx
const manageRoute = defineRoute({
  path: '/manage',
  title: '管理',
  component: DashboardView,   // 渲染 /manage 的内容，并把子路由作为 children
  access: 'authenticated',
  children: [
    defineRoute({
      path: 'global-variables',
      title: '全局变量',
      component: GlobalVariablesPage,
      search: globalVariableSearch,
    }),
    defineRoute({ path: 'records', title: '记录', component: RecordsPage }),
  ],
})
```

### 5.2 路径语法与匹配

段类型：

- 静态段：`global-variables`
- 参数段：`:id`
- 可选参数段：`:locale?`，可在任意位置；同一路径模式里最多一个
- 通配段：`*`，只允许出现在最后一段，匹配剩余所有段

参数段是引擎能力，不等于默认的 Web 信息架构。新业务只允许把 locale、公开稳定 slug
等全局 URL 结构写进 path；实体主键与运行上下文进入 typed search（5.6）。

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
   `path`（5.13），完整参数只给应用级守卫 / 布局。
7. `search` 不参与匹配，只参与解析。

运行期向应用暴露的是只读匹配视图：

```ts
export interface RouteMatchBase {
  readonly kind: 'page'
  readonly path: string
  /** 命中的路由模式，例如 `/projects/:projectId/reports/:id` */
  readonly pattern: string
  /** 当前地址，含 query 与锚点 */
  readonly href: string
  readonly chain: readonly AppRoute[]
  readonly leaf: AppTreePageRoute
  readonly meta: Readonly<RouteMeta>
  readonly access?: Access
  readonly params: Readonly<Record<string, string | undefined>>
  readonly rawSearch: SearchInput
  readonly search: unknown
  readonly hash: string
}

export interface RouteMatchView extends RouteMatchBase {
  /** 根 → 叶子的完整路径与展示元数据 */
  readonly trail: readonly RouteMatchTrailEntry[]
  readonly head?: RouteHead
  /** 叶子 search 解析失败时的错误；解析成功时不存在 */
  readonly searchError?: unknown
}

/** 导航摘要：只含无需参数即可导航的叶子，供布局的导航使用 */
export interface RouteSummary {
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

每个路由节点最多有一个组件（`RouteComponent`），**不向业务引入 `Outlet`**（引擎内部
映射成 `Outlet`，见 5.12）。有子路由的组件接收 `children`，自己决定把它放在哪：
`({ children }) => <aside /><main>{children}</main>` 就是 Outlet 的全部语义。

**布局不是独立概念**：带 `children` 的节点就是布局，它同时是自己的页面；没有 `component`
的分组节点只把 `children` 原样渲染下去。组件不知道子路由是谁，也不读取子级数据；自己的
params / search / data 由内核按节点声明作为 props 注入（5.13.4），需要 core 里的 service
或 env 时用 `useCore()`；需要向子级共享时用 React Context（见下）。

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
      access: 'authenticated',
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
   应用级 `params = { locale: 'zh-CN' }`，`access = 'authenticated'`。
   每个节点自己的 params 只含自己的段：locale 是 `{ locale }`，manage 是 `{}`，
   global-variables 是 `{}`。
2. 守卫与 loader 在匹配阶段完成（`beforeLoad` / `loader`），不产生渲染节点；
   提交渲染后，从叶子开始沿链包层：页面 → Suspense → 错误边界 →
   依次套 `manage`、locale 的组件。
3. 根布局也是路由树中的普通布局节点，最终得到（由外向内阅读）：

```
<AppLayout>                          // 根布局路由的 component
  <LocaleView>                       // chain[0].component
    <DashboardView>                  // chain[1].component
      <PageErrorBoundary key="/zh-CN/manage/global-variables">
        <Suspense fallback={叶子 loading ?? 内置 loading}>
          <GlobalVariablesPage />    // chain[2].component
```

- 组件通过 props 收到自己节点的 params / search / data（有子路由时还有 `children`），
  不知道子路由是谁，也不读取子级数据。需要向子级共享自己的 params / data 时，用 React
  Context 包住 `children`。
- `/manage` 这个路径自己的视图就是 `dashboardView`，不再需要 `path: ''` 的子路由：
  一个节点一条路径，一个路径一个组件。
- 分组节点（没有 `component`）编译成不带元素的分组，只承载 `title` / `meta` / `search`
  与子级的装配。

#### 跨层传递：React Context

路由参数、search 与 loader data 都只属于定义它的节点，不向下继承。父级节点需要把
自己的值给子级时，在渲染期用 React Context：

```tsx
const ProjectContext = createContext<{ projectId: string } | null>(null)

/** 父节点：props 里的 projectId 就是它自己路径上的参数 */
export function ProjectView({ projectId, children }: RouteComponentProps<'/projects/:projectId'>): ReactElement {
  return (
    <ProjectContext.Provider value={{ projectId }}>
      {children}
    </ProjectContext.Provider>
  )
}

/** 子节点：id 是自己的；projectId 来自父节点的 Context */
export function RecordsPage({ id }: RouteComponentProps<'records/:id'>): ReactElement {
  const { projectId } = useProjectContext()
  return <RecordsList projectId={projectId} id={id} />
}
```

`params` 的类型来自**节点自己的那一段** `path`：父节点是 `/projects/:projectId`，只看到
`projectId`；子节点是 `records/:id`，只看到 `id`。子级需要父级参数时，要么走 Context，
要么把自己的 `path` 写成完整路径，让 props 直接包含它。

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
| 同一叶子不同实体 query（`?userId=1` → `?userId=2`） | 保留 | 保留 | 保留（hooks 更新） |
| 只改 query | 保留 | 保留 | 保留（hooks 更新） |
| 只改锚点 | 保留 | 保留 | 保留 |
| 修改叶子文件（HMR） | 保留 | 保留 | 重新挂载 |
| 修改中间节点文件（HMR） | 保留 | 重新挂载 | 重新挂载 |

同一叶子内切换参数不会重新挂载页面；需要按参数重置内部状态时，把参数放进
`useEffect` 依赖，或在页面组件内部用它做 key。

#### 守卫的位置

守卫编译进引擎的 `beforeLoad`（5.4 / 5.12），不产生渲染节点：

- 守卫与 loader 完成前导航不提交，URL 保持不变；等待期间引擎在命中位置渲染
  `pendingComponent`（叶子的 `loading` ?? 内核内置 loading），外层组件保持挂载。
- 不会出现「外层视图先渲染、页面后判权」的中间态；中间节点只应渲染 chrome 与自己的
  loader 数据，不要读取子页面数据，鉴权一律放在守卫里。

其它约定：

- 页面错误边界按**完整路径**建 key，旧页面的错误不会带到新页面。
- 懒加载失败后，`reset()` 通过递增重试 token 重新触发 import，而不是复用失败的 lazy 记录。
- 中间节点组件自身抛错，先交给本节点或最近祖先声明的 `error`，整条链都没有才冒泡到
  内核内置兜底页；根布局 / 根视图的抛错直接由内置兜底页接管。

错误兜底查找顺序：

| 错误来源 | 兜底 |
| --- | --- |
| 页面渲染抛错 | 本节点 `error` ?? 链上最近的 `error` ?? 内核内置兜底页 |
| 守卫抛错 | 同页面渲染错误（错误显示在外层视图内） |
| search 解析抛错 | 同页面渲染错误 |
| 中间节点组件抛错 | 本节点 `error` ?? 链上最近祖先 `error` ?? 内核内置兜底页 |
| 根布局 / 根视图抛错 | 内核内置兜底页 |
| 懒加载 chunk 失败 | 同页面渲染错误，`reset()` 重新加载 |

### 5.4 守卫

守卫是**应用级**的，像 server 的 plugin：在 `defineApp` 注册一次，每次导航按注册
顺序执行，读取匹配结果和节点 `meta` 决定是否放行。路由节点上不再挂守卫函数，
只保留声明式的 `meta`。

这样鉴权策略集中在一处，新增路由不会因为忘记挂守卫而漏掉；代价是每次导航都会跑一遍，
所以守卫必须便宜，并用 `meta` 尽早短路。需要页面数据时仍由页面自己的 service 取，
不要放进守卫。守卫是应用级消费者：它读完整 `match.params`，但不继承路由节点的
search / data，也不依赖 React Context（5.13.5）。

```ts
export interface RouteMeta {
  /** 业务自定义策略数据；root → leaf 合并，同名键就近覆盖 */
}

// 业务可以在自己的模块里扩展 meta 字段：
// declare module '@taicode/common-web/core' {
//   interface RouteMeta { readonly feature?: string }
// }

// 权限不是 meta：路由用一等字段 access 声明
// access: 'authenticated'
// access: 'notice:sendNotice'
// access: ['authenticated', 'notice:sendNotice']   // AND
// access: { anyOf: ['notice:read', 'notice:write'] } // OR

export type GuardResult =
  | void
  | string
  | {
      readonly to: string
      readonly search?: unknown
      readonly hash?: string
      readonly replace?: boolean
    }

export interface GuardContext<Uses extends readonly ServiceModule[] = []> {
  /** 即将进入的叶子页面：path / params / search / hash / meta / access 都在这里 */
  readonly match: RouteGuardMatch
  readonly services: ViewOf<Uses, 'service'>
  /** 应用级 `modules.auth` 的同一实例；未配置时省略 */
  readonly auth?: AuthService
  /** 仅 SSR 时存在；鉴权读 cookie，不读 localStorage */
  readonly request?: RequestContext
  readonly signal: AbortSignal
}

export interface RequestContext {
  readonly url: URL
  readonly headers: Readonly<Record<string, string | undefined>>
  readonly cookies: Readonly<Record<string, string | undefined>>
  readonly signal: AbortSignal
}

export interface AuthState<User = unknown> {
  readonly ready: boolean
  readonly loading: boolean
  readonly user: User | null
  readonly authenticated: boolean
}

export interface SigninTicket {
  readonly ticket: string
  readonly signinUrl: string
  readonly expiredTime: string | Date
}

export interface SigninCheckResult {
  readonly status: 'Pending' | 'Finished' | 'Expired' | 'Cancelled'
  readonly token?: string
}

export interface SigninState {
  readonly ready: boolean
  readonly dialogStatus: 'idle' | 'opening' | 'waiting' | 'success' | 'error' | 'cancelled' | 'expired'
  readonly ticket: SigninTicket | null
  readonly check: SigninCheckResult | null
  readonly errorMessage: string
  readonly pollCount: number
  readonly lastCheckedAt: number | null
  readonly nextCheckAt: number | null
  readonly lastCheckError: string
}

export interface SigninService extends StateSource<SigninState> {
  readonly ready: boolean
  readonly signinUrl: string | null
  readonly isDialogOpen: boolean
  init(): Promise<void>
  start(): Promise<string | null>
  closeDialog(): Promise<void>
  cancel(): Promise<void>
}

export interface AuthService<User = unknown> extends StateSource<AuthState<User>> {
  readonly ready: boolean
  readonly loading: boolean
  readonly user: User | null
  readonly authenticated: boolean
  /** 当前用户是否应看到管理后台入口；共享用户菜单只消费这个结果 */
  readonly hasManagePermission?: boolean
  /** 票据登录流程由 auth service 持有；不使用票据登录时可以为空 */
  readonly signin?: SigninService | null
  /** 加载登录态与权限快照；默认复用 TTL 缓存与在途请求 */
  load(force?: boolean): Promise<void>
  /** 强制刷新登录态与权限快照 */
  refresh(): Promise<void>
  /** 清空用户与权限；登录用户切换或退出时调用 */
  reset(): void
  /** 撤销远端会话并清空本地快照；内核统一编排 */
  signOut(): Promise<void>
  /** 同步判断权限表达式；快照未就绪时只有 'public' 为真 */
  allows(access: Access): boolean
  /** 是否拥有任意一个规范化操作键（`service:operationId`） */
  allowsAny(operations: readonly OperationKey[]): boolean
  /**
   * 统一处理登录态与权限：按需加载快照后返回决定。
   * 路由守卫、菜单和组件都消费这个接口，不各自解释 authenticated / allows。
   */
  authorize(access: Access): Promise<'allowed' | 'unauthenticated' | 'denied'>
}

/** 应用侧只提供最小协议；缓存、并发、轮询、持久化和生命周期由内核负责。 */
export interface AuthProvider<
  Uses extends readonly (StoreModule | ClientModule | ServiceModule)[] = [],
  Env extends object = object,
  User = unknown,
> {
  loadSession(ctx: ServiceContextFor<Uses, Env>): Promise<AuthSnapshot<User>>
  revokeSession?(ctx: ServiceContextFor<Uses, Env>): Promise<void>
  requestTicket?(ctx: ServiceContextFor<Uses, Env>): Promise<SigninTicket>
  inspectTicket?(ctx: ServiceContextFor<Uses, Env>, ticket: string): Promise<SigninCheckResult>
}

export interface AuthConfig<
  Uses extends readonly (StoreModule | ClientModule | ServiceModule)[] = [],
  Env extends object = object,
  User = unknown,
> {
  readonly uses?: Uses
  readonly provider: AuthProvider<Uses, Env, User>
}

export type Access =
  | 'public'
  | 'authenticated'
  | OperationKey
  | readonly Access[]                     // AND
  | { readonly anyOf: readonly Access[] } // OR

/** 权限键必须同时包含 service 与 operationId */
export type OperationKey = `${string}:${string}`

export type GuardFunction<Uses extends readonly ServiceModule[] = []> =
  (context: GuardContext<Uses>) => GuardResult | Promise<GuardResult>

export interface GuardDefinition<Uses extends readonly ServiceModule[] = []> {
  readonly uses: Uses
  /** SSR 时是否执行；默认 run。skip 只用于依赖浏览器的非鉴权逻辑 */
  readonly server?: 'run' | 'skip'
  readonly run: GuardFunction<Uses>
}

export type Guard = GuardFunction | GuardDefinition

export function defineGuard<Uses extends readonly ServiceModule[] = []>(definition: {
  readonly uses?: Uses
  readonly server?: 'run' | 'skip'
  readonly run: GuardFunction<Uses>
}): GuardDefinition<Uses>
```

注册与路由配置：

```tsx
const validateLocale = defineGuard({
  uses: [i18n],
  run: ({ match, services }) => {
    const locale = match.params.locale ?? defaultLocale
    if (!supportedLocales.includes(locale)) return { to: `/${defaultLocale}`, replace: true }
    services.i18n.setLanguage(locale)
  },
})

// auth/config.ts：最小协议适配器，不经过 defineService
export const auth = defineAuth({
  uses: [accountClient] as const,
  provider: {
    async loadSession({ clients }) {
      const [profile, permissions] = await Promise.all([
        getSelfUserProfile({ client: clients.account }),
        getSelfUserPermissionApi({ client: clients.account }),
      ])
      return {
        user: profile.data?.data ?? null,
        permissions: permissions.data?.data?.apis ?? [],
      }
    },
    async requestTicket({ clients }) {
      const response = await applyCrossAuth({ client: clients.account })
      if (response.data === undefined) throw new Error('申请登录票据失败')
      return response.data.data
    },
    async inspectTicket({ clients }, ticket) {
      const response = await checkCrossAuth({
        client: clients.account,
        path: { ticketId: ticket },
      })
      if (response.data === undefined) throw new Error('查询登录票据失败')
      const { status, token } = response.data.data
      return {
        status: status === 'Applied' ? 'Pending' : status,
        token,
      }
    },
  },
})

export const app = defineApp({
  modules: {
    auth,
    clients: [accountClient],
    guards: [validateLocale],
    services: [i18n],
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
            access: 'authenticated',
            children: [
              defineRoute({
                path: 'global-variables',
                title: '全局变量',
                component: globalVariablesPage,
                access: 'global-variable:read',
              }),
            ],
          }),
        ],
      }),
    ],
  },
})
```

`modules.auth` 是一份 `defineAuth({ uses?, provider })` 声明的最小协议配置，不接受
`defineService` 产物；provider 只提供 `loadSession`、可选 `revokeSession`，以及成对的
`requestTicket` / `inspectTicket`。内核只在内部把它编译成固定名为 `auth` 的隐藏 service，
负责缓存、并发加载、权限索引、登录轮询、持久化、预加载、退出清理和生命周期，把登录态、
当前用户和接口权限一起提升为应用级上下文。内核启动时执行 `load()`，随后通过
`useAuth<typeof app>()` 注入布局、页面与全部后代组件；`useCore()` 不暴露 auth / error
这类内核运行态，组件只通过对应的标准 hook 消费。

Web 端沿用服务端的边界：登录、当前用户和权限不拆成几个 store，也不在路由或组件里
各存一份；它们统一由 auth service 提供，形成应用内唯一事实来源。路由守卫、侧栏菜单
和 `PermissionGuard` 都调用同一个 `auth.authorize()` 或权限 hook，不直接拼接
`authenticated` 与 `allows`。

`features/signin` 只公开 `useSignin()`。根运行时在 `auth.signin` 存在时自动挂载唯一的
`SigninDialog`；票据申请、轮询、页面刷新恢复与弹窗状态都由 auth 域负责，登录成功后
auth service 强制刷新用户和权限快照。业务外壳不得再渲染登录弹窗或包一层 Provider。

管理后台入口同样收口在 auth service：`hasManagePermission` 是唯一判定，内核默认实现为
「权限快照中存在任意一个 `Allow` 且 `operationId` 含独立 `Any` 段的操作」，
不按 service 过滤、不需要配置；业务只在需要补充非 `Any` 入口（例如权限目录、系统配置）
时覆盖。`UserMenu` 已内置管理入口与 `useManageEntryVisible`，命中后在退出登录之前
渲染固定文案与 `/manage` 跳转。入口实现只存在于 common 内部，不导出单独子路径或
组件，也不接收 icon / label /
href 或业务菜单配置。

权限键统一是 `service:operationId`（`OperationKey`），不能只凭 `operationId` 判断：
不同服务可能定义同名操作。`hasManagePermission` 只用于“是否显示管理入口”的推断；
接口、路由和按钮的精确授权仍使用 `allows()` / `authorize()` / `PermissionGuard` 与明确
的操作键。

内核内部使用统一的 auth service 实现上述状态；实现类不从公开入口导出。
具体应用的登录、注册、资料更新等业务动作放在普通 service 中，页面在动作成功后调用
`auth.refresh()`；会话状态本身只由 `useAuth<typeof app>()` 暴露。

业务守卫按声明顺序先执行，内核随后自动处理路由 `access`：

- 登录态与权限统一交给 `auth.authorize()`；应用级 guard 可以在自动 access 守卫之前
  消费同一份结果并自行映射导航，业务不重复解释权限快照
- 没有应用级 guard 接管时，`unauthenticated` 在命中位置渲染内核内置「需要登录」页，
  `denied` 渲染内置「无权限」页
- 内置页在布局出口内渲染，外壳与侧栏保留；被拦截页面的 loader 不会执行
- provider 声明票据协议时，内置「需要登录」页自动拉起票据登录，登录成功后内核自动
  重试被拦截的路由；用户取消后不会反复弹出。没有额外开关
- 未声明 `access` 或 `access: 'public'` 视为不要求登录与权限
- 路由链上的 `access` 按 AND 叠加：父级声明对全部子路由生效，没有关闭父级权限的逃生口

默认复用启动时的快照与 TTL 缓存；需要强制更新时显式调用 `auth.refresh()`。

组件侧直接使用 core 里的同一实例：

```tsx
import {
  PermissionGuard,
  useAuth,
  usePermissions,
} from '@taicode/common-web/core'

function SignOutButton() {
  const auth = useAuth<typeof app>()
  return <button type="button" onClick={() => void auth.signOut()}>退出</button>
}

function PublishButton() {
  const { allows, loaded } = usePermissions()
  return <button disabled={!loaded || !allows('notice:sendNotice')}>发布</button>
}

function AdminEntry() {
  // 管理入口由 auth 统一判定；用户菜单组件已内置，这里演示裸用法
  const auth = useAuth<typeof app>()
  return auth.hasManagePermission ? <a href="/manage">管理后台</a> : null
}

<PermissionGuard
  access={['account:listAnyUserApiKey', 'account:listAnyUserSecret']}
  fallback={<span>无权限</span>}
>
  <CredentialsPanel />
</PermissionGuard>

// mode="disable"：保留按钮但置灰禁用，适合「看得到但点不了」的操作
<PermissionGuard access="notice:sendNotice" mode="disable">
  <Button>发布</Button>
</PermissionGuard>
```

`PermissionGuard` 在快照加载期间默认不渲染 children，避免受保护 UI 闪现；
无权时默认隐藏（`mode="hide"`，可渲染 `fallback`），`mode="disable"` 时给单一子元素
注入 `disabled`；路由、菜单、组件都读取同一个 auth service，不存在第二套缓存或权限事实。

SSR 时守卫仍可从 `request` 读 cookie 与 header；客户端为 `undefined`。登录回跳若由
应用级 guard 处理，路径、query 与 hash 都从同一份 `match` 读取，因此同一份规则在客户端
和 SSR 上保持一致。

语义：

- 按 `guards` 的注册顺序执行；返回 `undefined` 放行并继续下一个，返回字符串或 `{ to }`
  立即短路重定向。
- 重定向默认 `replace: true`，可用 `replace: false` 覆盖。
- 抛错进入错误槽，规则见 5.3。
- 所有页面导航都执行；只有命中的叶子节点执行，链上的分组与布局不重复跑。重定向节点
  本身不执行守卫，跳到目标后按目标路由重新执行。
- 引擎会在同一目标上多次调用 `beforeLoad`（首屏 `load`、`RouterProvider` 挂载、
  replace 触发的回调），内核按「叶子 + pathname + search」去重：同一位置只执行一次，
  路径或 search 真正变化才重跑；hash 单独变化不触发。新导航会 `abort` 上一次守卫的
  `signal`，旧结果丢弃。
- 同一匹配下仅 query 变化时页面保持挂载；守卫在 `beforeLoad` 中重跑，耗时短于引擎的
  `defaultPendingMs`（1000ms）时不显示 loading，只有守卫重定向才离开当前页面。
- 首次进入或路径变化时，守卫与 loader 执行期间在命中位置渲染叶子的 `loading`，没有则
  用内核内置 loading；外层组件保持挂载。
- 守卫在页面 chunk 加载**之前**执行，未通过时不会下载页面代码。
- 守卫通过后才提交导航，地址栏此时才变化；重定向直接替换为目标地址。
- `server: 'skip'` 的守卫在 SSR 时跳过、客户端 hydration 后补跑。这类守卫不得承担
  鉴权，也不得决定页面是否渲染；鉴权守卫必须能读 `request` 并在服务端执行。
- `meta` 从根到叶合并，同名键就近覆盖；权限用独立的 `access` 字段，链上按 AND
  叠加，子路由不能关闭父级声明的权限。
- 守卫结果由业务自己缓存；内核不缓存。缓存键至少包含用户与会话版本。
- 配置了 `modules.auth` 时，守卫上下文会拿到同一份 `auth` 实例；需要初始化、游客态或
  入口分流时直接消费它，不要另建 session/account service 复制登录态。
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
内核同时得到 `parse` 与 `serialize`；需要完全自定义时仍可直接实现 `SearchSchema`。

```ts
export type SearchInput = Readonly<
  Record<string, string | number | boolean | readonly string[] | null | undefined>
>

export interface SearchSchema<Search = Record<string, string | string[]>> {
  parse(input: URLSearchParams): Search
  /** 可选：navigate / Link 传入结构化 search 时用它序列化 */
  serialize?(search: Search): SearchInput
}

export interface SearchField<T> {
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
  } = {}>(options?: Options): SearchField<FieldValue<string, Options>>

  number<Options extends {
    readonly default?: number
    readonly optional?: boolean
    readonly integer?: boolean
    readonly min?: number
    readonly max?: number
  } = {}>(options?: Options): SearchField<FieldValue<number, Options>>

  boolean<Options extends {
    readonly default?: boolean
    readonly optional?: boolean
  } = {}>(options?: Options): SearchField<FieldValue<boolean, Options>>

  enum<const Values extends readonly string[], Options extends {
    readonly default?: Values[number]
    readonly optional?: boolean
  } = {}>(values: Values, options?: Options): SearchField<FieldValue<Values[number], Options>>

  list<T, Options extends {
    readonly default?: readonly T[]
    readonly optional?: boolean
  } = {}>(field: SearchField<T>, options?: Options): SearchField<FieldValue<readonly T[], Options>>
}

export type SearchValueOf<Shape extends Record<string, SearchField<any>>> = {
  [K in keyof Shape]: Shape[K] extends SearchField<infer T> ? T : never
}

/** 异构字段表的存在类型；any 只留在这个内部别名里，公开签名不直接出现 */
type AnySearchField = SearchField<any>

export function defineSearch<Shape extends Record<string, AnySearchField>>(
  fields: Shape,
): SearchSchema<SearchValueOf<Shape>> & { readonly fields: Shape }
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

- 任何节点都可以声明 `search`，但只有声明它的节点自己消费（它的组件与 loader）；
  子路由不继承，也不解析父级的 schema。子级需要父级筛选值时，由父级组件通过 React
  Context 提供，或子路由自己声明一份。
- 解析结果是稳定引用：URL 不变时传给组件的 `search` 是同一个对象；返回的是当前节点
  自己的解析结果。
- `search` 改变不会重新挂载页面，只更新 hooks 与守卫。
- 需要 zod 等外部校验时，写一个薄适配实现 `SearchSchema` 即可；内核不绑定具体库。
- 引擎是 TanStack 时（5.12）：路由器级 `parseSearch` 先按 5.6 把 query 解析成通用
  record，路由的 `validateSearch` 再把 record 转成 `URLSearchParams` 交给 `schema.parse`；
  序列化仍在 `navigate` / `Link` 时由内核按 `schema.serialize` 生成，引擎只做管道。

更新 query 的常用写法：

```tsx
function RecordsPage({ search }: RouteComponentProps<'/manage/records', { page: number }>): ReactElement {
  const { router } = useCore()

  return (
    <button onClick={() => { router.navigate(`/manage/records?page=${search.page + 1}`) }}>
      下一页
    </button>
  )
}
```

类型化写法（推荐）：

```tsx
const navigate = useNavigate<typeof routes>()

navigate({ to: '/manage/events', search: { page: 2 } })
navigate({ to: '/manage/events/detail', search: { eventId: event.id }, replace: true })
```

`preserveSearch` / `preserveParams` / `preserveHash` / `scroll` 仍是契约目标，尚未进入
`NavigateOptions`（5.13.9）。

### 5.6 URL 契约

这一节是内核自己的契约，**不跟随底层路由库**。无论以后是否替换匹配/渲染实现，URL 的
解析、序列化和 hook 行为都必须满足这里的约定，并由第 11 节的 URL 语义测试兜底。

内核内部选项（不属于公共 API）：

```ts
export interface RouterOptions {
  readonly plan: readonly RoutePlanNode[]
  readonly services: Readonly<Record<string, unknown>>
  readonly env: object
  readonly guards?: readonly GuardTask[]
  /** 语言包声明；不传时 `t(key, fallback)` 直接返回代码里的兜底文案 */
  readonly i18n?: I18nConfig
  /** SSR / SSG：用内存 history 从该 URL 开始，不读浏览器地址栏；存在即服务端渲染 */
  readonly url?: string
  /** SSR / SSG：透传给守卫与 loader 的请求上下文 */
  readonly request?: RequestContext
}
```

常规用法不直接调 `createRouterRuntime`，而是通过应用入口：浏览器用
`mountApp(app, platform, { container, env })`，SSR / SSG 用
`renderApp(app, platform, { url, env, headers? })`（8.4）。

**当前实现**：浏览器地址策略固定为 history，`defineApp` 不提供配置项；SSR / SSG
一律用内存 history，从调用方给的 URL 开始。两种入口暴露同一套 `router` /
`useRoutePath` / `useRouteMatch` API：

| 入口 | 地址栏形态 | 监听 |
| --- | --- | --- |
| 浏览器 | `/manage/users?page=2#profile` | `popstate` |
| SSR / SSG（memory） | 无地址栏，URL 由 `renderApp` 的 `url` 决定 | 无 |

- 线上地址不带 `#`，宿主必须提供 SPA fallback（把未命中的路径回落到入口 HTML）。
- `basename`、`scrollRestoration`、`focusOnNavigate` 仍是契约目标，**尚未进入
  `RouterOptions`**（P2）。
- URL 规范化：去掉末尾 `/`、路径逐段解码一次、query 保持原始顺序。
- 同一入口只挂一个监听器，router 实例注册/注销，HMR 重建不会累积监听。

**query 约定**（两种入口一致）：

- 解析使用 `URLSearchParams`：`+` 与百分号编码按标准解码；同名键出现多次时收成数组
  （只出现一次时仍是字符串），顺序保留。
- 当前节点没有 `search` 声明时，组件的 `search` prop 是
  `Record<string, string | string[]>`；不会去读父级 schema。
- 序列化规则：目标路由声明了 `search` schema 时按 5.5 的字段规则输出（顺序稳定、
  默认值省略）；没有声明时，`string` / `number` / 布尔按字面量，数组重复同名键，
  `undefined` / `null` 跳过，其余类型抛错（提示显式转字符串）。
- query 不参与路由匹配；改变 query 只重新解析当前节点自己的 search，不重新挂载页面，
  也不重建 router。

**锚点约定**：

- `match.hash` 与 `useRouteMatch()?.hash` 返回解码后的锚点，不含 `#`；没有锚点时为 `''`。
- 只改锚点（路径与 query 不变）走 `replace`，不新增历史记录。
- 跨路径导航且未显式给 `hash` 时，锚点清空；显式给 `hash` 时使用该锚点。

### 5.7 导航、Link、滚动与焦点

```ts
export interface HrefOptions {
  /** 填充 `path` 里的 `:name` 占位；缺必填段抛错，缺 `:name?` 段整段省略 */
  readonly params?: Readonly<Record<string, string | number | undefined>>
  /** 结构化 search；目标节点声明了 schema 时交给它的 serialize */
  readonly search?: unknown
  /** 锚点，不带 `#` */
  readonly hash?: string
}

export interface NavigateOptions extends HrefOptions {
  /** `true` 时替换当前历史记录，不压栈 */
  readonly replace?: boolean
}
```

- `router.href(path, options)` 生成不带 `#` 的地址；不触发导航，
  可用于复制链接、预渲染。
- `router.navigate(path, options)` 命令式导航；`path` 是路由表的路径模式（如
  `/manage/events/detail`），
  `params` 填充占位；`search` 交给目标节点的 schema 序列化，默认值不写进 URL。
- `router.back()` / `router.forward()` 走浏览器历史。
- `<Link to params search hash replace>`：渲染真实 `<a href>`，href 由 `router.href` 生成；
  无修饰键左键点击时 `preventDefault` 后走内核导航。修饰键、中键、`target` 非 `_self`、
  已 `preventDefault` 的点击不拦截，保留浏览器默认行为。
- `useNavigate<typeof routes>()` 返回类型化的 `navigate(target)`，`to` / `params` /
  `search` 从路由树推导（5.13.6）。
- 尚未实现：`preserveSearch` / `preserveParams` / `preserveHash` / `scroll` /
  `focusOnNavigate`；`to` 里的 `?query` / `#hash` 请改用结构化 `search` / `hash`。

Web 信息架构约束：

- 静态 path 负责告诉人和搜索引擎“这是什么页面 / 功能”；实体 ID、版本、run ID 和
  筛选条件进入 target route 的 search schema。浏览器 URL 不照搬服务端接口的
  `/:resourceId` 协议坐标。
- canonical 形式是 `/manage/users/detail?userId=42` 这类“静态功能路径 + 完整语义
  query”，不是 `/manage/users/42`，也不是同一功能同时保留两种路径。
- 每个页面的 search 只由该页面自己声明和消费。面包屑严格按声明的路由 tree 逐级
  展开，每一级链接只带该节点自己 schema 认识的字段；动态标题由 `title` 函数读取
  本节点 loader 的 `data`，页面说明来自 `head.description`。
- 用户态挂在 `/`，管理态挂在 `/manage/*`。用户工作区使用 `WorkspaceLayout`，
  管理端使用 `ManageLayout`；页面不能在自身再嵌套一层壳。

### 5.8 Hooks 与类型

```ts
export interface Router {
  readonly routes: readonly RouteSummary[]
  /** 规范化后的路由 pathname，不含 query / 锚点 */
  current(): string
  /** 当前匹配；未命中时 undefined。同一 URL 下引用稳定 */
  match(): RouteMatchView | undefined
  subscribe(listener: () => void): () => void
  href(path: string, options?: HrefOptions): string
  navigate(path: string, options?: NavigateOptions): void
  back(): void
  forward(): void
}
```

| Hook | 返回 | 说明 |
| --- | --- | --- |
| `useCore<typeof app>()` | `Core<App>` | `env` / `router` / `services` / `toaster`；不订阅 location |
| `useRoutePath()` | `string` | 当前 pathname，不含 query / 锚点；随导航更新 |
| `useRouteMatch()` | `RouteMatchView \| undefined` | 当前匹配；含 `kind` / `path` / `pattern` / `href` / `chain` / `params` / `rawSearch` / `search` / `meta` / `hash` |
| `useRouteMatch().params` | `Record<string, string \| undefined>` | 应用级完整 URL 参数；布局 / guard 用 |

程序化导航优先用 `useNavigate<typeof routes>()`，组件里的链接用 `<Link>`；需要原始
`router` 时走 `useCore().router`，`href` / `navigate` 的运行时形状见 5.7。`Router`
本身不携带 `Routes` 泛型，类型化入口是 `Link` / `useNavigate`（5.13.6）。

`router.match()` 与 `useRouteMatch()` 在同一 URL 下返回稳定引用（可直接作为
`useSyncExternalStore` 的快照）；只有 URL、匹配节点或 loader 数据变化时才重建
match 对象。

路由组件直接通过 props 拿本节点的数据，不需要额外的 route api；core 里的其它东西走
`useCore()`。

| 来源 | 内容 |
| --- | --- |
| `props.params` | 本节点 `path` 推导出的参数；祖先参数不合并 |
| `props.search` | 本节点 `search` 的解析结果；没有声明时是 `SearchRecord` |
| `props.data` | 本节点 `loader` 的结果；没有声明时为 `undefined` |
| `props.children` | 有子路由时的路由出口 |
| `useCore<typeof app>()` | 应用级 `env` / `router`，以及按登记名索引的 `services`；页面只消费 service |

```tsx
export function UserPage({ params, search, data }: RouteComponentProps<
  '/manage/users/detail',
  { userId: string; page: number },
  { user: User }
>): ReactElement {
  const { userId } = search              // search.userId 由 defineSearch 声明
  const settings = useCore<typeof app>().services.settings
  return <UserDetail id={userId} page={search.page} user={data.user} settings={settings} />
}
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
  `RoutePagePath<Routes>` 是其中带 `component` 的部分；一个节点一条路径，不存在分组与
  index 页面共用同一路径的情况。
- `SearchOf<Schema>`：由 `defineSearch` 的返回值取出解析结果类型。
- `RouteComponentProps<Path, Search, Data>`：路由组件 props；单独声明的组件用它可以
  拿到与节点一致的参数、search 与 loader 数据。

业务组件只从 props 读自己节点的数据，没有「按路径取另一个节点的数据」的入口：谁定义，
谁消费。应用级消费者（布局 / 守卫）需要完整 URL 参数时用 `useRouteMatch().params`；
路由之下任意层级的组件都可以用 `useCore<typeof app>().services` 取 service，`env` /
`router` 也在同一个 core 上。

### 5.9 路由出口与兜底页

应用级没有 UI 配置项：loading / notFound / error 用内核内置兜底页，Toaster / 主题 /
i18n Provider 也由内核按默认值挂载。只有路由节点可以覆盖：

```ts
export type RouteErrorComponent = ComponentType<{ error: unknown; reset: () => void }>
export type RouteNotFoundComponent = ComponentType<{ path: string }>

defineRoute({ path: '/boss', component: Boss, loading: <RoutePending />, error: RouteError })
```

- 叶子的 `loading`、链上的 `error` / `notFound` 覆盖内置兜底。
- 主题 Provider 默认 `system`、存储键 `web-theme`；i18n 由 `defineApp({ runtime: { i18n } })`
  声明，Provider 由内核自动挂载，应用只调 hook（8.5）。
- 未命中路径：找已匹配到的最深分组，用它的 `notFound`，否则用内核内置 404。
- 错误：叶子的 `error` → 链上最近的 `error` → 内核内置兜底页。
- 首屏错误：`beforeLoad`（守卫）抛错会让 `engine.load` reject，`loader` 抛错由引擎记在
  match 上并正常 resolve；两者都收进 `handle.startupErrors`，页面照常由错误边界渲染。
  宿主据此上报，容器不会留白。
- head：`head` 从根到叶合并，叶子就近覆盖。路由 `title` 是导航/布局文案，**不会**
  自动写入 `document.title`；只有显式声明的 `head.title` 才接管浏览器标题。应用需要
  本地化标题时，由布局组件根据命中的 `route.title` 设置。
  - 客户端：匹配变化时同步 `document.title` 与 `head.meta`；内核写入的 `<meta>` 带
    `data-web-route-head` 标记，下次写入前先移除旧标记，不碰宿主的其它标签。
  - 未命中页面时清掉这些标记，并把标题恢复成内核接管前的值（模块加载时取到的
    `document.title`）。
  - 服务端：`renderApp` 返回合并后的 `head`（结构相同），由宿主拼进 HTML（8.4）。
  - 页面不要在组件里写 `document.title`；需要随数据变化的标题走路由 `loader`，
    或在布局里读 `useRouteMatch()`。

### 5.10 HMR 语义

路由树每次装配都会重新求值，但以下规则保证状态尽量保留：

| 改动 | 结果 |
| --- | --- |
| 叶子视图模块文件 | 该节点得到新组件引用，只重新挂载叶子子树 |
| 中间节点视图模块文件 | 重新挂载该节点及其子树 |
| 路由树 / 守卫文件 | router 重建并重新匹配；在途守卫被 abort；组件引用未变则保留实例 |
| service / client 文件 | 模块身份变化，实例重建；依赖它的页面随导入链重新求值 |
| 根布局文件 | 布局组件重建，整棵子树重新挂载；service 实例仍复用 |

只有 query / hash 变化时不重新装配，只更新 hooks；它不是 HMR，不走上面的流程。

新装配失败时旧应用继续运行；旧模块在新树提交后按逆拓扑释放。身份未变的模块跳过
`create` / `init` 并转交所有权。

开发期可视化（宿主侧能力，不属于内核语义）：demo 入口在 `vite:beforeUpdate` 到提交
结束之间观察容器上的 DOM 改动，改动安静下来后在改动区域的公共祖先上盖一层黄色遮罩
闪一下（`packages/demo/source/hmr-flash.ts`）。没有 DOM 改动的热更新（例如只改
service）不闪；整屏级别的改动只勾边不铺满。

### 5.11 契约稳定性边界

- 扁平路由（绝对路径、无 children）是合法的顶层路由形态，不另设兼容分支。
- `Router` 提供 `current(): string`、`match()`、`back()` / `forward()`；`RouterView`
  用 `match()` 做快照，布局可以从 `current()` 读取规范化 pathname。
- `current()` 只返回规范化后的路由 pathname（不含 query / 锚点，取自
  `location.pathname` 并去掉 basename），因此可以直接和静态路由的 `route.path` 比较；
  完整定位（params / search / hash）从 `match()` 取。
  只订阅 `current()` 的组件不会因 query / hash 变化而重渲染，需要时订阅 `match()`。
- `router.routes` 继续是可导航的叶子摘要（完整路径 + title）；分组、重定向与带参数 /
  通配段的叶子不出现。
- 匹配与渲染由 `@tanstack/react-router` 承担（5.12）；对外只暴露内核的 route / link
  类型，不导出引擎类型。5.6 的 URL 契约与 hooks 签名不随引擎升级变化。
- `defineApp` 只定义应用；平台由 `startApp(app, platform, options)` /
  `mountApp(app, platform, options)` / `renderApp(app, platform, options)` 显式注入。
- 全局布局是路由树中的普通布局节点，直接消费 `useCore()`；不再有独立的 shell 槽位或配置。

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
| 节点组件 props | 包装层从 match 取本节点的 `params` / `search` / `data`，有子路由时再带上 `Outlet` 作为 `children`，组装成 props 渲染组件；业务组件不接触引擎类型 |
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
| 默认模式 | 浏览器 hash，SSR memory | 同左；history 模式待 P1（5.6） |
| search 序列化 | 内核 | 仍由内核：`schema.serialize` 在 `navigate` / `Link` 时生成字符串 |
| 重定向环 | 10 跳计数 | 内核在守卫上下文计数，不依赖引擎默认 |
| 未知 search 键 | 丢弃 | `validateSearch` 归一化后丢弃，保持同一行为 |

**渲染组装**：`RouterProvider` 位于根视图，root route 只渲染 `Outlet`；全局布局由路由树中的根布局节点承担；
`GuardGate` 不再存在。等待守卫 / loader 时引擎在命中位置渲染 `pendingComponent`，
`defaultPendingMs` 保持 1000ms，因此快速的 query-only 重跑不会闪 loading。

**SSR / SSG**：内核用 `renderApp`（8.4）按 URL 建立内存 history 并完成首次加载，
渲染出 HTML 与 `head`；不引入 `createRequestHandler` / `RouterClient` / Start。客户端
注水与 loader / service 脱水属后续能力。

### 5.13 类型架构与推导

类型是内核契约的一部分：路由树是唯一类型源，loader 数据、节点 props、导航目标与
router / Link 都从它推导。业务侧只声明一次路径、search 与 loader，不重复写 interface。
所有推导都遵守同一条归属规则：**谁定义，谁消费**——节点只拿到自己 `path` 的参数、
自己声明的 search、自己 loader 的数据；跨层共享不进入类型系统，走运行期的 React
Context（5.3）或完整的 `path`。

内核的类型边界停在 route：每个节点最多一个普通 React 组件，组件不是模块，也不因接在
哪条路由上而改变身份。节点数据按声明推导后作为 props 注入；路由之下的任意组件都能用
`useCore()` 取完整 core，不需要通过 `uses` 逐层传递（5.13.4）。

#### 5.13.1 落地状态

| 能力 | 现状 |
| --- | --- |
| 路由模型 | 已统一：`core/index.ts` 只公开 v2 `defineRoute`；v1 扁平模型已删除，`planRoutes` 仅作内核装配实现 |
| 路径字面量 | `defineRoute` 用 `const Path` 保留；`RouteParams` / `RouteSearchOf` / `RouteDataOf` 都按字面量推导 |
| 元组 | `defineRoute` 用 `const Children` 保留子树；顶层路由就是普通数组，元素类型自带字面量；内部 `RoutePlanNode` 另存装配期算出的 fullPath 与链 |
| 存储类型 | 树里存 `AppTreePageRoute` 等擦除形状（5.1），`defineRoute` 返回值仍带完整泛型 |
| 视图与节点数据 | 节点组件按 `path` / `search` / `loader` 推导 props（`params` / `search` / `data` / `children`）；组件不是模块，没有 `uses` 或路径绑定；core 通过 `useCore()` 提供 |
| loader 数据 | `loader` 的返回类型进入节点与 `RouteDataOf`；上下文参数、search 都有类型；结果不向子级继承 |
| 导航 | `Router.href` / `navigate(path, options)`；类型化 `Link` 与 `useNavigate<Routes>` 从路由树推导目标；`App` 仍不携带 `Routes` |
| 模块取值 | `handle.get` 从模块推导返回值，取错类型编译期报错 |
| env | `defineClient` 的 `Env` 推导到 `defineApp` |
| 单节点 search | `defineSearch` 的输出类型可从节点取（`RouteNodeSearchOf<Route>`） |

剩余工作集中在 P1 / P2（5.13.9）：`App` 透传 `Routes` 元组、guard meta 泛型、
重复模块名类型检查与更严格的 tsconfig 选项。这些都不影响当前「节点只消费自己定义」的
运行时语义。

#### 5.13.2 推导链

```ts
路由树 Routes
  → RouteEntries<Routes>     // 铺平：fullPath、节点自己的 params / search / data
  → RoutePath / RoutePagePath
  → RouteParamsOf / RouteTargetParamsOf / RouteSearchOf / RouteDataOf
  → RouteComponentProps<Path, Search, Data>   // 节点组件的 props
  → Router / Link / useNavigate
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

/** 未注册具体路由树时的宽泛 entry，避免对 readonly AppRoute[] 无限递归 */
type WideEntry =
  | {
      kind: 'page'
      fullPath: string
      ownParams: Record<string, string | undefined>
      targetParams: Record<string, string | undefined>
      search: SearchRecord
      data: unknown
      route: AppTreePageRoute
    }
  | {
      kind: 'redirect'
      fullPath: string
      ownParams: Record<string, string | undefined>
      targetParams: Record<string, string | undefined>
      search: SearchRecord
      data: undefined
      route: AppTreeRedirectRoute
    }
  | {
      kind: 'group'
      fullPath: string
      ownParams: Record<string, string | undefined>
      targetParams: Record<string, string | undefined>
      search: SearchRecord
      data: undefined
      route: AppTreeGroupRoute
    }

type EntryOf<Route, ParentPath extends string> =
  Route extends AppPageRoute<infer Path, infer Children, infer Search, infer Data>
    ? {
        kind: 'page'
        fullPath: LeafPath<ParentPath, Path>
        ownParams: RouteParams<Path>
        targetParams: RouteParams<LeafPath<ParentPath, Path>>
        search: Search
        data: Data
        route: Route
      } | RouteEntries<Children, LeafPath<ParentPath, Path>>
    : Route extends AppGroupRoute<infer Path, infer Children, infer Search, infer Data>
      ? {
          kind: 'group'
          fullPath: LeafPath<ParentPath, Path>
          ownParams: RouteParams<Path>
          targetParams: RouteParams<LeafPath<ParentPath, Path>>
          search: Search
          data: Data
          route: Route
        } | RouteEntries<Children, LeafPath<ParentPath, Path>>
      : Route extends AppRedirectRoute<infer Path>
        ? {
            kind: 'redirect'
            fullPath: LeafPath<ParentPath, Path>
            ownParams: RouteParams<Path>
            targetParams: RouteParams<LeafPath<ParentPath, Path>>
            search: SearchRecord
            data: undefined
            route: Route
          }
        : never

type RouteEntries<
  Routes extends readonly AppRoute[],
  ParentPath extends string = '',
> = readonly AppRoute[] extends Routes
  ? WideEntry
  : EntryOf<Routes[number], ParentPath>

type PageEntry<Routes extends readonly AppRoute[], Path extends string> =
  Extract<RouteEntries<Routes>, { kind: 'page'; fullPath: Path }>

/** 带 component 的节点路径：视图模块的 `path` 只能落在这里 */
export type RoutePagePath<Routes extends readonly AppRoute[]> =
  Extract<RouteEntries<Routes>, { kind: 'page' }>['fullPath']

export type RoutePath<Routes extends readonly AppRoute[]> =
  Extract<RouteEntries<Routes>, { kind: 'page' | 'redirect' }>['fullPath']

export type RouteParamsOf<
  Routes extends readonly AppRoute[],
  Path extends RoutePagePath<Routes>,
> = PageEntry<Routes, Path> extends { ownParams: infer Params } ? Params : {}

export type RouteTargetParamsOf<
  Routes extends readonly AppRoute[],
  Path extends RoutePath<Routes>,
> = Extract<RouteEntries<Routes>, { fullPath: Path }> extends { targetParams: infer Params }
  ? Params
  : {}

export type RouteSearchOf<
  Routes extends readonly AppRoute[],
  Path extends RoutePagePath<Routes>,
> = PageEntry<Routes, Path> extends { search: infer Search } ? Search : SearchRecord

export type RouteDataOf<
  Routes extends readonly AppRoute[],
  Path extends RoutePagePath<Routes>,
> = PageEntry<Routes, Path> extends { data: infer Data } ? Data : undefined

/**
 * 由节点 entry 得到组件 props 的形状。业务侧不需要自己算，
 * 直接用 `RouteComponentProps<Path, Search, Data>` 标注即可（5.13.4）。
 */
export type RouteComponentPropsOf<
  Routes extends readonly AppRoute[],
  Path extends RoutePagePath<Routes>,
> = PageEntry<Routes, Path> extends {
  ownParams: infer Params
  search: infer Search
  data: infer Data
} ? {
  readonly params: Readonly<Params>
  readonly search: Search
  readonly data: Data
  readonly children?: ReactNode
} : never
```

`Path` 只用来在 `RouteEntries` 里定位节点；props 里的 `params` 仍是该节点**自己那段**
`path` 推导出的 `ownParams`（子节点是相对段），不是整条 URL 里的全部段。

应用级 match 固定返回运行期 `RouteMatchView`；`Router` 本身不携带 `Routes` 泛型，
因此不提供按路由树收窄的匹配类型。需要判别目标路由时使用运行期的 `match.pattern`，
需要生成或解析地址时使用 `RoutePath` / `RouteParamsOf`。

```ts
/** 单个节点的 search 输出类型；树级入口用 RouteSearchOf<Routes, Path> */
export type RouteNodeSearchOf<Route> =
  Route extends { readonly search?: infer Schema }
    ? Schema extends SearchSchema<infer Search> ? Search : SearchRecord
    : SearchRecord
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
- `RouteSearchOf` / `RouteDataOf` 只看当前 entry；没有声明时分别是 `SearchRecord` 与
  `undefined`，不向上找。
- `RouteMatchView`（以及守卫拿到的 `RouteGuardMatch`）是应用级 match：`params` 是完整
  URL 参数，便于 locale 与鉴权；节点组件的 `props.params` 仍只包含 `ownParams`。
  这条边界在 5.13.6 与 5.4 再强调。
- 重定向也进入 `RouteEntries`，但它的 `search` 是 `SearchRecord`、`data` 是
  `undefined`；重定向函数拿到的是原始 query。
- `RouteEntries` 对元组做 distributive 展开，递归深度等于路由树深度；路由数量不影响
  单条链的推导成本。类型测试里放一棵 30+ 节点的树守住编译时间。
- `RoutePath` 是路径模式联合（如 `'/manage/users/detail'`），不是具体 URL；实体身份由
  typed search 补齐，path 参数只用于 locale 等全局结构（5.13.6）。

#### 5.13.3 路由树保留字面量与元组

5.1 的形状已经按此修订，关键点：

- `AppPageRoute` 与 `AppGroupRoute` 的 `children` 都是泛型元组，`defineRoute`
  两处重载都使用 `const Children`。
- 两类节点的 `Search` / `Data` 都由 `search` / `loader` 推导；未声明时分别是
  `SearchRecord` 与 `undefined`，不用 `never` 哨兵，也不向上查找。
- 顶层路由就是 `defineRoute(...)` 的普通数组；每个元素自带字面量与泛型，不需要外层
  包装。不要给数组标注 `readonly AppRoute[]`，那会把元素类型擦成基类。
- 树里存擦除泛型后的 `AppTree*` 形状（5.1）；声明处由 `defineRoute` 返回精确类型，
  `RouteEntries` 从声明处推导。
- `App` / handle 目前不带 `Routes` 泛型，类型化导航留到 P1。
- 公共入口只导出 v2 的 `defineRoute` 与相关声明类型；`planRoutes`、计划节点和装配层类型
  只供内核内部使用。v1 扁平路由与页面模型已删除，不存在兼容层。

#### 5.13.4 内核只管理到 route

组件需要 `params` / `search` / `data`，布局还需要 `children`。这些类型在 `defineRoute`
的声明处就能算全：`Path` 字面量、`search` schema 与 `loader` 返回值都在同一个调用里。

内核因此把组件 props 纳入路由树的类型契约，但不把组件变成模块：

- 组件就是普通 React 组件（或 `React.lazy` / `memo` / `forwardRef` 对象），没有
  `create` / `init` / `dispose`，没有 `uses`，也没有自己的 `path`。
- `defineRoute` 用同一组泛型同时约束 `path` / `search` / `loader` 与 `component`；
  内联箭头直接得到上下文类型，单独声明的组件标注 `RouteComponentProps`。两边不一致
  时编译期在 `component` 处报错。
- 有 `children` 的节点额外传入路由出口，布局不是独立类型。

```ts
export interface RouteComponentProps<
  Path extends string,
  Search = SearchRecord,
  Data = undefined,
> {
  readonly params: Readonly<RouteParams<Path>>
  readonly search: Search
  readonly data: Data
  readonly children?: ReactNode
}

export interface AppPageRouteInput<Path, Children, Search, Data, Uses> {
  readonly path: Path
  readonly title: string
  readonly component: RouteComponent<Path, Search, Data>
  readonly search?: SearchSchema<Search>
  readonly loader?: RouteLoader<Uses, Data, RouteParams<Path>, Search>
  readonly children?: Children
  // meta / head / loading / error / notFound 同 5.1
}
```

单独声明的组件标注 `RouteComponentProps`，props 和节点的 `path` / `search` / `loader`
共用同一组泛型：

```tsx
// pages/records/page.tsx
export function RecordsPage({ params, search, data }: RouteComponentProps<
  '/manage/records/detail',
  { recordId: string; page: number },
  { record: Record }
>): ReactElement {
  return <RecordDetail id={search.recordId} page={search.page} record={data.record} />
}
```

路由声明把组件和它的数据放回同一个节点：

```tsx
defineRoute({
  path: '/manage/records/detail',
  title: '记录',
  search: recordsSearch,
  loader: ({ search }) => loadRecord(search.recordId, search.page),
  component: RecordsPage,
})
```

内联组件不需要手写类型，`params` / `search` / `data` 直接由上下文得到：

```tsx
defineRoute({
  path: '/manage/records',
  title: '记录',
  search: recordsSearch,
  component: ({ search }) => <RecordsList page={search.page} />,
})
```

带子路由的节点是布局，只是多收一个 `children`：

```tsx
export function SharedLayoutPage({ children }: { readonly children?: ReactNode }): ReactElement {
  return <SharedLayout>{children}</SharedLayout>
}
```

**core 通过 React Context 进入所有组件**：service、env、router 不通过 `uses` 或 props
逐层传，路由之下的任意组件都能直接取：

```ts
export interface Core<App extends App = App> {
  readonly env: AppEnv<App>
  readonly router: Router
  readonly services: ViewOf<AppServices<App>, 'service'>
  readonly toaster: ToastController
  readonly platform: Platform
}

export function useCore<App extends App = App>(): Core<App>
```

```tsx
export const app = defineApp({
  modules: {
    clients: [http],
    services: [recordsService],
    routes,
  },
})

export function RecordsPage({ params, search }: RouteComponentProps<
  '/manage/records/detail',
  { recordId: string; page: number }
>): ReactElement {
  const core = useCore<typeof app>()
  const records = core.services.recordsService
  return <RecordsList items={records.items} id={search.recordId} page={search.page} />
}
```

错误运行时、`auth`、`authAutoSignin` 等内核状态不进入公共 `Core`：错误通过
`useAction` / `useErrorText` 消费，auth 通过 `useAuth()` / `usePermissions()` 消费，页面
无法绕过标准边界直接触发错误 runtime 或自动登录开关。

`services` 的键就是 `defineApp({ modules: { services } })` 里登记的模块名，值类型由模块本身推导：
页面不需要 import 模块对象，也不需要声明 `uses`。模块层对页面只开放 service；client 等
其它层不通过 core 暴露。页面读取未登记的 service 在运行期得到 `undefined`。

`uses` 仍然只描述模块之间的装配顺序（store / client / service / router / app），不进入组件层：
页面或组件不会因为想要某个 service 而声明 `uses`。装配器与测试需要按模块身份取值时，
仍可用 `handle.get(module)`。

**为什么不会形成类型环**：`RouteComponentProps` 的泛型来自同一个 `defineRoute` 调用
里的 `path` / `search` / `loader`，不反向引用路由树，也不从组件自身推导；`AppPageRoute`
的 `component` 只是用这组泛型约束 props。类型单向流动，运行期没有额外绑定。

#### 5.13.5 loader 数据

`RouteLoader` 增加 `Data` 泛型，`loader` 的返回类型进入路由节点：

```ts
export type RouteLoader<
  Uses extends readonly ServiceModule[] = readonly ServiceModule[],
  Data = unknown,
  Params extends object = Record<string, string | undefined>,
  Search = SearchRecord,
> =
  | RouteLoaderDefinition<Uses, Data, Params, Search>
  | ((context: RouteLoaderContext<Uses, Params, Search>) => Data | Promise<Data>)
```

- 页面 / 分组输入里的 `loader` 上下文用本节点的 `RouteParams<Path>` 与 `Search`，所以
  locale 等 path 参数和 `search.recordId` / `search.page` 在声明处都有类型。
- 输出节点保留 `Data`；`RouteDataOf<Routes, Path>` 只取该节点自己的 loader 结果。没有
  loader 就是 `undefined`，**不继承父级**。
- `RouteEntries` 不向下传 `Data`；组件的 `data` prop 只看本节点。
- 没有 `parent`。子级需要父级数据时只有三条路：
  1. 父级 loader 取数，父级视图用 Context 把 `data` 提供给子页面；
  2. 子级路由把 `path` 写成完整路径（重复父段），让自己的 loader 直接拿到参数；
  3. 放进共享 service。
- loader 与 page 的 `data` 类型都由 `defineRoute` 的返回值捕获，声明处不需要再写泛型。

#### 5.13.6 导航、router 与 Link

`Router` 保持运行时最小形状（5.8），不携带 `Routes`；类型化入口是 `Link` 与
`useNavigate`，二者都接收 `RouteTarget<Routes>`：

```ts
export type RouteTarget<Routes extends readonly AppRoute[]> =
  RoutePath<Routes> extends infer Path extends string
    ? {
        readonly to: Path
        readonly search?: RouteSearchOf<Routes, Path>
        readonly hash?: string
        readonly replace?: boolean
      } & TargetParamsField<RouteTargetParamsOf<Routes, Path>>
    : never
```

- `RoutePath<Routes>`：可作为导航目标的路径模式联合（带 `component` 的节点与重定向）。
- `RouteTargetParamsOf<Routes, Path>`：目标完整路径的全部参数。
- `RouteSearchOf<Routes, Path>`：目标节点自己声明的 search；没有声明时 `SearchRecord`。
- `TargetParamsField<Params>`：有必填段时 `params` 必填；全可选或没有参数时可以省略。
- `RouteDataOf<Routes, Path>`：目标节点 loader 的返回类型；没有声明时 `undefined`。

用法：

```tsx
const routes = [defineRoute({ path: '/events/detail', title: '详情', search: eventsSearch, component: EventsDetail })]

function EventsPage(): ReactElement {
  const navigate = useNavigate<typeof routes>()
  return (
    <>
      <Link<typeof routes> to="/events/detail" search={{ eventId: '1', page: 2 }}>查看</Link>
      <button onClick={() => { navigate({ to: '/events/detail', search: { eventId: '2' } }) }}>下一个</button>
    </>
  )
}
```

`App` 还没有携带 `Routes` 泛型，所以页面要写 `useNavigate<typeof routes>()` /
`Link<typeof routes>`；`App` 透传 `Routes` 后可以省略（5.13.7、5.13.9）。
`preserveParams` / `preserveSearch` 等保留类选项尚未实现。

节点组件不需要任何 route api：`params` / `search` / `data` 已经是 props（5.13.4），
应用级消费者（布局 / guard）需要完整 URL 参数时用 `useRouteMatch().params`。

#### 5.13.7 应用与模块装配

```ts
export type ModuleSlot<T> = T | readonly T[]

export interface AppModules<
  Stores extends ModuleSlot<StoreModule> | undefined = readonly StoreModule[],
  Clients extends ModuleSlot<ClientModule> | undefined = readonly ClientModule[],
  Services extends ModuleSlot<ServiceModule> | undefined = readonly ServiceModule[],
  Auth extends AuthConfig | undefined = AuthConfig | undefined,
> {
  /** 固定鉴权契约：最多一个，内核编译成内部隐藏 service */
  readonly auth?: Auth
  /** 持久化与本地缓存：页面需要的存储能力先落成 store，再由 service 组合 */
  readonly stores?: Stores
  readonly clients?: Clients
  readonly services?: Services
  /** 路由树是 defineRoute 的普通数组；内部装配期折成计划并校验 */
  readonly routes?: ModuleSlot<AppRoute>
  /** 应用级守卫，按注册顺序执行 */
  readonly guards?: ModuleSlot<Guard>
}

export interface AppRuntimeConfig<I18n extends I18nConfig = I18nConfig> {
  /** 语言包声明：默认语言与按需加载的语言脚本 */
  readonly i18n?: I18n
  /** 错误目录与应用级策略（单数 error） */
  readonly error?: ErrorOptions
}

export interface AppDefinition<
  Stores extends ModuleSlot<StoreModule> | undefined = ModuleSlot<StoreModule> | undefined,
  Clients extends ModuleSlot<ClientModule> | undefined = ModuleSlot<ClientModule> | undefined,
  Services extends ModuleSlot<ServiceModule> | undefined = ModuleSlot<ServiceModule> | undefined,
  I18n extends I18nConfig = I18nConfig,
  Auth extends AnyAuthConfig | undefined = AnyAuthConfig | undefined,
> {
  readonly modules: AppModules<Stores, Clients, Services, Auth>
  readonly runtime?: AppRuntimeConfig<I18n>
}

export function defineApp<
  Stores extends ModuleSlot<StoreModule> | undefined = undefined,
  Clients extends ModuleSlot<ClientModule> | undefined = undefined,
  Services extends ModuleSlot<ServiceModule> | undefined = undefined,
  I18n extends I18nConfig = I18nConfig,
  Auth extends AnyAuthConfig | undefined = undefined,
>(definition: AppDefinition<Stores, Clients, Services, I18n, Auth>): App<DefinitionEnv<Stores, Clients, Services, Auth>, Stores, Clients, Services, I18n, Auth>
```

- `modules` 描述应用组成与入口（auth / stores / clients / services / routes / guards），
  `runtime` 只描述内核消费的跨模块设施（i18n / error）；槽位既接受单值，也接受有序数组；应用定义
  本身不持有平台或运行期状态。
- 组合根遵循**分散声明、集中组装**：auth / client / service / route / guard 与 i18n / error 分别由职责文件或目录导出，`app.ts` 逐项 import 后直接登记。不得另建导出整份 `modules` 或 `runtime` 的聚合模块；`modules.auth` 等配置项是普通对象，不是 `defineXxxModule` 工厂产物。
- 平台在执行入口显式注入：`startApp(app, platform, options)`、`mountApp(app, platform, options)`、
  `renderApp(app, platform, options)`。同一个应用定义可以配 `browserPlatform` 跑在页面里，
  也可以用 `createMemoryPlatform()` 做 SSR 或测试。

- `App<Env>` 保留 `Env` 幻影字段；应用定义本身不可变、无状态，每次装配都从它重新开始。
- 路由树每个元素的字面量与泛型保留在 `defineRoute` 的返回值上，`RouteEntries` 从
  数组元素推导（节点组件的 props 类型就是这样来的）。`App` / handle 目前不携带
  `Routes` 泛型，`handle.router` 是宽泛的 `Router`；类型化导航用
  `useNavigate<typeof routes>()` / `Link<typeof routes>`，透传 `Routes` 属于 P1（5.13.9）。
- `handle.get` 从模块取值，而不是由调用方指定：

```ts
type ModuleValue<Module> =
  Module extends Module<Layer, string, infer Value, object> ? Value : never

get<Module extends Module>(module: Module): ModuleValue<Module>
```

- `Uses` 的 `ViewOf`、`Env` 的 `UnionToIntersection` 已经可用，保持；内部
  `ModuleUses` 收窄为 `readonly Module[]`，不再用 `any`，但不从公共入口导出。
- service 也能读 `env`（8.5 层表）后，`DefinitionEnv` 的合并来源从 `Stores / Clients`
  扩到 `Stores / Clients / Services`，`defineService` 的泛型与 `defineClient` 对齐
  （2026-11-28 已实现，`core/app.ts` 的 `ModuleEnv` 按 store / client / service 三层取并集）。
- 重复模块名目前只在运行期覆盖；P2 加 `UniqueModuleNames<Modules>` 约束（类型级检查
  放在 `defineApp` 入口，内部用 `never` 品牌报错，不增加运行期）。
- `SearchField` 的 `any` 只保留在内部 `AnySearchField` 存在类型里；公开签名不出现
  `any`。异构字段表用 `readonly AnySearchField[]`，`SearchValueOf` 仍从
  `SearchField<infer T>` 推导。

#### 5.13.8 类型测试与编译选项

- 类型断言目前与行为测试放在一起（`route.test.ts` 里的 `expectType` / `@ts-expect-error`，
  以及各模块测试对 `create` 上下文的推断）；`pnpm typecheck` 负责整体类型检查，
  `pnpm test:ci` 负责行为，两者都进 CI。
- 已覆盖：`path` 字面量、`children` / `routes` 元组、`RouteParams` 只含当前节点
  （必填与可选参数）、`RouteSearchOf<Routes, Path>` 取叶子声明且无声明时退回 `SearchRecord`、
  自定义 search 节点能放进同一棵树、`defineRoute` 与内部路由规划的校验。
- 待补：`handle.get` 的负例、重复模块名的类型级检查（随 P2 一起做）；`Link` /
  `useNavigate` 的导航目标类型已由 `RouteTarget<Routes>` 约束。
- `tsconfig` 仍是 `strict: true`；`noUncheckedIndexedAccess`、
  `exactOptionalPropertyTypes`、`noImplicitOverride` 等更严格选项尚未开启，等路由可选
  字段与导航类型稳定后单独一轮处理，避免与功能改动混在一起。

#### 5.13.9 优先级

| 优先级 | 内容 | 主要文件 | 状态 |
| --- | --- | --- | --- |
| P0 | 统一路由模型（page / group / redirect）；公共入口只导出 v2；`children` / `routes` 元组；`Data` 泛型；`RouteEntries` / `RoutePath` / `RoutePagePath` / `RouteParamsOf` / `RouteTargetParamsOf` / `RouteSearchOf` / `RouteDataOf`；`RouteComponentProps` 与节点 props 推导；`useCore` / `Core` | `core/route.ts`、`core/router.tsx`、`core/app.ts`、`core/index.ts`、`core/define.ts` | 已完成；`pnpm typecheck` / `test:ci` / demo 构建通过 |
| P1 | `ready` 生命周期阶段（首次提交后执行、不阻塞，含失败上报）；类型化 `Link` / `useNavigate` / `href` / `navigate(path, options)`；`preserveParams` / `preserveSearch`；`App` 透传 `Routes`；handle 的 `router` 类型 | `core/router.tsx`、`core/app.ts`、`core/define.ts`、`core/route.ts`、`core/navigation.tsx` | `ready`、类型化导航、`href` / `navigate` options 已完成；保留类导航选项与 `Routes` 透传未开始 |
| P2 | guard meta 泛型与类型化 `to`；重复模块名类型级检查；`noUncheckedIndexedAccess` / `exactOptionalPropertyTypes` | `core/app.ts`、`core/define.ts`、`tsconfig.json` | 部分：`handle.get` 已从模块推导；其余未开始 |

## 6. Service 与生命周期

### 6.1 订阅契约：subscribe + snapshot

内核不提供容器，也不绑定状态库。对外只承诺两个成员，这就是 `StateSource`：

```ts
interface StateSource<State> {
  readonly subscribe: (listener: () => void) => () => void
  readonly snapshot: () => State
}
```

- 通常直接继承 `StatefulService`（6.2）：订阅、快照缓存与状态源关联都由基类实现；自己写
  最小实现也可以，组件契约只认这两个成员。
- 两个成员必须是**稳定引用**（类字段箭头函数，或在 `create` 里 bind），否则每次渲染都会
  退订重订。
- `snapshot()` 在状态未变时返回同一引用；返回新对象就代表「变了」。
- 组件用 `useServiceState(source)` 订阅，内部就是 React 的 `useSyncExternalStore`；
  不经过 Provider、注册表或按类查找。
- service 实例只有一个来源：模块图（6.2）。页面从路由节点 props 或 `useCore().services`
  拿到实例，再按需向下传；页面不自建 service（6.4）。
- MobX、Zustand 等状态库不进内核：需要就在 service 内部实现这两个成员，或自己包一层
  适配 hook，内核不感知。
- 服务端渲染时给 `useServiceState(source, () => initial)` 传初始快照，取自 `dehydrated`（8.4）。

### 6.2 定义 service

应用级 service 用 `defineService` 声明，类继承 `StatefulService`：

```ts
export type TodosState = { readonly items: readonly Todo[] }

export class TodosService extends StatefulService<TodosState> {
  private items: readonly Todo[] = []

  protected build(): TodosState {
    return { items: this.items }
  }

  async add(title: string): Promise<void> {
    this.items = [...this.items, { id: crypto.randomUUID(), title }]
    this.emit()
  }
}

export const todos = defineService({
  name: 'todos',
  uses: [http],
  create: ({ clients }) => new TodosService(clients.http),
})
```

- 子类只写 `build()`（把内部状态折成快照），改完状态调用 `emit()`；订阅、快照缓存与
  `dispose` 由基类负责。
- 要把别的状态源（如 `CachedApi`）并进来时，在构造函数里 `this.follow(source)`：来源变化
  会作废快照并转发通知，`build()` 里读它的 `snapshot()` 即可。
- 状态与动作都在 service 里；组件只读 `snapshot()`、调用动作。
- 不可变更新最简单；原地修改也可以，只要 `snapshot()` 的引用变化能表达「变了」。
- `defineService` 不再接受 `provider` 之类的注册表元信息；`name` 只用于 ctx 键与重名检查。
- 首次数据加载放在首屏后的组件 `useEffect`、路由 `loader` 或模块 `ready`，不阻塞启动。
- service 可以读 `env`（与 store / client 相同，见 8.5 的层表）：配置只在 `create` 里读
  一次，之后用注入值，不在动作里反复读宿主配置。
- 带 TTL 的数据查询可继承 `CachedFetchService<TData, TParams>`：实现 `fetch(params)`，
  用 `query(params)` 触发；基类负责缓存、同 key 在途去重、只允许当前可见请求写回状态，
  以及 `loading` / `data` / `inited` 快照。列表分页等业务模型仍由 service 自己维护；
  内核仍只承诺 `subscribe` / `snapshot`（6.1）。

### 6.3 生命周期与失败语义

| 阶段 | 时机 | 阻塞渲染 | 失败处理 |
| --- | --- | --- | --- |
| `create` | 装配期，依赖的 `create` 完成后立即创建 | 是 | 释放已构造模块并 reject，错误里带失败模块名 |
| `init` | 依赖的 `init` 完成后立即执行 | 是 | 同上 |
| `ready` | 首次 React 提交后；没有路由时装配完成即执行 | 否 | 记录到 `handle.readyErrors`，其余模块继续 |
| `dispose` | 卸载或 HMR 替换后 | — | 逐个执行，聚合错误，不阻断其他模块 |

- `create` / `init` 按依赖边逐个推进：每个节点只等自己依赖的阶段完成，互不相关的模块
  并行，慢 `init` 不会拖住其它分支。
- `init` 只做依赖就绪（读 token、建连接），必须快；网络预热不要放进 `init`。
- `ready` 由根应用首次提交后的 effect 触发，SSR 不执行；同样按依赖边推进，依赖的 ready
  完成后才跑本节点。`handle.ready` 在所有任务结算后 resolve，永不 reject；失败按模块包装
  收进 `handle.readyErrors`，供宿主决定是否提示降级。
- 未挂载的装配没有「首次提交」：`dispose()` 会把尚未执行的 `handle.ready` 直接结算。
- 每次装配最多执行一次 `ready`（StrictMode 的 effect 重放由装配器拦掉）；HMR 沿用的模块
  跳过 `ready`，实例更新后随新装配重新执行。
- `dispose` 按逆拓扑执行，`unmount()` 重复调用无副作用。
- HMR 沿用的模块跳过 `create` / `init` / `ready`，所有权转交给新 handle。
- React StrictMode 不会重复执行模块的 `create` / `init`；组件内部自己持有的辅助对象
  （如弹窗里的状态机）归 React 管，构造必须无副作用，副作用放 `useEffect` 且可重复。

### 6.4 页面状态：消费全局 service，只管自己的 UI 状态

**不提供页面级 service。** 业务逻辑一律做成模块图里的全局 service（6.2），页面只做两件事：

```tsx
function TodoPage() {
  const { todos } = useCore().services
  const state = useServiceState(todos)
  const [selected, setSelected] = useState<string>()

  useEffect(() => { void todos.ensureLoaded() }, [todos])
  ...
}
```

- 取数、写库、缓存、去重、跨页面共享都归 service；页面通过路由节点 props 或
  `useCore().services` 拿到实例，再用 `useServiceState` 订阅。
- 页面自己的状态只指纯 UI 状态：弹窗开关、选中项、展开折叠、表单草稿、局部筛选条件。
  用 `useState` / `useReducer` 管，不需要生命周期契约。
- 首次加载写在页面 `useEffect` 里调用 service 的 `ensureLoaded()` 一类的动作，不阻塞启动
  （6.2）；不要为某个页面在模块级别 `new XxxService()` 建单例，那等于绕开模块图，应改成
  `defineService` 注册进 `defineApp`。
- 需要在本页多个组件间共享 UI 状态时，用 props 或 React Context 往下传；这份状态一旦要
  跨路由存活或参与业务规则，它就属于业务，挪进全局 service，而不是换个地方存。
- 组件内部的实现细节（如登录弹窗自带的小状态机）可以 new 一个不注册的普通对象，用
  `useRef` 持有、清理函数里释放；它不暴露、不共享，也不是本节说的 service。

### 6.5 组件契约：接口由组件声明，实现由业务提供

高级业务组件（列表、表单、上传、登录流程等）不把业务实现类打包进 common-web。组件只声明
它需要的最小接口，业务用自己的实现满足，通过 props 传入：

```ts
// common-web：组件 + 契约
export interface TodoListState {
  readonly items: readonly Todo[]
}

export interface TodoListService extends StateSource<TodoListState> {
  add(title: string): Promise<void>
  toggle(id: string): Promise<void>
}

export function TodoList(props: { service: TodoListService }) {
  const state = useServiceState(props.service)
  ...
}

// 业务：结构满足即可，不需要 extends / implements / 注册
<TodoList service={todos} />
```

- 状态放在 `snapshot()` 返回的 `State` 里，不直接挂在 service 上；需要跟随状态重渲染才
  让契约 `extends StateSource<State>`（实现类通常继承 `StatefulService`），纯命令型契约可以
  只声明方法。
- 业务对象按结构类型满足契约，`implements` 可选；契约不能引用业务领域模型，用泛型或
  最小字段表达。
- 契约只包含组件真正用到的成员；多个 service 的能力由业务侧写适配器合成一个对象，
  组件不感知内部拆分。
- 契约不是模块：不进 `defineApp`、没有生命周期；业务实现是否注册成模块 service
  由业务决定。
- 实例从 props 进入（路由节点 props、页面或上层组件传入），组件不查找容器；确需树级
  注入时业务可以自己包 Provider，但组件仍只认契约。
- 应用级能力走 `defineApp` 的 `modules` / `runtime`，不要求每层业务再传一份实例。例如
  `useSignin()` 直接读取应用级 `auth.signin`；唯一的登录弹窗由根运行时自动挂载，
  业务不再定义 `SigninDialogService` 或手动组装 Provider。

### 6.6 service 命名

模块名在层内唯一，跨层可同名：`clients.account` 与 `services.account` 表示两个层的两个
职责，靠 ctx 前缀区分，不额外加 `Client` / `Service` 后缀。

阶段 3 可选：`defineService` 增加 `key`，`ctx.services` 用 `key` 作键，`name` 只做诊断与
同层重名检查，解决 `services['global-variable']` 只能写字符串索引的问题。低优先级。

## 7. Client 层（可选）

内核不规定 client 形态，当前也不发布内置 `@taicode/common-web/http`。业务应在 client
模块里用平台提供的 `ctx.fetch` 构造生成 SDK 或自己的请求封装；错误归一化与拦截器属于
这个 client 模块。下面只是目标形态示例，不是已经发布的公共入口：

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

### 7.1 client 的注入与请求出口（`fetch` 已实现，lint 约束待补）

notice 试点确认后，client 层不只是「一个值 + 装配顺序」，而是业务访问网络的唯一边界：

- **唯一 SDK 入口（约定，lint 未接）**：只有 client 模块可以 import 生成的 SDK / 第三方
  client；对外导出绑定好本次实例的函数或对象（`fn({ client })`、闭包都行）。service 通过
  `ctx.clients` 拿到的就是它，业务代码直接 import SDK 视为越界，用
  `no-restricted-imports` 拦住。
- **请求出口来自平台（已实现）**：`create` 上下文补 `fetch`（等于 `ctx.platform.fetch`）；
  生成 client 必须用它构造（hey-api 的 `createClient({ fetch })` / `setConfig({ fetch })`），
  不允许回落到 `globalThis.fetch`。SSR、测试替身与非浏览器宿主因此只需要换 platform。
- **配置随装配走**：baseUrl、拦截器、凭据都在 `create` 里按本次装配设置；需要撤销的注册
  用可选 `dispose` 清掉。不允许 `configured` 这类模块级 once 标志——同一份定义允许重复
  装配（`renderApp` 每个请求一次，测试换 env 重跑）。
- 内核仍不规定 client 的形态：生成的 SDK、业务自己的 fetch 封装都可以，但都必须遵守
  上面三条；当前没有可导入的 `@taicode/common-web/http` 公共入口。
- 展示副作用（重定向、toast）不在这里：client 只抛结构化错误，用户看到什么由应用级错误
  策略决定（8.5）。

## 8. 外壳、根与挂载

应用定义补齐为：

```ts
export type ModuleSlot<T> = T | readonly T[]

export interface AppModules<Stores, Clients, Services, Auth> {
  readonly auth?: Auth
  readonly stores?: ModuleSlot<Stores>
  readonly clients?: ModuleSlot<Clients>
  readonly services?: ModuleSlot<Services>
  readonly routes?: ModuleSlot<AppRoute>
  readonly guards?: ModuleSlot<Guard>
}

export interface AppRuntimeConfig<I18n extends I18nConfig = I18nConfig> {
  readonly i18n?: I18n
  readonly error?: ErrorOptions
}

export interface AppDefinition<
  Stores extends readonly StoreModule[] = readonly StoreModule[],
  Clients extends readonly ClientModule[] = readonly ClientModule[],
  Services extends readonly ServiceModule[] = readonly ServiceModule[],
  I18n extends I18nConfig = I18nConfig,
  Auth extends AuthConfig | undefined = AuthConfig | undefined,
> {
  readonly modules: AppModules<Stores, Clients, Services, Auth>
  readonly runtime?: AppRuntimeConfig<I18n>
}
```

宿主平台不在应用定义里，而是由 `startApp` / `mountApp` / `renderApp` 在执行时显式注入
（8.5 平台抽象）：应用定义保持纯数据，同一个定义可以配浏览器平台跑在页面里，也可以配
`createMemoryPlatform()` 做 SSR 或测试。

### 8.1 根布局路由

全局布局不再占用 `defineApp` 的专用槽位；它是一条普通的根布局路由，直接消费 `useCore()`：

```tsx
export const routes = [
  defineRoute({
    path: '/',
    component: AppLayout,
    children: [
      defineRoute({ path: '', title: '首页', component: HomePage }),
      // 其余页面……
    ],
  }),
]

export function AppLayout({ children }: { readonly children?: ReactNode }): ReactElement {
  const core = useCore<typeof app>()
  const theme = useTheme()
  const { t, setLocale } = useI18n<typeof app>()

  return (
    <div data-brand={core.env.brand}>
      <header>
        <span>{t('shell.brand')}</span>
        <button onClick={theme.toggle}>主题</button>
        <select onChange={(event) => { setLocale(event.target.value) }}>…</select>
      </header>
      {children}
    </div>
  )
}
```

- 主题 / i18n / Toaster 的 Provider 由内核在根视图自动挂载（8.5），根布局不再自己包
  Provider，也不自己渲染 `<Toaster />`；两边都做会出现两套状态或两个浮层。
- 需要路由的 Provider（如登录弹窗）在组件内用 hooks，或从 `useCore().router` 拿实例。
- 布局用 `useRouteMatch()` 可读取 locale、标题、导航 active 状态。

### 8.2 内置根

根视图由内核固定挂载：主题 / i18n / 错误 / Toaster 等 Provider → 路由出口。业务不再声明
`root` 配置或自行拼装 Provider 栈；需要全局布局包装时，把根布局写成路由树中的普通布局节点。

### 8.3 挂载选项

```ts
const mount = await mountApp(app, browserPlatform, { container, env })

mount.handle.startupErrors   // 首屏守卫 / loader 的错误，供宿主上报
await mount.handle.ready     // 首次提交后跑完 ready 阶段（不阻塞首屏）
mount.handle.readyErrors     // ready 阶段的失败，供宿主决定是否提示降级
await mount.update(nextApp)  // HMR：先装配新定义，再一次性切树
await mount.unmount()
```

- 首屏守卫 / loader 的错误收进 `handle.startupErrors`，页面照常由错误边界渲染。
- `handle.ready` 在首次提交后结算；每个模块的 `ready` 按依赖顺序执行，失败不中断其余模块。
- `update(app)` 串行执行；装配失败时旧应用继续运行，新模块被释放。
- `unmount()` 卸载 React 树并逆拓扑释放模块。

### 8.4 服务端渲染（SSR / SSG）

`renderApp(app, platform, { url, env, headers?, signal? })` 完成一次首屏渲染：按 URL 装配模块图、
执行守卫与 loader、渲染 HTML、读出合并后的 `head`，返回前释放模块。SSR 每个请求调用
一次，SSG 枚举静态路径逐个调用；两次调用互不共享状态。

```ts
const { html, head, startupErrors } = await renderApp(app, browserPlatform, {
  url: request.url,                 // '/manage/users?page=2' 或绝对地址；只取 pathname / search / hash
  env: { apiBase: process.env.API_BASE },
  headers: request.headers,         // 可选：透传给守卫与 loader，cookie 解析成 request.cookies
  signal: request.signal,           // 可选：取消守卫 / loader 与渲染
})

// 宿主自己套模板
const page = `<!doctype html><html><head>
  <title>${head?.title ?? ''}</title>${metaTags(head)}
</head><body>
  <div id="app">${html}</div>
  <script type="module" src="/main.js"></script>
</body></html>`
```

返回：

| 字段 | 说明 |
| --- | --- |
| `html` | 应用 HTML（外壳、路由出口、Toaster 都在里面），不含 `<html>` / `<body>`，由宿主套模板 |
| `head` | 当前命中的文档 head（root → leaf 合并）；没有命中页面（404）时省略 |
| `startupErrors` | 守卫 / loader / 渲染中被接管的错误，宿主据此上报或决定状态码 |

行为：

- 装配即服务端：`url` 存在时 router 使用内存 history 并显式打开引擎的 `isServer`；
  `server: 'skip'` 的守卫不执行，依赖浏览器的逻辑等客户端接管后补跑。
- 守卫与 loader 拿到同一个 `RequestContext`（`url` / `headers` / `cookies` /
  `signal`）；`cookie` 头按 `name=value; name=value` 解析，畸形片段跳过。
- 渲染用 Web Streams 渲染器（`renderToReadableStream` + `allReady`），`React.lazy` /
  Suspense 会等内容就绪后再输出；Node 下自动改用 `react-dom/server.browser` 的等价
  构建，不依赖 `node:stream`。
- loader 或页面渲染抛错不会让整页失败：错误进 `startupErrors`，该节点的 `error`
  组件由引擎在服务端渲染出来（没有声明时用内核内置兜底页），HTML 照常返回。
- 主题 / i18n / `useServiceState` 都能在服务端执行：没有 `document` 时 head 只读不写，
  订阅走 `getServerSnapshot`（未显式传入时取当前快照）。

**尚未实现**（后续能力，不影响现有契约）：

- 客户端注水：宿主拿到 HTML 后仍在客户端 `mountApp` 重新装配；loader 数据与 service
  快照还没有脱水通道，首屏数据会在客户端再取一次。已定：支持 SSR 不等于必须现在接入
  注水，本项不作为当前阶段目标，需求出现时再定义 `dehydrated`
  契约；现有骨架与接口保留。
- 重定向与状态码：守卫 / loader 的服务端重定向按普通渲染处理；`{ status, headers }`
  的返回、302 / 308 由后续版本补齐。
- `basename` / 滚动恢复等 URL 选项（5.6）。

### 8.5 标准应用能力（错误边界与 Suspense / `toaster` / 主题 / i18n）

标准应用都会用到的横切能力集中在内核，按默认值挂载、在组件里调 hook 或函数。
全部从 `@taicode/common-web/core` 导出，不新增子路径：

#### 错误边界

- 渲染错误按「本节点 `error` ?? 链上最近的 `error` ?? 内核内置兜底页」回退，编译期算好
  有效组件（5.3 / 5.9）；节点没声明时不挂 `errorComponent`，错误交给引擎上冒。
- 路由节点已内置 Suspense 与错误边界：页面组件、loader 组件、懒加载 chunk 都走同一条
  链路，应用不需要为页面再包一层。
- 错误边界是内核内部实现，不单独导出组件；路由之外的子树需要隔离时，在所属路由节点上
  声明 `error`，或把这段渲染放进一个路由节点。内置兜底页与节点 `error` 的签名一致
  （`RouteErrorComponent`），错误页组件可以复用。

#### 标准错误运行时

路由错误边界只管渲染期；service 动作、事件回调里 `await` 出来的错误，页面各自 catch 既
容易漏，也无法统一「未初始化 → setup」「会话过期 → 登录」这类跨页面规则。内核在
`defineApp` 上提供错误目录和应用级策略：

```ts
const app = defineApp({
  runtime: {
    error: {
      catalog: {
        default: {
          'zh-CN': '请求失败，请稍后重试',
          'en-US': 'The request failed. Please try again.',
        },
        kinds: {
          network: {
            'zh-CN': '网络连接失败，请检查网络后重试',
            'en-US': 'Unable to connect. Check your network and try again.',
          },
        },
        codes: {
          TOO_MANY_REQUESTS: {
            messages: {
              'zh-CN': '请求过于频繁，请稍后再试',
              'en-US': 'Too many requests, please try again later',
            },
          },
        },
      },
      policy: ({ error, source }) => {
        if (UserError.is(error) && error.type === 'AUTH_FAILED') {
          return { type: 'navigate', path: '/login', options: { replace: true } }
        }
        if (source === 'route' && SystemError.is(error)) {
          return { type: 'status', status: 503 }
        }
      },
    },
  },
})
```

- **唯一输入**：`error` 就是业务抛出的原始异常，不复制、不包装；应用直接使用
  `UserError.is`、`SystemError.is`、`isHttpError` 判断。另一个字段只有 `source`。
  格式化、locale、router、services、request 和展示位置全部由内核持有，不泄漏给策略。
- **目录优先级**：错误码目录 → 错误大类（`kinds`）→ 原始消息 → `default`。
  错误码目录项为 `null` 时跳过 `kinds` 和原始消息替换，明确保留服务端文案。
- **`source`**：`startup`（模块 `create` / `init` 失败；`startApp` 会 reject，因此没有
  返回的 handle 可承载 `errorStatus`）、`ready`（首屏后的预热失败，
  按降级处理）、`route`（首屏 loader / 守卫抛错）、`action`（`useAction` 捕获）、
  `async`（运行期未捕获的 Promise 拒绝；渲染错误仍由错误边界接管）。
- **唯一输出**：策略同步返回一个决定或 `void`：`navigate`（由内核执行跳转）、
  `toast`（使用 catalog 格式化后的文案，只可指定 level，默认 `error`）、`silent`、
  `status`（SSR 响应状态码）。不支持动作数组、Promise、自定义消息或任意副作用。
  返回 `void` 时继续执行默认消费：`global` 自动 toast，`inline` / `route` / `silent`
  不自动 toast。
- **router 与 request 不进入策略**：`navigate` 决定由内核在 router 可用时执行；`startup`
  阶段尚未建立 router 时跳过并记 warn。SSR 只读取 `handle.errorStatus`，不需要向策略
  暴露 request。
- **策略不做恢复**：清理会话、刷新 token、重试请求和调用 service 属于认证、transport
  或业务调用边界；策略只声明跨页面消费结果。
- **状态码出口**：`status` 动作记在 `handle.errorStatus`，`renderApp` 把它作为返回值的
  `status` 交给宿主；浏览器里该动作被忽略。
- 路由渲染错误仍走节点 `error` → 链上最近 `error` → 内置兜底页（5.9）；策略负责
  节点之外的异步错误与全局跳转规则。页面通过 `useAction` 执行操作，默认不需要每个
  `await` 都 catch。
- 错误提示只从框架消费；service 只返回结果或抛结构化错误，不各自弹错误 toast
  （成功提示由页面给）。策略自身抛错只记日志，不替代原错误。

#### 标准操作边界

页面里的异步操作通过 `useAction` 进入同一错误链路，不写 `try/catch`，也不解析错误形状：

```tsx
const create = useAction({
  run: (values: CreateInput) => service.create(values),
})

const result = await create.run(values)
if (result.ok) {
  openCreatedDialog(result.data)
}
```

- `run()` 不向页面 reject，返回 `{ ok: true, data }` 或 `{ ok: false, error: unknown }`；
  `error` 保持抛出的原始异常实例。
- 默认 `presentation: 'global'`：未被 policy 接管时由框架 toast。
- 表单使用 `presentation: 'inline'`，通过 `useErrorText(action.error)` 展示局部文案。
- `AbortError` 归为取消，不触发 toast 和 policy。
- 成功后如何更新 UI 属于业务；原始错误如何识别、翻译和展示属于框架。

#### 异步页面（内置 Suspense + `React.lazy`）

路由节点自带 Suspense，页面组件直接用 `React.lazy`，应用不需要再包一层：

```tsx
import { lazy } from 'react'
import type { ComponentType } from 'react'
import type { RouteComponentProps } from '@taicode/common-web/core'

export const About = lazy(async () => {
  const page = await import('./pages/about/page.js')
  return { default: page.About as ComponentType<RouteComponentProps<'/about'>> }
})
```

加载期间渲染节点 `loading` ?? 内置加载态；加载失败走同一条错误链路
（叶子 `error` → 链上最近 `error` → 内置兜底页）。

#### `toaster`

- 内核在根视图挂一个 sonner Toaster，主题跟随 `useTheme().resolvedTheme`；应用不提供
  配置项，需要换实现时在页面里自建并使用，内核按默认浮层统一输出。
- `toaster` 是内核注入的共享输入，没有状态、不占 `uses`：client / service 在 `create`
  的 ctx 里拿到它，组件用 `useCore().toaster`，是同一个实例。应用不直接依赖 sonner，
  也不从 core 直接 import 实例。
- 错误提示不逐处调用：service 只抛结构化错误，由标准错误运行时直接识别、翻译和
  消费，应用 policy 只声明跨页面例外规则（见上）；这里的 API 留给成功提示与页面内提示。

```tsx
const core = useCore<typeof app>()
core.toaster.info('已保存')
core.toaster.warning('配置已覆盖', { description: '还有 3 秒可撤销' })
core.toaster.error('保存失败', { description: '稍后重试' })
```

```ts
defineService({
  name: 'todos',
  create: ({ toaster }) => ({
    add() { toaster.success('已添加') },
  }),
})
```

浮层位置固定在内核的出口，不受调用方所在子树影响。

#### 主题

```ts
export type Theme = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

const { theme, resolvedTheme, setTheme, toggle } = useTheme()
```

- 应用不提供主题配置：默认 `system`、存储键 `web-theme`、暗色 class `dark`。

- `resolvedTheme` 已把 `system` 解析成 `light` / `dark`，并跟随 `prefers-color-scheme`。
- Provider 在 `<html>` 上切 `dark` class 与 `color-scheme`；CSS 只写 `:root` / `.dark`
  两套变量，应用不再自己读 matchMedia 或写 `<html>`。
- `setTheme` 持久化到 `storageKey`；`toggle` 按当前解析结果切到显式 `light` / `dark`，
  不会在 `light` / `dark` 之间来回时又落回 `system`。
- Provider 在根视图最外层初始化，根布局、页面、错误页、Toaster 用的是同一份状态。

#### 产品主题色

```ts
export type ColorTheme = 'neutral' | 'cloudflare'

const { colorTheme, setColorTheme, resetColorTheme } = useColorTheme()
```

- 这是独立于 `light / dark / system` 的产品色板，不会覆盖暗色语义。
- 内核自动挂载 `ColorThemeProvider`，默认 `neutral`，存储键
  `web-color-theme`，并同步 `<html data-palette="...">`。
- 两套色板（中性石墨 / Cloudflare 蓝）只重映射 `common-web/styles.css` 中的语义 token；组件、图表、引用标签、
  FilterBar 和焦点环继续消费同一批变量。
- `ui.ColorThemeSwitcher` 提供开箱即用的 popover 选择器；
  `core.COLOR_THEMES` 提供 id、名称、说明和预览色元数据。
- 无效的本地存储值会回退到默认色板；`resetColorTheme()` 会移除已保存的自定义值。

#### i18n

```ts
export type LocaleMessages = Readonly<Record<string, string>>
export type LocaleSource = LocaleMessages | (() => LocaleMessages | Promise<LocaleMessages>)

export interface I18nConfig {
  readonly defaultLocale: string
  readonly locales?: Readonly<Record<string, LocaleSource>>   // 只放默认语言之外的语言
  readonly fallbackLocale?: string
  readonly storageKey?: string | false   // 默认 'web-locale'
}

const { locale, locales, setLocale, t } = useI18n<typeof app>()
```

- 默认语言的文案直接写在 `t` 的第二个参数里（中文兜底），不需要语言包；其他语言每个语种
  一个独立 JSON，按需加载。`locales` 的值可以是消息表，也可以是返回消息表的函数（可
  async），第一次切到该语言时加载一次并缓存，失败后允许重试，期间继续用兜底文案。
- 英文 JSON 同时是类型来源：语言包 loader 的返回值会保留词条 key，`I18nKeys<typeof config>`
  与 `useI18n<typeof app>()` 自动得到 key 联合；运行时用动态 import 加载，默认不打进首包。
  非默认语言的词条可以缺，缺了回退兜底。

```ts
export const app = defineApp({
  runtime: {
    i18n: {
      defaultLocale: 'zh-CN',
      locales: { en: () => import('./locales/en.json').then((module) => module.default) },
    },
  },
})

const { t } = useI18n<typeof app>()
t('lab.greeting', '{name}，你好', { name: '内核' })
```

- `t(key, fallback, params?)` 支持 `{name}` 插值；解析顺序是当前语言 → `fallbackLocale`
  → 代码里的兜底文案，不抛错——词条漏翻译不会把页面打挂。
- `setLocale` 校验目标存在于 `locales` 才生效并持久化；`<html lang>` 随 locale 同步。
  URL 里的 locale 段不自动映射：需要 URL 驱动时，由布局或页面读
  `useRouteMatch().params.locale` 后调 `setLocale`（10.3）——守卫在渲染之前执行，拿不到
  React 状态，只负责校验与重定向。
- Provider 自动挂载，应用不需要也不应该再包一层 i18n Provider。
- 类型推断依赖 JSON 的 `resolveJsonModule`；类型链路是 `runtime.i18n.locales` loader 返回值 →
  `AppI18nKeys<typeof app>` → `useI18n<typeof app>()`，与 `useCore<typeof app>()` 一致。

#### 日志与错误日志下载

```ts
export type LogEntry = {
  readonly time: string
  readonly level: LogLevel
  readonly message: string
  readonly detail?: string
}

export interface LoggerOptions {
  readonly level?: LogLevel          // 默认 'info'
  readonly maxEntries?: number       // 内存保留条数，默认 200
  readonly transports?: readonly LogTransport[]
}

export class Logger {
  trace/debug/info/warn/error/fatal(...args: unknown[]): void
  level: LogLevel
  addTransport(transport: LogTransport): void
  removeTransport(name: string): void
  getEntries(): readonly LogEntry[]
  subscribe(listener: () => void): () => void
  hasErrors(): boolean
  clear(): void
  export(environment?: readonly string[]): string
}

export const logger: Logger
export function createErrorLogFilename(now?: Date): string
```

- 与 `@taicode/common-base` 的日志类型共用 `LogLevel` / `LogRecord` / `LogTransport` 语义：级别过滤、
  控制台输出、`addTransport` 追加出口（后续错误上报、埋点都从这里接），默认额外挂一个
  内存出口保留最近 200 条。
- 内核在错误链路上自动写 `logger.error`：路由节点与根错误边界、启动期守卫 / loader 失败、
  模块 `create` / `init` / `ready` / `dispose` 失败，以及 `window` 的 `error` 与
  `unhandledrejection`。业务在同一份日志里补自己的错误上下文。
- 内存里出现 `error` / `fatal` 后，根视图在右下角挂「下载错误日志」入口并显示数量；点击
  时内核读取浏览器环境信息（URL、User-Agent、语言、视口、时间）并导出下载。入口通过
  `createPortal` 挂到 `document.body`，不受应用根容器样式影响。
- SSR / 非 DOM 宿主不渲染入口（服务端快照固定为空、没有 `document`）；注水后才订阅。
  `logger.export(environment?)` 的环境行是可选的，内核在浏览器里自动传入。

```ts
import { logger } from '@taicode/common-web/core'

logger.warn('接口降级', { path: '/todos' })
logger.error('保存失败', error)
```

#### 宿主平台抽象（platform）

平台只保留换宿主时**真正需要替换**的三样原语：存储、请求与日志出口。文档 head、主题
class、系统外观、全局错误、下载、新窗口与环境信息都是浏览器专属副作用，收在内核的
`host.ts` 里，不进入契约——平台越小，宿主实现越不容易做错，业务模块也拿不到任意操作
宿主的入口。

```ts
export interface KeyValueStore {
  get(key: string): string | null
  set(key: string, value: string, options?: KeyValueStoreSetOptions): void
  remove(key: string): void
}

export interface Platform {
  readonly storage: PlatformStorage
  readonly fetch: FetchLike
  readonly logger: LogSink
}

export interface PlatformStorage {
  readonly local: KeyValueStore    // localStorage，不可用时退回内存
  readonly session: KeyValueStore  // sessionStorage，不可用时退回内存
  readonly cookie: CookieClient    // document.cookie / 宿主 cookie jar
}

export interface CookieClient {
  get(name: string): string | null
  set(name: string, value: string, options?: CookieOptions): void
  remove(name: string, options?: Pick<CookieOptions, 'path' | 'domain'>): void
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

export interface LogSink {
  debug(...args: unknown[]): void
  info(...args: unknown[]): void
  warn(...args: unknown[]): void
  error(...args: unknown[]): void
}

export const browserPlatform: Platform           // 浏览器默认实现
export function createBrowserPlatform(): Platform
export function createMemoryPlatform(options?): Platform
export function createConsoleLogSink(): LogSink
```

`fetch` 放在平台上，而不是让业务 client 直接用全局 `fetch`：非 web 宿主（小程序、原生
壳、SSR）可以用自己的实现处理 cookie、鉴权头或证书，`http` 这类 client 只依赖内核注入的
`ctx.fetch`（等于 `ctx.platform.fetch`）。它同时意味着 `CookieStore` 读到的 cookie 与
请求带上的是同一份宿主状态，而不是浏览器独有的 `document.cookie`。

`logger` 是业务与内核的输出口：浏览器默认就是内核的 `logger`，所以
`ctx.platform.logger.info(...)` 写的日志同样进入内存记录、可以随错误日志一起下载；
宿主可以换成自己的日志系统，只要求 `debug` / `info` / `warn` / `error` 四个方法——
`console` 本身就能直接用作 `LogSink`。

平台存储与默认 store：

```ts
export const localStorageStore: KeyValueStore    // localStorage
export const sessionStorageStore: KeyValueStore  // sessionStorage
export function createMemoryKeyValueStore(initial?): KeyValueStore
export function createLocalStorageStore(): KeyValueStore
export function createSessionStorageStore(): KeyValueStore
export function createBrowserCookieClient(): CookieClient
export function createMemoryCookieClient(): CookieClient

export class LocalStore implements KeyValueStore    // 包 platform.storage.local
export class SessionStore implements KeyValueStore  // 包 platform.storage.session
export class CookieStore implements KeyValueStore   // 包 platform.storage.cookie，URI 编码
```

`LocalStore` / `SessionStore` / `CookieStore` 都支持 `ttl`（毫秒）：构造时作为默认存活
时间，`set(key, value, { ttl })` 按次覆盖，不传则永久有效。local / session 的值会带上
过期时间落盘，读到过期值时就地删除；cookie 侧换算成 `maxAge` 秒（向上取整）。TTL 属于
业务持久化策略，平台原语（`createMemoryKeyValueStore` 等）仍只存字符串。

注入与读取：平台是 `startApp(app, platform, options)` / `mountApp(app, platform, options)` /
`renderApp(app, platform, options)` 的第二个参数，浏览器传 `browserPlatform`，SSR / 测试传
`createMemoryPlatform()`，其它宿主实现 `Platform` 即可。

```ts
const app = defineApp({
  modules: {
    clients: [http],
    services: [todos],
    routes,
  },
})

const handle = await startApp(app, createMemoryPlatform(), { env: {} })
```

- 模块层：`store` / `client` / `service` 的 `ctx.platform` 与应用是同一实例（层策略的
  `inputs` 已含 `platform`）。`ctx.platform.storage` 是底层原语：单点读写可以直接用，
  需要共享、前缀 / TTL / 命名规范时再用内置的 `LocalStore` / `SessionStore` /
  `CookieStore` 封装成 store，由 service 组合；内核与模块层不再出现 `localStorage` /
  `document.cookie`。
- 页面 / 布局：`useCore().platform` 或快捷方式 `usePlatform()`。
- 内核对平台的用法：主题与 i18n 用 `storage.local` 持久化、业务 client 走
  `ctx.fetch`（= `platform.fetch`）。
  其余浏览器行为（路由 head、主题 class、文档语言、系统外观、全局错误、错误日志下载、
  登录新窗口）由内核的 `host.ts` 直接操作浏览器，没有 DOM 时全部是空操作；
  `auth.signin` 的状态持久化默认走 `localStorageStore`（`AuthSigninOptions.store` 可覆盖）。
- `createMemoryPlatform({ local, session, cookie, fetch, logger })`：内存存储、内存 cookie
  jar、console 日志；`fetch` 默认转发运行环境的全局 `fetch`，SSR、单元测试与没有对应
  能力的宿主直接使用。
- **边界**：`ui` / `layout` / `components` / `hooks` 是浏览器渲染原语（Radix、滚动、
  `matchMedia` 等），仍直接使用 DOM API；没有 DOM 的宿主本来就要换掉这层 UI。
  本次抽象覆盖内核、模块层与状态型 feature，不强行给 UI 套宿主接口。

#### store 层

与 server 的 store 层同义：把需要共享、前缀 / TTL / 命名规范的持久化与本地缓存封装成
store 模块，再由 service 组合；单点读写可以直接用 `platform.storage`（可选层）。
页面只消费 service，不直接拿 store。

| layer | 输入 | ctx | 允许依赖 |
| --- | --- | --- | --- |
| store | `env` / `platform` | `env` / `platform` | 无 |
| client | `env` / `toaster` / `platform` / `fetch` | `env` / `stores` / `toaster` / `platform` / `fetch` | store |
| service | `env` / `toaster` / `platform` | `env` / `stores` / `clients` / `services` / `toaster` / `platform` | store / client / service |

```ts
export const drafts = defineStore({
  name: 'drafts',
  // 草稿保留 7 天
  create: ({ platform }) => new LocalStore(platform, { prefix: 'draft:', ttl: 7 * 24 * 60 * 60 * 1000 }),
})

export const session = defineStore({
  name: 'session',
  create: ({ platform }) => new SessionStore(platform),
})

export const locale = defineStore({
  name: 'locale',
  create: ({ platform }) => new CookieStore(platform, { ttl: 365 * 24 * 60 * 60 * 1000 }),
})

export const todosService = defineService({
  name: 'todos',
  uses: [drafts, http],
  create: ({ stores, clients }) => new TodosService(clients.http, stores.drafts),
})

export const app = defineApp({
  modules: {
    stores: [drafts],
    clients: [http],
    services: [todosService],
    routes,
  },
})
```

- `store` 是最底层，不声明 `uses`；client / service 通过 `uses` 得到 `ctx.stores` 视图。
- 组合根：`defineApp({ modules: { stores } })` 与 clients / services 一样是入口，被引用但
  没登记的 store 会报「必须登记在 stores 槽位」。
- store 是可选层：只有一处读写的持久化直接用 `platform.storage`；需要跨页面共享、前缀 /
  TTL / 命名规范时才封装成 store，不为一次读取长出一个模块。
- env 推导合并 store / client / service 的 `Env` 泛型（三层都能读 `env`；service 侧见
  5.13.7 的落地说明）。
- 三种 store 都支持 `ttl`（毫秒）：构造时是默认存活时间，`set(key, value, { ttl })` 按次
  覆盖，不传则永久有效。`LocalStore` / `SessionStore` 把过期时间跟值一起落盘，过期后读到
  即删；`CookieStore` 换算成 `maxAge` 秒（向上取整）。
- `CookieStore` 构造时的属性是默认值，`set(key, value, options)` 可按 key 覆盖 `ttl` /
  `maxAge` / `expires` / `path` 等；`remove(key, options)` 可覆盖 `path` / `domain`，用于
  删除写入位置与实例默认值不一致的 cookie。本次写入只指定一种有效期时，不会带上另一种。

#### 与 SSR 的边界

主题与 i18n 的初始值来自 `platform.storage.local` 与系统外观（`matchMedia`，没有 DOM 时
按浅色）；SSR 用 `createMemoryPlatform()` 时只能用 `defaultTheme` / `defaultLocale`，
注水后按本地偏好切换。SSR / SSG 首屏由 `renderApp` 提供（8.4），返回应用 HTML、文档
head、启动错误与可选 HTTP 状态码，不负责序列化 service 数据。

## 9. 公共 API 变更

> 本节是路由 v2 的公共面清单。已落地的是 `defineRoute`、
> `defineGuard`、节点 props 推导、`useCore` / `Core`、`Link` / `useNavigate` /
> `href` / 对象形式 `navigate`；保留类导航选项与 `App` 的 `Routes`
> 透传仍属 P1 / P2，实际导出以 `core/index.ts` 为准，落地状态见 5.13.1。

目录与导出整理（不兼容）：

- 顶层按能力域分：`core` / `ui` / `components` / `features` / `services` / `hooks` /
  `utils` / `layout`。`components` 只保留通用业务组件，shadcn 原语移到 `ui`；
  `services/cache-api`、`services/side-cache` 归入 `utils`，`services` 只放注册进模块图的
  状态服务。
- `package.json` 的 `exports` 逐条显式列出，删除 `./components/*`、`./features/*`、
  `./hooks/*`、`./services/*`、`./utils/*`、`./layout/*` 通配符；未列出的子路径不是公开
  API。原 `@taicode/common-web/loading-button` 这类写法改为
  `@taicode/common-web/components/loading-button`。

权限与管理入口（已落地）：

- `hasManagePermission` 成为 `AuthService` 的一等能力，内核默认实现为「权限
  快照中存在任意一个 `Allow` 且 `operationId` 含独立 `Any` 段的操作」，不按 service 过滤、
  无需配置；业务仅在需要补充非 `Any` 入口时覆盖。
- 删除 `hasAnyPermission` / `hasAnyOperation` / `hasAnyDataOperation` / `manageService`：
  管理入口判定只剩 `hasManagePermission` 一个出口，不再暴露或各自实现扫描逻辑。
- 管理入口不再公开为独立组件：`UserMenu` 订阅 auth，在内部固定文案、
  `ShieldCheckIcon` 与 `/manage`，排在普通菜单项之后、退出登录之前，不做入口级配置。

当前公共面（不兼容旧调用）：

- `defineRoute` 支持 `children` / `meta` / `head` / `loader` / `search` / `redirect` /
  `loading` / `error` / `notFound`；新增 `defineGuard`、`defineSearch`、`searchField`。
- `defineGuard` 增加 `server: 'run' | 'skip'`；守卫与 loader 上下文增加 `request`。
- `useCore`、`useRoutePath`、`useRouteMatch`、`useServiceState`；路由组件由内核按节点注入
  `params` / `search` / `data` / `children`，路由之下任意组件都能通过
  `useCore<typeof app>().services.<name>` 取 service。
- 类型 API：`RouteComponent` / `RouteComponentProps` /
  `RouteComponentType`、`Core`（`AppEnv` / `AppServices` 是它的推导输入）、
  `RoutePath`、`RoutePagePath`、`RouteParamsOf`、`RouteTargetParamsOf`、
  `RouteSearchOf<Routes, Path>`、`RouteDataOf`。
- `defineStore` / `defineClient` / `defineService`（`StoreModule` / `ClientModule` /
  `ServiceModule`、`StoreContextFor` / `ClientContextFor` / `ServiceContextFor`）；
  `defineApp` / `startApp` / `mountApp`；`handle.get` 从模块推导返回值，
  `AppStores` / `AppClients` / `AppServices` 是应用声明的推导输入。
- `renderApp`（SSR / SSG 首屏）：`{ html, head?, startupErrors }`，每次调用独立装配并在返回前释放模块。
- 运行期依赖 `@tanstack/react-router`（引擎，固定 minor），不依赖 Start。
- `defineApp({ modules: { auth, stores, clients, services, routes, guards }, runtime: { i18n, error } })`、
  `defineAuth` / `AuthConfig` / `AuthProvider`、`mountApp(app, platform, { container, env })`、
  `handle.startupErrors`、`handle.ready` / `handle.readyErrors`。
- service 订阅统一用 `useServiceState`（`useSyncExternalStore`）；可选基类 `StatefulService`
  （`StateSource`）提供 subscribe / snapshot / dispose，模块释放后内核自动释放它。
- `features/signin` 只导出 `useSignin()`；登录弹窗由根运行时在 `auth.signin` 存在时自动
  挂载，业务外壳不渲染弹窗、不包 Provider。票据状态与 auth 快照共用一份事实。
- `features/setup` 只导出 `SetupTemplate` / `useSetupCheck` 等组合原语，不提供整页
  `SetupPage`。字段、布局与提交载荷由业务页面用静态 JSX 持有并组合检查状态机，common
  只统一页面结构与检查行为，不再由服务端下发字段 schema。
- `features/system-config` 按「页面骨架 + 卡片 + 状态 hooks」导出
  `SystemConfigContent` / `SystemConfigCard` / `SystemConfigEditorDialog` /
  `ConfigField` / `useSystemConfigCatalog` / `useConfigEditor`。它只统一目录加载、
  卡片外观、编辑弹窗、草稿与保存状态；配置键、字段、默认值、校验规则和提交载荷仍由
  业务页面持有，不从服务端 schema 动态生成表单。
- `features/setup-bootstrap` 按中等粒度导出 `SetupBootstrapLayout` / `SetupBootstrapForm` /
  `SetupBootstrapTextField` / `SetupBootstrapPasswordField`，以及标准管理员 preset
  `SetupBootstrapPage`。壳和表单行为统一，字段由业务通过 render prop 组合；需要初始化
  管理员以外的配置时不必被整页 preset 限制。
- `/setup` 只收集没有它就无法启动或进入可操作状态的最小配置。SMTP、对象存储、OAuth、
  LDAP、品牌和高级策略等可选能力默认关闭，初始化后在管理端按需开启并校验；
  `/setup` 不是全量系统配置向导。非 account 服务连接账号服务的地址与服务间凭据是登录
  鉴权的硬前置，属于允许的最小启动项，不能和可选集成混为一谈。
- `components/data-table` 导出 `DataTableSelection`：传入 `selection` 后内置首列复选框，
  选择状态由业务受控，批量操作仍放在 `DataTable.toolbar`。
- 标准应用能力从 `core` 导出：`useTheme`（`Theme` / `ResolvedTheme` / `ThemeConfig` /
  `ThemeState`）、`useI18n`（`I18nConfig` / `I18nState` /
  `LocaleMessages` / `LocaleSource` / `I18nKeys`）、`toaster` 的类型 `ToastController` /
  `ToastOptions`、`logger` / `Logger` / `createErrorLogFilename`
  （`LogEntry` / `LoggerOptions`）。错误边界只作为内核内部实现，不导出组件。
- 平台抽象：`KeyValueStore` / `createMemoryKeyValueStore` / `createLocalStorageStore` / `createSessionStorageStore` /
  `localStorageStore` / `sessionStorageStore`、内置 `LocalStore` / `SessionStore` / `CookieStore`、
  `CookieClient` / `FetchLike` / `LogSink`、`Platform` / `createMemoryPlatform` /
  `createBrowserPlatform` / `browserPlatform` / `createConsoleLogSink`、
  `usePlatform`；平台由执行入口显式注入，模块通过 `ctx.platform` 读取（8.5 平台抽象）。
  `downloadText` 只在内核内部使用，不对外导出。

行为变化：

- 新增 `store` 层（`defineStore` / `defineApp({ modules: { stores } })`）：与 server 的 store 层同义，
  排在最底层，可读 `env` / `platform`；client / service 通过 `uses` 拿到 `ctx.stores`。
  env 推导改为合并 store / client / service 的 `Env` 泛型。
- `Platform.store` 拆成 `platform.storage`（`local` / `session` / `cookie`），并新增
  `platform.fetch`；主题与 i18n 改用 `storage.local`，业务 client 改用内核注入的
  `ctx.fetch`（= `platform.fetch`）。内置的 `LocalStore` / `SessionStore` / `CookieStore`
  直接包这三种原语。
- `DataTable` 的横向滚动条改为零高度 overlay 滑块：不占布局、不出现原生白轨道，支持拖动、
  点击跳转与容器滚动同步；表头全选只作用于当前筛选后的可选行，支持 indeterminate 与
  `isRowSelectable`。
- 平台收敛为 `storage` / `fetch` / `logger` 三样原语：原 `document` / `media` / `events` /
  `download` / `open` / `environment` 移出契约，改为内核内部的浏览器实现（`host.ts`），
  没有 DOM 时为空操作；新增 `platform.logger` 作为业务与内核的统一日志出口。
- 守卫从路由节点移到应用级 `guards`；`defineRoute` 不再接受 `guard`，改用 `meta`。
- `loading` 只在带 `component` 的节点上生效；分组与重定向的 loading 由内核内置兜底。
- `defineRoute` 的 `title` 对分组变为可选；带 `component` 的节点与重定向仍必填。
- `path: ''` 只允许出现在没有 `component` 的分组下（index 子路由）；合法性在装配期按
  父子关系校验。
- 地址策略固定为 history：`defineApp` 不提供配置项，宿主需要提供 SPA fallback。
- 匹配优先级由声明顺序改为引擎排名（静态 > 参数 > 可选 > 通配，同分按声明顺序）。
- 守卫从渲染期 gate 改为导航期 `beforeLoad`：通过后才提交 URL。
- `Router` 增加 `match()`、`back()`、`forward()`；`current()` 保留，但只返回 pathname。
- `navigate(path, options)` 接受路径模式与结构化 `params` / `search` / `hash` / `replace`；
  `href(path, options)` 生成同一套地址；`preserveParams` / `preserveSearch` /
  `preserveHash` / `scroll` 属 P1 剩余项（5.13.6）。
- `router.routes` 变为扁平页面摘要（静态、无参数的页面路径）；分组与重定向不出现。
- 全局布局改为路由树中的普通根布局节点；独立的 `shell` 配置槽位已删除。
- 视图是路由节点上的普通 React 组件，不是模块：没有 `create` / `uses` / 生命周期，
  也没有独立的 `path`。内核按节点声明推导并注入 `params` / `search` / `data`，有子路由
  时同时传入 `children`（5.13.4）。
- 不再有单独的布局类型或页面组件类型；带 `children` 的节点就是布局（5.3）。
- `loader` 的返回类型进入 `RouteDataOf`；组件的 `data` prop 直接得到该类型。loader
  上下文删除 `parent`，只含当前节点的 params / search；结果不向子级继承。
- 树级入口是 `RouteSearchOf<Routes, Path>`；组件的 `params` / `search` / `data` 一律只含
  当前节点，不再合并祖先。
- `defineRoute` 只来自 v2 路由模块；`app.ts` 的 v1 路由与页面类型移除。
- 内核默认挂载 Toaster：原先自己在布局里渲染 `<Toaster />` 的应用要删掉那一行，
  否则会出现两个浮层。
- 主题 / i18n 的 Provider 改由内核挂载：布局里原有的 `ThemeProvider` / `I18nextProvider`
  删除，改用 `useTheme` / `useI18n`（8.5）。
- 浏览器能力统一收敛在内核：`theme` / `i18n` 的持久化、路由 head、错误日志下载、登录
  新窗口与 `auth.signin` 的持久化都不再散落在业务里；平台只对外暴露 `storage` /
  `fetch` / `logger` 三样原语。
  `ThemeSwitcher` 改为消费 `useTheme()`（存储键固定为 `web-theme`，不再单独读写 `theme`）。
- 移除 `ServiceProvider` / `useService` / `useLocalService` / `useObserver` 及子路径
  `services/service`、`hooks/use-observer`；`mobx` / `mobx-react-lite` 不再是依赖。
  内核 auth service（票据实现由 `auth.signin` 内部持有）、`CachedFetchService` 改为普通类实现
  `subscribe` / `snapshot`；`CachedApi`、`SideCache` 退化为普通工具类（不注册进模块图）。

当前入口只保留新签名：`mountApp(app, platform, options)`、`startApp(app, platform, options)`、
`renderApp(app, platform, options)` 与 `useServiceState`；不提供旧签名重载。

## 10. notice 迁移方案

### 10.1 目标形态

```tsx
// auth 由独立 defineAuth 配置声明，组合根只登记 modules.auth
export const app = defineApp({
  modules: {
    auth,
    clients: [http],
    services: [account, globalVariable, eventClass, emailProvider, template],
    guards: [validateLocale],
    routes: [localeRoute],
  },
  runtime: {
    i18n,
  },
})
```

- 组合根集中声明 auth / store / client / service / guard / route 树，根布局属于路由树。
- locale 是顶层分组；登录、管理、404 都挂在它下面。
- 登录态、用户与权限统一由 auth service 提供；路由树只写 `access`。
- 页面从节点 props / `useCore().services` 取 service，状态订阅用 `useServiceState`；
  页面里的 MobX `observer` / `useObserver` 逐步替换为 `useServiceState`；common-web 不再
  依赖 MobX，也不引入新的状态库。

### 10.2 notice 现有用法 → 内核写法

notice 当前直接写 TanStack 文件路由；迁移后只写内核 DSL，DSL 到引擎的编译见 5.12。

| 当前（TanStack） | 迁移后（内核） |
| --- | --- |
| `rootRoute` | 路由树中的根布局节点 + 内核内置根视图 |
| `'/{-$locale}'` | `defineRoute({ path: '/:locale?', children })`；locale 由全局 `validateLocale` 守卫处理 |
| `/manage` + `Outlet` | `defineRoute({ path: 'manage', title, component: dashboardView, access: 'authenticated', children })`；组件把 `children` 放在原 `Outlet` 的位置 |
| `indexRoute` | `defineRoute({ path: '', title, component })`，只挂在没有 `component` 的分组下 |
| `validateSearch` | `search: defineSearch({ ... })`（或自定义 `parse` / `serialize`） |
| `beforeLoad` | 应用级 `guards` 读取 `access` / `meta`，由内核编译进 `beforeLoad` |
| `redirect` | 守卫返回值 |
| `notFoundComponent` | 节点 `notFound`，没有则用内核内置 404 |
| `defaultPendingComponent` | 叶子 `loading`，没有则用内核内置加载态 |
| `errorComponent` | 节点 `error`，没有则用内核内置兜底页 |
| `Link` / `useNavigate` | `Link` / `useNavigate` |
| `useParams` / `useSearch` | 节点组件的 `props.params` / `props.search`（只含当前节点自己的定义） |
| `useRouterState` | `useRouteMatch` / `router.subscribe` |
| `createFileRoute` | 节点 `component`；路由树集中声明，后续可再拆分 |

`guards.ts` 里的 `ROUTE_POLICIES` 改成「路由写 `access` + 应用级 auth service」；
快照缓存、刷新与判定都收口在 auth service 内部：

```tsx
// 路由侧：只声明策略
defineRoute({
  path: 'global-variables',
  title: '全局变量',
  component: globalVariablesPage,
  search: globalVariableSearch,
  access: ['authenticated', 'global-variable:read'],
})

// 应用侧：auth 配置在独立文件中声明，组合根只登记 modules.auth
defineApp({
  modules: {
    auth,
    guards: [validateLocale],
    routes: [localeRoute],
  },
})
```

### 10.3 守卫与 locale

- `validateLocale`：全局守卫，支持的 locale 才放行；非法前缀重定向到默认 locale
  （`replace`）；无前缀按默认 locale 处理，不强制补前缀。守卫只做校验与重定向；真正切
  语言由布局或 locale 分组视图读 `useRouteMatch().params.locale` 后调 `setLocale`
  （8.5）——守卫在渲染前执行，读不到 React 状态。
- locale 分组没有自己的视图，只负责包装与 index 页面装配；页面文案走 `useI18n().t`。
  需要沿用现有 i18next 资源时，在应用里把资源转成 `LocaleMessages`（或返回它的 loader）
  交给 `defineApp({ runtime: { i18n } })`，页面不再直接依赖 i18next 的 Provider。
- 登录重定向回调只接收 `{ match, reason }`，保留 `redirect` query 时从 `match` 读取
  原始路径、query 与 hash；不把 services、signal 或整个 guard 上下文交给回调。
- 权限由路由 `access` 驱动，应用级 auth 只通过 `modules.auth` 登记一次；新增路由只需在
  路由树上写 `access`，不会漏掉鉴权。
- 快照缓存放 auth service，键包含用户与会话版本；登出时调用 `reset()`。

### 10.4 迁移步骤与回滚

| 步骤 | 内容 | 验收 | 回滚 |
| --- | --- | --- | --- |
| 0 | 记录现有路由、URL 形态、权限矩阵、关键截图；跑现有 e2e | 基线可重复 | — |
| 1 | service 改为 `subscribe` / `snapshot` 契约，试点页用 `useServiceState` 订阅 | 试点页数据、HMR、错误态正常 | 保留旧入口 |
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
| history 地址需要 SPA fallback | 预发先验证；部署前确认宿主的回落规则 |
| 重定向循环 | 10 跳上限 + 守卫单测 |
| StrictMode 下页面重复挂载、重复取数 | 全局 service 的加载动作幂等并共享 in-flight；页面 effect 可重复调用 |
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
- 主题与语言：切换、持久化、刷新后保持；`<html lang>` 与 `<html class="dark">` 正确；
  根布局、页面、错误页读到同一份状态。
- Toaster：成功 / 失败提示、跟随主题，只挂一个浮层。
- 异步组件与错误边界：懒加载 fallback、chunk 失败重试、祖先 `error` 接管、内置兜底页。
- 移动端导航（由应用 shell 负责，不属于内核）。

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
- **导航**：`href` 的参数填充、schema 序列化、默认值省略、锚点；history 地址；
  Link 修饰键 / target / preventDefault；`navigate` 透传 `replace`；`useNavigate` 的
  类型化目标（`navigation.test.tsx`）。basename、`aria-current`、preserve 类选项待补。
- **URL 契约**：history 地址下的 match（params/search/hash）；
  query 同名键、编码字符、空值、数组；只改 query 不重挂页面；只改锚点走 replace；
  跨路径清空锚点；锚点解码。
- **滚动 / 焦点**：路径变化回顶部、query 保持、popstate 恢复、hash 元素滚动、
  `focusOnNavigate`。
- **HMR**：改叶子保留父视图/shell/service；改中间节点只重挂该子树；改 routes 结构；
  改 service 重建实例；改 shell 重挂整树。
- **生命周期**：create/init 顺序与按依赖并行、失败语义、dispose 逆序、HMR 跳过阶段、
  首次提交后执行 ready、ready 失败进 `readyErrors` 且不砸应用、SSR 不执行 ready、
  未挂载的装配在释放时结算 ready、StrictMode 幂等。
- **标准应用能力**：错误边界三级回退（本节点 / 祖先 / 内置兜底页）、`searchError` 不抛错、
  内置 Suspense 托管 `React.lazy` 页面、内核错误边界的 fallback / reset（内部组件测试）、
  `useCore().toaster` 与模块 ctx 的 `toaster` 是同一实例、
  主题（system 解析、持久化、`dark` class、`color-scheme`）、
  i18n（插值、回退、按需加载、非法 locale、`<html lang>`、持久化、类型化的 key）；
  logger（级别过滤、transport、订阅、导出内容、下载文件名）。
- **SSR / SSG**：`renderApp` 按 URL 装配、loader 与 head、request（cookie / header）、
  `server: 'skip'` 守卫、`React.lazy` 等内容就绪再输出、404 无 head、loader 错误进
  `startupErrors` 且 `error` 组件照常输出、渲染后模块已释放。
- **类型**（`tsc --noEmit`）：`path` 字面量、`children` / `routes` 元组、`RouteParamsOf`
  只含当前节点、`RouteTargetParamsOf` 含完整路径、`RouteSearchOf` / `RouteDataOf` 不取
  祖先、`RouteComponentProps` 与节点 `path` / `search` / `loader` 一致、`useCore`
  的 `get` 返回模块值、`handle.get`、重复模块名；负例用 `@ts-expect-error`。
- **兼容**：迁移后的运行时测试通过；扁平路由 demo 行为不变；v2 路由可从公共入口导入。
- **迁移冒烟**：notice 试点页 + console 全路由按 10.6 清单。

## 12. 实施计划

| 阶段 | 内容 | 退出标准 |
| --- | --- | --- |
| 0 | 契约与类型骨架：URL 语义测试、统一路由模型（page / group / redirect）、`defineRoute` 字面量/元组、`RouteComponentProps` 类型测试、引擎编译映射与排名用例 | 契约测试先红后绿；类型示例可编译；公共入口只暴露新模型 |
| 1 | 路由编译层：树模型 → 引擎路由树、嵌套渲染（component + children）、节点 props 注入、默认 history、滚动/焦点 | demo 有嵌套示例；运行时与类型测试通过；每个节点组件能拿到自己的 params/search/data |
| 1.5 | 全局守卫（`beforeLoad`）、`defineSearch`、redirect、`loader`、`head`、内置兜底页、叶子 loading/error | 守卫、search、loader、head 测试通过；notice 路由可平移到测试桩 |
| 2 | service 订阅契约（`subscribe` / `snapshot` + `useSyncExternalStore`）、全局 service 注入与页面消费、shell env | 试点页用 `useServiceState` 订阅全局 service 跑通；生命周期测试通过 |
| 3 | 可选 `http`、`handle.startupErrors` 上报、service `key` | 独立入口构建通过；文档与示例补齐 |
| 4 | notice 正式迁移 | 10.6 全量通过；旧路由声明移除，引擎保留 |
| 5 | SSR / SSG：`renderApp`、请求上下文、head、静态枚举（首屏已落地）；客户端注水与脱水未排期 | 首屏 SSR 输出符合 8.4 |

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
8. ~~`ready` 失败面~~：已在 handle 上补 `ready` / `readyErrors`；失败只记录，不中断其余模块，关闭。
9. **SSR / SSG 启动时机**：先做静态页（SSG）还是直接 SSR？决定阶段 5 的排期。
10. ~~hash 模式保留范围~~：已定——地址固定为 history，宿主负责 SPA fallback（5.6）
    的测试覆盖。
11. **引擎版本策略**：锁 minor + 升级跑契约测试是否足够，还是需要更贴 latest？
12. ~~视图与路由的绑定校验~~：内核只管理到 route，不引入 `definePages` 这类页面注册表
    ——页面是节点上的普通组件，没有独立 `path` 可校验；绑定在 `defineRoute` 调用处由
    props 泛型检查，关闭。
13. ~~全局注册 vs 显式泛型~~：已选择显式泛型（`defineRoute` 数组 + `useCore`），
    不引入 `AppRegister` 这类全局增强；库 / 测试需要时直接传 `Routes` 或
    `RouteComponentProps`。
14. ~~loader 的祖先上下文~~：按「谁定义谁消费」，loader 只拿当前节点上下文，不提供祖先
    params / search / data；跨层用完整路径、Context 或 service，关闭。`parent` 字段删除。
15. **严格编译选项**：`exactOptionalPropertyTypes` 与 `noUncheckedIndexedAccess` 的
    上线顺序；`target: es2017` 与 `lib: ES2022` 是否对齐？
16. **导航 search 的必填元信息**：`defineSearch` 的 `default` / `optional` 目前不进
    `SearchSchema` 类型，导航时无法判断哪些字段可省略。是否给 schema 增加 required
    键的幻影字段，让 `navigate` / `Link` 只要求真正必填的字段？（推荐 P1；当前保守，
    有 default 的字段也要求传入。）
