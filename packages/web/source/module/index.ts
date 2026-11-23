// web 模块：分层策略 + 模块定义 + 装配器 + React 挂载入口。
//
// 只解决「谁先构造、谁拿得到谁、谁负责释放、渲染到哪」；组件拿 service 靠 page 模块在
// create 时闭包传入，不做全局查找。页面级临时 service 也不在模块图内：它随组件挂载存在、
// 随卸载消失，生命周期不属于应用。
export { defineClient, defineService, defineWebModule, getWebModuleDefinition } from './define.js'
export type {
  ClientContextFor,
  CompiledWebModuleDefinition,
  PageContextFor,
  RootContextFor,
  RouterContextFor,
  ServiceContextFor,
  WebClientModule,
  WebModule,
  WebModuleContext,
  WebModuleDefinition,
  WebModuleUses,
  WebPageModule,
  WebRootModule,
  WebRouterModule,
  WebServiceModule,
  WebViewOf,
} from './define.js'

export { webLayers } from './layers.js'
export type { WebLayer } from './layers.js'

export { defineRoute, defineWebApp, defineWebShell, startWebApp } from './app.js'
export type {
  StartWebAppOptions,
  WebApp,
  WebAppDefinition,
  WebAppHandle,
  WebAppRoute,
  WebPage,
  WebPageComponent,
  WebPageLoader,
  WebShellContext,
  WebShellDefinition,
  WebShellFactory,
} from './app.js'

export { createHashRouter, RouterView, WebAppRoot } from './router.js'
export type { RouterViewProps, WebAppRootProps, WebLayout, WebLayoutProps, WebRoute, WebRouter, WebShell, WebShellProps } from './router.js'

export { mountWebApp } from './mount.js'
export type { MountWebAppOptions, WebAppMount } from './mount.js'

export { useServiceState } from './use-service-state.js'
export type { ServiceStore } from './use-service-state.js'
