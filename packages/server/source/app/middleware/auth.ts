import { DOC_ROUTE_PREFIX } from '../core/openapi.js'
import { SystemError, UserError } from '../errors.js'
import { extractPermissionOperations } from '../permission-operations.js'
import { attachAdapter, readConfigValue } from './internal.js'

import type { PermissionOperation } from '../permission-operations.js'
import type { MiddlewareContext, MiddlewareUnit, ServiceContext } from '../types.js'
import type { FastifyInstance, FastifyRequest } from 'fastify'

/**
 * 标准中间件单元 `auth`（设计 §5.2，可替换）。
 *
 * 校验下游 token（4/5 服务用）。默认 `skip`：`OPTIONS` → 未匹配路由 → `NoLoginRequired` →
 * `docPath` → account 未配置 `serviceUrl` 时放行。默认 `verify` 为**框架内置 account HTTP 客户端**
 * （`POST /gateway/verify` + 信封解析），可经 `verify` 整体替换。
 *
 * 另在 `onReady` 阶段默认（`registerPermissions !== false`）向 account **自注册权限操作目录**
 * （`POST /permission/operation/register`，见 `../permission-operations.js`）。
 */

export interface AuthVerifyInput {
  token?: string
  apiKey?: string
  operation?: string
  resource?: Record<string, unknown>
  accessControls?: string[]
}

export interface AuthVerifyResult {
  user?: unknown
  token?: unknown
}

export type AuthSkip = (
  request: FastifyRequest,
  ctx: MiddlewareContext<unknown, unknown>,
) => boolean | undefined

export interface AccountIntegrationConfig {
  enabled?: boolean
  serviceUrl?: string
  accessKey?: string
  secretKey?: string
}

export interface AuthMiddlewareOptions<Database = unknown, Config = unknown> {
  /** 整体替换校验实现（缺省走框架内置 account HTTP 客户端） */
  verify?: (
    input: AuthVerifyInput & { service: string },
    ctx: MiddlewareContext<Database, Config>,
  ) => Promise<AuthVerifyResult>
  /** 读取 token 的 cookie 名（缺省现读 `ctx.readConfig('server').cookieNames`） */
  cookieNames?: string[]
  /**
   * 是否在 `startServer` 的 `onReady` 阶段向 account 自注册权限操作（默认 `true`）。
   *
   * 跳过条件：本项为 `false`；或 `ctx.readConfig('account')` 无 `serviceUrl`（自然排除 account
   * 自身）；或出 spec 路径（`generateOpenApi` 不调 `loadConfig`，配置不可用）。
   * 注册失败**不致命**：`log.error` 后继续启动，不中断 `startServer`。
   */
  registerPermissions?: boolean
  /** 跳过条件（返回 true 即放行）；缺省为框架默认 skip 集合 */
  skip?: AuthSkip
  /** 错误映射（缺省：非 `UserError` / `SystemError` 一律 → `SystemError('EXTERNAL_SERVICE_ERROR')`） */
  mapError?: (error: unknown) => Error
}

function readAccount(account: unknown): AccountIntegrationConfig | undefined {
  return account as AccountIntegrationConfig | undefined
}

function readCookieNames(server: unknown, fallback?: string[]): string[] {
  if (fallback && fallback.length > 0) {
    return fallback
  }
  const configured = (server as { cookieNames?: string[] } | undefined)?.cookieNames
  return Array.isArray(configured) && configured.length > 0 ? configured : ['token']
}

function extractAuth(request: FastifyRequest, cookieNames: string[]): { token?: string; apiKey?: string } {
  const authorization = request.headers.authorization
  if (typeof authorization === 'string' && authorization.startsWith('Bearer ')) {
    return { token: authorization.slice('Bearer '.length).trim() }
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

/** 框架默认 skip（设计 §5.2）：OPTIONS → 未匹配路由 → NoLoginRequired → docPath → account 未配置 */
export function defaultAuthSkip(request: FastifyRequest, ctx: MiddlewareContext<unknown, unknown>): boolean {
  if (request.method === 'OPTIONS') {
    return true
  }
  const url = request.routeOptions?.url
  if (!url) {
    return true
  }
  if (url.startsWith(DOC_ROUTE_PREFIX)) {
    return true
  }
  if (request.routeOptions?.config?.accessControls?.includes('NoLoginRequired')) {
    return true
  }
  if (!readAccount(readConfigValue(ctx, 'account'))?.serviceUrl) {
    return true
  }
  return false
}

/** `defaultVerify` 入参（参数类型注解内的内联对象类型已按 lint 规则外提） */
type AuthVerifyPayload = AuthVerifyInput & { service: string }

async function defaultVerify(input: AuthVerifyPayload, account: AccountIntegrationConfig): Promise<AuthVerifyResult> {
  const target = new URL('/gateway/verify', account.serviceUrl)
  const response = await fetch(target, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      token: input.token,
      apiKey: input.apiKey,
      service: input.service,
      operation: input.operation,
      resource: input.resource,
      accessControls: input.accessControls,
    }),
  })

  const payload = (await response.json()) as {
    status?: string
    message?: string
    data?: { user?: unknown; token?: unknown }
  }

  if (!response.ok || payload.status !== 'SUCCESS') {
    throw new UserError(payload.status ?? 'AUTH_FAILED', undefined, payload.message ?? '')
  }

  return { user: payload.data?.user, token: payload.data?.token ?? input.token }
}

