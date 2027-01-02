// 核心类导出
export { RedisQueueProvider } from './provider.js'
export { RedisQueueConsumer } from './consumer.js'
export { RedisQueueBatchConsumer } from './batch-consumer.js'

// 服务内装配：client 单元工厂（依赖 redisStore）
export { defineRedisQueueBatchConsumer, defineRedisQueueConsumer, defineRedisQueueProvider } from './units.js'
export type { RedisQueueBatchConsumerUnitOptions, RedisQueueConsumerUnitOptions, RedisQueueProviderUnitOptions } from './units.js'

// 核心配置类型导出
export type { RedisQueueProviderConfig, RedisQueueConsumerConfig, RedisQueueBatchConsumerConfig } from './types.js'

// 必要的基础类型(用于泛型约束)
export type { RedisQueueTaskData } from './types.js'

// 队列注册表接口(供用户扩展)
export type { RedisQueueRegistry } from './types.js'
