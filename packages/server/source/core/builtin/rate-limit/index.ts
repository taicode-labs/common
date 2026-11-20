import { UserError } from '@taicode/common-base'

import { definePlugin } from '../../design/server/define.js'
import { defineCapabilityUnit } from '../../design/unit/define.js'

import type { RateLimitKey, RateLimitRule } from '../../design/unit/type-augment.js'
import type { CapabilityUnit } from '../../design/unit/define.js'
import type { FastifyRequest } from 'fastify'

/**
 * `rateLimit` 能力（设计 §5.2）——框架声明**存储契约**与**默认实现**，服务仓可用
 * `override: rateLimit` 接管。
 *
 * 契约只有一个方法：`hit` 自增并返回窗口内的计数与重置时间。**判定超限是框架的事**
 * （`count > limit` 抛 `UserError('TOO_MANY_REQUESTS')`），存储实现不参与错误语义。
 *
 * 默认实现是**进程内 Map**：单副本可用，多副本 / 重启即失效——启动日志会标明当前实现来自
 * 默认还是覆盖，部署方据此决定要不要接管。
 */
export interface RateLimitStore {
  /** 在窗口内自增一次并返回当前计数；窗口过期则重置 */
  hit(key: string, windowMs: number): Promise<{ count: number; resetAt: number }>
}

/** 每 N 次命中清理一次过期桶：只在上一次命中时才回收的键（如一次性 IP）不回收会一直占内存 */
const SWEEP_INTERVAL = 1_000

/** 进程内限流存储：单副本可用，多副本 / 重启即失效；过期桶按固定节拍回收 */
export function createMemoryRateLimitStore(): RateLimitStore {
  const buckets = new Map<string, { count: number; resetAt: number }>()
  let hits = 0

  const sweepExpired = (now: number): void => {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) {
        buckets.delete(key)
      }
    }
  }

  return {
    async hit(key: string, windowMs: number): Promise<{ count: number; resetAt: number }> {
      const now = Date.now()
      hits += 1
      if (hits % SWEEP_INTERVAL === 0) {
        sweepExpired(now)
      }

      let bucket = buckets.get(key)
      if (bucket === undefined || bucket.resetAt <= now) {
        bucket = { count: 0, resetAt: now + windowMs }
        buckets.set(key, bucket)
      }

      bucket.count += 1
      return { count: bucket.count, resetAt: bucket.resetAt }
    },
  }
}

/** `rateLimit` 能力单元：视图键固定为 `rateLimit`，值就是 `RateLimitStore` */
export const rateLimit: CapabilityUnit<'store', 'rateLimit', RateLimitStore> = defineCapabilityUnit('store', {
  name: 'rateLimit',
  create: () => createMemoryRateLimitStore(),
})

function resolveRule(request: FastifyRequest): RateLimitRule | undefined {
  return request.routeOptions?.config?.rateLimit
}

/**
 * 把路由声明的 `keys` 映射成限流键片段。
 *
 * - `ip`：请求 IP
 * - `user`：已登录用户 ID（未登录归到 `anonymous`，所有匿名请求共用一个计数器）
 * - `userId`：已登录用户 ID，未登录直接抛 `AUTH_FAILED`
 * - `username`：请求体 `username` 优先、其次已登录用户（登录前防爆破）
 * - `path`：路由模板（避免 `/x/1`、`/x/2` 各占一个桶）
 */
function buildKeys(request: FastifyRequest, keys: readonly RateLimitKey[]): string[] {
  return keys.map((key) => {
    switch (key) {
      case 'ip':
        return `ip:${request.ip}`
      case 'user':
        return `user:${String((request.user as { id?: unknown } | undefined)?.id ?? 'anonymous')}`
      case 'userId': {
        const userId = (request.user as { id?: unknown } | undefined)?.id
        if (typeof userId !== 'string' || !userId) {
          throw new UserError('AUTH_FAILED', { operation: 'rateLimit.userId' }, '该路由的限流键要求已登录用户')
        }
        return `user:${userId}`
      }
      case 'username': {
        const username =
          (request.body as { username?: unknown } | undefined)?.username ??
          (request.user as { username?: unknown } | undefined)?.username
        if (typeof username !== 'string' || !username) {
          throw new UserError('AUTH_FAILED', { operation: 'rateLimit.username' }, '该路由的限流键要求 username')
        }
        return `username:${username.toLowerCase()}`
      }
      case 'path':
        return `path:${request.routeOptions?.url ?? request.url}`
    }
  })
}

export interface RateLimitPluginOptions {
  /** 取已构造完成的限流存储（插件在 `buildStores` 之后 setup） */
  getStore: () => RateLimitStore
  /** 键前缀：多服务共用一个存储后端时区分命名空间 */
  service: string
}

/**
 * 内置 `rateLimit` 插件：规则**只来自路由的 `config.rateLimit`**，未声明即空转。
 *
 * 存储由能力单元提供，插件只做「取键 → hit → 判定」；超限抛 `TOO_MANY_REQUESTS`
 * （经 `UserError` 映射为 400）。
 */
export function createRateLimitPlugin(options: RateLimitPluginOptions) {
  return definePlugin({
    name: 'rateLimit',
    setup(app) {
      const store = options.getStore()

      app.addHook('preValidation', async (request) => {
        const rule = resolveRule(request)
        if (rule === undefined) {
          return
        }

        const windowMs = rule.window * 1000
        for (const key of buildKeys(request, rule.keys ?? ['ip'])) {
          const { count } = await store.hit(`${options.service}:${key}`, windowMs)
          if (count > rule.limit) {
            throw new UserError('TOO_MANY_REQUESTS', undefined, '请求过于频繁')
          }
        }
      })
    },
  })
}
