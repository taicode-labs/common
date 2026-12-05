const CAMEL_CASE_PATTERN = /^[a-z][A-Za-z0-9]*$/

const SELECT_SCOPE_TOKENS = new Set(['Self', 'Any', 'Shared', 'Inherited'])
const OWNER_TYPE_TOKENS = new Set(['User', 'Organization', 'System'])

const FORBIDDEN_TOKEN_SEQUENCES: readonly { readonly tokens: readonly string[]; readonly reason: string }[] = [
  { tokens: ['Current', 'User'], reason: 'CurrentUser 已废弃，当前主体统一使用 Self' },
  { tokens: ['Specify', 'User'], reason: 'SpecifyUser 已废弃，明确主体直接使用 OwnerType' },
  { tokens: ['Specified', 'User'], reason: 'SpecifiedUser 已废弃，明确主体直接使用 OwnerType' },
  { tokens: ['For', 'User'], reason: 'ForUser 已废弃，归属范围写在操作名前部' },
  { tokens: ['Shared', 'Out'], reason: 'SharedOut 不是独立 scope，分享给当前主体的资源统一使用 Shared' },
]

const FORBIDDEN_TOKENS = new Map([
  ['All', 'All 已废弃：授权边界内的任意匹配资源使用 Any，避免被误读成一次操作全部资源'],
  ['Delegated', 'Delegated 不纳入范围模型，避免授权来源和资源范围混为一谈'],
  ['Me', 'Me 已废弃，当前主体统一使用 Self'],
  ['Target', 'Target 不是 SelectScope；明确主体直接使用 OwnerType，不再额外加范围词'],
])

const KNOWN_PLURAL_RESOURCE_TOKENS = new Set([
  'Addresses',
  'Categories',
  'Channels',
  'Classes',
  'Contacts',
  'Documents',
  'Events',
  'Files',
  'Groups',
  'Images',
  'Items',
  'Labels',
  'Layouts',
  'Messages',
  'Notifications',
  'Organizations',
  'Permissions',
  'Posts',
  'Projects',
  'Providers',
  'Records',
  'Reports',
  'Roles',
  'Services',
  'Settings',
  'Systems',
  'Tasks',
  'Templates',
  'Todos',
  'Users',
  'Variables',
])

export interface PermissionOperationIdViolation {
  readonly operationId: string
  readonly reason: string
}

export interface PermissionOperationIdentity {
  readonly operationId: string
  readonly path?: string
}

const OWNER_PATH_SEGMENTS = {
  User: 'user',
  Organization: 'organization',
  System: 'system',
} as const

/** 按 camelCase 边界切词；仅用于规则匹配，不把英文语法当作权限契约。 */
function tokenizeOperationId(operation: string): string[] {
  return operation
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(' ')
    .filter(Boolean)
}

function containsTokenSequence(tokens: readonly string[], sequence: readonly string[]): boolean {
  if (sequence.length === 0 || tokens.length < sequence.length) {
    return false
  }

  for (let index = 0; index <= tokens.length - sequence.length; index += 1) {
    if (sequence.every((token, offset) => tokens[index + offset] === token)) {
      return true
    }
  }

  return false
}

function pathHasOwnerSegment(path: string, ownerSegment: string): boolean {
  const segments = path.split('/').filter(Boolean)
  if (segments[0] === ownerSegment) {
    return true
  }
  return (segments[0] === 'shared' || segments[0] === 'inherited') && segments[1] === ownerSegment
}

/**
 * 基础 operationId 规则校验。
 *
 * 只校验可机械判定、且会直接影响权限目录稳定性的规则：
 * - ASCII camelCase；
 * - 唯一；
 * - 最多一个 SelectScope、最多一个 OwnerType；
 * - SelectScope 必须位于 OwnerType 之前；
 * - 禁止旧 scope 词、Delegated、SharedOut；
 * - 禁止已知复数资源词；
 * - 提供 path 时，User 归属必须与 `/user` path 段一致。
 */
