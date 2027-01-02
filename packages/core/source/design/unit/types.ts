import type { ConfigEnv } from '../env/index.js'

export interface LoggerLike {
  debug: (obj: unknown, msg?: string) => void
  info: (obj: unknown, msg?: string) => void
  warn: (obj: unknown, msg?: string) => void
  error: (obj: unknown, msg?: string) => void
}

export interface AppIdentity {
  readonly title: string
  readonly service: string
  readonly version: string
}

export interface PermissionRoleDefinition {
  readonly key: string
  readonly name: string
  readonly description: string
  readonly global: boolean
}

export interface PermissionsConfig {
  readonly roles?: readonly PermissionRoleDefinition[]
}

export type AppEnv<Env> = ConfigEnv & Env

export type OpenApiDocument = Record<string, unknown>
