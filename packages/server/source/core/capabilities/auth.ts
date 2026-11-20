import { catchIt, SystemError, UserError } from '@taicode/common-base'

import { readServerIdentity } from '../modules/identity/index.js'
import { extractPermissionCatalog } from '../modules/permission-operations/index.js'
import { readServerPermissions } from '../modules/permissions/index.js'
import { definePlugin } from '../server.js'
import { defineCapabilityUnit } from '../units.js'

import type { PermissionOperation } from '../modules/permission-operations/index.js'
import type { AccessControl } from '../type-augment.js'
import type { AppIdentity, LoggerLike, PermissionRoleDefinition } from '../types.js'
import type { CapabilityUnit } from '../units.js'
import type { FastifyInstance, FastifyRequest } from 'fastify'

/**
 * `auth` 能力（设计 §5.2）——框架声明**契约**与**默认实现**，服务仓可用
 * `override: auth` 接管。
 *
 * 契约只有两件事：校验凭证、上报权限目录。地址 / 协议 / 超时 / 重试全在实现侧，
 * 框架不认识任何地址——account 只是当前的主要实现，不是预设。
 *
 * 默认实现**不允许静默放行**：`verify` 直接抛 `AUTH_NOT_CONFIGURED`，没接管就等于
 * 所有需要登录的路由都打不通；权限自注册只记 warn（目录缺失不应阻断启动）。
 */

/** 校验请求附带的请求元信息（仅供下游审计 / 日志；不参与鉴权判定） */
export interface AuthVerifyMetadata {
  ip?: string
  ips?: string[]
  url?: string
  method?: string
  referrer?: string
  requestId?: string
  userAgent?: string
}

/** `verify` 的请求体 */
export interface AuthVerifyPayload {
  token?: string
  apiKey?: string
  /** 调用方服务名（`AppIdentity.service`） */
  service: string
  /** 操作标识（路由 `schema.operationId`，缺省回落 url） */
  operation?: string
  /** 路由参数（`request.params`） */
  resource?: Record<string, unknown>
  accessControls?: AccessControl[]
  metadata?: AuthVerifyMetadata
}

/** `verify` 的响应数据 */
export interface AuthVerifyResult {
  user?: unknown
  token?: unknown
}

/** 权限目录自注册的请求体 */
export interface RegisterPermissionOperationsPayload {
  service: string
  version: string
  operations: PermissionOperation[]
  /** 本服务声明的标准角色（按 key 去重，后者覆盖前者） */
  roles: PermissionRoleDefinition[]
}

/** 鉴权提供方契约：框架只需要这两个方法 */
export interface AuthService {
  verify(payload: AuthVerifyPayload): Promise<AuthVerifyResult>
  registerPermissionOperations(payload: RegisterPermissionOperationsPayload): Promise<void>
}

export type { PermissionOperation } from '../modules/permission-operations/index.js'

/**
 * `auth` 能力单元：视图键固定为 `auth`，值就是 `AuthService`。
 *
 * 服务仓覆盖时写 `defineService({ name: 'accountAuth', override: auth, … })`——
 * `create` 的返回类型由这里推出，不需要再手写一遍契约。
 */
export const auth: CapabilityUnit<'service', 'auth', AuthService> = defineCapabilityUnit('service', {
  name: 'auth',
  create: (ctx) => ({
    async verify(): Promise<AuthVerifyResult> {
      throw new SystemError('AUTH_NOT_CONFIGURED', undefined, 'auth 能力尚未接管：请用 override 指向 auth 注册实现')
    },
    async registerPermissionOperations(): Promise<void> {
      ctx.log.warn({ stage: 'ready', capability: 'auth' }, '[auth] 使用默认实现：跳过权限目录自注册')
    },
  }),
})

const DEFAULT_COOKIE_NAMES: readonly string[] = ['token']

/** 内置 auth 需要读取的配置面：只有 cookie 名（`server.cookieNames`） */
export interface AuthServerConfig {
  cookieNames?: readonly string[]
}

