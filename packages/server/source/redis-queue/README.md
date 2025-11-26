# Redis Queue

提供基于 Redis 的任务队列功能,支持单任务处理和批量任务处理两种模式。

## 特性

- ✅ 任务入队和持久化
- ✅ 自动重试机制
- ✅ 任务状态追踪
- ✅ 分布式消费
- ✅ 幂等性支持(通过自定义 ID)
- ✅ 延迟处理
- ✅ 批量处理
- ✅ O(1) 时间复杂度的统计信息
- ✅ 任务超时恢复机制

## RedisQueue

单任务处理队列,每次处理一个任务。

### 基本使用

```typescript
import { RedisQueue } from '@taicode/common-server'

const queue = new RedisQueue({
  redisUrl: 'redis://localhost:6379',
  queueKey: 'my-queue',
  concurrency: 5, // 并发处理 5 个任务
  delay: 1000, // 任务入队后延迟 1 秒处理
})

// 注册任务处理器
queue.handle<{ to: string; subject: string }>('send-email', async (data) => {
  await sendEmail(data.to, data.subject)
  return catchIt(() => {})
})

// 连接 Redis(自动启动消费者)
await queue.connect()

// 入队任务
await queue.enqueue('send-email', { 
  to: 'user@example.com', 
  subject: 'Hello' 
})

// 批量入队
await queue.enqueue('send-email', [
  { to: 'user1@example.com', subject: 'Hello 1' },
  { to: 'user2@example.com', subject: 'Hello 2' },
])
```

### 幂等性

通过在 `data` 中指定 `id` 字段来实现幂等性,避免重复处理:

```typescript
// 第一次入队,会被处理
await queue.enqueue('send-email', {
  id: 'email-123',
  to: 'user@example.com',
  subject: 'Hello'
})

// 相同 id 再次入队,会被跳过
await queue.enqueue('send-email', {
  id: 'email-123', // 相同的 id
  to: 'user@example.com',
  subject: 'Hello Again'
}) // 不会被处理
```

配合 `delay` 使用,可以实现类似节流的效果:

```typescript
const queue = new RedisQueue({
  redisUrl: 'redis://localhost:6379',
  queueKey: 'throttle-queue',
  delay: 5000, // 延迟 5 秒处理
})

// 快速连续提交相同 id 的任务
for (let i = 0; i < 100; i++) {
  await queue.enqueue('process-data', {
    id: 'data-refresh', // 相同 id
    timestamp: Date.now()
  })
}
// 只会处理一次,实现节流效果
```

### 配置选项

```typescript
interface TaskQueueConfig {
  redisUrl: string              // Redis 连接 URL,必填
  queueKey: string              // 队列键名,必填且至少 6 个字符
  maxTTL?: number               // 任务存活时间(秒),默认 24 小时
  maxRetries?: number           // 最大重试次数,默认 3 次
  concurrency?: number          // 并发处理任务数,默认 1
  consumerInterval?: number     // 消费者轮询间隔(毫秒),默认 1000ms
  delay?: number                // 任务入队后延迟处理时间(毫秒),默认 0
  processingTimeout?: number    // 任务处理超时时间(毫秒),默认 60000ms
}
```

## BatchRedisQueue

批量任务处理队列,每次处理多个任务,适合批量操作场景。

### 基本使用

```typescript
import { BatchRedisQueue } from '@taicode/common-server'

const queue = new BatchRedisQueue({
  redisUrl: 'redis://localhost:6379',
  queueKey: 'batch-queue',
  batchSize: 50, // 每批处理 50 个任务
  delay: 2000,   // 延迟 2 秒处理,让任务聚合
})

// 注册批量任务处理器
queue.handle<{ to: string }>('send-emails', async (dataList) => {
  // dataList 是任务数据数组
  const emails = dataList.map(d => d.to)
  await sendEmailsBatch(emails) // 批量发送
  return catchIt(() => {})
})

// 连接 Redis
await queue.connect()

// 入队任务(单个或批量)
await queue.enqueue('send-emails', [
  { to: 'user1@example.com' },
  { to: 'user2@example.com' },
  { to: 'user3@example.com' },
])
```

### 批量处理特点

1. **按类型分组**: 自动将相同类型的任务分组批量处理
2. **提高效率**: 适合数据库批量插入、批量 API 调用等场景
3. **聚合效果**: 配合 `delay` 使用,可以聚合一段时间内的任务

### 使用场景

```typescript
// 场景 1: 批量数据库插入
queue.handle<{ userId: string; data: any }>('save-user-data', async (dataList) => {
  await db.users.insertMany(dataList.map(d => ({
    userId: d.userId,
    ...d.data
  })))
  return catchIt(() => {})
})

// 场景 2: 批量 API 调用
queue.handle<{ url: string }>('fetch-urls', async (dataList) => {
  const urls = dataList.map(d => d.url)
  await Promise.all(urls.map(url => fetch(url)))
  return catchIt(() => {})
})

// 场景 3: 批量通知
queue.handle<{ userId: string; message: string }>('send-notifications', async (dataList) => {
  await notificationService.sendBatch(dataList)
  return catchIt(() => {})
})
```

### 配置选项

```typescript
interface BatchTaskQueueConfig {
  redisUrl: string              // Redis 连接 URL,必填
  queueKey: string              // 队列键名,必填且至少 6 个字符
  maxTTL?: number               // 任务存活时间(秒),默认 24 小时
  maxRetries?: number           // 最大重试次数,默认 3 次
  batchSize?: number            // 每批处理的任务数量,默认 10
  consumerInterval?: number     // 消费者轮询间隔(毫秒),默认 1000ms
  delay?: number                // 任务入队后延迟处理时间(毫秒),默认 0
  processingTimeout?: number    // 任务处理超时时间(毫秒),默认 60000ms
}
```

## API

### 公共方法

```typescript
// 连接 Redis 并启动消费者
await queue.connect()

// 断开 Redis 连接并停止消费者
queue.disconnect()

// 注册任务处理器
queue.handle<DataType>('task-type', async (data) => {
  // 处理任务
  return catchIt(() => {})
})

// 入队任务
await queue.enqueue('task-type', data)
await queue.enqueue('task-type', [data1, data2, ...])

// 获取任务详情
const task = await queue.getTask(taskId)

// 获取队列统计信息
const stats = await queue.statistics()
// { pending: 5, processing: 2, completed: 10, failed: 1 }

// 清空所有队列
await queue.clear()

// 健康检查
const isHealthy = await queue.health()
```

## 选择建议

- **使用 RedisQueue**: 需要精确控制每个任务的处理、任务间有依赖关系、需要高并发处理
- **使用 BatchRedisQueue**: 批量操作可以提高效率、任务间独立、可以聚合处理

## 注意事项

1. **任务处理器必须返回 CatchResult**: 使用 `catchIt()` 包装返回值
2. **幂等性依赖持久化**: 任务在 Redis 中的 TTL 内才能保证幂等
3. **延迟处理会增加内存占用**: 延迟期间任务会留在队列中
4. **批量处理失败会整批重试**: BatchRedisQueue 中一批任务中任意一个失败都会导致整批重试
5. **合理设置 batchSize**: 过大可能导致处理超时,过小影响批量效率
