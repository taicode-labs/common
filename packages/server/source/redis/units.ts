import { defineStore } from '../core/design/unit/define.js'
import { createRedisClient, RedisCache } from './cache.js'

import type { RedisEnv, RedisStore } from './types.js'

/**
 * 框架内置的 Redis store。
 *
 * Redis 在本框架里是 **store**：只有 store / config 能读 env，而连接串 `REDIS_URL` 是 env 的
 * 固定字段。queue / cache 这类「依赖 Redis 的东西」因此是 **client**，用 `uses: [redisStore]`
 * 拿到同一条连接——store 之间不能互相依赖，client 才是叠在 store 上的那一层。
 *
 * 连接是**惰性**的：`create` 只读 env、建客户端对象（不建连）；`init` 发起连接但不等待结果，
 * 因此 Redis 不可达不会拖住启动，cache / queue 会先降级、连上后自动恢复。
 * 出 OpenAPI 文档的路径根本不构造单元，所以「出 spec 不连 Redis」结构性成立。
 *
 * ```ts
 * defineServer({
 *   manifest: {
 *     identity: { service: 'worker', title: 'Worker', version: '1.0.0' },
 *   },
 *   modules: {
 *     stores: [redisStore],
 *     configs: [],
 *     clients: [defineRedisQueueProvider({ name: 'emailProvider', queue: 'email' })],
 *     services: [],
 *     routes: [],
 *   },
 * })
 * ```
 */
export const redisStore = defineStore<'redis', RedisStore, RedisEnv>({
  name: 'redis',
  create(ctx): RedisStore {
    const url = ctx.env.REDIS_URL

    if (url === undefined || url === '') {
      ctx.log.debug({ stage: 'redis' }, '[redis] REDIS_URL 未配置：cache 退化为纯进程内 L1，队列单元不可用')
    }

    const client = url === undefined || url === '' ? null : createRedisClient({ url, logPrefix: 'redis' })
    let connecting: Promise<void> | undefined

    const connect = async (): Promise<void> => {
      if (client === null || client.isOpen) {
        return
      }

      connecting ??= client.connect().then(
        () => undefined,
        (error: unknown) => {
          // 失败后允许下一次调用重试（node-redis 在 isOpen 期间自己也会持续重试）
          connecting = undefined
          throw error
        },
      )
      await connecting
    }

    return {
      client,
      connect,
      createCache(options) {
        if (client === null) {
          return new RedisCache({ prefix: options.prefix, defaultTtlSeconds: options.defaultTtlSeconds, nullTtlSeconds: options.nullTtlSeconds, l1: options.l1 })
        }
        return new RedisCache({
          prefix: options.prefix,
          redisClient: client,
          defaultTtlSeconds: options.defaultTtlSeconds,
          nullTtlSeconds: options.nullTtlSeconds,
          l1: options.l1,
        })
      },
      async dispose() {
        if (client === null) {
          return
        }
        if (client.isOpen) {
          await client.quit().catch(() => undefined)
          return
        }
        // 未建连（从未连上 / 已关闭）时 `destroy()` 会抛 "The client is closed"；释放必须幂等
        try {
          client.destroy()
        } catch {
          // 已关闭：无事可做
        }
      },
    }
  },
  init(store) {
    // 不 await：Redis 不可达时启动不能被拖住；失败由 node-redis 的 error 事件记录
    void store.connect().catch(() => undefined)
  },
  async dispose(store) {
    await store.dispose()
  },
})
