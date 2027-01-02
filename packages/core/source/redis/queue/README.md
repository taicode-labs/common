# Redis Queue

基于 Redis 的分布式任务队列：生产者 / 消费者分离，支持单任务与批量处理，类型由 registry 自动推断。

角色按职责分层：**producer 是 client**（出站句柄，被 service / route 通过 `uses` 取用）；
**consumer / batch consumer 是 service**（有生命周期的业务过程：`init` 起轮询、`dispose` 停轮询并等在途任务）。
两者都不读 env、不持有连接串，依赖 `redisStore` 拿共享连接；连接由 store 关闭。

## 安装

```bash
npm install @taicode/common-core @taicode/common-server
```

`REDIS_URL` 写在 env 里（与 `DATABASE_URL` 同级），`redisStore` 是它的唯一读取者。

## 注册队列类型

```ts
// types/queues.ts
import '@taicode/common-core/redis-queue'

declare module '@taicode/common-core/redis-queue' {
  interface RedisQueueRegistry {
    'email:send': { to: string; subject: string; body: string }
    'export:user': { userId: string; filters: Record<string, unknown> }
  }
}
```

注册后 `defineRedisQueueConsumer({ queue: 'email:send', handler })` 的 `data` 自动是
`{ to; subject; body }`，`enqueue` 也只接受这个形状。

## 服务内用法（推荐）

```ts
import { z } from 'zod'
import { defineRouter, defineServer } from '@taicode/common-server'
import { redisStore } from '@taicode/common-core/redis'
import { defineRedisQueueConsumer, defineRedisQueueProvider } from '@taicode/common-core/redis-queue'

import { mailService } from './mail/service.ts'

export const emailProvider = defineRedisQueueProvider({
  name: 'emailProvider',
  queue: 'email:send',
})

// consumer 是 service：handler 是业务逻辑，可以声明额外依赖并从 ctx 取用
export const emailConsumer = defineRedisQueueConsumer({
  name: 'emailConsumer',
  queue: 'email:send',
  concurrency: 5,
  uses: [mailService] as const,
  handler: async (data, ctx) => {
    await ctx.services.mailService.send(data.to, data.subject, data.body)
  },
})

export const sendEmailRoute = defineRouter({
  method: 'POST',
  path: '/emails',
  operationId: 'sendEmail',
  summary: '发送邮件',
  tags: ['email'],
  access: 'public',
  uses: [emailProvider] as const,
  request: { body: z.object({ to: z.string(), subject: z.string(), body: z.string() }) },
  response: z.object({ taskId: z.string() }),
  handler: async (request, ctx) => ({ taskId: await ctx.clients.emailProvider.enqueue(request.body) }),
})

export const server = defineServer({
  manifest: {
    identity: { service: 'mailer', title: 'Mailer', version: '1.0.0' },
  },
  modules: {
    stores: [redisStore],
    configs: [],
    clients: [emailProvider],
    services: [mailService, emailConsumer],
    routes: [sendEmailRoute],
  },
})
```

`init` 在装配期调用，连接与轮询都不阻塞启动；Redis 暂时不可用时任务留在队列里，连上后继续消费。
`REDIS_URL` 缺失会在装配期直接报错（队列没有「降级成进程内」的语义）。
关闭序由层决定：services 先停（consumer 停轮询、等在途任务）→ clients → store 关连接。

handler 正常返回即完成，抛错触发重试（返回值不参与判断）。第二个参数是本 service 的 `ctx`：
`uses` 里声明的单元出现在对应视图里（`ctx.services.x` / `ctx.clients.y` / `ctx.configs.z`）。

## 独立脚本 / 测试里用类

单元工厂之外，三个类可以脱离 framework 单独使用：

```ts
import { RedisQueueConsumer, RedisQueueProvider } from '@taicode/common-core/redis-queue'

const provider = new RedisQueueProvider('email:send', { redisUrl: 'redis://localhost:6379' })
await provider.connect()
await provider.enqueue({ to: 'user@example.com', subject: 'Welcome', body: 'Hello' })

const consumer = new RedisQueueConsumer('email:send', {
  redisUrl: 'redis://localhost:6379',
  concurrency: 5,
  handler: async (data) => {
    await sendEmail(data)
  },
})
await consumer.connect()
```

