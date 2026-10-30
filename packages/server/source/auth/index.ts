import { SystemError, UserError } from '@taicode/common-base'

import { readConfigKey } from '../core/boot/context.js'
import { readServerIdentity } from '../core/modules/identity/index.js'
import { readRegisteredOperations, toPermissionOperations } from '../core/modules/permission-operations/index.js'

import type { AccountClient, AccountVerifyPayload, AccountVerifyResult } from '../core/modules/account/index.js'
import type { PermissionOperation } from '../core/modules/permission-operations/index.js'
import type { AccessControl } from '../core/type-augment.js'
import type { Middleware, MiddlewareContext } from '../core/types.js'
import type { FastifyInstance, FastifyRequest } from 'fastify'

/**
 * 标准中间件单元 `auth`（可替换）。
 *
 * 本单元只做「**框架语义**」，不碰 account 的 HTTP：
 *
 * 1. `skip` 判定（默认：`OPTIONS` → 未匹配路由 → `NoLoginRequired`）；
 * 2. 取凭证（`Authorization: Bearer` / `Authorization: apikey-*` / cookie）；
 * 3. 调 `account.verify`，把结果写回 `request.user` / `request.token`；
 * 4. `onReady` 时调 `account.registerPermissionOperations`（失败不致命）。
 *
 * **account 客户端由业务服务注入**（本文件的 `account` 选项，类型见
 * `core/modules/account`）：它的构造需要 `serviceUrl`、服务凭证、`fetch` / 拦截器 /
 * 超时策略——这些只有业务侧才知道怎么配，框架不提供实现（设计 §5.2.2）。
 *
 * 两者都未提供时**请求期 fail-closed**（`SystemError('AUTH_UNAVAILABLE')`）：
 * 装了鉴权中间件却没有校验实现是配置错误，不得静默放行。
 */

/** `verify` 的入参：框架校验入参 + 服务名 */
export type AuthVerifyInput = AccountVerifyPayload

/** 校验结果（与 `AccountVerifyResult` 同形） */
export type AuthVerifyResult = AccountVerifyResult

/** 请求元信息（仅供下游审计 / 日志；不参与鉴权判定）—— 定义在 account 契约里 */
export type { AuthVerifyMetadata } from '../core/modules/account/index.js'

/** 跳过条件（返回 true 即放行）；缺省为框架默认 skip 集合 */
export type AuthSkip<C = unknown, S = unknown> = (
  request: FastifyRequest,
  ctx: MiddlewareContext<C, S>,
) => boolean | undefined

export interface AuthMiddlewareOptions<C = unknown, S = unknown> {
  /**
   * account 客户端（**业务服务实现**，框架只定义契约）。
   *
   * 由业务在自己的 `middlewares` 槽位里构造（可读 `ctx.config` / `ctx.services`），
   * 职责：`POST /gateway/verify` 与 `POST /permission/operation/register`。
   * 契约见 `core/modules/account`，路径常量也已在那里给出。
   */
  account?: AccountClient
  /**
   * 整体替换校验实现（连 `account` 客户端都不需要）。
   *
   * 与 `account` 二选一：`account` 只换「怎么调 account」，`verify` 换「整个校验流程」
   * （account 服务自己就属于后者——它的校验逻辑在 `services` 里，不走 HTTP）。
   */
  verify?: (input: AuthVerifyInput, ctx: MiddlewareContext<C, S>) => Promise<AuthVerifyResult>
  /** 读取 token 的 cookie 名（缺省现读配置的 `server.cookieNames`） */
  cookieNames?: string[]
  /**
   * 是否在 `onReady` 阶段向 account 自注册权限操作（默认 `true`）。
   *
   * 跳过条件：本项为 `false`；或未提供 `account` 客户端。注册失败**不致命**：
   * `log.error` 后继续启动，不中断 `startServer`。
   */
  registerPermissions?: boolean
  /** 跳过条件（返回 true 即放行）；缺省为框架默认 skip 集合 */
  skip?: AuthSkip<C, S>
  /** 错误映射（缺省：`UserError` / `SystemError` 原样；其余 → `SystemError('EXTERNAL_SERVICE_ERROR')`） */
  mapError?: (error: unknown) => Error
}

/** account 实现方的可选失败标记：带它就按「account 明确拒绝」归类成 `UserError` */
interface AccountFailureLike {
  __accountFailure?: boolean
  status?: string
  message?: string
}

