export { auth, createAuthPlugin } from './auth.js'
export { createMemoryRateLimitStore, createRateLimitPlugin, rateLimit } from './rate-limit.js'

export type {
  AuthService,
  AuthVerifyMetadata,
  AuthVerifyPayload,
  AuthVerifyResult,
  AuthPluginOptions,
  PermissionOperation,
  RegisterPermissionOperationsPayload,
} from './auth.js'
export type { RateLimitPluginOptions, RateLimitStore } from './rate-limit.js'
