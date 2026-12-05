import { z } from 'zod'

import { createSuccessResponse, responseEnvelopeSchema } from '../builtin/response/index.js'
import { routerSchema, type RouterRoleKey } from '../builtin/schema/index.js'

import type { AuthCookieOptions } from '../builtin/cookie/index.js'
import type { AccessControl, RateLimitRule } from './unit/type-augment.js'
import type { LoggerLike } from './unit/types.js'
import type { ViewOf, RouteUses } from './unit/define.js'
import type { FastifyReply, FastifyRequest, FastifySchema } from 'fastify'

/**
 * 路由层（设计 §4）——**路由是标准对象，装配器只做一次 Fastify 适配**。
 *
 * `defineRouter({ … })` 产出一个纯数据 `Router`：它带完整的请求 / 响应类型、`uses` 映射、
 * 访问策略与 handler。注册发生在装配期（`startServer` / `createTestServer` /
 * `generateOpenApi` 共用 `registerRouters`），所以同一份路由声明同时喂给运行期与文档。
 */

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/** 请求四段的 zod schema（都可省略；省略即该段不参与校验） */
export interface RequestSchemas {
  params?: z.ZodType
  query?: z.ZodType
  body?: z.ZodType
  headers?: z.ZodType
}

type InferKey<Request, Key extends keyof RequestSchemas> = Request extends Record<Key, infer Schema extends z.ZodType> ? z.infer<Schema> : undefined

/**
 * 路由访问策略。
 *
 * - `'public'` / `'authenticated'`：登录与否；
 * - `{ roles }`：要求角色（角色 key 数组，进 OpenAPI `x-roles`）；
 * - `{ securityCode: true, roles? }`：额外要求安全码；
 * - `{ ignorePermission: true, roles? }`：免权限校验（仅登录）。
 */
export type RouterAccess =
  | 'public'
  | 'authenticated'
  | { readonly roles: readonly RouterRoleKey[] }
  | { readonly securityCode: true; readonly roles?: readonly RouterRoleKey[] }
  | { readonly ignorePermission: true; readonly roles?: readonly RouterRoleKey[] }

/** `created(data)` 的返回值：以 201 发送 */
const CREATED: unique symbol = Symbol.for('taicode.server/created')

export interface Created<T> {
  readonly [CREATED]: T
}

/** `raw(...)` 的返回值：直接操作 reply（不套信封） */
const RAW: unique symbol = Symbol.for('taicode.server/raw')

export interface RawResponse {
  readonly [RAW]: (reply: FastifyReply) => void | Promise<void>
}

/** 声明 201 返回 */
export function created<Response>(data: Response): Created<Response> {
  return { [CREATED]: data }
}

/** 接管响应（文档下载、SSE 等）：`raw` 里自己 `reply.send`，框架不再套信封 */
export function raw(respond: (reply: FastifyReply) => void | Promise<void>): RawResponse {
  return { [RAW]: respond }
}

/**
 * handler 的请求对象：`params` / `query` / `body` 由 `request` schema 推出。
 *
 * `raw` 保留原 Fastify 请求：需要 header / 原始 body 的极少数场景仍可直接读。
 */
export interface RouteRequest<Params = undefined, Query = undefined, Body = undefined> {
  readonly params: Params
  readonly query: Query
  readonly body: Body
  readonly headers: Readonly<Record<string, string | string[] | undefined>>
  readonly method: string
  readonly url: string
  readonly ip: string
  readonly raw: FastifyRequest
}

/**
 * handler 的上下文：**只含 `uses` 声明过的键**。
 *
 * `uses: [configA, serviceA, serviceB]` → `ctx.configs.A` / `ctx.services.A` / `ctx.services.B`。
 * 没有 `stores` / `env`：路由只能穿过 service。
 */
export interface RouteContext<Uses extends RouteUses = []> {
  readonly log: LoggerLike
  readonly configs: ViewOf<Uses, 'config'>
  readonly clients: ViewOf<Uses, 'client'>
  readonly services: ViewOf<Uses, 'service'>
  readonly requestId: string
  readonly user: unknown
  readonly token: string | undefined
  readonly authContext: import('../builtin/auth/index.js').AuthVerificationContext
  setCookie(name: string, value: string, options?: AuthCookieOptions): void
  header(name: string, value: string): void
}

export type HandlerReturn<Response> = Response | Created<Response> | RawResponse | Promise<Response | Created<Response> | RawResponse>

