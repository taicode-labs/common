/**
 * 全局队列注册表
 * 
 * 使用 interface 合并模式来定义队列键和对应的任务数据类型
 * 
 * @example
 * ```ts
 * // 在项目中声明队列类型
 * declare module '@taicode/common-server' {
 *   interface QueueRegistry {
 *     'email-queue': { to: string; subject: string; body: string }
 *     'sms-queue': { phone: string; message: string }
 *     'payment-queue': { orderId: string; amount: number }
 *   }
 * }
 * 
 * // 使用时会有完整的类型提示和检查
 * const provider = new RedisQueueProvider<'email-queue'>({
 *   redisUrl: 'redis://localhost:6379',
 *   queueKey: 'email-queue', // 类型安全
 * })
 * 
 * await provider.enqueue({
 *   to: 'user@example.com', // 类型检查
 *   subject: 'Hello',
 *   body: 'World'
 * })
 * ```
 */

/**
 * 队列注册表接口
 * 
 * 通过 interface 合并机制，允许在项目中扩展队列定义
 */
// eslint-disable-next-line @typescript-eslint/no-empty-interface
export interface RedisQueueRegistry {
  // 用户在项目中通过 declare module 扩展此接口
  // 示例:
  // 'email-queue': EmailTaskData
  // 'sms-queue': SmsTaskData
}

/**
 * 从注册表中提取队列键类型
 */
export type RegisteredRedisQueueKey = keyof RedisQueueRegistry

/**
 * 根据队列键获取对应的任务数据类型
 */
export type RedisQueueTaskData<K extends RegisteredRedisQueueKey> = RedisQueueRegistry[K]

/**
 * 类型安全的队列键
 * 如果注册表为空，允许使用任意字符串；否则只允许注册的键
 */
export type SafeRedisQueueKey<K extends string = string> = 
  RegisteredRedisQueueKey extends never 
    ? K 
    : K extends RegisteredRedisQueueKey 
      ? K 
      : never

/**
 * 根据队列键推断任务数据类型
 * 
 * - 如果键在注册表中，使用注册表中的类型
 * - 否则使用泛型参数 T
 */
export type InferRedisQueueTaskData<
  K extends string,
  T extends Record<string, unknown> = Record<string, unknown>
> = K extends RegisteredRedisQueueKey 
  ? RedisQueueTaskData<K> 
  : T
