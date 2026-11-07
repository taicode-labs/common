// 核心能力出口（`@taicode/common-server/core`）。
//
// 统一走 `core` 作为公共入口，不再保留 `app` 目录；框架内置能力（auth / cors /
// request-limit）由框架强制注册，不作为公开模块供业务手动挂载。

export * from './entries.js'
export * from './modules/schema/builders.js'
export { createSuccessResponse, createErrorResponse } from './modules/response/index.js'
export type { ResponseEnvelope, SuccessResponse } from './modules/response/index.js'
export { createContext } from './modules/context/index.js'
export type { RequestContext } from './modules/context/index.js'
export { createAuthMiddleware } from './modules/auth/index.js'
export { createCorsMiddleware } from './modules/cors/index.js'
export { createRateLimitMiddleware } from './modules/request-limit/index.js'
export { defineResource } from './resource.js'
export { createTestServer } from './test-support/test-server.js'
export { createTestServiceContext } from './test-support/service-context.js'
export type { TestServiceContextOptions } from './test-support/service-context.js'
export { loadRuntimeEnvironment } from './test-support/environment.js'
export { defineTestData } from './test-support/testdata.js'
export type {
  TestDataContext,
  TestDataDefinition,
  TestDataDefinitionOf,
  TestDataRunParams,
  TestDataScript,
  TestDataScriptOf,
  TestDataUnit,
} from './test-support/testdata.js'
export { extractPermissionCatalog, extractPermissionOperations } from './modules/permission-operations/index.js'
export type {
  PermissionCatalog,
  PermissionOperation,
} from './modules/permission-operations/index.js'
export { createRedis, createCache } from '../redis/index.js'
export type {
  AppEnv,
  AppInstance,
  ClientsContext,
  ClientsFactory,
  ClientsView,
  ConfigContext,
  LoggerLike,
  Middleware,
  MiddlewareContext,
  MiddlewareEntry,
  MiddlewareUnit,
  PermissionRoleDefinition,
  PermissionsConfig,
  ResourceUnit,
  ResourcesContext,
  ResourcesView,
  RouterContext,
  ServiceContext,
} from './types.js'
export type { AuthVerifyInput, AuthVerifyMetadata, AuthVerifyResult } from './modules/auth/index.js'
export type { AuthMiddlewareOptions } from './modules/auth/index.js'
export type {
  AuthClient,
  AuthVerifyPayload,
  RegisterPermissionOperationsPayload,
} from './modules/auth-provider/index.js'
