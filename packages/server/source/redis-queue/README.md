# Redis Queue

基于 Redis 的分布式任务队列,生产者/消费者分离设计,支持单任务和批量处理,提供完整的 TypeScript 类型安全。

## ✨ 特性

- ✅ **类型安全** - 基于接口合并的类型注册系统,自动推断任务数据类型
- ✅ **生产消费分离** - Provider/Consumer 独立部署,支持横向扩展
- ✅ **批量处理** - BatchConsumer 支持高效批量处理
- ✅ **任务幂等** - 通过 `id` 字段避免重复处理
- ✅ **自动重试** - 可配置重试次数和超时策略
- ✅ **并发控制** - 可配置并发数量
- ✅ **分布式协同** - 多实例自动负载均衡

## 📦 安装

```bash
npm install @taicode/common-server
```

## 🎯 核心概念

### 三个核心组件

- **Provider** - 生产者,负责发布任务
- **Consumer** - 消费者,逐个处理任务
- **BatchConsumer** - 批量消费者,批量处理任务

### 工作模式

通过 `queueKey` 连接生产者和消费者:

- API 服务使用 Provider 发布任务
- Worker 服务使用 Consumer 处理任务
- 支持多个 Worker 实例协同工作

## 🚀 快速开始

### 步骤 0: 注册队列类型（推荐）

```typescript
// types/queues.ts
import '@taicode/common-server'

declare module '@taicode/common-server' {
  interface RedisQueueRegistry {
    'email-queue': {
      to: string
      subject: string
      body: string
    }
    'sms-queue': {
      phone: string
      message: string
    }
  }
}
```

> 💡 类型注册是可选的,但强烈推荐。注册后可获得完整的类型安全和 IDE 提示。

### 步骤 1: 发布任务 (Provider)

```typescript
import { RedisQueueProvider } from '@taicode/common-server/redis-queue'

const provider = new RedisQueueProvider({
  redisUrl: 'redis://localhost:6379',
  queueKey: 'email-queue',
})

await provider.connect()

// 发布单个任务 - 类型自动检查
await provider.enqueue({ 
  to: 'user@example.com',
  subject: 'Welcome',
  body: 'Hello World',
})

// 批量发布
await provider.enqueue([
  { to: 'user1@example.com', subject: 'Hello', body: 'Message 1' },
  { to: 'user2@example.com', subject: 'World', body: 'Message 2' },
])
```

### 步骤 2: 处理任务 (Consumer)

```typescript
import { RedisQueueConsumer, catchIt } from '@taicode/common-server/redis-queue'

const consumer = new RedisQueueConsumer({
  redisUrl: 'redis://localhost:6379',
  queueKey: 'email-queue', // 与 Provider 相同
  concurrency: 5, // 并发处理 5 个任务
  handler: async (data) => {
    // data 类型自动推断为: { to: string; subject: string; body: string }
    await sendEmail(data.to, data.subject, data.body)
    return catchIt(() => {})
  }
})

await consumer.connect() // 自动开始消费
```

### 步骤 3: 批量处理 (BatchConsumer)

```typescript
import { RedisQueueBatchConsumer } from '@taicode/common-server/redis-queue'

const consumer = new RedisQueueBatchConsumer({
  redisUrl: 'redis://localhost:6379',
  queueKey: 'email-queue',
  batchSize: 100, // 每次处理 100 个任务
  handler: async (dataList) => {
    // dataList 类型自动推断为数组
    await sendEmailsBatch(dataList)
    return catchIt(() => {})
  }
})

await consumer.connect()
```

## 📚 常用功能

### 任务幂等性

通过 `id` 字段避免重复处理:

```typescript
// 相同 id 的任务只会入队一次
await provider.enqueue({ id: 'order-123', orderId: '123' })
await provider.enqueue({ id: 'order-123', orderId: '123' }) // 被忽略
```

### 延迟任务

```typescript
const provider = new RedisQueueProvider({
  redisUrl: 'redis://localhost:6379',
  queueKey: 'email-queue',
  processingDelay: 60000, // 延迟 60 秒处理
})
```

### 队列状态

```typescript
const stats = await provider.statistics()
console.log(stats)
// { pending: 10, processing: 3, completed: 100, failed: 2 }
```

### 清空队列

```typescript
await provider.clear() // 清空所有任务
```

## ⚙️ 配置说明

### Provider 配置

