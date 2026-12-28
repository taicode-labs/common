// web core：`design/` 放声明与装配，`builtin/` 放开箱能力；本文件是唯一公开出口。
//
// 只解决「谁先构造、谁拿得到谁、谁负责释放、渲染到哪」。路由组件不是模块：本节点数据由
// props 注入，公开 core（env / router / services / toast / platform）由 `useCore()` 提供，
// 因此不需要为每个页面
// 声明 uses。页面不持有模块，也没有页面级 service：业务状态统一由全局 service 承担，页面
// 只保留自己的 UI 状态。
//
// 公开面只保留业务要写的东西：client / service 模块、路由树、外壳与挂载入口；内置
// router / 根应用以及 react:router、react:app 两层的模块类型都是实现细节。
export { defineClient, defineService, defineStore } from './design/unit/define.js'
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
} from './design/unit/define.js'

export { webLayers } from './design/unit/layers.js'
export type { WebLayer } from './design/unit/layers.js'

export type {
  ApplySigninResult,
  WebAuthEffect,
  WebAuthPermission,
  WebAuthService,
  WebAuthState,
  WebAccess,
  WebOperation,
  WebOperationKey,
  WebSigninCheck,
  WebSigninDialogStatus,
  WebSigninService,
  WebSigninState,
  WebSigninStatus,
  WebSigninTicket,
} from './builtin/auth/index.js'
export {
  AuthService,
  createAuthKey,
  PermissionGuard,
  useAuth,
  useOptionalAuth,
  useOptionalPermissions,
  usePermissions,
} from './builtin/auth/index.js'
export type {
  AuthOptions,
  AuthSnapshot,
  AuthSnapshotLoader,
  AuthSigninOptions,
  CheckStatusResult,
  OptionalPermissions,
  Permissions,
  PermissionGuardProps,
  SigninApiError,
  UsePermissionsOptions,
  WebAuthDecision,
} from './builtin/auth/index.js'

export { defineSearch, searchField } from './design/router/search.js'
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
} from './design/router/search.js'

export { defineGuard } from './design/router/guard.js'
export type {
  WebGuard,
  WebGuardContext,
  WebGuardDefinition,
  WebGuardFunction,
  WebGuardResult,
  WebRequestContext,
  WebRouteMeta,
} from './design/router/guard.js'

export { defineRoute, planRoutes } from './design/router/route.js'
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
  WebRouteMatchTrailEntry,
  WebRouteMatchOf,
  WebRouteNotFoundComponent,
  WebRoutePageMatch,
  WebRoutePlanNode,
  WebRouteRedirect,
  WebRouteRedirectContext,
  WebRouteRedirectMatch,
  WebRouteSummary,
  WebRouteTarget,
  WebRouteTitle,
  WebRouteTitleContext,
  WebRouteTrailEntry,
} from './design/router/route.js'

export {
  defineErrorCatalog,
  formatError,
  isCancelledError,
} from './builtin/errors/index.js'
export type {
  ErrorCatalog,
  ErrorDecision,
  ErrorDescriptor,
  ErrorKind,
  ErrorMessageSet,
  ErrorPolicy,
  ErrorPolicyContext,
  ErrorPresentation,
  ErrorSource,
  WebAppErrorOptions,
} from './builtin/errors/index.js'

export { useAction, useErrorText } from './builtin/action/index.js'
export type {
  WebAction,
  WebActionOptions,
  WebActionPresentation,
  WebActionResult,
} from './builtin/action/index.js'

export { defineWeb, defineWebShell } from './design/app/define.js'
export { createAuthGuard } from './design/app/auth.js'
export type {
  AuthGuardOptions,
  WebAppAuthOptions,
  WebAuthDeniedContext,
  WebAuthDeniedHandler,
} from './design/app/auth.js'
export { startWebApp } from './design/app/boot/assemble.js'
export type {
  WebApp,
  WebAppAuthService,
  WebAppClients,
  WebAppDefinition,
  WebAppEnv,
  WebAppI18n,
  WebAppI18nKeys,
  WebAppServices,
  WebAppStores,
  WebShellContext,
  WebShellDefinition,
  WebShellFactory,
} from './design/app/define.js'
export type { StartWebAppOptions, WebAppHandle, WebModuleGetter } from './design/app/boot/assemble.js'

export { mountWebApp } from './design/app/mount.js'
export type { MountWebAppOptions, WebAppMount } from './design/app/mount.js'

export { renderWeb } from './design/app/render.js'
export type { RenderWebOptions, WebRenderResult } from './design/app/render.js'

export { StatefulService } from './builtin/state/index.js'
export type { StateSource } from './builtin/state/index.js'
export { useServiceState } from './builtin/state/use-service-state.js'
export type { WebToast, WebToastOptions } from './builtin/toast/index.js'
export { useTheme } from './builtin/theme/index.js'
export type { WebResolvedTheme, WebTheme, WebThemeConfig, WebThemeState } from './builtin/theme/index.js'
export {
  DEFAULT_WEB_COLOR_THEME,
  WEB_COLOR_THEMES,
  WEB_COLOR_THEME_ATTRIBUTE,
  useColorTheme,
} from './builtin/theme/color-theme.js'
export type {
  WebColorTheme,
  WebColorThemeConfig,
  WebColorThemeOption,
  WebColorThemeState,
} from './builtin/theme/color-theme.js'
export { defineI18n, useI18n, useOptionalI18n } from './builtin/i18n/index.js'
export { useTranslate } from './builtin/i18n/use-translate.js'
export type {
  Translate,
  TranslateMessages,
  TranslateParams,
} from './builtin/i18n/use-translate.js'
export type {
  WebI18nConfig,
  WebI18nKeys,
  WebI18nState,
  WebLocaleLoader,
  WebLocaleMessages,
} from './builtin/i18n/index.js'

export { WebLogger, errorLogFilename, logger } from './builtin/logger/index.js'
export type { WebLogEntry, WebLoggerOptions } from './builtin/logger/index.js'

export {
  CookieStore,
  LocalStore,
  SessionStore,
  createMemoryStore,
  createLocalStorageStore,
  createSessionStorageStore,
  localStorageStore,
  sessionStorageStore,
} from './builtin/platform/store.js'
export type {
  CookieStoreOptions,
  CookieStoreSetOptions,
  KeyValueStore,
  KeyValueStoreOptions,
  KeyValueStoreSetOptions,
} from './builtin/platform/store.js'

export {
  createConsoleLogSink,
  createMemoryCookieClient,
  createMemoryPlatform,
  createBrowserCookieClient,
  createBrowserPlatform,
  browserPlatform,
} from './builtin/platform/index.js'
export type {
  CookieClient,
  CookieOptions,
  FetchLike,
  LogSink,
  MemoryPlatformOptions,
  Platform,
  PlatformStorage,
} from './builtin/platform/index.js'

export { useCore, useOptionalCore, usePlatform, useRouteMatch, useRoutePath } from './design/router/runtime/context.js'
export type {
  WebAuthRuntime,
  WebCore,
  WebHrefOptions,
  WebNavigateOptions,
  WebRouteMatchView,
  WebRouter,
  WebShellProps,
} from './design/router/define.js'

export { Link, useNavigate } from './design/router/runtime/navigation.js'
export type { WebLinkProps, WebNavigate } from './design/router/runtime/navigation.js'
