/**
 * 任务状态
 */
export type Status = 'pending' | 'processing' | 'completed' | 'failed'

/**
 * 任务数据类型,支持可选的 id 字段用于幂等性
 */
export type TaskData = Record<string, unknown> & { id?: string }

/**
 * 任务数据结构
 */
export interface Task<T = TaskData> {
  id: string
  type: string
  data: T
  status: Status
  retryCount: number
  maxRetries: number
  createdTime: string
  delayUntil?: number // 延迟到此时间戳（毫秒）才开始处理
  processingStartTime?: number // 开始处理的时间戳（毫秒）
}

/**
 * 队列统计信息
 */
export interface QueueStats {
  failed: number // 失败状态的任务数
  pending: number // 待处理状态的任务数
  completed: number // 已完成状态的任务数
  processing: number // 处理中状态的任务数
}

/**
 * 任务处理器函数
 */
export type TaskHandler<T extends TaskData = TaskData> = (data: T) => Promise<import('@taicode/common-base').CatchResult<void, string>>

/**
 * 批量任务处理器函数
 */
export type BatchTaskHandler<T extends TaskData = TaskData> = (dataList: T[]) => Promise<import('@taicode/common-base').CatchResult<void, string>>