export interface RouterDefinition<Request extends RequestSchemas, ResponseSchema extends z.ZodType, Uses extends RouteUses = []> {
  readonly method: HttpMethod
  readonly path: string
  readonly operationId: string
  readonly summary: string
  readonly description?: string
  readonly tags?: readonly string[]
  readonly access: RouterAccess
  readonly uses?: Uses
  readonly request?: Request
  readonly response: ResponseSchema
  /** 成功状态码（默认 200） */
  readonly status?: 200 | 201
  /** 限流规则；`false` = 显式关闭（与省略同义，仅为可读性保留） */
  readonly rateLimit?: RateLimitRule | false
  handler(
    request: RouteRequest<InferKey<Request, 'params'>, InferKey<Request, 'query'>, InferKey<Request, 'body'>>,
    ctx: RouteContext<Uses>,
  ): HandlerReturn<z.infer<ResponseSchema>>
}

const ROUTER_BRAND = 'taicode.router'

export interface Router<Uses extends RouteUses = RouteUses> {
  readonly __brand: typeof ROUTER_BRAND
  readonly definition: RouterDefinition<RequestSchemas, z.ZodType, Uses>
}

/**
 * 类型擦除后的路由：`Router` 在 `uses` 上**逆变**（`ctx` 出现在 handler 参数里），
 * 具体的 `Router<[configA]>` 不能赋给 `Router<RouteUses>`。集合 / 装配器只需要静态元信息
 * 与一个可调用的 handler，于是这里把 `uses` 擦掉。
 *
 * eslint-disable 是必要的：`any` 正是「任何 uses 的路由都算数」的唯一类型表达。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 集合位置的类型擦除，见上
export type AnyRouter = Router<any>

/**
 * 声明一条路由。
 *
 * `response` 决定 handler 的返回值类型；`request` 决定 `request.params` / `query` / `body`；
 * `uses` 决定 `ctx` 上的键。三者都是**类型层**的推导来源，运行期只做一次 Fastify 适配。
 */
export function defineRouter<Request extends RequestSchemas = RequestSchemas, ResponseSchema extends z.ZodType = z.ZodType, Uses extends RouteUses = []>(definition: RouterDefinition<Request, ResponseSchema, Uses>): Router<Uses> {
  if (!definition.path.startsWith('/')) {
    throw new Error(`[router] ${definition.method} "${definition.path}"：path 必须以 "/" 开头`)
  }
  if (!definition.operationId) {
    throw new Error(`[router] ${definition.method} ${definition.path}：必须声明 operationId`)
  }

  // 具体的 Request / Response 只用于 defineRouter 调用处的类型校验；Router 上只需要擦除后的形状
  return { __brand: ROUTER_BRAND, definition: definition as unknown as RouterDefinition<RequestSchemas, z.ZodType, Uses> }
}

// ────────────────────────────────────────────────────────────
// 运行期适配（装配器专用）
// ────────────────────────────────────────────────────────────

