import { SystemError } from '@taicode/common-base'

import { defineCapabilityUnit } from '../../design/unit/define.js'

import type { AccessControl } from '../../design/unit/type-augment.js'
import type { OpenApiDocument, PermissionRoleDefinition } from '../../design/unit/types.js'
import type { CapabilityUnit } from '../../design/unit/define.js'

/**
 * 承载登录凭证的 Cookie 名。
 *
 * **固定值，不可配置**：`token` 这类通用名会被同一个父域下其它服务的同名 Cookie
 * 污染（浏览器按 Path / 创建时间排序发送，服务端取到哪份不可控）。统一用带产品
 * 前缀的名字，读写都只认它。
 */
export const AUTH_COOKIE_NAME = 'taicode_auth'

/**
 * `auth` 能力（设计 §5.2）——框架声明**契约**与**默认实现**，服务仓可用
 * `override: auth` 接管。
 *
 * 契约只有两件事：校验凭证、上报权限目录。地址 / 协议 / 超时 / 重试全在实现侧，
 * 框架不认识任何地址——account 只是当前的主要实现，不是预设。
 *
 * 默认实现**不允许静默放行**：`verify` 直接抛 `AUTH_NOT_CONFIGURED`，没接管就等于
 * 所有需要登录的路由都打不通。权限目录的本地命名与唯一性在插件提交前校验，不合规阻断
 * 启动；默认 `registerOpenApi` 只 warn，因为真正缺失的是外部注册实现。
 *
 * 内置插件的接线在 `./plugin.js`：它只消费这里的契约，占位实现随时可被覆盖。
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
  /** 接口标识（路由 `schema.operationId`，缺省回落 url） */
  operationId?: string
  /** 路由参数（`request.params`） */
  resource?: Record<string, unknown>
  accessControls?: AccessControl[]
  metadata?: AuthVerifyMetadata
}

/** `verify` 的响应数据 */
export interface AuthVerifyResult {
  user?: unknown
  token?: unknown
  /** 认证结果附带的、可被路由读取的受信上下文；不能由请求 body 自报。 */
  context?: AuthVerificationContext
}

export interface AuthServiceCredential {
  kind: 'service'
  serviceName: string
}

export interface AuthVerificationContext {
  credential?: AuthServiceCredential
}

/** 权限目录自注册的请求体 */
export interface RegisterOpenApiPayload {
  /** 完整 OpenAPI；服务名和版本分别从 `x-service` / `info.version` 读取。 */
  openapi: OpenApiDocument
  /** 本服务声明的标准角色（按 key 去重，后者覆盖前者） */
  roles: PermissionRoleDefinition[]
}

/** 鉴权提供方契约：框架只需要这两个方法 */
export interface AuthService {
  verify(payload: AuthVerifyPayload): Promise<AuthVerifyResult>
  registerOpenApi(payload: RegisterOpenApiPayload): Promise<void>
}

export type {
  PermissionApi,
  PermissionApiContent,
  PermissionApiParameter,
  PermissionApiRequestBody,
  PermissionApiResponse,
  PermissionApiVariable,
} from './permission-apis.js'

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
    async registerOpenApi(): Promise<void> {
      ctx.log.warn({ stage: 'ready', capability: 'auth' }, '[auth] 使用默认实现：跳过权限目录自注册')
    },
  }),
})
