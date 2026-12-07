export {
  AuthService,
  authRequirementKey,
  createAuthKey,
  normalizeAuthRequirements,
} from './auth.js'
export type {
  AuthEffect,
  AuthKey,
  AuthMode,
  AuthOptions,
  AuthPermission,
  AuthRequirement,
  AuthSnapshot,
  AuthSnapshotLoader,
  AuthState,
} from './auth.js'

export type {
  AuthSigninOptions,
  SigninApiError,
} from './signin.js'

export { createAuthGuard } from './guard.js'
export type { AuthGuardOptions } from './guard.js'

export { AuthProvider, useAuth } from './context.js'
export type { AuthProviderProps } from './context.js'

export { usePermission, usePermissions } from './use-permission.js'
export type {
  PermissionChecker,
  PermissionResult,
  UsePermissionOptions,
  UsePermissionsOptions,
} from './use-permission.js'

export { PermissionGuard } from './permission-guard.js'
export type { PermissionGuardProps } from './permission-guard.js'
