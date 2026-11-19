import type { Disposer, SystemError } from '@taicode/common-base'
import type { FastifyBaseLogger, FastifyInstance, RawServerDefault } from 'fastify'
import type { ZodTypeProvider } from 'fastify-type-provider-zod'
import type { IncomingMessage, ServerResponse } from 'node:http'

import type { ConfigEnv } from './env.js'

/**
 * 框架基础设施类型：**入口、装配器与内置模块共用，但不属于任何一个可替换单元**。
 *
 * 单元层（`units.ts`）与路由层（`router.ts`）的公开类型在各自模块里；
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
 * 一条**服务级**角色声明（`defineServer({ roles })` 的元素）。
 *
 * 元数据在服务上声明一次，路由用 `routerSchema({ permissions })` 只写 key 引用——否则同一个
 * key 会在 N 条路由上出现 N 份副本，改一次名字要改 N 处，而权限中心按 key 幂等写入，最后
 * 谁覆盖谁取决于路由注册顺序。
 */
export interface PermissionRoleDefinition {
  /** 角色 key（命名空间字符串，如 `account.basic`；account 侧按 key 幂等解析 / 创建） */
  key: string
  /** 角色名称（写入权限中心时的展示名；同一 key 以最后一次声明为准） */
  name: string
  /** 角色描述 */
  description: string
  /** 是否全局角色（对所有用户自动生效，不需要逐用户绑定） */
  global: boolean
}

/**
 * 服务级角色声明的容器（`defineServer` 的 `roles` 直接是数组，此类型保留给内置单元的入参）。
 *
 * 它是**静态契约**而不是工厂：做成工厂只会让人以为能按环境 / 配置动态决定角色集合，
 * 而权限中心侧的幂等 upsert 恰恰不能容忍「同一版本两次上报不同角色」。
 */
export interface PermissionsConfig {
  /** 本服务声明的标准角色（同一 `key` 重复声明时后者覆盖前者） */
  roles?: readonly PermissionRoleDefinition[]
}

/**
 * Redis 句柄（惰性包装）。
 *
 * 框架**不操作** Redis 命令，只持有并在关闭时透传 dispose；构造时不建连、不 ping。
 */
export interface RedisHandle {
  client: unknown
  dispose: () => void | Promise<void>
}

/**
 * 应用扩展后的 env 类型（固定 env + 应用声明的扩展字段）。
 *
 * ⚠️ **只是类型声明，不影响加载**：env 的加载完全走框架内置逻辑（dotenv 分层 + 进程注入，
 * 见 `env.ts`），框架**不提供自定义加载**。扩展字段的值就是内置加载后 `process.env[key]`
 * 的字符串直通，不映射 / 不校验 / 不给默认值——要默认值 / 归一化就在单元工厂里自己做。
 */
export type AppEnv<Env> = ConfigEnv & Env

/**
 * 单元错误分类器（响应层用）。
 *
 * **每个单元可以注册自己的分类器**：只认领自己错误域内的错误，认领不了返回 `null` 交给
 * 下一个。装配器按层、按声明序收集，请求期取第一个非 `null` 的结果；全部未命中落
 * `UNKNOWN_ERROR` 兜底。
 */
export type ErrorClassifier = (error: unknown) => SystemError | null

/**
 * 一个已构造好的中间件注册函数：接收 app，挂钩子 / 注册插件。
 *
 * 中间件**不参与生命周期**（要常驻资源就放 service 单元）；注册后不再暴露内部钩子名。
 */
export type Middleware = (app: AppInstance) => void | Promise<void>

/**
 * 具名中间件单元：`register` + 一个仅用于日志 / 报错定位的 `name`。
 *
 * 标准中间件工厂（`createCorsMiddleware` / `createAuthMiddleware` /
 * `createRateLimitMiddleware`）直接返回带默认名字的单元。
 */
export interface MiddlewareUnit {
  /** 名字：仅用于注册期日志 / 报错定位，**不参与生命周期、不影响注册序** */
  readonly name: string
  /** 注册函数 */
  readonly register: Middleware
}

/**
 * 内置中间件工厂的入参。
 *
 * `config` 是**整份配置的稳定活视图**（各 config 单元按 `name` 聚合）：内置中间件读
 * `cors` / `server` 这些约定键时，不需要知道应用把它们拆成了几个 config 单元。
 */
export interface MiddlewareContext<Config = unknown, Services = unknown, Clients = unknown> {
  readonly app: AppInstance
  readonly log: LoggerLike
  /** 本阶段的释放器（关闭时最早 flush） */
  readonly disposer: Disposer
  readonly services: Services
  readonly config: Config
  readonly clients: Clients
}

/** `generateOpenApi()` 的返回（OpenAPI 文档对象） */
export type OpenApiDocument = Record<string, unknown>
