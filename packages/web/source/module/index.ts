// web 模块：分层策略 + 模块定义 + 极简装配器。
//
// 只解决「谁先构造、谁拿得到谁、谁负责释放」；React 绑定（`useModule`、Provider）不在这里——
// 页面级临时 service 也不在模块图内：它随组件挂载存在、随卸载消失，生命周期不属于应用。
export { defineWebModule, getWebModuleDefinition } from './define.js'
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

export { defineWebApp, startWebApp } from './app.js'
export type { StartWebAppOptions, WebApp, WebAppHandle } from './app.js'
