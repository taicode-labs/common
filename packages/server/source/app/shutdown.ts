/**
 * 固定关闭 7 步（design §5）——**顺序写死在数组里**。
 *
 * 关键修正（相对现状）：Redis 晚于 queue/cache 消费者释放；afterInit（如 LDAP）资源进第 1 步。
 * 单步抛错记录后**继续**后续步骤，最后聚合上报（避免「config 报错导致 DB 没关」）。
 */
export const SHUTDOWN_ORDER = [
  'stopProducers',
  'unsubscribeConfig',
  'disposeConfig',
  'disposeServices',
  'disposeClients',
  'disposeRedis',
  'disposeDb',
] as const

export type ShutdownStepName = (typeof SHUTDOWN_ORDER)[number]
