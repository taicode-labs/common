import type { PermissionOperation } from '../permission-operations/index.js'
import type { PermissionRoleDefinition } from '../../types.js'
import type { AccessControl } from '../../type-augment.js'

/**
 * core `auth-provider` 集成层：**只有最小接口约束，没有实现、没有地址**。
 *
 * 鉴权提供方（Auth Provider）是**可替换**的——account 只是当前的主要实现之一，
 * 任何能「校验凭证 + 接收权限目录」的系统都可以填进来（自建 IAM、OIDC 网关、
 * 单点登录服务、甚至进程内的静态校验）。
 *
 * 为什么只留契约（设计 §5.2.2）：
 *
 * - 客户端的**构造**依赖业务侧才知道的东西——`serviceUrl`（来自配置 / 服务发现 /
 *   私有网络）、端点路径（属于提供方的业务契约，不在 framework）、服务凭证、
 *   以及项目自己的 `fetch` / 拦截器 / 超时 / 重试策略。框架猜不出来，也不该猜。
 * - 所以框架只声明「**调用鉴权提供方需要什么形状**」，由每个服务在自己 `config` /
 *   `resources` 槽位里实现 `AuthClient`，注入给 `auth` 的 `client` 选项。
 *
 * 契约本身是冻结的（框架只用到两个能力：校验凭证、注册权限操作）：改形状等于改契约。
 * **地址与路径不进 framework**——它们随部署环境变化，属于业务配置。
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

/** `verify` 的请求体：调鉴权提供方的校验能力时提交什么 */
export interface AuthVerifyPayload {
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
export interface AuthVerifyResult {
  user?: unknown
  token?: unknown
}

/**
 * 权限目录自注册的请求体。
 *
 * 两部分来源不同、语义互补：
 *
 * - `operations`：**从 OpenAPI 文档提取**（每条操作带 `permissions: string[]`，元素是角色 key，
 *   来自路由上的 `routerSchema({ permissions })`）；
 * - `roles`：**从 `defineServer({ permissions: { roles } })` 槽位读取**（角色元数据，按 `key`
 *   去重、后者覆盖前者）。
 *
 * 这样「我的操作属于哪个角色」只有一处声明（路由），「这个角色叫什么」也只有一处声明
 * （槽位），不再由权限中心手工维护别服务的 operationId 或角色元数据。
 */
export interface RegisterPermissionOperationsPayload {
  service: string
  version: string
  operations: PermissionOperation[]
  /** 本服务声明的标准角色（按 key 去重，后者覆盖前者）；没有声明时为空数组 */
  roles: PermissionRoleDefinition[]
}

/**
 * 鉴权客户端契约：框架只需要**两个**方法。
 *
 * 实现归业务服务（`createAuthMiddleware` 的 `client` 选项）：**URL / 路径 / 签名 /
 * 协议（HTTP、gRPC、进程内调用）/ 超时 / 重试全在业务侧**，框架不认识任何地址。
 * account 只是其中一种实现，不是唯一一种。
 *
 * 失败语义：
 * - `verify` 抛错 = 校验不通过或提供方不可用；提供方应**自己抛** `UserError` /
 *   `SystemError`（框架原样透出），其余错误统一归类为 `EXTERNAL_SERVICE_ERROR`；
 * - `registerPermissionOperations` 抛错**不致命**（`auth` 只记日志，不中断启动）。
 */
export interface AuthClient {
  verify(payload: AuthVerifyPayload): Promise<AuthVerifyResult>
  registerPermissionOperations(payload: RegisterPermissionOperationsPayload): Promise<void>
}
