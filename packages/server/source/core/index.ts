// `@taicode/common-server` is the HTTP transport package.
// Business/runtime primitives belong to `@taicode/common-core`; this entry point
// exposes only Fastify-facing contracts and assembly.

export { definePlugin, defineServer } from './design/server/define.js'
export { defineAuth } from './design/server/auth.js'
export type { AuthConfig, AuthProvider } from './design/server/auth.js'
export type {
  AnyServer,
  ModuleSlot,
  PluginContext,
  PluginDefinition,
  PluginSetup,
  PluginUnit,
  Server,
  ServerDefinition,
  RouterRoleDefinition,
} from './design/server/define.js'

export { AUTH_COOKIE_NAME } from './builtin/auth/index.js'
export { rateLimit } from './builtin/rate-limit/index.js'
export type {
  AuthVerifyContext,
  AuthVerifyMetadata,
  AuthVerifyPayload,
  AuthVerifyResult,
  RegisterOpenApiPayload,
  ServiceCredential,
} from './builtin/auth/index.js'
export type { RateLimitStore } from './builtin/rate-limit/index.js'

export { defineRouter, withRawResponse } from './design/router.js'
export type {
  HandlerReturn,
  HttpMethod,
  RawResponse,
  RequestSchemas,
  RouteContext,
  RouteRequest,
  Router,
  RouterAccess,
  RouterDefinition,
} from './design/router.js'

export { generateOpenApi, refreshConfig, startServer } from './design/server/entries.js'

export { createRouterSchema } from './builtin/schema/index.js'
export type {
  RouterRoleKey,
  RouterRoles,
  RouterSchemaTypeRegistry,
} from './builtin/schema/index.js'

export type {
  AppInstance,
  InjectOptions,
  LightMyRequestResponse,
} from './design/unit/types.js'

export { silentLogger } from './test-support/logger.js'
export { createTestServer } from './test-support/test-server.js'
export type { TestServer } from './test-support/test-server.js'
