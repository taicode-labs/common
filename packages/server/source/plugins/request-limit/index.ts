import { SystemError, UserError } from '@taicode/common-base'

import { asGlobalPlugin } from '../global.js'
import { RateLimiter } from './limiter.js'

import type { RateLimitRule } from '../../core/type-augment.js'
import type { RateLimiterOptions } from './types.js'
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'

/**
 * 内置插件 `rateLimit`（**框架默认注册，业务不用装、也不用配**）。
 *
 * **规则只有一个来源：路由的 `config.rateLimit`**（与 `auth` 的 `accessControls` 同一取向）。
 * 存储后端固定为进程内 memory。`TOO_MANY_REQUESTS` 经 `UserError` 仍映射 **400**。
 * 路由未声明 `config.rateLimit` 时该项空转——因此「默认注册」不会给没声明规则的路由带来任何开销。
 *
 * ## 为什么内部仍拆成「服务 + 插件」两半
 *
 * 计数是**状态**，而不是装配期设施；它需要两个生命周期钩子，而插件本身不持有它们：
 *
 * - `TestServer.reset()` 必须能把计数归零，否则下一条用例会继承上一条的配额
 *   （登录 5 次/分钟这类上限尤其明显）——由 `plugins/preset.ts` 登记到
 *   `registerFrameworkCleanup()`，复位时执行 `clean()`。
 * - `app.close()` 必须停掉 memory store 的 GC 定时器，否则测试进程不退出——`dispose()`。
 *
 * 这两个钩子都只有**持有 `RateLimiter` 的那一半**做得到，所以状态留在 `createRateLimitService()`
 * 的闭包里（框架自己创建、自己登记），插件只剩「把请求交给它判定」。业务侧看不到这个拆分：
 * 既没有服务要放进槽位，也没有插件要 `register`。
 */

function resolveRule(request: FastifyRequest): RateLimitRule | undefined {
  return request.routeOptions?.config?.rateLimit
}

/**
 * 把路由声明的 `config.rateLimit.keys` 映射成限流键片段。
 *
 * 内置维度（**语义固定，不要靠 `as` 强转绕过**）：
 * - `ip`：请求 IP
 * - `user`：已登录用户 ID（未登录归到 `anonymous`，结果所有未登录请求共用一个计数器）
 * - `userId`：已登录用户 ID，**未登录直接抛 `AUTH_FAILED`**（用于「必须先登录」的路由）
 * - `username`：请求体 `username` 优先、其次已登录用户的 `username`（**登录前**防爆破的唯一可用维度）
 * - `path`：路由模板而不是具体 URL（避免 `/x/1`、`/x/2` 各占一个桶）
 *
 * `user` 与 `userId` 的区别**不是笔误**：前者容忍匿名（共享 `anonymous` 桶），后者要求身份存在。
 * 路由若写了 `userId` 却没挂 `authReqired`，限流会先于业务报错——这是刻意的：
 * 声明了「按用户限流」却不提供用户，本身就是装配错误。
 */
function buildKeys(request: FastifyRequest, keys: string[]): string[] {
  return keys.map((key) => {
    if (key === 'ip') {
      return `ip:${request.ip}`
    }
    if (key === 'user') {
      return `user:${String((request.user as { id?: unknown })?.id ?? 'anonymous')}`
    }
    if (key === 'userId') {
      const userId = (request.user as { id?: unknown } | undefined)?.id
      if (typeof userId !== 'string' || !userId) {
        throw new UserError('AUTH_FAILED', { operation: 'rateLimit.userId' }, '该路由的限流键要求已登录用户')
      }
      return `user:${userId}`
    }
    if (key === 'username') {
      const username =
        (request.body as { username?: unknown } | undefined)?.username ??
        (request.user as { username?: unknown } | undefined)?.username
      if (typeof username !== 'string' || !username) {
        throw new UserError('AUTH_FAILED', { operation: 'rateLimit.username' }, '该路由的限流键要求 username')
      }
      // 用户名大小写不敏感：`Admin` 与 `admin` 撞同一个计数器
      return `username:${username.toLowerCase()}`
    }
    if (key === 'path') {
      return `path:${request.routeOptions?.url ?? request.url}`
    }
    return `${key}:${String((request as unknown as Record<string, unknown>)[key] ?? '')}`
  })
}

/** 限流判定 + 两个生命周期钩子（由 `plugins/preset.ts` 持有，**不进业务槽位**） */
export interface RateLimitService {
  /** 按路由声明判定一次；超限抛 `TOO_MANY_REQUESTS`，路由未声明规则时直接放行 */
  check(request: FastifyRequest): Promise<void>
  /** 清空全部计数（`TestServer.reset()` 调用；store 的 GC 定时器保留） */
  clean(): Promise<void>
  /** 释放 store 的 GC 定时器（`app.close()` 调用） */
  dispose(): Promise<void>
}

/**
 * 构造限流服务（**每个 app 实例一份**，由预设创建）。
 *
 * 计数只活在进程内，**不带服务名前缀**：键空间属于本实例自己的 `RateLimiter`，多服务 / 多实例
 * 之间天然不共享，也就没有撞键的问题。将来若接入共享存储（Redis），再在 `RateLimiterOptions`
 * 上引入命名空间，而不是在这里先埋一个没人用的参数。
 */
export function createRateLimitService(options: RateLimiterOptions = {}): RateLimitService {
  const limiter = new RateLimiter(options)

  return {
    async check(request: FastifyRequest): Promise<void> {
      const rule = resolveRule(request)
      if (!rule) {
        return
      }

      const keys = buildKeys(request, rule.keys ?? ['ip'])
      const result = await limiter.checkMultiLimit(keys, { limit: rule.limit, window: rule.window })
      if (!result.allowed) {
        throw new UserError('TOO_MANY_REQUESTS', undefined, '请求过于频繁')
      }
    },
    async clean(): Promise<void> {
      await limiter.clear()
    },
    async dispose(): Promise<void> {
      await limiter.dispose()
    },
  }
}

/** `rateLimitPlugin` 的选项：注入 `createRateLimitService()` 的产物 */
export type RateLimitPluginOptions = {
  service: RateLimitService
}

/**
 * 内置 `rateLimit` 插件：**只做一件事**——把每个请求交给 `service.check()`。
 *
 * 计数与两个生命周期钩子在服务里（见文件头），这里不做任何判定，也不持有状态。
 * 只由 `plugins/preset.ts` 注册；业务不直接使用它。
 */
export const rateLimitPlugin: FastifyPluginAsync<RateLimitPluginOptions> = asGlobalPlugin(
  'taicode/rate-limit',
  async (app, options) => {
    const service = options?.service
    if (!service || typeof service.check !== 'function') {
      throw new SystemError(
        'INTERNAL_SERVER_ERROR',
        undefined,
        '[rateLimit] 缺少限流服务：这个插件只由框架预设注册，请勿手工 `register`',
      )
    }

    app.addHook('preValidation', async (request) => {
      await service.check(request)
    })
  },
)

// ── 限流实现（与插件同一模块）─────────────────────────────────
export { RateLimiter, createRateLimitKey } from './limiter.js'
export { MemoryRateLimitStore } from './memory-store.js'
export type { RateLimitConfig, RateLimitInfo, RateLimitResult } from './types.js'