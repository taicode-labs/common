# Redis Queue

基于 Redis 的分布式任务队列,生产者/消费者分离设计,支持单任务和批量处理。

## 安装

```bash
npm install @taicode/common-server
```

## 核心概念

**三个组件:**
- **Provider** - 生产者,负责发布任务
- **Consumer** - 消费者,逐个处理任务
- **BatchConsumer** - 批量消费者,批量处理任务

**通过 `queueKey` 连接:**
- API 服务使用 Provider 发布任务
- Worker 服务使用 Consumer 处理任务
- 支持多个 Worker 实例协同工作

## 快速开始

### 1. 发布任务 (Provider)

```typescript
import { RedisQueueProvider } from '@taicode/common-server'

const provider = new RedisQueueProvider({
  redisUrl: 'redis://localhost:6379',
  queueKey: 'email-queue',
})

await provider.connect()

// 发布单个任务
await provider.enqueue({ 
  to: 'user@example.com',
  subject: 'Welcome'
})

// 批量发布
await provider.enqueue([
  { to: 'user1@example.com', subject: 'Hello' },
  { to: 'user2@example.com', subject: 'World' },
])
```

### 2. 处理任务 (Consumer)

```typescript
import { RedisQueueConsumer, catchIt } from '@taicode/common-server'

const consumer = new RedisQueueConsumer({
  redisUrl: 'redis://localhost:6379',
  queueKey: 'email-queue', // 与 Provider 相同
  concurrency: 5, // 并发处理 5 个任务
  handler: async (data) => {
    // 处理任务
    await sendEmail(data.to, data.subject)
    return catchIt(() => {})
  }
})

await consumer.connect() // 自动开始消费
```

### 3. 批量处理 (BatchConsumer)

```typescript
import { RedisBatchConsumer } from '@taicode/common-server'

const consumer = new RedisBatchConsumer({
  redisUrl: 'redis://localhost:6379',
  queueKey: 'email-queue',
  batchSize: 100, // 每次处理 100 个任务
  handler: async (dataList) => {
    // 批量处理
    await sendEmailsBatch(dataList)
    return catchIt(() => {})
  }
})

await consumer.connect()
```

## 常用功能

### 任务幂等性

通过 `id` 字段避免重复处理:

```typescript
// 相同 id 的任务只会入队一次
await provider.enqueue({ id: 'order-123', orderId: '123' })
await provider.enqueue({ id: 'order-123', orderId: '123' }) // 被忽略
```

### 延迟处理

```typescript
const provider = new RedisQueueProvider({
  redisUrl: 'redis://localhost:6379',
  queueKey: 'email-queue',
  processingDelay: 60000, // 延迟 60 秒处理
})
```

### 查询队列状态

```typescript
const stats = await provider.statistics()
console.log(stats)
// { pending: 10, processing: 3, completed: 100, failed: 2 }
```

### 清空队列

```typescript
await provider.clear() // 清空所有任务
```

## 配置说明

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

## 使用场景

### 1. 邮件发送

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

### 2. 数据导出

```typescript
// API 服务 - 创建导出任务
await exportProvider.enqueue({
  id: `export-${userId}-${Date.now()}`,
  userId,
  filters: req.body.filters,
})

// Worker 服务 - 批量导出
const exportConsumer = new RedisBatchConsumer({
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

### 3. 支付回调处理

```typescript
// 幂等处理支付回调
await paymentProvider.enqueue({
  id: `payment-${orderId}`, // 使用订单 ID 保证幂等
  orderId,
  amount,
  status: 'paid',
})
```

## 最佳实践

1. **队列命名**: 使用有意义的名称,如 `module:action` 格式
   ```typescript
   queueKey: 'email:send'
   queueKey: 'order:sync'
   ```

2. **错误处理**: Handler 必须返回 CatchResult
   ```typescript
   handler: async (data) => {
     return catchIt(async () => {
       await processTask(data)
     })
   }
   ```

3. **并发控制**: 根据任务特性设置合适的并发数
   ```typescript
   concurrency: 5  // IO 密集型任务可以更高
   concurrency: 1  // CPU 密集型任务保持较低
   ```

4. **超时设置**: 根据任务耗时设置合理的超时时间
   ```typescript
   processingTimeout: 5000   // 快速任务 5 秒
   processingTimeout: 300000 // 耗时任务 5 分钟
   ```

5. **监控统计**: 定期检查队列状态
   ```typescript
   setInterval(async () => {
     const stats = await provider.statistics()
     if (stats.failed > 100) {
       await alerting.notify('Queue has too many failed tasks')
     }
   }, 60000)
   ```

## 常见问题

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

## API 参考

### Provider 方法

| 方法 | 说明 |
|------|------|
| `connect()` | 连接 Redis |
| `disconnect()` | 断开连接 |
| `enqueue(data)` | 入队任务(单个或批量) |
| `getTask(taskId)` | 获取任务详情 |
| `statistics()` | 获取统计信息 |
| `clear()` | 清空队列 |
| `health()` | 健康检查 |

### Consumer 方法

| 方法 | 说明 |
|------|------|
| `connect()` | 连接并开始消费 |
| `disconnect()` | 断开连接并停止消费 |
| `statistics()` | 获取统计信息 |
| `health()` | 健康检查 |

## 高级功能

### 类型安全的队列

通过全局类型注册,实现类型安全:

```typescript
// types/queue.d.ts
declare module '@taicode/common-server' {
  interface QueueRegistry {
    'email-queue': { to: string; subject: string; body: string }
    'sms-queue': { phone: string; message: string }
  }
}

