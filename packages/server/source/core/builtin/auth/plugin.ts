import { catchIt, SystemError, UserError } from '@taicode/common-base'

import { definePlugin } from '../../design/server/define.js'
import { readOpenApiDocument } from '../openapi/index.js'
import { assertPermissionOpenApi } from './api-contract.js'
import { readServerIdentity } from './identity.js'
import { extractPermissionCatalog } from './permission-apis.js'
import { readServerPermissions } from './permissions.js'
import { AUTH_COOKIE_NAME } from './index.js'

import type { AuthService, AuthVerifyPayload, AuthVerifyResult, PermissionApi } from './index.js'
import type { AppIdentity, LoggerLike, PermissionRoleDefinition } from '../../design/unit/types.js'
import type { ServiceUnit } from '../../design/unit/define.js'
import type { FastifyInstance, FastifyRequest } from 'fastify'

const COOKIE_NAMES: readonly string[] = [AUTH_COOKIE_NAME]

/** 同名 Cookie 最多尝试几个：正常浏览器最多也就 host-only + 各级父域几份 */
const MAX_TOKEN_CANDIDATES = 8

/**
 * 读取同名 Cookie 的全部值。
 *
 * `@fastify/cookie` 底层 `cookie.parse` 遇到重名只保留**第一个**；而浏览器会按
 * Path 长度、创建时间把 host-only / 父域 / 不同 Path 的同名 Cookie 一起发上来。
 * 历史上父域旧值排在前面时，只取第一个就会永远拿旧凭证验签。这里从原始
 * `Cookie` 头重新解析，保留顺序与全部候选值。
 */
function readCookieValues(request: FastifyRequest, names: readonly string[]): string[] {
  const raw = request.headers.cookie
  const header = Array.isArray(raw) ? raw.join('; ') : raw
  const values = new Map<string, string[]>()

  if (typeof header === 'string' && header.length > 0) {
    for (const part of header.split(';')) {
      const separator = part.indexOf('=')
      if (separator <= 0) continue

      const name = part.slice(0, separator).trim()
      let value = part.slice(separator + 1).trim()
      if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
        value = value.slice(1, -1)
      }
      try {
        value = decodeURIComponent(value)
      } catch {
        // 非法百分号编码：保留原值，交给鉴权实现判断
      }
      if (value === '') continue

      const list = values.get(name)
      if (list === undefined) {
        values.set(name, [value])
      } else if (!list.includes(value)) {
        list.push(value)
      }
    }
  }

  const tokens: string[] = []
  for (const name of names) {
    const list = values.get(name)
    if (list !== undefined) {
      tokens.push(...list)
    }
    // 兜底：部分注入式测试/适配器只填 request.cookies，不经过原始 header
    const parsed = request.cookies?.[name]
    if (typeof parsed === 'string' && parsed !== '' && !tokens.includes(parsed)) {
      tokens.push(parsed)
    }
  }

  return [...new Set(tokens)].slice(0, MAX_TOKEN_CANDIDATES)
}

/** 凭证提取顺序：`Authorization: Bearer` → `Authorization: apikey-` → 声明的 cookie（全部同名值） */
function extractAuth(request: FastifyRequest, cookieNames: readonly string[]): { tokens?: string[]; apiKey?: string } {
  const authorization = request.headers.authorization
  // 认证方案名大小写不敏感（RFC 7235）；token 体保持原样
  const bearer = typeof authorization === 'string' ? /^bearer\s+(\S.*)$/i.exec(authorization) : null
  if (bearer !== null) {
    return { tokens: [bearer[1]!.trim()] }
  }
  if (typeof authorization === 'string' && authorization.startsWith('apikey-')) {
    return { apiKey: authorization.slice('apikey-'.length).trim() }
  }
  const tokens = readCookieValues(request, cookieNames)
  return tokens.length > 0 ? { tokens } : {}
}

/**
 * 是否值得换下一个同名 Cookie 再试。
 *
 * 只有「凭证本身无效」才继续；权限不足、账号受限、安全码缺失等是**认证成功后**的
 * 业务拒绝，换成另一个用户的 Cookie 反而会掩盖真实结果。
 */
function isCredentialRejected(error: unknown): boolean {
  return UserError.is(error) && error.type === 'INVALID_TOKEN'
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
  document: Record<string, unknown>
  apis: PermissionApi[]
  roles: PermissionRoleDefinition[]
}

/**
 * 收集权限目录：操作来自 OpenAPI 文档（路由声明的纯投影，规则校验 + 稳定排序），
 * 角色来自 `defineServer({ manifest: { roles } })`。
 */