/** account 权限操作注册端点（设计 §5.2，固定路径） */
const PERMISSION_OPERATION_REGISTER_PATH = '/permission/operation/register'

/** 自注册请求体（对齐 account `RegisterPermissionOperationData['body']`） */
interface RegisterPermissionOperationsBody {
  service: string
  version: string
  operations: PermissionOperation[]
}

/** `app.swagger` 的可选读取面（core `openapi` 提供；出 spec 路径不会走到这里） */
interface SwaggerCarrier {
  swagger?: () => unknown
}

function readOpenApiDocument(app: FastifyInstance): unknown {
  return (app as FastifyInstance & SwaggerCarrier).swagger?.()
}

/**
 * 框架内置 account HTTP 客户端：`POST /permission/operation/register`。
 *
 * 成功判定与 `/gateway/verify` 同口径：HTTP ok **且** 信封 `status === 'SUCCESS'`。
 */
async function requestPermissionRegistration(account: AccountIntegrationConfig, body: RegisterPermissionOperationsBody): Promise<void> {
  const target = new URL(PERMISSION_OPERATION_REGISTER_PATH, account.serviceUrl)
  const response = await fetch(target, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

  const payload = (await response.json().catch(() => undefined)) as
    | { status?: string; message?: string }
    | undefined

  if (!response.ok || payload?.status !== 'SUCCESS') {
    throw new SystemError(
      'EXTERNAL_SERVICE_ERROR',
      { cause: response },
      payload?.message ?? `权限操作注册失败（HTTP ${response.status}）`,
    )
  }
}

export function createAuthMiddleware<Database = unknown, Config = unknown>(
  options: AuthMiddlewareOptions<Database, Config> = {},
): MiddlewareUnit<Database, Config> {
  const skip = options.skip ?? defaultAuthSkip
  const mapError =
    options.mapError ??
    ((error: unknown): Error =>
      UserError.is(error) || SystemError.is(error)
        ? error
        : new SystemError('EXTERNAL_SERVICE_ERROR', { cause: error }))

  const unit: MiddlewareUnit<Database, Config> = {
    name: 'auth',
    handle: (_input, next) => next(),
  }

  return attachAdapter<Database, Config, MiddlewareUnit<Database, Config>>(unit, {
    register: (app, ctx: ServiceContext<Database, Config>) => {
      app.addHook('preValidation', async (request) => {
        if (skip(request, ctx as MiddlewareContext<unknown, unknown>)) {
          return
        }

        const account = readAccount(readConfigValue(ctx, 'account'))
        if (!account?.serviceUrl) {
          return
        }

        const { token, apiKey } = extractAuth(
          request,
          readCookieNames(readConfigValue(ctx, 'server'), options.cookieNames),
        )
        if (!token && !apiKey) {
          throw new UserError('INVALID_TOKEN', undefined, '缺少访问凭证')
        }

        const verifyInput: AuthVerifyInput & { service: string } = {
          token,
          apiKey,
          service: ctx.service,
          operation: request.routeOptions?.url,
          accessControls: request.routeOptions?.config?.accessControls,
        }

        try {
          const result = options.verify
            ? await options.verify(verifyInput, ctx)
            : await defaultVerify(verifyInput, account)
          request.user = result.user
          request.token = result.token
        } catch (error) {
          throw mapError(error)
        }
      })

      if (options.registerPermissions === false) {
        return
      }

      app.addHook('onReady', async () => {
        let account: AccountIntegrationConfig | undefined
        try {
          account = readAccount(readConfigValue(ctx, 'account'))
        } catch (error) {
          if (SystemError.is(error) && error.type === 'CONFIG_UNAVAILABLE') {
            // 出 spec 路径（generateOpenApi 不调 loadConfig）：配置不可用 → 跳过自注册（§10-10）
            return
          }
          ctx.log.error({ error }, '[PermissionOperation][auth] read account config failed')
          return
        }

        // 未配置 account `serviceUrl`（含 account 自身）→ 不注册
        if (!account?.serviceUrl) {
          return
        }

        try {
          const operations = extractPermissionOperations(readOpenApiDocument(app))
          if (operations.length === 0) {
            return
          }
          await requestPermissionRegistration(account, {
            service: ctx.service,
            version: ctx.version,
            operations,
          })
        } catch (error) {
          // 失败不致命：与现状一致，只记日志、继续启动（不得抛错中断）
          ctx.log.error({ error }, '[PermissionOperation][auth] self-registration failed')
        }
      })
    },
  })
}
