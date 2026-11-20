// 核心类导出
export { RedisQueueProvider } from './redis-queue-provider.js'
export { RedisQueueConsumer } from './redis-queue-consumer.js'
export { RedisQueueBatchConsumer } from './redis-queue-batch-consumer.js'

// 服务内装配：client 单元工厂（依赖 redisStore）
export { defineRedisQueueBatchConsumer, defineRedisQueueConsumer, defineRedisQueueProvider } from './units.js'
export type { RedisQueueBatchConsumerUnitOptions, RedisQueueConsumerUnitOptions, RedisQueueProviderUnitOptions } from './units.js'

// 核心配置类型导出
export type { RedisQueueProviderConfig, RedisQueueConsumerConfig, BatchConsumerConfig } from './types.js'

// 必要的基础类型(用于泛型约束)
export type { TaskData } from './types.js'

// 队列注册表接口(供用户扩展)
export type { RedisQueueRegistry } from './types.js'

// 测试辅助函数导出（与队列实现同一出口：谁提供的功能，谁提供配套的测试工具）
export * as test from './test-helpers.js'