/**
 * 解析 cookie 名：显式参数 → 配置 `server.cookieNames` → 缺省值。
 *
 * **必须请求期调用**：配置会被自动刷新，请求期现读才能跟上新值；出 spec 路径不注册插件，
 * 因此不会在配置不可用时读它。
 */
function resolveCookieNames(readServerConfig: () => AuthServerConfig | undefined, declared?: readonly string[]): readonly string[] {
  if (declared !== undefined && declared.length > 0) {
    return declared
  }
  const server = readServerConfig()
  return Array.isArray(server?.cookieNames) && server.cookieNames.length > 0 ? [...server.cookieNames] : DEFAULT_COOKIE_NAMES
}

/** 凭证提取顺序：`Authorization: Bearer` → `Authorization: apikey-` → 声明的 cookie */
function extractAuth(request: FastifyRequest, cookieNames: readonly string[]): { token?: string; apiKey?: string } {
  const authorization = request.headers.authorization
  // 认证方案名大小写不敏感（RFC 7235）；token 体保持原样
  const bearer = typeof authorization === 'string' ? /^bearer\s+(\S.*)$/i.exec(authorization) : null
  if (bearer !== null) {
    return { token: bearer[1]!.trim() }
  }
  if (typeof authorization === 'string' && authorization.startsWith('apikey-')) {
    return { apiKey: authorization.slice('apikey-'.length).trim() }
  }
  for (const name of cookieNames) {
    const value = request.cookies?.[name]
    if (typeof value === 'string' && value) {
      return { token: value }
    }
  }
  return {}
}

/**
 * 固定跳过判定：`OPTIONS` → 未匹配路由。
 *
 * `NoLoginRequired` **不在这里**跳过：免登录 ≠ 不解析身份。公开路由在 `onRequest`
 * 里「有凭证就解析、失败按匿名放行」，否则过期 cookie 会把公开接口变成 400。
 */
function shouldSkip(request: FastifyRequest): boolean {
  if (request.method === 'OPTIONS') {
    return true
  }
  return !request.routeOptions?.url
}

/** 固定错误归类：标准错误原样透出，其余 → `EXTERNAL_SERVICE_ERROR` */
function toStandardAuthError(error: unknown): Error {
  if (UserError.is(error) || SystemError.is(error)) {
    return error
  }
  return new SystemError('EXTERNAL_SERVICE_ERROR', { cause: error })
}

/** 归一化角色声明：按 key 去重（后者覆盖前者），丢弃空 key / name */
function normalizeRoleDefinitions(roles: readonly PermissionRoleDefinition[]): PermissionRoleDefinition[] {
  const byKey = new Map<string, PermissionRoleDefinition>()

  for (const role of roles) {
    if (typeof role?.key !== 'string' || role.key === '' || typeof role.name !== 'string' || role.name === '') {
      continue
    }
    byKey.set(role.key, role)
  }

  return [...byKey.values()]
}

interface CollectedPermissionCatalog {
  operations: PermissionOperation[]
  roles: PermissionRoleDefinition[]
}

/**
 * 收集权限目录：操作来自 `app.swagger()`（去重 + 稳定排序），角色来自 `defineServer({ roles })`。
 */
function collectPermissionCatalog(app: FastifyInstance, log: LoggerLike): CollectedPermissionCatalog {
  const roles = normalizeRoleDefinitions(readServerPermissions(app))

  const swagger = (app as FastifyInstance & { swagger?: () => unknown }).swagger
  if (typeof swagger !== 'function') {
    log.warn({ stage: 'ready' }, '[auth] 未启用 OpenAPI 文档，跳过权限目录自注册')
    return { operations: [], roles }
  }

  const catalog = extractPermissionCatalog(swagger.call(app))
  const seen = new Set<string>()
  const operations: PermissionOperation[] = []
  const duplicates: string[] = []

  for (const operation of catalog.operations) {
    if (seen.has(operation.operation)) {
      duplicates.push(operation.operation)
      continue
    }
    seen.add(operation.operation)
    operations.push(operation)
  }

  if (duplicates.length > 0) {
    log.warn({ stage: 'ready', operations: duplicates }, '[auth] 检测到重复 operationId，已按首次声明去重（请修正路由声明）')
  }

  operations.sort((a, b) => (a.operation < b.operation ? -1 : a.operation > b.operation ? 1 : 0))
  return { operations, roles }
}

