// web 模块：分层策略 + 模块定义 + 装配器 + React 挂载入口。
//
// 只解决「谁先构造、谁拿得到谁、谁负责释放、渲染到哪」。路由组件不是模块：本节点数据由
// props 注入，完整 core（env / router / services）由 `useCore()` 提供，因此不需要为每个页面
// 声明 uses。页面不持有模块，也没有页面级 service：业务状态统一由全局 service 承担，页面
// 只保留自己的 UI 状态。
//
// 公开面只保留业务要写的东西：client / service 模块、路由树、外壳与挂载入口；内置
// router / 根应用以及 react:router、react:app 两层的模块类型都是实现细节。
export { defineClient, defineService, defineStore } from './define.js'
export type {
  ClientContextFor,
  ServiceContextFor,
  StoreContextFor,
  WebClientModule,
  WebModule,
  WebModuleContext,
  WebModuleDefinition,
  WebModuleUses,
  WebServiceModule,
  WebStoreModule,
  WebViewOf,
} from './define.js'

export { webLayers } from './layers.js'
export type { WebLayer } from './layers.js'

export type {
  WebAuthEffect,
  WebAuthMode,
  WebAuthPermission,
  WebAuthPermissionKey,
  WebAuthRequirement,
  WebAuthService,
  WebAuthState,
  WebSigninCheck,
  WebSigninDialogStatus,
  WebSigninService,
  WebSigninState,
  WebSigninStatus,
  WebSigninTicket,
} from './auth.js'

export { defineSearch, searchField } from './search.js'
export type {
  SearchOf,
  SearchValueOf,
  WebSearchDefinition,
  WebSearchField,
  WebSearchInput,
  WebSearchPatch,
  WebSearchSchema,
  WebSearchUpdate,
  WebSearchUpdateOptions,
} from './search.js'

export { defineGuard } from './guard.js'
export type {
  WebGuard,
  WebGuardContext,
  WebGuardDefinition,
  WebGuardFunction,
  WebGuardResult,
  WebPermissionMode,
  WebRequestContext,
  WebRouteMeta,
} from './guard.js'

export { defineRoute, planRoutes } from './route.js'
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
  WebRouteBreadcrumb,
  WebRouteBreadcrumbContext,
  WebRouteBreadcrumbItem,
  WebRouteBreadcrumbResult,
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
  WebRouteTarget,
  WebRouteTrailEntry,
} from './route.js'

export type {
  WebErrorAction,
  WebErrorContext,
  WebErrorDecision,
  WebErrorPolicy,
  WebErrorSource,
} from './errors.js'

export { defineWeb, defineWebShell, startWebApp } from './app.js'
export type {
  StartWebAppOptions,
  WebAppAuthOptions,
  WebAuthDeniedHandler,
  WebApp,
  WebAppAuthService,
  WebAppClients,
  WebAppDefinition,
  WebAppEnv,
  WebAppHandle,
  WebAppI18n,
  WebAppI18nKeys,
  WebAppServices,
  WebAppStores,
  WebModuleGetter,
  WebShellContext,
  WebShellDefinition,
  WebShellFactory,
} from './app.js'

export { mountWebApp } from './mount.js'
export type { MountWebAppOptions, WebAppMount } from './mount.js'

export { renderWeb } from './render.js'
export type { RenderWebOptions, WebRenderResult } from './render.js'

export { ServiceStore } from './service-store.js'
export type { StateSource } from './service-store.js'
export { useServiceState } from './use-service-state.js'
export type { WebToast, WebToastOptions } from './toast.js'
export { useTheme } from './theme.js'
export type { WebResolvedTheme, WebTheme, WebThemeConfig, WebThemeState } from './theme.js'
export {
  DEFAULT_WEB_COLOR_THEME,
  WEB_COLOR_THEMES,
  WEB_COLOR_THEME_ATTRIBUTE,
  WebColorThemeProvider,
  useColorTheme,
} from './color-theme.js'
export type {
  WebColorTheme,
  WebColorThemeConfig,
  WebColorThemeOption,
  WebColorThemeState,
} from './color-theme.js'
export { defineI18n, useI18n, useOptionalI18n } from './i18n.js'
export { useTranslate } from './use-translate.js'
export type {
  Translate,
  TranslateMessages,
  TranslateParams,
} from './use-translate.js'
export type {
  WebI18nConfig,
  WebI18nKeys,
  WebI18nState,
  WebLocaleLoader,
  WebLocaleMessages,
} from './i18n.js'

export { WebLogger, errorLogFilename, logger } from './logger.js'
export type { WebLogEntry, WebLoggerOptions } from './logger.js'

export {
  CookieStore,
  LocalStore,
  SessionStore,
  createMemoryStore,
  createLocalStorageStore,
  createSessionStorageStore,
  localStorageStore,
  sessionStorageStore,
} from './store.js'
export type {
  CookieStoreOptions,
  CookieStoreSetOptions,
  KeyValueStore,
  KeyValueStoreOptions,
  KeyValueStoreSetOptions,
} from './store.js'

export {
  createConsoleLogSink,
  createMemoryCookieClient,
  createMemoryPlatform,
  createBrowserCookieClient,
  createBrowserPlatform,
  browserPlatform,
} from './platform.js'
export type {
  CookieClient,
  CookieOptions,
  FetchLike,
  LogSink,
  MemoryPlatformOptions,
  Platform,
  PlatformStorage,
} from './platform.js'

export { useCore, useOptionalCore, usePlatform, useRouteMatch, useRoutePath } from './router.js'
export type {
  WebAuthRuntime,
  WebCore,
  WebHrefOptions,
  WebNavigateOptions,
  WebRouteMatchView,
  WebRouter,
  WebShellProps,
} from './router.js'

export { Link, useNavigate } from './navigation.js'
export type { WebLinkProps, WebNavigate } from './navigation.js'
