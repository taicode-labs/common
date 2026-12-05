import { extractPermissionCatalog } from './permission-apis.js'
import { isFrameworkRoutePath, validatePermissionOperationIds } from './operation-id.js'

import type { OpenApiDocument } from '../../design/unit/types.js'

const HTTP_METHODS = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'])
const SERVICE_NAME_PATTERN = /^[a-z][a-z0-9-]*$/
const PATH_PARAMETER_PATTERN = /\{([^{}]+)\}/g
export interface ApiContractViolation {
  readonly operation?: string
  readonly method?: string
  readonly path?: string
  readonly reason: string
}

export interface PermissionOpenApiValidationOptions {
  /** 注册凭证绑定的服务名；存在时必须与 OpenAPI 根节点的 `x-service` 一致。 */
  readonly expectedService?: string
  /** 调用方已持有的版本；存在时必须与 `info.version` 一致。 */
  readonly expectedVersion?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

/** 从完整 OpenAPI 根节点读取服务身份。 */
export function readOpenApiService(document: unknown): string | undefined {
  return isRecord(document) ? readNonEmptyString(document['x-service']) : undefined
}

/** 从完整 OpenAPI `info.version` 读取契约版本。 */
export function readOpenApiVersion(document: unknown): string | undefined {
  if (!isRecord(document) || !isRecord(document.info)) {
    return undefined
  }
  return readNonEmptyString(document.info.version)
}

function describeLocation(method: string, path: string, operation?: string): string {
  return operation === undefined ? `${method.toUpperCase()} ${path}` : `${method.toUpperCase()} ${path} (${operation})`
}

function readPathPlaceholderNames(path: string): string[] {
  return [...path.matchAll(PATH_PARAMETER_PATTERN)].map(match => match[1]!)
}

const PARAMETER_LOCATIONS = new Set(['path', 'query', 'header', 'cookie'])

interface ParameterEntry {
  name: string
  location: string
  required: boolean
}

function readParameterEntries(parameters: readonly unknown[], operation: string, method: string, path: string, violations: ApiContractViolation[]): ParameterEntry[] {
  const result: ParameterEntry[] = []

  for (const parameter of parameters) {
    if (!isRecord(parameter)) {
      violations.push({ operation, method, path, reason: 'OpenAPI parameters 的每一项必须是对象' })
      continue
    }
    const name = readNonEmptyString(parameter.name)
    const location = readNonEmptyString(parameter.in)
    if (name === undefined || location === undefined) {
      violations.push({ operation, method, path, reason: 'OpenAPI 参数必须声明非空 name 与 in' })
      continue
    }
    if (!PARAMETER_LOCATIONS.has(location)) {
      violations.push({ operation, method, path, reason: `OpenAPI 参数 ${name} 的 in "${location}" 不受支持` })
      continue
    }
    if (!isRecord(parameter.schema)) {
      violations.push({ operation, method, path, reason: `OpenAPI 参数 ${location}:${name} 必须声明 schema 对象` })
    }
    result.push({ name, location, required: parameter.required === true })
  }

  return result
}

interface ValidateContentParams {
  readonly content: unknown
  readonly label: string
  readonly operation: string
  readonly method: string
  readonly path: string
  readonly requireAtLeastOne: boolean
  readonly violations: ApiContractViolation[]
}

function validateContent(params: ValidateContentParams): void {
  const { content, label, operation, method, path, requireAtLeastOne, violations } = params
  if (!isRecord(content)) {
    violations.push({ operation, method, path, reason: `${label}.content 必须是对象` })
    return
  }

  const entries = Object.entries(content)
  if (requireAtLeastOne && entries.length === 0) {
    violations.push({ operation, method, path, reason: `${label}.content 必须至少声明一种媒体类型` })
    return
  }

  for (const [contentType, mediaType] of entries) {
    if (!isRecord(mediaType)) {
      violations.push({ operation, method, path, reason: `${label}.content.${contentType} 必须是对象` })
      continue
    }
    if (!isRecord(mediaType.schema)) {
      violations.push({
        operation,
        method,
        path,
        reason: `${label}.content.${contentType}.schema 必须声明对象，变量定义不能只靠名称推断`,
      })
    }
  }
}

function tokenizeCamelCase(value: string): string[] {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(' ')
    .filter(Boolean)
    .map(token => token.toLowerCase())
}

function findTokenSequence(tokens: readonly string[], sequence: readonly string[]): number | undefined {
  if (sequence.length === 0 || tokens.length < sequence.length) {
    return undefined
  }

  for (let index = 0; index <= tokens.length - sequence.length; index += 1) {
    if (sequence.every((token, offset) => tokens[index + offset] === token)) {
      return index
    }
  }

  return undefined
}

function compactPathTokens(segments: readonly string[]): string {
  return segments
    .flatMap(segment => segment.split('-'))
    .map(token => token.replace(/[^a-z0-9]/gi, '').toLowerCase())
    .join('')
}

/**
 * 动作家族既允许标准前缀 `mapUserProfile`，也允许供应商或命名空间位于动作前的既有形式，
 * 例如 `emailSignUpVerify`、`gitHubOAuthCallback`。后者的前置词必须能在 path 的静态前缀中找到，
 * 不能借此把 `getUserList` 之类的错误顺序放行。
 */
interface OperationMatchesPathActionParams {
  readonly operation: string
  readonly actionSegment: string
  readonly pathSegmentsBeforeAction: readonly string[]
}

function operationMatchesPathAction(params: OperationMatchesPathActionParams): boolean {
  const operationTokens = tokenizeCamelCase(params.operation)
  const actionTokens = params.actionSegment.split('-').filter(Boolean).map(token => token.toLowerCase())
  const actionIndex = findTokenSequence(operationTokens, actionTokens)
  if (actionIndex === undefined) {
    return false
  }
  if (actionIndex === 0) {
    return true
  }

  const operationPrefix = operationTokens.slice(0, actionIndex).join('')
  const pathPrefix = compactPathTokens(params.pathSegmentsBeforeAction)
  return operationPrefix !== '' && pathPrefix.endsWith(operationPrefix)
}

interface ValidatePathShapeParams {
  readonly method: string
  readonly path: string
  readonly operation: string
  readonly parameters: readonly ParameterEntry[]
  readonly violations: ApiContractViolation[]
}

function validatePathShape(params: ValidatePathShapeParams): void {
  const { method, path, operation, parameters, violations } = params
  const segments = path.split('/').filter(Boolean)
  const placeholders = readPathPlaceholderNames(path)

  const declaredPathParameters = parameters.filter(parameter => parameter.location === 'path')
  const declaredNames = declaredPathParameters.map(parameter => parameter.name)

  for (const name of placeholders) {
    if (!declaredNames.includes(name)) {
      violations.push({
        operation,
        method,
        path,
        reason: `path 参数 {${name}} 未在 OpenAPI parameters 中声明`,
      })
    }
  }

  for (const parameter of declaredPathParameters) {
    if (!placeholders.includes(parameter.name)) {
      violations.push({
        operation,
        method,
        path,
        reason: `OpenAPI 声明了 path 参数 ${parameter.name}，但 path 中不存在 {${parameter.name}}`,
      })
    }
    if (!parameter.required) {
      violations.push({
        operation,
        method,
        path,
        reason: `path 参数 ${parameter.name} 必须声明 required: true`,
      })
    }
    if (parameter.name === 'id') {
      violations.push({
        operation,
        method,
        path,
        reason: '禁止使用裸 path 参数 {id}，请使用 {userId} / {organizationId} / {eventId} 等完整资源名',
      })
    }
  }

  if (placeholders.length === 0) {
    validateActionPosition({ path, operation, segments, method, violations })
    return
  }

  const firstParameterIndex = segments.findIndex(segment => /^\{[^{}]+\}$/.test(segment))
  if (firstParameterIndex <= 0) {
    violations.push({
      operation,
      method,
      path,
      reason: 'path 参数前必须存在静态 action 段，例如 /user/setting/get/{userId}',
    })
    return
  }

  const staticAfterParameter = segments.slice(firstParameterIndex + 1).find(segment => !/^\{[^{}]+\}$/.test(segment))
  if (staticAfterParameter !== undefined) {
    violations.push({
      operation,
      method,
      path,
      reason: `path 参数之后不能再出现静态段 ${staticAfterParameter}；所有参数必须位于 action 之后并连续排列`,
    })
  }

  validateActionPosition({
    path,
    operation,
    segments,
    actionIndex: firstParameterIndex - 1,
    actionSegment: segments[firstParameterIndex - 1],
    method,
    violations,
  })

  const ownerRank = new Map([['organizationId', 0], ['userId', 1]])
  // OpenAPI 生成器可能按参数名排序 parameters，校验顺序必须以 path 占位符为准。
  const ranks = placeholders.map(name => {
    const parameterName = declaredPathParameters.find(parameter => parameter.name === name)?.name
    return parameterName === undefined ? 2 : ownerRank.get(parameterName) ?? 2
  })
  if (ranks.some((rank, index) => index > 0 && rank < ranks[index - 1]!)) {
    violations.push({
      operation,
      method,
      path,
      reason: '多个 path 参数必须按 owner → 子资源顺序排列，例如 {organizationId} → {userId} → {eventId}',
    })
  }
}

interface ValidateActionPositionParams {
  readonly path: string
  readonly operation: string
  readonly segments?: readonly string[]
  readonly actionIndex?: number
  readonly actionSegment?: string
  readonly method: string
  readonly violations: ApiContractViolation[]
}

function validateActionPosition(params: ValidateActionPositionParams): void {
  const { path, operation, method, violations } = params
  if (isFrameworkRoutePath(path)) {
    return
  }

  const actionSegment = params.actionSegment ?? params.segments?.at(-1)
  const actionIndex = params.actionIndex ?? (params.segments === undefined ? undefined : params.segments.length - 1)
  const pathSegmentsBeforeAction = params.segments === undefined || actionIndex === undefined
    ? []
    : params.segments.slice(0, actionIndex)
  if (
    actionSegment === undefined ||
    !operationMatchesPathAction({ operation, actionSegment, pathSegmentsBeforeAction })
  ) {
    violations.push({
      operation,
      method,
      path,
      reason: `operationId 动作家族必须与 path action "${actionSegment ?? ''}" 一致；当前 operationId 为 "${operation}"`,
    })
  }
}

interface ValidateOperationParams {
  readonly path: string
  readonly method: string
  readonly operationValue: unknown
  readonly pathParameters: readonly unknown[]
  readonly violations: ApiContractViolation[]
}

function validateOperation(params: ValidateOperationParams): void {
  const { path, method, operationValue, pathParameters, violations } = params
  if (!isRecord(operationValue)) {
    violations.push({ method, path, reason: 'operation 必须是对象' })
    return
  }

  const operation = readNonEmptyString(operationValue.operationId)
  if (operation === undefined) {
    violations.push({ method, path, reason: 'operationId 必须是非空字符串' })
    return
  }

  const summary = readNonEmptyString(operationValue.summary)
  if (summary === undefined) {
    violations.push({ operation, method, path, reason: 'summary 必须是非空字符串' })
  }

  const description = readNonEmptyString(operationValue.description)
  if (description === undefined) {
    violations.push({ operation, method, path, reason: 'description 必须是非空字符串' })
  }

  const tags = operationValue.tags
  if (!Array.isArray(tags) || tags.length === 0 || tags.some(tag => readNonEmptyString(tag) === undefined)) {
    violations.push({ operation, method, path, reason: 'tags 必须是非空字符串数组' })
  }

  const roles = operationValue['x-roles']
  if (!Array.isArray(roles) || roles.some(role => readNonEmptyString(role) === undefined)) {
    violations.push({ operation, method, path, reason: 'x-roles 必须是角色 key 字符串数组' })
  }

  const responses = operationValue.responses
  if (!isRecord(responses) || Object.keys(responses).length === 0) {
    violations.push({ operation, method, path, reason: 'responses 至少需要声明一个响应状态' })
  } else {
    for (const [status, response] of Object.entries(responses)) {
      if (!isRecord(response)) {
        violations.push({ operation, method, path, reason: `response ${status} 必须是对象` })
        continue
      }
      if (readNonEmptyString(response.description) === undefined) {
        violations.push({ operation, method, path, reason: `response ${status} 必须声明非空 description` })
      }
      if (response.content !== undefined) {
        validateContent({
          content: response.content,
          label: `response ${status}`,
          operation,
          method,
          path,
          requireAtLeastOne: false,
          violations,
        })
      }
    }
  }

  if (operationValue.parameters !== undefined && !Array.isArray(operationValue.parameters)) {
    violations.push({ operation, method, path, reason: 'operation.parameters 必须是数组' })
  }
  const operationParameters = Array.isArray(operationValue.parameters) ? operationValue.parameters : []
  const parameters = readParameterEntries(
    [...pathParameters, ...operationParameters],
    operation,
    method,
    path,
    violations,
  )

  const seenParameters = new Set<string>()
  for (const parameter of parameters) {
    const key = `${parameter.location}:${parameter.name}`
    if (seenParameters.has(key)) {
      violations.push({ operation, method, path, reason: `OpenAPI 参数 ${parameter.location}:${parameter.name} 重复声明` })
    }
    seenParameters.add(key)
  }

  if (operationValue.requestBody !== undefined) {
    const requestBody = operationValue.requestBody
    if (!isRecord(requestBody)) {
      violations.push({ operation, method, path, reason: 'requestBody 必须是对象' })
    } else {
      validateContent({
        content: requestBody.content,
        label: 'requestBody',
        operation,
        method,
        path,
        requireAtLeastOne: true,
        violations,
      })
    }
  }

  validatePathShape({ method, path, operation, parameters, violations })
}

/**
 * 校验一份权限注册 OpenAPI。
 *
 * 这里只检查能稳定机械判定的契约：身份、路径参数、动作对应、operationId、基础文案与响应。
 * 不尝试判断权限是否最终正确——那仍由权限中心按角色绑定和资源上下文决定。
 */
export function validatePermissionOpenApi(document: unknown, options: PermissionOpenApiValidationOptions = {}): ApiContractViolation[] {
  const violations: ApiContractViolation[] = []

  if (!isRecord(document)) {
    return [{ reason: 'OpenAPI 文档必须是对象' }]
  }

  const service = readOpenApiService(document)
  if (service === undefined) {
    violations.push({ reason: 'OpenAPI 根节点必须声明非空 x-service' })
  } else if (!SERVICE_NAME_PATTERN.test(service)) {
    violations.push({ reason: 'x-service 必须是以小写字母开头的 ASCII kebab-case' })
  } else if (options.expectedService !== undefined && service !== options.expectedService) {
    violations.push({
      reason: `x-service "${service}" 与注册凭证绑定的服务名 "${options.expectedService}" 不一致`,
    })
  }

  const version = readOpenApiVersion(document)
  if (version === undefined) {
    violations.push({ reason: 'OpenAPI info.version 必须是非空字符串' })
  } else if (options.expectedVersion !== undefined && version !== options.expectedVersion) {
    violations.push({
      reason: `info.version "${version}" 与注册凭证声明的版本 "${options.expectedVersion}" 不一致`,
    })
  }

  if (!isRecord(document.paths)) {
    violations.push({ reason: 'OpenAPI paths 必须是对象' })
    return violations
  }

  let operationCount = 0
  for (const [path, pathItemValue] of Object.entries(document.paths)) {
    if (!path.startsWith('/')) {
      violations.push({ path, reason: 'path 必须以 / 开头' })
    }
    if (!isRecord(pathItemValue)) {
      violations.push({ path, reason: 'path item 必须是对象' })
      continue
    }

    if (pathItemValue.parameters !== undefined && !Array.isArray(pathItemValue.parameters)) {
      violations.push({ path, reason: 'pathItem.parameters 必须是数组' })
    }
    const pathParameters = Array.isArray(pathItemValue.parameters) ? pathItemValue.parameters : []
    for (const [method, operationValue] of Object.entries(pathItemValue)) {
      if (!HTTP_METHODS.has(method)) {
        continue
      }
      operationCount += 1
      validateOperation({ path, method, operationValue, pathParameters, violations })
    }
  }

  if (operationCount === 0) {
    violations.push({ reason: 'OpenAPI paths 至少需要声明一个 HTTP operation' })
  }

  const catalog = extractPermissionCatalog(document)
  for (const violation of validatePermissionOperationIds(catalog.apis)) {
    violations.push({ operation: violation.operationId, reason: violation.reason })
  }

  return violations
}

export function formatApiContractViolations(violations: readonly ApiContractViolation[]): string {
  return violations.map((violation) => {
    const location = violation.method !== undefined && violation.path !== undefined
      ? `${describeLocation(violation.method, violation.path, violation.operation)}: `
      : violation.operation !== undefined
        ? `${violation.operation}: `
        : ''
    return `- ${location}${violation.reason}`
  }).join('\n')
}

/** 校验失败时阻断注册 / 启动，并一次返回全部可机械定位的问题。 */
export function assertPermissionOpenApi(document: unknown, options: PermissionOpenApiValidationOptions = {}): asserts document is OpenApiDocument {
  const violations = validatePermissionOpenApi(document, options)
  if (violations.length === 0) {
    return
  }

  throw new Error(`[auth] OpenAPI 权限契约校验失败：\n${formatApiContractViolations(violations)}`)
}