第一个参数是队列键，第二个参数是配置（`redisUrl` 与 `redisClient` 二选一）。

## 批量消费

```ts
import { defineRedisQueueBatchConsumer } from '@taicode/common-core/redis-queue'

export const exportConsumer = defineRedisQueueBatchConsumer({
  name: 'exportConsumer',
  queue: 'export:user',
  batchSize: 50,
  handler: async (tasks, ctx) => {
    await ctx.services.exportService.exportUsers(tasks.map((task) => task.userId))
  },
})
```

批量消费者同样是 service：`init` 起轮询、`dispose` 停轮询并等当前批次处理完；一批里任何一个任务抛错，整批按
`maxRetries` 重试。

## 常用语义

### 幂等

`data.id` 是字符串时作幂等键：同 id 的任务只入队一次。

```ts
await emailProvider.enqueue({ id: 'order-123', to: '...', subject: '...', body: '...' })
await emailProvider.enqueue({ id: 'order-123', to: '...', subject: '...', body: '...' }) // 被忽略
```

### 延迟执行

```ts
const provider = defineRedisQueueProvider({ name: 'emailProvider', queue: 'email:send', processingDelay: 60_000 })
```

### 状态与清理

```ts
await emailProvider.statistics() // { pending, processing, completed, failed }
await emailProvider.clear() // 清空队列与任务数据
```

### 测试辅助

`@taicode/common-core/redis-queue/testing` 提供 `dispatchQueueTask` /
`waitQueueCompletion` / `clearQueue` / `getQueueTasks`，让队列测试不必空等轮询：

```ts
import { waitQueueCompletion } from '@taicode/common-core/redis-queue/testing'

await waitQueueCompletion(provider, (stats) => stats.completed === 3)
```

## 配置

### Provider

| 参数 | 类型 | 必填 | 默认值 | 说明 |
|------|------|------|--------|------|
| `name` | string | ✅ | - | ctx 上的键 |
| `queue` | string | ✅ | - | 队列键，至少 6 个字符 |
| `cleanupDelay` | number | ❌ | 86400 | 任务数据保留时间（秒） |
| `processingDelay` | number | ❌ | 0 | 延迟执行时间（毫秒） |

### Consumer

| 参数 | 类型 | 必填 | 默认值 | 说明 |
|------|------|------|--------|------|
| `name` | string | ✅ | - | ctx 上的键 |
| `queue` | string | ✅ | - | 队列键 |
| `handler` | function | ✅ | - | async 函数；正常返回即完成，抛错触发重试 |
| `uses` | 单元数组 | ❌ | `[]` | handler 额外依赖的单元（从第二个参数 `ctx` 取用） |
| `maxRetries` | number | ❌ | 3 | 最大重试次数 |
| `concurrency` | number | ❌ | 1 | 并发处理数量 |
| `consumerInterval` | number | ❌ | 1000 | 轮询间隔（毫秒） |
| `processingTimeout` | number | ❌ | 60000 | 处理超时（毫秒） |

### BatchConsumer

在 Consumer 基础上增加 `batchSize`（默认 10）。

## API

| 类 | 方法 |
|----|------|
| `RedisQueueProvider` | `connect()` / `disconnect()` / `enqueue()` / `getTask()` / `statistics()` / `clear()` / `health()` |
| `RedisQueueConsumer` | `connect()`（开始消费）/ `disconnect()`（等在途任务后停止）/ `statistics()` / `health()` |
| `RedisQueueBatchConsumer` | 同上，`handler` 接收一批任务 |

## 常见问题

**任务会丢吗？** 不会。任务存在 Redis 里，消费进度也持久化。

**如何只执行一次？** 用 `id` 作幂等键；重复入队会被跳过。

**Consumer 挂了怎么办？** 超时恢复机制把 `processing` 中超时的任务标记失败；未超时的失败任务按
`maxRetries` 自动重试。

**如何横向扩展？** 起多个 Consumer 实例，它们从同一个 pending 队列竞争任务。

**支持优先级吗？** 不支持，当前是 FIFO。

## 许可证

ISC