| 参数 | 类型 | 必填 | 默认值 | 说明 |
|------|------|------|--------|------|
| `redisUrl` | string | ✅ | - | Redis 连接地址 |
| `queueKey` | string | ✅ | - | 队列唯一标识,至少 6 个字符 |
| `cleanupDelay` | number | ❌ | 86400 | 任务数据保留时间(秒) |
| `processingDelay` | number | ❌ | 0 | 延迟处理时间(毫秒) |

### Consumer 配置

| 参数 | 类型 | 必填 | 默认值 | 说明 |
|------|------|------|--------|------|
| `redisUrl` | string | ✅ | - | Redis 连接地址 |
| `queueKey` | string | ✅ | - | 队列唯一标识 |
| `handler` | function | ✅ | - | 任务处理函数 |
| `maxRetries` | number | ❌ | 3 | 最大重试次数 |
| `concurrency` | number | ❌ | 1 | 并发处理数量 |
| `consumerInterval` | number | ❌ | 1000 | 轮询间隔(毫秒) |
| `processingTimeout` | number | ❌ | 60000 | 任务超时时间(毫秒) |

### BatchConsumer 配置

在 Consumer 配置基础上增加:

| 参数 | 类型 | 必填 | 默认值 | 说明 |
|------|------|------|--------|------|
| `batchSize` | number | ❌ | 10 | 每批处理的任务数量 |

## 💡 使用场景

### 场景 1: 邮件发送

```typescript
// API 服务 - 接收请求后入队
app.post('/send-email', async (req, res) => {
  await emailProvider.enqueue({
    to: req.body.to,
    subject: req.body.subject,
    content: req.body.content,
  })
  res.json({ success: true })
})

// Worker 服务 - 处理邮件发送
const emailConsumer = new RedisQueueConsumer({
  queueKey: 'email-queue',
  handler: async (data) => {
    await smtp.send(data)
    return catchIt(() => {})
  }
})
```

### 场景 2: 数据导出

```typescript
// API 服务 - 创建导出任务
await exportProvider.enqueue({
  id: `export-${userId}-${Date.now()}`,
  userId,
  filters: req.body.filters,
})

// Worker 服务 - 批量导出
const exportConsumer = new RedisQueueBatchConsumer({
  queueKey: 'export-queue',
  batchSize: 50,
  handler: async (tasks) => {
    const results = await Promise.all(
      tasks.map(task => generateExport(task))
    )
    await saveToS3(results)
    return catchIt(() => {})
  }
})
```

### 场景 3: 支付回调处理

```typescript
// 幂等处理支付回调
await paymentProvider.enqueue({
  id: `payment-${orderId}`, // 使用订单 ID 保证幂等
  orderId,
  amount,
  status: 'paid',
})
```

## 🎯 最佳实践

### 1. 类型注册

为所有队列注册类型以获得最佳开发体验:

```typescript
// types/queues.ts
import '@taicode/common-server'

declare module '@taicode/common-server' {
  interface RedisQueueRegistry {
    'email:send': EmailTaskData
    'order:sync': OrderSyncData
    'export:user': ExportTaskData
  }
}

export interface EmailTaskData {
  to: string
  subject: string
  body: string
  attachments?: string[]
}
```

### 2. 队列命名规范

使用 `module:action` 格式命名:

```typescript
'email:send'      // 邮件发送
'email:retry'     // 邮件重试
'order:sync'      // 订单同步
'order:cancel'    // 订单取消
'export:user'     // 用户导出
'export:order'    // 订单导出
```

### 3. 错误处理

Handler 必须返回 CatchResult:

```typescript
handler: async (data) => {
  return catchIt(async () => {
    await processTask(data)
  })
}
```

### 4. 并发控制

根据任务特性设置合适的并发数:

```typescript
concurrency: 10  // IO 密集型任务(如 HTTP 请求)
concurrency: 2   // CPU 密集型任务(如图片处理)
concurrency: 1   // 需要顺序执行的任务
```

### 5. 超时设置

根据任务耗时设置合理的超时时间:

```typescript
processingTimeout: 5000    // 快速任务: 5 秒
processingTimeout: 30000   // 一般任务: 30 秒
processingTimeout: 300000  // 耗时任务: 5 分钟
```

### 6. 监控告警

定期检查队列状态:

```typescript
setInterval(async () => {
  const stats = await provider.statistics()
  
  if (stats.failed > 100) {
    await alerting.notify('Queue has too many failed tasks')
  }
  
  if (stats.pending > 1000) {
    await alerting.notify('Queue backlog is growing')
  }
}, 60000)
```

### 7. 批量优化

对于大量同类任务,使用 BatchConsumer:

