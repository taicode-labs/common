import { catchIt, SystemError, UserError } from '@taicode/common-base'

import { readConfigKey } from '../../core/runtime/context.js'
import { readServerContext } from '../../core/server-context.js'
import { asGlobalPlugin } from '../global.js'
import { readServerIdentity } from '../../core/modules/identity/index.js'
import { extractPermissionCatalog } from '../../core/modules/permission-operations/index.js'
import { readServerPermissions } from '../../core/modules/permissions/index.js'

import type { AuthClient, AuthVerifyPayload } from '../../core/modules/auth-provider/index.js'
import type { PermissionOperation } from '../../core/modules/permission-operations/index.js'
import type { AccessControl } from '../../core/type-augment.js'
import type { AppIdentity, LoggerLike, PermissionRoleDefinition } from '../../core/types.js'
import type { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify'

/**
 * 内置插件 `auth`（**框架默认安装**；鉴权提供方可替换）。
 *
 * 业务不注册本插件，唯一的供给是 `services.auth`（形状闸门 `AuthGate`）：
 * 预设从槽位取出它传给本插件，缺席时告警并跳过。本单元只做「**框架语义**」，不碰任何鉴权
 * 提供方的 HTTP：
 *
 * 1. 跳过判定（**固定**：`OPTIONS` → 无匹配路由）；`NoLoginRequired` 的免登录语义在
 *    请求期展开为「有凭证就解析、解析失败按匿名放行」，**不会**跳过身份解析；
 * 2. 取凭证（`Authorization: Bearer` / `Authorization: apikey-*` / `cookieNames` 声明的 cookie）；
 * 3. 调 `client.verify`，把结果写回 `request.user` / `request.token`；
 * 4. ready 之后调 `client.registerPermissionOperations`（**强制**，失败不致命；经
 *    `ctx.onReady` 登记，测试复位时与其它启动期基线一起重放）。
 *
 * 权限目录由**两处声明**拼成，各有唯一真源：
 *
 * - **操作清单**从 OpenAPI 文档派生（`app.swagger()`）：core 保证「所有路由必须声明 schema」
 *   （缺失直接启动失败），所以文档里出现什么，权限系统里就有什么，不存在两套来源漂移的可能；
 *   每条操作的角色引用来自路由上的 `routerSchema({ permissions })`（`x-permissions` 角色 key 数组）。
 * - **角色元数据**从 `defineServer({ roles })` 读取（core 在装配时挂到 `app` 上，
 *   见 `core/modules/permissions`）。元数据是服务级事实，同一个角色会被多条路由引用，
 *   写在路由上必然出现同一 key 多份副本——理由见 `core/types.ts` 的 `PermissionRoleDefinition`。
 *
 * **提供方是业务注入的，且可替换**（`services.auth`，契约见 `core/modules/auth-provider`）：
 * account 只是当前的主要实现，不是框架的预设——
 * 自建 IAM、OIDC 网关、进程内静态校验都可以填进来。客户端构造需要地址、凭证、
 * 协议与 HTTP 栈，这些只有业务侧才知道怎么配，框架不提供实现（设计 §5.2.2）。
 *
 * ## 为什么配置面只有两个字段
 *
 * `skip` / `mapError` / `registerPermissions` 曾经也是选项，现全部删除：
 *
 * - **跳过逻辑不可自定义**：放行是安全决策，一旦可按服务改写，「这条路由到底要不要
 *   登录」就不再能从路由声明上读出来。约定只剩一条——**需要公开就声明
 *   `config.accessControls: ['NoLoginRequired']`**。
 * - **错误映射不可自定义**：错误分类是响应契约的一部分（401/403 还是 500），让调用方
 *   替换就等于允许各仓自造状态码。标准做法是提供方**自己抛** `UserError` /
 *   `SystemError`，框架原样透出；其它一切（网络 / 超时 / 非 JSON）统一
 *   `SystemError('EXTERNAL_SERVICE_ERROR')`。
 * - **权限自注册不可关闭**：权限目录是 account 侧判权的前提，关掉它等于让本服务的
 *   全部接口在权限系统里变成「未知操作」，只有坏处。
 *
 * 剩下两个字段都是**输入参数**（不是行为开关）：提供方客户端 + 凭证在哪个 cookie 里。
 */

/** `verify` 的入参：框架校验入参 + 服务名 */
export type AuthVerifyInput = AuthVerifyPayload

/** 请求元信息 / 校验结果（形状定义在 auth-provider 契约里） */
export type { AuthVerifyMetadata, AuthVerifyResult } from '../../core/modules/auth-provider/index.js'

/**
 * `auth` 中间件的配置面：**只接受输入参数**，不提供行为开关。
 *
 * 标准行为（跳过判定 / 错误归类 / 权限自注册）由框架固定，不开放覆盖——
 * 见文件头的「为什么配置面只有两个字段」。
 */
export type AuthPluginOptions = {
  /**
   * 鉴权提供方客户端（**必填**，业务服务实现；框架只定义契约，**允许任意实现替换**）。
   *
   * 由框架预设从 `services` 槽位取出（`services.auth`，可读 `ctx.config` / `ctx.client`），
   * 职责：校验凭证 + 上报权限目录。account 只是其中一种实现——自带校验逻辑的服务
   * （如 account 自己）实现同一个接口走进程内调用即可，不必绕 HTTP 回自己。
   * 契约见 `core/modules/auth-provider`。
   */
  client: AuthClient
  /**
   * 读取 token 的 cookie 名（**显式声明优先**）。
   *
   * 未传或传空数组时，请求期现读配置的 `server.cookieNames`（各仓的 cookie 名由运维改配置，
   * 不能在注册期就定下）；仍为空则回落 `['token']`。
   */
  cookieNames?: readonly string[]
}

/** cookie 名缺省值（既未显式传入、配置也没给时使用） */
const DEFAULT_COOKIE_NAMES: readonly string[] = ['token']

/**
 * 解析 cookie 名：显式参数 → 配置 `server.cookieNames` → 缺省值。
 *
 * **必须请求期调用**：一是出 spec 路径不跑 `config` 槽位（`ctx.config` 读到即抛 `CONFIG_UNAVAILABLE`），
 * 二是配置会被框架自动刷新——请求期现读才能跟上新值。
 */
function resolveCookieNames(config: unknown, declared?: readonly string[]): readonly string[] {
  if (declared !== undefined && declared.length > 0) {
    return declared
  }
  const server = readConfigKey(config, 'server') as { cookieNames?: string[] } | undefined
  return Array.isArray(server?.cookieNames) && server.cookieNames.length > 0 ? server.cookieNames : DEFAULT_COOKIE_NAMES
}

function extractAuth(request: FastifyRequest, cookieNames: readonly string[]): { token?: string; apiKey?: string } {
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

/**
 * 固定跳过判定（**不可覆盖**）：`OPTIONS` → 未匹配路由。
 *
 * 不按路径前缀特判文档出口：`GET /system/openapi` 自己声明了 `NoLoginRequired`，
 * **路由是唯一事实来源**——这样「哪些接口免登录」永远能从路由声明上读出来。
 *
 * ## `NoLoginRequired` 为什么**不在这里**跳过
 *
 * 免登录 ≠ 不解析身份。二者混为一谈会有两类真实故障（account 上都发生过）：
 *
 * - `POST /permission/user/operation/list`（免登录 + `Request-user` 为空就返回空清单）
 *   永远返回空清单，前端拿到的权限快照恒为空；
 * - `POST /sign-out`（免登录 + `request.token` 存在才删除 SignIn Secret）永远删不掉密钥，
 *   登出后 token 仍然有效。
 *
 * 所以免登录路由的处理放到 `preValidation` 里：**有凭证就尝试解析并回填身份，解析失败
 * 一律当匿名放行**（公开接口不该因为一个过期 cookie 变成 400）。没有凭证时直接返回，
 * 探针 / 文档抓取这类无 cookie 的高频请求不会多出一次校验调用。
 */
function shouldSkip(request: FastifyRequest): boolean {
  if (request.method === 'OPTIONS') {
    return true
  }
  return !request.routeOptions?.url
}

/**
 * 固定错误归类（**不可覆盖**）：`UserError` / `SystemError` 原样透出，其余 → `EXTERNAL_SERVICE_ERROR`。
 *
 * 提供方若想表达「凭证无效 / 权限不足」，必须自己抛标准错误——这正是「按标准设计实现」的落点。
 */
function toStandardAuthError(error: unknown): Error {
  if (UserError.is(error) || SystemError.is(error)) {
    return error
  }
  return new SystemError('EXTERNAL_SERVICE_ERROR', { cause: error })
}

/**
 * 归一化服务级角色声明：按 `key` 去重（后者覆盖前者）、丢弃空 `key` / 空 `name`。
 *
 * ## 为什么在提交前还要再归一一次
 *
 * 槽位里的值已经是类型化的 `PermissionRoleDefinition[]`，这里不做类型修复；归一的目的是
 * **收敛声明**：同一个 key 出现两次是配置疏漏（不是运行时状态），按「最后一次声明为准」
 * 后上报，才与权限中心按 key 幂等 upsert 的语义一致。空 key / 空 name 无法落到权限中心
 * （key 是解析依据、name 是展示名），静默丢弃比让整份目录注册失败更合适。
 *
 * 顺序按 key **首次出现**的位置（Map 覆盖值不改变位置），便于提供方 diff。
 */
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

/**
 * 收集本次要上报的权限目录（**操作 + 服务级角色**），操作去重 + 稳定排序。
 *
 * ## 两个来源，各自唯一
 *
 * - **操作**来自 `app.swagger()`（OpenAPI 文档）：不再同时维护一份 `onRoute` 注册表，两套来源
 *   必然漂移（`HEAD` / 前缀 / 插件路由只要有一处处理不同就对不上）。每条操作的角色引用
 *   （`permissions: string[]`）就是路由上写的 role key。
 * - **角色元数据**来自 `defineServer({ roles })`：core 装配时挂到 `app` 上，
 *   这里读回来做最终归一。它**不在文档里**，因为元数据是服务级事实，不属于某一条路由。
 *
 * 返回形状比公开的 `PermissionCatalog` 多一个 `roles`：后者是「从文档里能提取到什么」的产物，
 * 不该因为多了一个来源就被撑宽——把内部聚合形状和对外提取结果分开，调用方才不会误以为
 * 文档里也带着角色。
 *
 * 同一 `operationId` 出现两次是路由声明问题（core 的 schema 守卫只保证字段存在，不保证唯一），
 * 按首次出现保留并告警。稳定排序让目录内容不随注册顺序抖动，方便提供方 diff 与缓存。
 */
function collectPermissionCatalog(app: FastifyInstance, log: LoggerLike): CollectedPermissionCatalog {
  const roles = normalizeRoleDefinitions(readServerPermissions(app))

  const swagger = (app as FastifyInstance & { swagger?: () => unknown }).swagger
  if (typeof swagger !== 'function') {
    log.warn('[PermissionOperation][auth] 未启用 OpenAPI 文档，跳过权限目录自注册')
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
    log.warn(
      { operations: duplicates },
      '[PermissionOperation][auth] 检测到重复 operationId，已按首次声明去重（请修正路由声明）',
    )
  }

  operations.sort((a, b) => (a.operation < b.operation ? -1 : a.operation > b.operation ? 1 : 0))
  return { operations, roles }
}

/**
 * 内部聚合形状：文档派生的操作 + 槽位声明的角色。
 *
 * 不并进公开的 `PermissionCatalog`：那个类型的契约是「从 OpenAPI 文档能提取到什么」，
 * 角色元数据不在文档里（见上）。混在一起会让读文档的人误以为 `x-permissions` 还带元数据。
 */
interface CollectedPermissionCatalog {
  operations: PermissionOperation[]
  roles: PermissionRoleDefinition[]
}

/** 提交权限目录（失败**不致命**：只记日志，不中断启动） */
async function submitPermissionOperations(client: AuthClient, log: LoggerLike, identity: AppIdentity, catalog: CollectedPermissionCatalog): Promise<void> {
  const { service, version } = identity
  const { operations, roles } = catalog

  if (!version) {
    log.warn({ service }, '[PermissionOperation][auth] 身份块 version 为空：权限目录将无法按版本归组')
  }

  if (operations.length === 0) {
    log.warn(
      { service, version },
      '[PermissionOperation][auth] 未采集到任何带 operationId 的路由，跳过权限目录自注册（请检查路由 schema）',
    )
    return
  }

  const result = await catchIt(client.registerPermissionOperations({ service, version, operations, roles }))
  if (result.isError()) {
    log.error(
      { error: result.error, service, version, count: operations.length, roles: roles.length },
      '[PermissionOperation][auth] 权限目录自注册失败（不阻断启动）',
    )
    return
  }

  log.info(
    { service, version, count: operations.length, roles: roles.length },
    '[PermissionOperation][auth] 权限目录自注册完成',
  )
}

/**
 * 内置 `auth` 插件。
 *
 * 它是一个**普通 Fastify 插件**，但**只由 `plugins/preset.ts` 注册**（业务不碰它）：
 *
 * ```ts
 * services: () => ({ auth: createAccountAuthClient(...) })   // 业务只做这一件事
 * ```
 *
 * 插件从根实例上读回本次装配的 `ServerContext`（`readServerContext`），因此调用点只传
 * options，不传 `ctx`。`client` **必填**（类型上）且必须有运行期实现：装了鉴权却没有
 * 校验实现是配置错误，注册后执行插件体时直接抛错——不留「请求期才 fail-closed」的窗口，
 * 也不允许静默放行。
 */
export const authPlugin: FastifyPluginAsync<AuthPluginOptions> = asGlobalPlugin('taicode/auth', async (app, options) => {
  const client = options?.client

  if (!client || typeof client.verify !== 'function') {
    throw new SystemError(
      'INTERNAL_SERVER_ERROR',
      undefined,
      '[auth] 缺少校验实现：请提供 `services.auth`（实现 AuthClient）；本插件由框架预设注册，勿手工注册',
    )
  }

  const ctx = readServerContext(app)
  const identity = readServerIdentity(app)
  if (!identity) {
    throw new Error('[auth] 读不到身份块：`authPlugin` 必须注册在 `startServer` / `generateOpenApi` 的 app 上')
  }

    app.addHook('preValidation', async (request) => {
    if (shouldSkip(request)) {
      return
    }

    const optionalLogin = request.routeOptions.config?.accessControls?.includes('NoLoginRequired') === true

    // cookie 名**请求期**解析：显式参数优先，其次现读配置（配置可被运维改动）
    const { token, apiKey } = extractAuth(request, resolveCookieNames(ctx.config, options.cookieNames))
    if (!token && !apiKey) {
      // 免登录路由：没有凭证就直接匿名，不必白跑一次校验（探针 / 文档抓取都属于这一类）
      if (optionalLogin) {
        return
      }
      throw new UserError('INVALID_TOKEN', undefined, '缺少访问凭证')
    }

    const verifyInput: AuthVerifyInput = {
      token,
      apiKey,
      service: identity.service,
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
      const result = await client.verify(verifyInput)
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

  // 权限目录自注册：**运行期无条件执行**（唯一前提是有 client，而 client 是必填的）。
  //
  // 时点必须晚于 `ready()`：`app.swagger()` 只有就绪后才可用（swagger 自身也挂 `onReady`）。
  // 用 `ctx.onReady` 而不是 `app.addHook('onReady')`，是因为它同样能在测试复位时**重放**：
  // `TestServer.reset()` 清库会把权限目录一起抹掉，只跑一次的钩子会让复位后的世界
  // 失去全部已注册操作（所有接口一律 Deny）。注册任务本身是幂等 upsert，重放安全。
  //
  // **出文档路径不会写权限系统**：`generateOpenApi` 虽然也执行 `assemble`（文档的唯一业务来源），
  // 但它只跑「文档 core → 系统路由 → 路由声明 → `ready()` → `swagger()`」，**从不执行
  // `ctx.onReady` 登记的任务**。副作用随 `runReadyTasks` 一起缺席，不需要额外标记。
  ctx.onReady(async () => {
    await submitPermissionOperations(client, ctx.log, identity, collectPermissionCatalog(app, ctx.log))
  })
})
