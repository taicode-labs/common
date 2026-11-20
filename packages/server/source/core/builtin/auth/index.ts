import { SystemError } from '@taicode/common-base'

import { defineCapabilityUnit } from '../../design/unit/define.js'

import type { PermissionOperation } from './permission-operations.js'
import type { AccessControl } from '../../design/unit/type-augment.js'
import type { PermissionRoleDefinition } from '../../design/unit/types.js'
import type { CapabilityUnit } from '../../design/unit/define.js'

/**
 * `auth` 能力（设计 §5.2）——框架声明**契约**与**默认实现**，服务仓可用
 * `override: auth` 接管。
 *
 * 契约只有两件事：校验凭证、上报权限目录。地址 / 协议 / 超时 / 重试全在实现侧，
 * 框架不认识任何地址——account 只是当前的主要实现，不是预设。
 *
 * 默认实现**不允许静默放行**：`verify` 直接抛 `AUTH_NOT_CONFIGURED`，没接管就等于
 * 所有需要登录的路由都打不通；权限自注册只记 warn（目录缺失不应阻断启动）。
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

export type { PermissionOperation } from './permission-operations.js'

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