```typescript
const batchConsumer = new RedisQueueBatchConsumer({
  queueKey: 'email:send',
  batchSize: 100,  // 每批 100 封邮件
  handler: async (dataList) => {
    // 使用邮件服务商的批量接口
    await emailService.sendBatch(dataList)
    return catchIt(() => {})
  }
})
```

## ❓ 常见问题

**Q: 任务会丢失吗?**  
A: 不会。任务存储在 Redis 中,重启后仍然保留。

**Q: 如何保证任务只执行一次?**  
A: 使用 `id` 字段实现幂等性,相同 id 的任务只会入队一次。

**Q: Consumer 崩溃后任务怎么办?**  
A: 有超时恢复机制,超时的任务会被直接标记为失败。非超时的失败任务会根据 maxRetries 自动重试。

**Q: 如何水平扩展?**  
A: 启动多个 Consumer 实例,它们会自动协同工作,分担任务。

**Q: 支持优先级队列吗?**  
A: 当前版本不支持,所有任务按 FIFO 顺序处理。

**Q: 必须注册队列类型吗?**  
A: 不是必须的。`RedisQueueRegistry` 继承自 `Record<string, TaskData>`,所以任意字符串都可以作为 queueKey。但注册类型可以获得更好的类型安全和 IDE 提示。

**Q: 如何处理动态生成的队列名?**  
A: 可以直接使用动态字符串作为 queueKey,类型系统会回退到 `TaskData`。

## 📖 API 参考

### RedisQueueProvider

生产者,负责任务入队和队列管理。

**方法:**

| 方法 | 说明 |
|------|------|
| `connect()` | 连接 Redis |
| `disconnect()` | 断开连接 |
| `enqueue(data)` | 入队任务(单个或批量),类型自动检查 |
| `getTask(taskId)` | 获取任务详情 |
| `statistics()` | 获取统计信息 |
| `clear()` | 清空队列 |
| `health()` | 健康检查 |

### RedisQueueConsumer

单任务消费者,每次处理一个任务。

**方法:**

| 方法 | 说明 |
|------|------|
| `connect()` | 连接并开始消费 |
| `disconnect()` | 断开连接并停止消费 |
| `statistics()` | 获取统计信息 |
| `health()` | 健康检查 |

### RedisQueueBatchConsumer

批量消费者,每次处理多个任务。

**方法:**

| 方法 | 说明 |
|------|------|
| `connect()` | 连接并开始消费 |
| `disconnect()` | 断开连接并停止消费 |
| `statistics()` | 获取统计信息 |
| `health()` | 健康检查 |

## 🔧 高级特性

### 分布式部署示例

```typescript
// API 服务器 A
const provider1 = new RedisQueueProvider({ queueKey: 'tasks' })
await provider1.enqueue({ task: 'A' })

// API 服务器 B
const provider2 = new RedisQueueProvider({ queueKey: 'tasks' })
await provider2.enqueue({ task: 'B' })

// Worker 1
const consumer1 = new RedisQueueConsumer({
  queueKey: 'tasks',
  handler: async (data) => { 
    await processTask(data)
    return catchIt(() => {})
  }
})

// Worker 2
const consumer2 = new RedisQueueConsumer({
  queueKey: 'tasks',
  handler: async (data) => { 
    await processTask(data)
    return catchIt(() => {})
  }
})
// Worker 1 和 2 会自动负载均衡
```

### 监控和可观测性

```typescript
class QueueMonitor {
  async collectMetrics() {
    const stats = await provider.statistics()
    
    metrics.gauge('queue.pending', stats.pending)
    metrics.gauge('queue.processing', stats.processing)
    metrics.gauge('queue.completed', stats.completed)
    metrics.gauge('queue.failed', stats.failed)
  }
}
```

### 优雅关闭

```typescript
process.on('SIGTERM', async () => {
  console.log('Shutting down gracefully...')
  
  // 停止接收新任务
  await consumer.disconnect()
  
  // 等待当前任务完成
  await waitForTasksComplete()
  
  process.exit(0)
})
```

## 📝 类型定义

```typescript
type TaskData = Record<string, unknown> & { id?: string }

interface Task<T = TaskData> {
  id: string
  data: T
  status: 'pending' | 'processing' | 'completed' | 'failed'
  retryCount: number
  maxRetries: number
  createdTime: string
  delayUntil?: number
  processingStartTime?: number
}

interface QueueStats {
  pending: number
  processing: number
  completed: number
  failed: number
}

type TaskHandler<T> = (data: T) => Promise<CatchResult<unknown, string>>
type BatchTaskHandler<T> = (dataList: T[]) => Promise<CatchResult<unknown, string>>
```

## 📄 许可证

MIT
