export { createCoreContext } from './design/core/context.js'
export type {
  CoreContextDefinition,
  CoreContextModules,
} from './design/core/composition.js'
export type { CoreContext, CreateCoreContextOptions } from './design/core/context.js'

export { defineCapabilityUnit, defineClient, defineConfig, defineService, defineStore, getModuleDefinition } from './design/unit/define.js'
export type {
  CapabilityUnit,
  CapabilityValue,
  ClientContextFor,
  ClientDefinition,
  ClientUnit,
  ConfigFactory,
  ConfigLoaderDefinition,
  ConfigContextFor,
  ConfigDefinition,
  ConfigUnit,
  ModuleContext,
  ModuleDefinition,
  ModuleKind,
  ModuleUnit,
  ModuleUses,
  RouteUses,
  ServiceContextFor,
  ServiceDefinition,
  ServiceUnit,
  StoreContext,
  StoreDefinition,
  StoreUnit,
  ViewOf,
} from './design/unit/define.js'

export { ALL_SEED_ENVIRONMENTS, defineStoreSeed, getStoreSeedDefinition, resolveSeedOrder, SEED_ENVIRONMENTS } from './design/unit/store-seed.js'
export type { SeedEnvironment, SeedOrderEntry, SeedSlots, StoreSeedContext, StoreSeedDefinition, StoreSeedUnit } from './design/unit/store-seed.js'

export {
  assertCleanableEnvironment,
  CLEANABLE_ENVS,
  DEFAULT_LOG_LEVEL,
  loadEnvironment,
  loadRuntimeEnvironment,
  resolveConfigEnv,
} from './design/env/index.js'
export type { ConfigEnv, EnvironmentMode, LoadEnvironmentOptions } from './design/env/index.js'

export {
  createConfigAccess,
  createConfigRefreshChannel,
  DEFAULT_CONFIG_REFRESH_INTERVAL_MS,
  getConfigRefresh,
  provideConfig,
  readConfigKey,
  registerConfigRefresh,
  scheduleConfigRefresh,
} from './design/config/index.js'
export type { ConfigAccess, ConfigRefreshChannel } from './design/config/index.js'

export type { AppEnv, AppIdentity, LoggerLike, OpenApiDocument, PermissionRoleDefinition, PermissionsConfig } from './design/unit/types.js'

export * from './schema/index.js'
export {
  assertPermissionOpenApi,
  formatApiContractViolations,
  readOpenApiService,
  readOpenApiVersion,
  validatePermissionOpenApi,
} from './auth/api-contract.js'
export type { ApiContractViolation, PermissionOpenApiValidationOptions } from './auth/api-contract.js'
export { extractPermissionCatalog } from './auth/permission-apis.js'
export type {
  PermissionApi,
  PermissionApiContent,
  PermissionApiParameter,
  PermissionApiRequestBody,
  PermissionApiResponse,
  PermissionApiVariable,
  PermissionCatalog,
} from './auth/permission-apis.js'
export {
  assertPermissionOperationIds,
  isFrameworkRoutePath,
  validatePermissionOperationIds,
} from './auth/operation-id.js'
export type {
  PermissionOperationIdentity,
  PermissionOperationIdViolation,
} from './auth/operation-id.js'
export {
  assertRoleKey,
  BUILT_IN_ROLE_KEYS,
  isBuiltInRoleKey,
  isRoleKeyForService,
  isServiceScopedRoleKey,
} from './auth/roles.js'
export type { BuiltInRoleKey, ServiceScopedRoleKey } from './auth/roles.js'
