import type { FastifyBaseLogger, FastifyInstance, RawServerDefault } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import type { IncomingMessage, ServerResponse } from 'node:http'

import type { ConfigEnv } from '../env/index.js'

/**
 * 框架基础设施类型：**入口、装配器与内置模块共用，但不属于任何一个可替换单元**。
 *
 * 单元层（`design/unit/define.ts`）与路由层（`design/router.ts`）的公开类型在各自模块里；
 * 这里只留下「没有它们，装配器与内置中间件就写不出来」的那几个。
 */

/** 骨架只按 `(obj, msg)` 形态打日志；`app.log` 与 `@taicode/common-base` 的 `Logger` 都满足 */
export interface LoggerLike {
  debug: (obj: unknown, msg?: string) => void
  info: (obj: unknown, msg?: string) => void
  warn: (obj: unknown, msg?: string) => void
  error: (obj: unknown, msg?: string) => void
}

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

/**
 * 身份块：非 env 派生，出 spec 路径也要用。
 *
 * `version` **必填、无默认值**（缺它就是编译错误，杜绝「悄悄兜底成 1.0.0」）。
 */
export interface AppIdentity {
  /** 权限注册键 / cache 前缀 / 失效通道前缀 / 日志标签 */
  readonly title: string
  readonly service: string
  /** openapi `info.version` + 权限操作自注册；建议从 package.json 读入 */
  readonly version: string
}

/**
 * 一条**服务级**角色声明（`defineServer({ manifest: { roles } })` 的元素）。
 *
 * 元数据在服务上声明一次，路由用 `createRouterSchema({ roles })` 只写 key 引用——否则同一个
 * key 会在 N 条路由上出现 N 份副本，改一次名字要改 N 处，而权限中心按 key 幂等写入，最后
 * 谁覆盖谁取决于路由注册顺序。
 */
export interface PermissionRoleDefinition {
  /** 角色 key：平台内置 key（`super-admin` / `public` / `service` / `banned` / `frozen`）或本服务命名空间 `<service>/<role>`（如 `notice/editor`） */
  key: string
  /** 角色名称（写入权限中心时的展示名；同一 key 以最后一次声明为准） */
  name: string
  /** 角色描述 */
  description: string
  /** 是否全局角色（对所有用户自动生效，不需要逐用户绑定） */
  global: boolean
}

/**
 * 角色声明的容器；`defineServer` 的 `manifest.roles` 直接是数组，此类型保留给内置单元的入参。
 *
 * 它是**静态契约**而不是工厂：做成工厂只会让人以为能按环境 / 配置动态决定角色集合，
 * 而权限中心侧的幂等 upsert 恰恰不能容忍「同一版本两次上报不同角色」。
 */
export interface PermissionsConfig {
  /** 本服务声明的标准角色（同一 `key` 重复声明时后者覆盖前者） */
  roles?: readonly PermissionRoleDefinition[]
}

/**
 * 应用扩展后的 env 类型（固定 env + 应用声明的扩展字段）。
 *
 * ⚠️ **只是类型声明，不影响加载**：env 的加载完全走框架内置逻辑（dotenv 分层 + 进程注入，
 * 见 `env.ts`），框架**不提供自定义加载**。扩展字段的值就是内置加载后 `process.env[key]`
 * 的字符串直通，不映射 / 不校验 / 不给默认值——要默认值 / 归一化就在单元工厂里自己做。
 */
export type AppEnv<Env> = ConfigEnv & Env

/** `generateOpenApi()` 的返回（OpenAPI 文档对象） */
export type OpenApiDocument = Record<string, unknown>
