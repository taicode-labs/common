// 核心类导出
export { RedisQueueProvider } from './redis-queue-provider'
export { RedisQueueConsumer } from './redis-queue-consumer'
export { RedisQueueBatchConsumer } from './redis-queue-batch-consumer'

// 核心配置类型导出
export type { RedisQueueProviderConfig, RedisQueueConsumerConfig, BatchConsumerConfig } from './types'

// 必要的基础类型(用于泛型约束)
export type { TaskData } from './types'

// 队列注册表接口(供用户扩展)
export type { RedisQueueRegistry } from './types'

// 测试辅助函数导出
export * as test from './test-helpers'
