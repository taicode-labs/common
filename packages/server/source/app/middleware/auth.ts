import { DOC_ROUTE_PREFIX } from '../core/openapi.js'
import { SystemError, UserError } from '../errors.js'
import { attachAdapter, readConfigValue } from './internal.js'

import type { MiddlewareContext, MiddlewareUnit, ServiceContext } from '../types.js'
import type { FastifyRequest } from 'fastify'

/**
 * 标准中间件单元 `auth`（设计 §5.2，可替换）。
 *
 * 校验下游 token（4/5 服务用）。默认 `skip`：`OPTIONS` → 未匹配路由 → `NoLoginRequired` →
 * `docPath` → account 未配置 `serviceUrl` 时放行。默认 `verify` 为**框架内置 account HTTP 客户端**
 * （`POST /gateway/verify` + 信封解析），可经 `verify` 整体替换。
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
    },
  })
}