export function validatePermissionOperationIds(operations: readonly PermissionOperationIdentity[]): PermissionOperationIdViolation[] {
  const violations: PermissionOperationIdViolation[] = []
  const occurrences = new Map<string, number>()

  for (const { operationId, path } of operations) {
    occurrences.set(operationId, (occurrences.get(operationId) ?? 0) + 1)

    if (operationId === '') {
      violations.push({ operationId, reason: 'operationId 不能为空' })
      continue
    }

    if (!CAMEL_CASE_PATTERN.test(operationId)) {
      violations.push({ operationId, reason: 'operationId 必须是以小写字母开头的 ASCII camelCase' })
      continue
    }

    const tokens = tokenizeOperationId(operationId)

    if (tokens[0] === 'batch') {
      violations.push({
        operationId,
        reason: 'batch<Action> 暂不提供；按有序 key 逐项读取请使用 map',
      })
    }

    for (const sequence of FORBIDDEN_TOKEN_SEQUENCES) {
      if (containsTokenSequence(tokens, sequence.tokens)) {
        violations.push({ operationId, reason: sequence.reason })
      }
    }

    for (const token of tokens) {
      const reason = FORBIDDEN_TOKENS.get(token)
      if (reason !== undefined) {
        violations.push({ operationId, reason })
      }
    }

    const scopeIndexes = tokens.flatMap((token, index) => (SELECT_SCOPE_TOKENS.has(token) ? [index] : []))
    if (scopeIndexes.length > 1) {
      violations.push({ operationId, reason: 'operationId 最多只能包含一个 SelectScope（Self / Any / Shared / Inherited）' })
    }

    const ownerIndexes = tokens.flatMap((token, index) => (OWNER_TYPE_TOKENS.has(token) ? [index] : []))
    if (ownerIndexes.length > 1) {
      violations.push({ operationId, reason: 'operationId 最多只能包含一个 OwnerType（User / Organization / System）' })
    }

    const [scopeIndex] = scopeIndexes
    const [ownerIndex] = ownerIndexes
    if (scopeIndex !== undefined && ownerIndex !== undefined && ownerIndex < scopeIndex) {
      violations.push({ operationId, reason: 'operationId 固定顺序为 <ActionFamily><SelectScope?><OwnerType?><Resource>' })
    }

    for (const token of tokens) {
      if (KNOWN_PLURAL_RESOURCE_TOKENS.has(token)) {
        violations.push({ operationId, reason: `资源名必须使用单数，禁止 "${token}"` })
      }
    }

    if (path !== undefined) {
      for (const [ownerToken, ownerSegment] of Object.entries(OWNER_PATH_SEGMENTS)) {
        const operationHasOwner = tokens.includes(ownerToken)
        const pathHasOwner = pathHasOwnerSegment(path, ownerSegment)
        if (operationHasOwner && !pathHasOwner) {
          violations.push({
            operationId,
            reason: `operationId 声明 ${ownerToken} 归属，path 必须包含 /${ownerSegment} 归属段`,
          })
        }
        // User 是最容易因历史路由前缀缺失而混淆的归属类型；反向也机械校验，避免 path 已归属但 ID 漏写。
        if (ownerToken === 'User' && pathHasOwner && !operationHasOwner) {
          violations.push({
            operationId,
            reason: 'path 声明 user 归属，operationId 必须包含 User OwnerType',
          })
        }
      }
    }
  }

  for (const [operationId, count] of occurrences) {
    if (count > 1) {
      violations.push({ operationId, reason: `operationId 重复 ${count} 次，必须全局唯一` })
    }
  }

  return violations
}

/** 校验失败时抛出阻断启动的错误；调用前已经完成 OpenAPI 结构提取。 */
export function assertPermissionOperationIds(operations: readonly PermissionOperationIdentity[]): void {
  const violations = validatePermissionOperationIds(operations)
  if (violations.length === 0) {
    return
  }

  const detail = violations.map((violation) => `- ${JSON.stringify(violation.operationId)}: ${violation.reason}`).join('\n')
  throw new Error(`[auth] operationId 规则校验失败，已阻断启动：\n${detail}`)
}
