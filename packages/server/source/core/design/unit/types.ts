import type { FastifyBaseLogger, FastifyInstance, RawServerDefault } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import type { IncomingMessage, ServerResponse } from 'node:http'

import type { AppIdentity, LoggerLike, OpenApiDocument, PermissionRoleDefinition, PermissionsConfig } from '@taicode/common-core'

/**
 * 路由级类型安全的载体：带 `ZodTypeProvider` 的 `FastifyInstance`。
 *
 * 裸 `FastifyInstance` 会让路由的 `params` / `body` / `query` 全是 `unknown`；带上 provider 后
 * `request.params.id` 有类型。
 */
export type AppInstance = FastifyInstance<
  RawServerDefault,
  IncomingMessage,
  ServerResponse,
  FastifyBaseLogger,
  ZodTypeProvider
>

/**
 * `app.inject` 的入参与返回值（Fastify 从 `light-my-request` 原样转出的类型）。
 *
 * 测试 harness 需要在 `inject` 外面包一层默认头（认证、租户等），又不想把
 * `light-my-request` 变成业务仓的直接依赖——从这里取，和 `AppInstance` 同一个出口。
 */
export type { InjectOptions, LightMyRequestResponse } from 'fastify'

export type {
  AppIdentity,
  LoggerLike,
  OpenApiDocument,
  PermissionRoleDefinition,
  PermissionsConfig,
}
