export {
  AuthService,
  AccessControl,
  authRequirementKey,
  accessRequirementKey,
  createAuthKey,
  createAccessKey,
  normalizeAuthRequirements,
  normalizeAccessRequirements,
} from './access-control.js'
export type {
  AuthDecision,
  AuthEffect,
  AuthKey,
  AuthMode,
  AuthOptions,
  AuthRequirement,
  AuthSnapshotLoader,
  AuthState,
  AccessMode,
  AccessControlOptions,
  AccessDecision,
  AccessEffect,
  AccessKey,
  AccessRequirement,
  AccessSnapshotLoader,
  AccessState,
} from './access-control.js'

export { createAuthGuard, createAccessControlGuard } from './guard.js'
export type { AuthGuardOptions, AccessControlGuardOptions } from './guard.js'

export { AuthProvider, useAuth, AccessControlProvider, useAccessControl } from './context.js'
export type { AuthProviderProps, AccessControlProviderProps } from './context.js'

export { usePermission, usePermissions } from './use-permission.js'
export type {
  PermissionChecker,
  PermissionResult,
  UsePermissionOptions,
  UsePermissionsOptions,
} from './use-permission.js'

export { PermissionGuard } from './permission-guard.js'
export type { PermissionGuardProps } from './permission-guard.js'