function collectPermissionCatalog(app: FastifyInstance, log: LoggerLike): CollectedPermissionCatalog {
  const roles = normalizeRoleDefinitions(readServerPermissions(app))

  const document = readOpenApiDocument(app)
  if (document === undefined) {
    log.warn({ stage: 'ready' }, '[auth] 未挂载 OpenAPI 文档来源，跳过权限目录自注册')
    return { document: {}, apis: [], roles }
  }

  assertPermissionOpenApi(document, { expectedService: identityService(app) })
  const catalog = extractPermissionCatalog(document)

  const apis = [...catalog.apis]
  apis.sort((a, b) => (a.operationId < b.operationId ? -1 : a.operationId > b.operationId ? 1 : 0))
  return { document, apis, roles }
}

function identityService(app: FastifyInstance): string | undefined {
  return readServerIdentity(app)?.service
}

/** 提交权限目录（失败**不致命**：只记日志，不中断启动） */
async function submitPermissionOpenApi(service: AuthService, log: LoggerLike, identity: AppIdentity, catalog: CollectedPermissionCatalog): Promise<void> {
  const { version } = identity
  const { document, apis, roles } = catalog

  if (!version) {
    log.warn({ stage: 'ready' }, '[auth] 身份块 version 为空：权限目录将无法按版本归组')
  }

  if (apis.length === 0) {
    log.warn({ stage: 'ready', version }, '[auth] 未采集到任何带 operationId 的路由，跳过权限目录自注册（请检查路由 schema）')
    return
  }

  const result = await catchIt(service.registerOpenApi({ openapi: document, roles }))
  if (result.isError()) {
    log.error({ stage: 'ready', err: result.error, version, count: apis.length, roles: roles.length }, '[auth] OpenAPI 权限注册失败（不阻断启动）')
    return
  }

  log.info({ stage: 'ready', version, count: apis.length, roles: roles.length }, '[auth] OpenAPI 权限注册完成')
}

/**
 * 内置 `auth` 插件：`onRequest` 解析身份 + `onReady` 自注册权限目录。
 *
 * 身份放在 `onRequest`：鉴权先于 schema 校验与业务处理，未登录请求不消耗校验开销；
 * cookie 解析（@fastify/cookie）在 core 阶段先注册，同一个钩子里读得到。
 *
 * auth service 由 `modules.auth` 在内核中编译后传入；凭证 Cookie 名固定为
 * {@link AUTH_COOKIE_NAME}。
 */
export function createAuthPlugin(serviceUnit: ServiceUnit<'auth', AuthService>) {
  return definePlugin({
    name: 'auth',
    uses: [serviceUnit] as const,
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
        const { tokens, apiKey } = extractAuth(request, COOKIE_NAMES)

        if ((tokens === undefined || tokens.length === 0) && apiKey === undefined) {
          if (optionalLogin) {
            return
          }
          throw new UserError('INVALID_TOKEN', undefined, '缺少访问凭证')
        }

        const routeSchema = request.routeOptions?.schema as { operationId?: string } | undefined
        const verifyBase: AuthVerifyPayload = {
          token: undefined,
          apiKey: undefined,
          service: identity.service,
          operationId: routeSchema?.operationId ?? request.routeOptions?.url,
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

        /** 认证成功：把身份写回请求 */
        const accept = (result: AuthVerifyResult, credential: string): void => {
          request.user = result.user
          request.token = result.token ?? credential
          request.authContext = result.context
        }

        if (apiKey !== undefined) {
          try {
            accept(await service.verify({ ...verifyBase, apiKey }), apiKey)
          } catch (error) {
            // 免登录路由：凭证坏了也只是「没有身份」，不能因为一个过期 cookie 把公开接口变成 400
            if (optionalLogin) {
              return
            }
            throw toStandardAuthError(error)
          }
          return
        }

        let firstError: unknown
        for (const token of tokens ?? []) {
          try {
            accept(await service.verify({ ...verifyBase, token }), token)
            return
          } catch (error) {
            firstError ??= error
            // 只有凭证无效才换下一个同名 Cookie；权限/状态类拒绝不能被其它 Cookie 掩盖
            if (!isCredentialRejected(error)) {
              if (optionalLogin) {
                return
              }
              throw toStandardAuthError(error)
            }
          }
        }

        // 所有候选都无效
        if (optionalLogin) {
          return
        }
        throw toStandardAuthError(firstError ?? new UserError('INVALID_TOKEN', undefined, '缺少访问凭证'))
      })

      // 走框架的基线任务：`app.ready()` 之后执行，`createTestServer().reset()` 会重放
      ctx.onReady(async () => {
        await submitPermissionOpenApi(service, ctx.log, identity, collectPermissionCatalog(app as unknown as FastifyInstance, ctx.log))
      })
    },
  })
}