export interface CompiledRoute {
  readonly method: HttpMethod
  readonly url: string
  readonly operationId: string
  readonly access: RouterAccess
  readonly schema: FastifySchema
  readonly config: { accessControls: AccessControl[]; rateLimit?: RateLimitRule }
  readonly handler: (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>
}

/** 已构造好的各层视图（`name → 值`） */
export interface CompiledViews {
  readonly configs: Record<string, unknown>
  readonly clients: Record<string, unknown>
  readonly services: Record<string, unknown>
}

/** 路由 `uses` 的运行期投影：只取挑选视图需要的两个字段 */
interface RouteUnitRef {
  readonly kind: string
  readonly name: string
}

/** 无 tag 时按路径首段派生（`/users/:id` → `users`） */
export function deriveTags(path: string): string[] {
  const segment = path.split('/').filter(Boolean)[0]
  return segment === undefined ? ['default'] : [segment]
}

export function toRoleKeys(access: RouterAccess): RouterRoleKey[] {
  if (typeof access === 'string') {
    return []
  }
  return [...(access.roles ?? [])]
}

export function toAccessControls(access: RouterAccess): AccessControl[] {
  if (access === 'public') {
    return ['NoLoginRequired']
  }
  if (access === 'authenticated') {
    return []
  }
  if ('securityCode' in access) {
    return ['RequiredSecurityCode']
  }
  if ('ignorePermission' in access) {
    return ['IgnorePermission']
  }
  return []
}

/**
 * 路由 schema 的唯一构造点：Fastify 注册与 OpenAPI 文档读同一份结果。
 *
 * 拆出来是因为文档不再经过 Fastify（`buildOpenApi` 直接投影 `Router`）；两处各拼一次
 * 必然漂移，所以状态码、信封、`x-roles` 的规则只写在这里。
 */
export function compileRouterSchema(router: AnyRouter): FastifySchema {
  const definition = router.definition as unknown as RouterDefinition<RequestSchemas, z.ZodType, RouteUses>
  const status = definition.status ?? 200
  const tags = definition.tags === undefined ? deriveTags(definition.path) : [...definition.tags]
  const request = definition.request ?? {}

  // 省略的请求段**不能**以 `undefined` 值出现在 schema 上：Fastify 用 `Object.hasOwn`
  // 判断「声明了却没写」，会逐段打 FSTWRN001「schema is not well specified」
  const requestSchemas = {
    ...(request.params === undefined ? {} : { params: request.params }),
    ...(request.query === undefined ? {} : { querystring: request.query }),
    ...(request.headers === undefined ? {} : { headers: request.headers }),
    ...(request.body === undefined ? {} : { body: request.body }),
  }

  return routerSchema({
    operationId: definition.operationId,
    summary: definition.summary,
    description: definition.description ?? definition.summary,
    tags,
    roles: toRoleKeys(definition.access),
    ...requestSchemas,
    response: responseEnvelopeSchema(definition.response, status),
  }) as FastifySchema
}

/**
 * 把 `Router` 编译成 `app.route()` 的入参。
 *
 * `views` 是**已经构造好**的各层视图；这里只按 `uses` 挑出路由声明过的那几个键，
 * 多余的东西不会进 `ctx`。
 */
export function compileRouter(router: AnyRouter, views: CompiledViews): CompiledRoute {
  const definition = router.definition as unknown as RouterDefinition<RequestSchemas, z.ZodType, RouteUses>
  const schema = compileRouterSchema(router)

  const selected = pickRouteViews((definition.uses ?? []) as readonly RouteUnitRef[], views)

  const handler = async (request: FastifyRequest, reply: FastifyReply): Promise<unknown> => {
    // 具体入参 / 返回类型已在 `defineRouter` 里逐项校验过；这里只剩运行期搬运
    const handler = definition.handler as (request: unknown, ctx: unknown) => HandlerReturn<unknown>
    const result = await handler(
      {
        params: request.params,
        query: request.query,
        body: request.body,
        headers: request.headers,
        method: request.method,
        url: request.url,
        ip: request.ip,
        raw: request,
      },
      createRouteContext(request, reply, selected),
    )

    if (isRawResponse(result)) {
      await result[RAW](reply)
      return reply
    }
    if (isCreated(result)) {
      return reply.code(201).send(result[CREATED])
    }
    // `null` 是合法业务数据（如「没有可用更新」）：信封必须由路由层显式构造。
    // 交给 preSerialization 会被当作「没有载荷」原样透传，随后与响应 schema 冲突。
    if (result === null) {
      return createSuccessResponse(null)
    }
    return result
  }

  return {
    method: definition.method,
    url: definition.path,
    operationId: definition.operationId,
    access: definition.access,
    schema,
    config: {
      accessControls: toAccessControls(definition.access),
      rateLimit: definition.rateLimit === false ? undefined : definition.rateLimit,
    },
    handler,
  }
}

function pickRouteViews(uses: readonly RouteUnitRef[], views: CompiledViews): CompiledViews {
  const configs: Record<string, unknown> = {}
  const clients: Record<string, unknown> = {}
  const services: Record<string, unknown> = {}

  for (const unit of uses) {
    if (unit.kind === 'config') {
      configs[unit.name] = views.configs[unit.name]
    } else if (unit.kind === 'client') {
      clients[unit.name] = views.clients[unit.name]
    } else if (unit.kind === 'service') {
      services[unit.name] = views.services[unit.name]
    }
  }

  return { configs, clients, services }
}

function createRouteContext(request: FastifyRequest, reply: FastifyReply, views: CompiledViews): RouteContext {
  return {
    log: request.log,
    configs: views.configs,
    clients: views.clients,
    services: views.services,
    requestId: request.id,
    user: request.user,
    token: typeof request.token === 'string' ? request.token : undefined,
    authContext: request.authContext ?? {},
    setCookie(name, value, options) {
      const target = reply as unknown as {
        setAuthCookie?: (name: string, value: string, options?: AuthCookieOptions) => void
        setCookie: (name: string, value: string, options?: AuthCookieOptions) => void
      }
      if (typeof target.setAuthCookie === 'function') {
        target.setAuthCookie(name, value, options)
        return
      }
      target.setCookie(name, value, options)
    },
    header(name, value) {
      reply.header(name, value)
    },
  } as RouteContext
}

function isCreated(value: unknown): value is Created<unknown> {
  return typeof value === 'object' && value !== null && CREATED in value
}

function isRawResponse(value: unknown): value is RawResponse {
  return typeof value === 'object' && value !== null && RAW in value
}
