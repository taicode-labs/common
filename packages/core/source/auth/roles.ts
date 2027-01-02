export const BUILT_IN_ROLE_KEYS = ['super-admin', 'public', 'service', 'banned', 'frozen'] as const
export type BuiltInRoleKey = (typeof BUILT_IN_ROLE_KEYS)[number]
export type ServiceScopedRoleKey<Service extends string = string> = `${Service}/${string}`

const SERVICE_ROLE_KEY_PATTERN = /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9._-]*$/

export function isBuiltInRoleKey(key: string): key is BuiltInRoleKey {
  return (BUILT_IN_ROLE_KEYS as readonly string[]).includes(key)
}

export function isServiceScopedRoleKey(key: string): key is ServiceScopedRoleKey {
  return SERVICE_ROLE_KEY_PATTERN.test(key)
}

export function isRoleKeyForService(service: string, key: string): boolean {
  if (isBuiltInRoleKey(key)) return true
  const prefix = `${service}/`
  return isServiceScopedRoleKey(key) && key.startsWith(prefix) && key.length > prefix.length
}

export function assertRoleKey(service: string, key: string, source: string): void {
  if (isRoleKeyForService(service, key)) {
    return
  }

  throw new Error(
    `[roles] ${source} 的角色 key "${key}" 不合法：` +
      `必须是平台内置 key（${BUILT_IN_ROLE_KEYS.join(' / ')}）或本服务命名空间 "${service}/<role>"`,
  )
}
