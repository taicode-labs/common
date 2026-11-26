// web 模块：分层策略 + 模块定义 + 装配器 + React 挂载入口。
//
// 只解决「谁先构造、谁拿得到谁、谁负责释放、渲染到哪」。路由组件不是模块：本节点数据由
// props 注入，完整 core（env / router / services）由 `useWebCore()` 提供，因此不需要为每个页面
// 声明 uses，也没有页面级模块的生命周期。
//
// 公开面只保留业务要写的东西：client / service 模块、路由树、外壳与挂载入口；内置
// router / 根应用以及 react:router、react:app 两层的模块类型都是实现细节。
export { defineClient, defineService, defineWebModule, getWebModuleDefinition } from './define.js'
export type {
  ClientContextFor,
  CompiledWebModuleDefinition,
  ServiceContextFor,
  WebClientModule,
  WebModule,
  WebModuleContext,
  WebModuleDefinition,
  WebModuleUses,
  WebServiceModule,
  WebViewOf,
} from './define.js'

export { webLayers } from './layers.js'
export type { WebLayer } from './layers.js'

export { defineSearch, searchField } from './search.js'
export type {
  SearchOf,
  SearchValueOf,
  WebSearchDefinition,
  WebSearchField,
  WebSearchInput,
  WebSearchSchema,
} from './search.js'

export { defineRoute, defineRoutes, planRoutes } from './route.js'
export type {
  DefaultSearch,
  RouteDataOf,
  RouteEntries,
  RouteNodeSearchOf,
  RoutePagePath,
  RouteParams,
  RouteParamsOf,
  RoutePath,
  RouteSearchOf,
  RouteTargetParamsOf,
  WebAppGroupRoute,
  WebAppPageRoute,
  WebAppRedirectRoute,
  WebAppRoute,
  WebExoticPageRouteInput,
  WebGroupRouteInput,
  WebPageRouteInput,
  WebRedirectRouteInput,
  WebRouteBase,
  WebRouteComponent,
  WebRouteComponentProps,
  WebRouteComponentRef,
  WebRouteErrorComponent,
  WebRouteExoticComponent,
  WebRouteHead,
  WebRouteLoader,
  WebRouteLoaderContext,
  WebRouteLoaderDefinition,
  WebRouteMatch,
  WebRouteMatchOf,
  WebRouteNotFoundComponent,
  WebRoutePageMatch,
  WebRoutePlanNode,
  WebRouteRedirectMatch,
  WebRouteSummary,
} from './route.js'

export { defineWebApp, defineWebShell, startWebApp } from './app.js'
export type {
  StartWebAppOptions,
  WebApp,
  WebAppClients,
  WebAppDefinition,
  WebAppEnv,
  WebAppHandle,
  WebAppServices,
  WebModuleGetter,
  WebShellContext,
  WebShellDefinition,
  WebShellFactory,
} from './app.js'

export { mountWebApp } from './mount.js'
export type { MountWebAppOptions, WebAppMount } from './mount.js'

export { useServiceState } from './use-service-state.js'
export type { ServiceStore } from './use-service-state.js'

export { useWebCore } from './router.js'
export type {
  WebAppCore,
  WebCore,
  WebRouteMatchView,
  WebRouter,
  WebRouterRuntime,
  WebShellProps,
} from './router.js'