function isAccountFailure(error: unknown): error is AccountFailureLike {
  return typeof error === 'object' && error !== null && (error as AccountFailureLike).__accountFailure === true
}

function readCookieNames(config: unknown, fallback?: string[]): string[] {
  if (fallback && fallback.length > 0) {
    return fallback
  }
  const server = readConfigKey(config, 'server') as { cookieNames?: string[] } | undefined
  return Array.isArray(server?.cookieNames) && server.cookieNames.length > 0 ? server.cookieNames : ['token']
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

/** 框架默认 skip：OPTIONS → 未匹配路由 → `NoLoginRequired` */
export function defaultAuthSkip(request: FastifyRequest, ctx: MiddlewareContext<unknown, unknown>): boolean {
  void ctx
  if (request.method === 'OPTIONS') {
    return true
  }
  if (!request.routeOptions?.url) {
    return true
  }
  // 文档出口（`GET /system/openapi`）等公开路由一律显式声明 `NoLoginRequired`，
  // 不需要按路径前缀特判——路由是唯一事实来源。
  if (request.routeOptions?.config?.accessControls?.includes('NoLoginRequired')) {
    return true
  }
  return false
}

/** 缺省错误映射：`UserError` / `SystemError` 原样；account 明确拒绝 → `UserError`；其余 → `SystemError` */
function defaultMapError(error: unknown): Error {
  if (UserError.is(error) || SystemError.is(error)) {
    return error
  }
  if (isAccountFailure(error)) {
    return new UserError(error.status ?? 'AUTH_FAILED', undefined, error.message ?? '')
  }
  return new SystemError('EXTERNAL_SERVICE_ERROR', { cause: error })
}

export function createAuthMiddleware<C = unknown, S = unknown>(ctx: MiddlewareContext<C, S>, options: AuthMiddlewareOptions<C, S> = {}): Middleware {
  const skip = options.skip ?? defaultAuthSkip
  const mapError = options.mapError ?? defaultMapError
  const registerPermissions = options.registerPermissions !== false
  // 客户端由业务注入（构造期就位）；框架不在请求期凭空造一个
  const account = options.account

  return (app: FastifyInstance) => {
    const identity = readServerIdentity(app)
    const service = identity?.service ?? ''

    app.addHook('preValidation', async (request) => {
      if (skip(request, ctx)) {
        return
      }

      // 既没注入 `account`、也没提供 `verify`：装了鉴权却无实现 = 配置错误。
      // **fail-closed**（不放行），否则所有受保护路由会静默变成公开。
      if (!account && !options.verify) {
        throw new SystemError(
          'AUTH_UNAVAILABLE',
          undefined,
          'auth 中间件缺少校验实现：请提供 `account` 客户端（或 `verify`）',
        )
      }

      const { token, apiKey } = extractAuth(request, readCookieNames(ctx.config, options.cookieNames))
      if (!token && !apiKey) {
        throw new UserError('INVALID_TOKEN', undefined, '缺少访问凭证')
      }

      const verifyInput: AuthVerifyInput = {
        token,
        apiKey,
        service,
        // 权限目录同源、与 url 解耦：优先路由 `schema.operationId`，未声明时回落 url
        operation: request.routeOptions?.schema?.operationId ?? request.routeOptions?.url,
        resource: request.params as Record<string, unknown>,
        accessControls: request.routeOptions?.config?.accessControls as AccessControl[] | undefined,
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
        const result = options.verify
          ? await options.verify(verifyInput, ctx)
          : await (account as AccountClient).verify(verifyInput)
        request.user = result.user
        request.token = result.token ?? token
      } catch (error) {
        throw mapError(error)
      }
    })

    // 权限目录自注册：没有客户端就没什么可注册（account 服务自身即如此）
    if (!registerPermissions || !account) {
      return
    }

    app.addHook('onReady', async () => {
      try {
        const operations: PermissionOperation[] = toPermissionOperations(readRegisteredOperations(app))
        if (operations.length === 0) {
          return
        }
        await account.registerPermissionOperations({
          service,
          version: identity?.version ?? '',
          operations,
        })
      } catch (error) {
        // 失败不致命：只记日志、继续启动（不得抛错中断）
        ctx.log.error({ error }, '[PermissionOperation][auth] self-registration failed')
      }
    })
  }
}
