import type { PermissionOperation } from '../permission-operations/index.js'
import type { AccessControl } from '../../type-augment.js'

/**
 * core `account` 集成层：**只有最小接口约束，没有实现、没有地址**。
 *
 * 为什么只留契约（设计 §5.2.2）：
 *
 * - account 客户端的**构造**依赖业务侧才知道的东西——`serviceUrl`（来自配置 / 服务发现 /
 *   私有网络）、端点路径（属于 account 的业务契约，不在 framework）、服务凭证（`accessKey` /
 *   `secretKey`，来自密钥管理）、以及项目自己的 `fetch` / 拦截器 / 超时 / 重试策略。
 *   框架猜不出来，也不该猜。
 * - 所以框架只声明「**调用 account 需要什么形状**」，由每个服务在自己 `config` /
 *   `resources` 槽位里实现 `AccountClient`，注入给 `auth` 的 `account` 选项。
 *
 * 契约本身是冻结的（框架只用到两个能力：校验 token、注册权限操作）：改形状等于改契约，
 * 需要 framework 与 account 同步。**地址与路径不进 framework**——它们随部署环境变化，
 * 属于业务配置。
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

/** `verify` 的请求体：调 account 的鉴权端点时提交什么 */
export interface AccountVerifyPayload {
  token?: string
  apiKey?: string
  /** 调用方服务名（`AppIdentity.service`） */
  service: string
  /** 操作标识（路由 `schema.operationId`，缺省回落 url） */
  operation?: string
  /** 路由参数（`request.params`），如 `:id` 这类路径参数 */
  resource?: Record<string, unknown>
  accessControls?: AccessControl[]
  metadata?: AuthVerifyMetadata
}

/** `verify` 的响应数据 */
export interface AccountVerifyResult {
  user?: unknown
  token?: unknown
}

/** 权限操作自注册的请求体：调 account 的权限目录端点时提交什么 */
export interface RegisterPermissionOperationsPayload {
  service: string
  version: string
  operations: PermissionOperation[]
}

/**
 * account 客户端契约：框架只需要**两个**方法。
 *
 * 实现归业务服务（`createAuthMiddleware` 的 `account` 选项）：**URL / 路径 / 签名 /
 * 超时 / 重试全在业务侧**，框架不认识 account 的任何地址。
 *
 * 失败语义：
 * - `verify` 抛错 = 校验不通过或 account 不可用，由 `auth` 的 `mapError` 归类；
 * - `registerPermissionOperations` 抛错**不致命**（`auth` 只记日志，不中断启动）。
 */
export interface AccountClient {
  verify(payload: AccountVerifyPayload): Promise<AccountVerifyResult>
  registerPermissionOperations(payload: RegisterPermissionOperationsPayload): Promise<void>
}
