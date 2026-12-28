import type { WebAccess, WebAuthService } from '../../builtin/auth/index.js'
import type { ErrorRuntime } from '../../builtin/errors/index.js'
import type { WebI18nConfig } from '../../builtin/i18n/index.js'
import type { Platform } from '../../builtin/platform/index.js'
import type { WebToast } from '../../builtin/toast/index.js'
import type { AnyWebApp, WebAppEnv, WebAppServices } from '../app/define.js'
import type { WebGuardTask, WebRequestContext } from './guard.js'
import type { WebViewOf } from '../unit/define.js'
import type {
  WebAppRoute,
  WebRouteHead,
  WebRouteMatchTrailEntry,
  WebRoutePlanNode,
  WebRouteSummary,
} from './route.js'
import type { WebSearchInput } from './search.js'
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
  readonly trail: readonly WebRouteMatchTrailEntry[]
  /** root → leaf 合并后的文档 head；页面说明从这里读取 */
  readonly head?: WebRouteHead
  readonly meta: Readonly<Record<string, unknown>>
  /** 链上合并后的权限表达式；未声明时为 undefined */
  readonly access?: WebAccess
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
 * 路由组件能拿到的公开 core：应用级 env、路由器、service 映射、toast 与宿主平台。
 *
 * 泛型参数就是 `defineWeb` 的产物：页面写 `useCore<typeof app>()`，env 与 services
 * 都从应用定义推导。`services` 的键来自 `defineWeb` 的 `services` 槽位；模块层只开放
 * service，client 不暴露给页面。auth / errors 等内核运行态不在这里暴露，分别只通过
 * `useAuth()` 与 `useAction` / `useErrorText` 消费。
 */
export interface WebCore<App extends AnyWebApp = AnyWebApp> {
  readonly env: WebAppEnv<App>
  readonly router: WebRouter
  readonly services: WebViewOf<WebAppServices<App>, 'service'>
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

export interface WebRouterOptions {
  readonly plan: readonly WebRoutePlanNode[]
  readonly services: Readonly<Record<string, unknown>>
  readonly env: object
  readonly shell?: WebShell
  /** 应用级守卫；已归一化（函数形态统一成 `{ uses, run }`） */
  readonly guards?: readonly WebGuardTask[]
  /** 应用级 auth service 与启动策略，由 `defineWeb({ auth })` 注入 */
  readonly auth?: WebAuthRuntime
  /** 语言包声明；不传时 `t(key, fallback)` 直接返回兜底文案 */
  readonly i18n?: WebI18nConfig
  /** 由装配器注入的共享错误运行时；直接调用 router 时使用默认实例。 */
  readonly errors?: ErrorRuntime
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

export interface WebAuthRuntime {
  readonly service: WebAuthService
  readonly preload?: boolean
  /** 命中内置「需要登录」页时是否自动拉起登录弹窗；默认开启 */
  readonly autoSignin?: boolean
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
