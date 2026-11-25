// web 模块：分层策略 + 模块定义 + 装配器 + React 挂载入口。
//
// 只解决「谁先构造、谁拿得到谁、谁负责释放、渲染到哪」；组件拿 service 靠 page 模块在
// create 时闭包传入，不做全局查找。页面级临时 service 也不在模块图内：它随组件挂载存在、
// 随卸载消失，生命周期不属于应用。
//
// 公开面只保留业务要写的东西：client / service 模块、页面模块、路由树、外壳与挂载入口；
// 内置 router / 根应用以及 react:router、react:app 两层的模块类型都是实现细节。
export { defineClient, definePage, defineService, defineWebModule, getWebModuleDefinition } from './define.js'
export type {
  ClientContextFor,
  CompiledWebModuleDefinition,
  PageContextFor,
  PageDefinitionContext,
  ServiceContextFor,
  WebClientModule,
  WebModule,
  WebModuleContext,
  WebModuleDefinition,
  WebModuleUses,
  WebPage,
  WebPageComponent,
  WebPageComponentProps,
  WebPageDefinition,
  WebPageLoader,
  WebPageModule,
  WebPageModuleDefinition,
  WebPageRenderContext,
  WebServiceModule,
  WebViewOf,
} from './define.js'

export { webLayers } from './layers.js'
export type { WebLayer } from './layers.js'

export { defineRoute, defineRoutes, planRoutes } from './route.js'
export type {
  DefaultSearch,
  RegisteredRoutes,
  RouteApi,
  RouteApiOf,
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
  WebAppRegister,
  WebAppRoute,
  WebGroupRouteInput,
  WebPageRouteInput,
  WebRedirectRouteInput,
  WebRouteBase,
  WebRouteErrorComponent,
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
  WebAppDefinition,
  WebAppHandle,
  WebShellContext,
  WebShellDefinition,
  WebShellFactory,
} from './app.js'

export { mountWebApp } from './mount.js'
export type { MountWebAppOptions, WebAppMount } from './mount.js'

export { useServiceState } from './use-service-state.js'
export type { ServiceStore } from './use-service-state.js'

export type { WebRouteMatchView, WebRouter, WebRouterRuntime, WebShellProps } from './router.js'