// 使用时自动类型检查
const provider = new RedisQueueProvider({
  queueKey: 'email-queue',
})

await provider.enqueue({
  to: 'user@example.com',
  subject: 'Hello',
  body: 'World', // TypeScript 会检查字段
})
```

详见 [REGISTRY.md](./REGISTRY.md)

## License

MIT

生产者,负责任务入队和队列管理。

#### 配置选项

```typescript
interface RedisQueueProviderConfig<T> {
  redisUrl: string            // Redis 连接 URL,必填
  queueKey: string            // 队列键名,必填且至少 6 个字符
  cleanupDelay?: number       // 任务数据保留时间(秒),默认 86400(24小时)
  processingDelay?: number    // 任务延迟处理时间(毫秒),默认 0
}
```

#### API

```typescript
const provider = new RedisQueueProvider<T>(config)

// 连接 Redis
await provider.connect()

// 入队任务(单个)
const taskId = await provider.enqueue(data)

// 入队任务(批量)
const taskIds = await provider.enqueue([data1, data2, data3])

// 获取任务详情
const task = await provider.getTask(taskId)

// 获取队列统计
const stats = await provider.statistics()
// { pending: 10, processing: 2, completed: 100, failed: 5 }

// 清空队列
await provider.clear()

// 健康检查
const isHealthy = await provider.health()

// 断开连接
provider.disconnect()
```

### RedisQueueConsumer

单任务消费者,每次处理一个任务。

#### 配置选项

```typescript
interface RedisQueueConsumerConfig<T> {
  redisUrl: string              // Redis 连接 URL,必填
  queueKey: string              // 队列键名,必填且至少 6 个字符
  handler: TaskHandler<T>       // 任务处理器,必填
  maxRetries?: number           // 最大重试次数,默认 3
  concurrency?: number          // 并发处理任务数,默认 1
  consumerInterval?: number     // 消费者轮询间隔(毫秒),默认 1000
  processingTimeout?: number    // 任务处理超时时间(毫秒),默认 60000
  cleanupDelay?: number         // 任务数据保留时间(秒),默认 86400
}
```

#### API

```typescript
const consumer = new RedisQueueConsumer<T>({
  ...config,
  handler: async (data) => {
    // 处理任务
    await processTask(data)
    return catchIt(() => {})
  }
})

// 连接 Redis(自动启动消费)
await consumer.connect()

// 获取队列统计
const stats = await consumer.statistics()

// 健康检查
const isHealthy = await consumer.health()

// 断开连接(停止消费)
consumer.disconnect()
```

### RedisBatchConsumer

批量消费者,每次处理多个任务。

#### 配置选项

```typescript
interface RedisBatchConsumerConfig<T> {
  redisUrl: string                // Redis 连接 URL,必填
  queueKey: string                // 队列键名,必填且至少 6 个字符
  handler: BatchTaskHandler<T>    // 批量任务处理器,必填
  batchSize?: number              // 每批处理任务数,默认 10
  maxRetries?: number             // 最大重试次数,默认 3
  concurrency?: number            // 并发处理批次数,默认 1
  consumerInterval?: number       // 消费者轮询间隔(毫秒),默认 1000
  processingTimeout?: number      // 批次处理超时时间(毫秒),默认 60000
  cleanupDelay?: number           // 任务数据保留时间(秒),默认 86400
}
```

#### API

```typescript
const consumer = new RedisBatchConsumer<T>({
  ...config,
  batchSize: 50,
  handler: async (dataList) => {
    // 批量处理任务
    await processBatch(dataList)
    return catchIt(() => {})
  }
})