/** 提交权限目录（失败**不致命**：只记日志，不中断启动） */
async function submitPermissionOperations(service: AuthService, log: LoggerLike, identity: AppIdentity, catalog: CollectedPermissionCatalog): Promise<void> {
  const { service: serviceName, version } = identity
  const { operations, roles } = catalog

  if (!version) {
    log.warn({ stage: 'ready', service: serviceName }, '[auth] 身份块 version 为空：权限目录将无法按版本归组')
  }

  if (operations.length === 0) {
    log.warn({ stage: 'ready', service: serviceName, version }, '[auth] 未采集到任何带 operationId 的路由，跳过权限目录自注册（请检查路由 schema）')
    return
  }

  const result = await catchIt(service.registerPermissionOperations({ service: serviceName, version, operations, roles }))
  if (result.isError()) {
    log.error({ stage: 'ready', err: result.error, service: serviceName, version, count: operations.length, roles: roles.length }, '[auth] 权限目录自注册失败（不阻断启动）')
    return
  }

  log.info({ stage: 'ready', service: serviceName, version, count: operations.length, roles: roles.length }, '[auth] 权限目录自注册完成')
}

export interface AuthPluginOptions {
  /** 请求期惰性读取 `server` 配置（cookie 名的唯一来源，随配置刷新立即生效） */
  readServerConfig: () => AuthServerConfig | undefined
}

/**
 * 内置 `auth` 插件：`onRequest` 解析身份 + `onReady` 自注册权限目录。
 *
 * 身份放在 `onRequest`：鉴权先于 schema 校验与业务处理，未登录请求不消耗校验开销；
 * cookie 解析（@fastify/cookie）在 core 阶段先注册，同一个钩子里读得到。
 *
 * 依赖通过 `uses: [auth]` 走标准视图；`cookieNames` 是**显式输入**（未声明时现读配置）。
 */
export function createAuthPlugin(options: AuthPluginOptions) {
  return definePlugin({
    name: 'auth',
    uses: [auth] as const,
    setup(app, ctx) {
      const identity = readServerIdentity(app)
      if (identity === undefined) {
        throw new Error('[auth] 读不到身份块：内置 auth 插件必须挂在框架装配出来的实例上')
      }
      const service = ctx.services.auth

      app.addHook('onRequest', async (request) => {
        if (shouldSkip(request)) {
          return
        }

        const optionalLogin = request.routeOptions.config?.accessControls?.includes('NoLoginRequired') === true
        const { token, apiKey } = extractAuth(request, resolveCookieNames(options.readServerConfig))

        if (!token && !apiKey) {
          if (optionalLogin) {
            return
          }
          throw new UserError('INVALID_TOKEN', undefined, '缺少访问凭证')
        }

        const routeSchema = request.routeOptions?.schema as { operationId?: string } | undefined
        const verifyInput: AuthVerifyPayload = {
          token,
          apiKey,
          service: identity.service,
          operation: routeSchema?.operationId ?? request.routeOptions?.url,
          resource: request.params as Record<string, unknown>,
          accessControls: request.routeOptions?.config?.accessControls,
          metadata: {
            requestId: request.id,
            method: request.method,
            url: request.url,
            ip: request.ip,
            ips: request.ips,
            userAgent: request.headers['user-agent'],
            referrer: request.headers.referer,
          },
        }

        try {
          const result = await service.verify(verifyInput)
          request.user = result.user
          request.token = result.token ?? token
        } catch (error) {
          // 免登录路由：凭证坏了也只是「没有身份」，不能因为一个过期 cookie 把公开接口变成 400
          if (optionalLogin) {
            return
          }
          throw toStandardAuthError(error)
        }
      })

      // 走框架的基线任务：`app.ready()` 之后执行，`createTestServer().reset()` 会重放
      ctx.onReady(async () => {
        await submitPermissionOperations(service, ctx.log, identity, collectPermissionCatalog(app as unknown as FastifyInstance, ctx.log))
      })
    },
  })
}
