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
  ClientModule,
  ServiceModule,
  StoreModule,
  ViewOf,
} from './design/unit/define.js'

export type {
  AuthEffect,
  AuthPermission,
  AuthService,
  AuthState,
  Access,
  Operation,
  OperationKey,
  SigninCheckResult,
  SigninDialogStatus,
  SigninService,
  SigninState,
  SigninStatus,
  SigninTicket,
} from './builtin/auth/index.js'
export {
  DefaultAuthService,
  createAuthKey,
  PermissionGuard,
  useAuth,
  useOptionalPermissions,
  usePermissions,
} from './builtin/auth/index.js'
export type {
  AuthSnapshot,
  AuthSnapshotLoader,
  AuthSigninOptions,
  DefaultAuthServiceOptions,
  OptionalPermissions,
  Permissions,
  PermissionGuardProps,
  SigninApiError,
  UsePermissionsOptions,
  AuthDecision,
} from './builtin/auth/index.js'

export { defineSearch, searchField } from './design/router/search.js'
export type {
  SearchOf,
  SearchValueOf,
  SearchDefinition,
  SearchField,
  SearchInput,
  SearchPatch,
  SearchSchema,
  SearchUpdate,
  SearchUpdateOptions,
} from './design/router/search.js'

export { defineGuard } from './design/router/guard.js'
export type {
  Guard,
  GuardContext,
  GuardDefinition,
  GuardFunction,
  GuardResult,
  RequestContext,
  RouteMeta,
} from './design/router/guard.js'

export { defineRoute } from './design/router/route.js'
export type {
  SearchRecord,
  RouteDataOf,
  RouteEntries,
  RouteNodeSearchOf,
  RoutePagePath,
  RouteParams,
  RouteParamsOf,
  RoutePath,
  RouteSearchOf,
  RouteTargetParamsOf,
  AppGroupRoute,
  AppPageRoute,
  AppRedirectRoute,
  AppRoute,
  AppExoticPageRouteInput,
  AppGroupRouteInput,
  AppPageRouteInput,
  AppRedirectRouteInput,
  RouteBase,
  RouteComponent,
  RouteComponentProps,
  RouteComponentType,
  RouteErrorComponent,
  RouteExoticComponent,
  RouteHead,
  RouteLoader,
  RouteLoaderContext,
  RouteLoaderDefinition,
  RouteMatchTrailEntry,
  RouteMatchOf,
  RouteNotFoundComponent,
  RouteGuardMatch,
  RouteRedirect,
  RouteRedirectContext,
  RouteSummary,
  RouteTarget,
  RouteTitle,
  RouteTitleContext,
  RouteTrailEntry,
} from './design/router/route.js'

export { formatError, isCancelledError } from './builtin/errors/index.js'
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
  ErrorOptions,
} from './builtin/errors/index.js'

export { useAction, useErrorText } from './builtin/action/index.js'
export type {
  Action,
  ActionOptions,
  ActionPresentation,
  ActionResult,
} from './builtin/action/index.js'

export { defineApp } from './design/app/define.js'
export { createAuthGuard } from './design/app/auth.js'
export type {
  AuthConfig,
  AuthServiceBinding,
  AuthDeniedContext,
  AuthDeniedHandler,
} from './design/app/auth.js'
export { startApp } from './design/app/boot/assemble.js'
export type {
  App,
  AppAuthService,
  AppClients,
  AppConfig,
  AppDefinition,
  AppEnv,
  AppI18n,
  AppI18nKeys,
  AppLayers,
  AppServices,
  AppStores,
} from './design/app/define.js'
export type { StartAppOptions, AppHandle, ModuleGetter } from './design/app/boot/assemble.js'

export { mountApp } from './design/app/mount.js'
export type { MountAppOptions, AppMount } from './design/app/mount.js'

export { renderApp } from './design/app/render.js'
export type { RenderAppOptions, RenderAppResult } from './design/app/render.js'

export { StatefulService } from './builtin/state/index.js'
export type { StateSource } from './builtin/state/index.js'
export { useServiceState } from './builtin/state/use-service-state.js'
export type { ToastController, ToastOptions } from './builtin/toast/index.js'
export { useTheme } from './builtin/theme/index.js'
export type { ResolvedTheme, Theme, ThemeConfig, ThemeState } from './builtin/theme/index.js'
export {
  DEFAULT_COLOR_THEME,
  COLOR_THEMES,
  COLOR_THEME_ATTRIBUTE,
  useColorTheme,
} from './builtin/theme/color-theme.js'
export type {
  ColorTheme,
  ColorThemeConfig,
  ColorThemeOption,
  ColorThemeState,
} from './builtin/theme/color-theme.js'
export { useI18n } from './builtin/i18n/index.js'
export { useTranslate } from './builtin/i18n/use-translate.js'
export type {
  Translator,
  TranslatorMessages,
  TranslatorParams,
} from './builtin/i18n/use-translate.js'
export type {
  I18nConfig,
  I18nKeys,
  I18nState,
  LocaleSource,
  LocaleMessages,
} from './builtin/i18n/index.js'

export { Logger, createErrorLogFilename, logger } from './builtin/logger/index.js'
export type { LogEntry, LoggerOptions } from './builtin/logger/index.js'

export {
  CookieStore,
  LocalStore,
  SessionStore,
  createMemoryKeyValueStore,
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

export { useCore, usePlatform, useRouteMatch, useRoutePath } from './design/router/runtime/context.js'
export type {
  AuthRuntime,
  Core,
  HrefOptions,
  NavigateOptions,
  RouteMatchView,
  Router,
  Shell,
  ShellProps,
} from './design/router/define.js'

export { Link, useNavigate } from './design/router/runtime/navigation.js'
export type { LinkProps, NavigateFunction } from './design/router/runtime/navigation.js'