// 连接 Redis(自动启动消费)
await consumer.connect()

// 获取队列统计
const stats = await consumer.statistics()

// 健康检查
const isHealthy = await consumer.health()

// 断开连接(停止消费)
consumer.disconnect()
```

## 高级特性

### 幂等性

通过在 `data` 中指定 `id` 字段来实现幂等性:

```typescript
// 第一次入队,会被处理
await provider.enqueue({
  id: 'task-123',
  content: 'data'
})

// 相同 id 再次入队,会被跳过
await provider.enqueue({
  id: 'task-123', // 相同的 id
  content: 'updated-data'
}) // 不会被处理
```

### 延迟处理

支持延迟入队,可实现节流效果:

```typescript
const provider = new RedisQueueProvider({
  redisUrl: 'redis://localhost:6379',
  queueKey: 'throttle-queue',
  processingDelay: 5000, // 延迟 5 秒
})

// 快速连续提交相同 id 的任务
for (let i = 0; i < 100; i++) {
  await provider.enqueue({
    id: 'data-refresh', // 相同 id
    timestamp: Date.now()
  })
}
// 只会处理一次,实现节流效果
```

### 分布式部署

#### 场景 1: API 服务只生产

```typescript
// API 服务
app.post('/tasks', async (req, res) => {
  await taskProvider.enqueue(req.body)
  res.json({ success: true })
})
```

#### 场景 2: Worker 服务只消费

```typescript
// Worker 服务
const consumer = new RedisQueueConsumer({
  queueKey: 'tasks',
  handler: processTask
})
await consumer.connect()
```

#### 场景 3: 多消费者协同

```typescript
// Worker-1
const consumer1 = new RedisQueueConsumer({
  queueKey: 'tasks',
  concurrency: 5,
  handler: processTask
})

// Worker-2(不同机器)
const consumer2 = new RedisQueueConsumer({
  queueKey: 'tasks',
  concurrency: 10,
  handler: processTask
})

// 两个消费者自动负载均衡
```

### 混合消费模式

同一队列可以有单任务消费者和批量消费者:

```typescript
// 生产者
const provider = new RedisQueueProvider({ queueKey: 'tasks' })

// 单任务消费者
const consumer1 = new RedisQueueConsumer({ 
  queueKey: 'tasks',
  handler: singleHandler 
})

// 批量消费者
const consumer2 = new RedisBatchConsumer({ 
  queueKey: 'tasks',
  batchSize: 100,
  handler: batchHandler 
})

// 根据负载选择合适的消费方式
```

## 错误处理

### 任务失败重试

```typescript
const consumer = new RedisQueueConsumer({
  queueKey: 'tasks',
  maxRetries: 3, // 最多重试 3 次
  handler: async (data) => {
    try {
      await processTask(data)
      return catchIt(() => {})
    } catch (error) {
      // 抛出错误会触发重试
      throw error
    }
  }
})
```

### 超时恢复

系统自动检测超时任务并标记为失败：

```typescript
const consumer = new RedisQueueConsumer({
  queueKey: 'tasks',
  processingTimeout: 30000, // 30 秒超时
  handler: async (data) => {
    // 如果处理超过 30 秒,会被直接标记为失败
    await longRunningTask(data)
    return catchIt(() => {})
  }
})
```

## 最佳实践

1. **分离部署**: API 服务使用 Provider,Worker 服务使用 Consumer
2. **合理设置并发**: 根据资源情况设置 `concurrency`
3. **批量优化**: 对于批量操作(如数据库插入),使用 RedisBatchConsumer
4. **幂等设计**: 为重要任务设置自定义 ID
5. **监控统计**: 定期调用 `statistics()` 监控队列状态
6. **错误处理**: 在 handler 中正确处理和记录错误

## 类型定义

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
