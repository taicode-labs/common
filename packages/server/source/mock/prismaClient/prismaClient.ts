import { PrismaClient } from '@prisma/client'
import { mockFunction } from '../function/function'

/**
 * Prisma 支持的数据库操作方法列表
 * 包含所有常用的 CRUD 和聚合操作
 */
const DB_METHODS = [
  'create', 'createMany',
  'findFirst', 'findUnique', 'findMany',
  'update', 'updateMany',
  'delete', 'deleteMany',
  'upsert', 'count', 'aggregate',
  'groupBy', 'findFirstOrThrow', 'findUniqueOrThrow'
] as const

type DbMethod = typeof DB_METHODS[number]

/**
 * 数据库调用记录接口
 * 记录每次数据库操作的详细信息
 */
interface CallRecord {
  /** 调用的方法名 */
  method: DbMethod
  /** 调用时间戳 */
  timestamp: Date
  /** 调用参数 */
  args: any[]
  /** 调用返回值（如果有的话） */
  returnValue?: any
  /** 调用是否抛出异常 */
  isError?: boolean
  /** 异常信息（如果有的话） */
  error?: any
}

/**
 * Mock 返回值配置接口
 */
interface MockReturnConfig {
  /** 返回值 */
  value?: any
  /** 是否抛出异常 */
  shouldThrow?: boolean
  /** 是否返回 Promise */
  isAsync?: boolean
  /** 调用次数限制（可选） */
  times?: number
}

/**
 * 扩展的 Mock Prisma Client 接口
 * 在原有 PrismaClient 基础上添加测试辅助方法
 */
interface MockPrismaClient extends PrismaClient {
  /**
   * 获取调用历史记录
   * @param table 可选，指定表名过滤
   * @param method 可选，指定方法名过滤
   * @returns 调用记录数组
   */
  __getCallHistory(table?: string, method?: DbMethod): CallRecord[]

  /**
   * 清空调用历史记录
   * @param table 可选，指定表名。不传则清空所有记录
   */
  __clearCallHistory(table?: string): void

  /**
   * 获取最后一次调用记录
   * @param table 表名
   * @param method 方法名
   * @returns 最后一次调用记录或 undefined
   */
  __getLastCall(table: string, method: DbMethod): CallRecord | undefined

  /**
   * 获取指定方法的调用次数
   * @param table 表名
   * @param method 方法名
   * @returns 调用次数
   */
  __getCallCount(table: string, method: DbMethod): number

  /**
   * 设置方法的返回值（同步）
   * @param table 表名
   * @param method 方法名
   * @param value 返回值
   */
  __mockReturnValue(table: string, method: DbMethod, value: any): void

  /**
   * 设置方法的返回值（异步成功）
   * @param table 表名
   * @param method 方法名
   * @param value 返回值
   */
  __mockResolvedValue(table: string, method: DbMethod, value: any): void

  /**
   * 设置方法抛出异常（异步失败）
   * @param table 表名
   * @param method 方法名
   * @param error 异常
   */
  __mockRejectedValue(table: string, method: DbMethod, error: any): void

  /**
   * 高级 Mock 配置
   * @param table 表名
   * @param method 方法名
   * @param config Mock 配置
   */
  __mockAdvanced(table: string, method: DbMethod, config: MockReturnConfig): void

  /**
   * 重置所有 Mock 配置
   * @param table 可选，指定表名。不传则重置所有表
   */
  __resetMocks(table?: string): void

  /**
   * 获取所有被访问过的表名
   * @returns 表名数组
   */
  __getAccessedTables(): string[]

  /**
   * 验证方法是否被调用
   * @param table 表名
   * @param method 方法名
   * @param times 可选，期望的调用次数
   * @returns 是否符合期望
   */
  __wasCalledWith(table: string, method: DbMethod, times?: number): boolean

  /**
   * 验证方法是否被特定参数调用
   * @param table 表名
   * @param method 方法名
   * @param expectedArgs 期望的参数
   * @returns 是否符合期望
   */
  __wasCalledWithArgs(table: string, method: DbMethod, expectedArgs: any): boolean

  /**
   * 创建数据快照，用于测试前后数据对比
   * @returns 当前调用历史的快照
   */
  __createSnapshot(): string

  /**
   * 恢复到指定快照状态
   * @param snapshot 快照字符串
   */
  __restoreSnapshot(snapshot: string): void

  /**
   * 批量设置多个表的 mock 返回值
   * @param configs 批量配置对象
   * @example
   * mockDb.__batchMock({
   *   'user.findMany': { value: [{ id: 1, name: 'John' }] },
   *   'post.create': { value: { id: 1, title: 'Hello' } }
   * })
   */
  __batchMock(configs: Record<string, MockReturnConfig>): void

  /**
   * 等待异步操作完成（用于复杂异步测试场景）
   * @param ms 等待毫秒数
   */
  __waitForAsyncOperations(ms?: number): Promise<void>

  /**
   * 验证调用序列是否符合预期
   * @param expectedSequence 期望的调用序列
   * @returns 是否符合期望
   * @example
   * mockDb.__verifyCallSequence([
   *   { table: 'user', method: 'findUnique' },
   *   { table: 'post', method: 'create' }
   * ])
   */
  __verifyCallSequence(expectedSequence: Array<{ table: string; method: DbMethod }>): boolean

  /**
   * 获取详细的调用统计信息
   * @returns 调用统计数据
   */
  __getCallStatistics(): {
    totalCalls: number
    tableStats: Record<string, number>
    methodStats: Record<string, number>
    timeRange: { earliest: Date; latest: Date } | null
  }
}

/**
 * 创建模拟的 Prisma Client
 * 提供完整的数据库操作模拟能力和测试辅助功能
 * 
 * 主要特性：
 * - 动态创建数据库表代理，支持所有 Prisma 操作
 * - 记录所有方法调用历史，包括参数、返回值、异常等
 * - 支持灵活的 mock 返回值配置（同步/异步/异常）
 * - 提供丰富的断言和验证方法
 * - 支持调用序列验证和统计分析
 * - 支持快照和批量操作
 * 
 * @example 基础用法
 * ```typescript
 * const mockDb = createPrismaClient()
 * 
 * // 设置返回值
 * mockDb.__mockResolvedValue('user', 'findMany', [{ id: 1, name: 'John' }])
 * 
 * // 执行操作
 * const users = await mockDb.user.findMany()
 * 
 * // 验证调用
 * expect(mockDb.__getCallCount('user', 'findMany')).toBe(1)
 * expect(users).toEqual([{ id: 1, name: 'John' }])
 * ```
 * 
 * @example 高级 mock 配置
 * ```typescript
 * // 限制调用次数的 mock
 * mockDb.__mockAdvanced('user', 'create', {
 *   value: { id: 1, name: 'John' },
 *   times: 2 // 只在前2次调用时返回此值
 * })
 * 
 * // 批量设置 mock
 * mockDb.__batchMock({
 *   'user.findMany': { value: [] },
 *   'post.create': { value: { id: 1, title: 'Hello' } },
 *   'comment.delete': { shouldThrow: true, value: new Error('删除失败') }
 * })
 * ```
 * 
 * @example 调用验证和统计
 * ```typescript
 * // 验证调用历史
 * expect(mockDb.__wasCalledWith('user', 'findMany')).toBe(true)
 * expect(mockDb.__wasCalledWithArgs('user', 'create', [{ name: 'John' }])).toBe(true)
 * 
 * // 验证调用序列
 * expect(mockDb.__verifyCallSequence([
 *   { table: 'user', method: 'findUnique' },
 *   { table: 'post', method: 'create' }
 * ])).toBe(true)
 * 
 * // 获取统计信息
 * const stats = mockDb.__getCallStatistics()
 * console.log(`总调用次数: ${stats.totalCalls}`)
 * ```
 * 
 * @example 快照和重置
 * ```typescript
 * // 创建快照
 * const snapshot = mockDb.__createSnapshot()
 * 
 * // 执行一些操作...
 * await mockDb.user.create({ data: { name: 'John' } })
 * 
 * // 恢复到快照状态
 * mockDb.__restoreSnapshot(snapshot)
 * 
 * // 重置特定表的 mock
 * mockDb.__resetMocks('user')
 * 
 * // 清空所有调用历史
 * mockDb.__clearCallHistory()
 * ```
 */
export function mockPrismaClient(): MockPrismaClient {
  const callHistory: Map<string, CallRecord[]> = new Map()
  const mockReturnValues: Map<string, MockReturnConfig> = new Map()
  const accessedTables: Set<string> = new Set()

  /**
   * 记录方法调用
   */
  function recordCall(table: string, method: DbMethod, args: any[], returnValue?: any, error?: any) {
    accessedTables.add(table)

    if (!callHistory.has(table)) {
      callHistory.set(table, [])
    }

    callHistory.get(table)!.push({
      method,
      args: JSON.parse(JSON.stringify(args)), // 深拷贝避免引用问题
      timestamp: new Date(),
      returnValue,
      isError: !!error,
      error
    })
  }

  /**
   * 获取默认返回值
   * 根据不同的数据库操作类型返回合理的默认值
   */
  function getDefaultReturnValue(method: DbMethod): any {
    switch (method) {
      case 'count':
        return Promise.resolve(0)
      case 'aggregate':
        return Promise.resolve({})
      case 'findMany':
        return Promise.resolve([])
      case 'findFirst':
      case 'findUnique':
        return Promise.resolve(null)
      case 'findFirstOrThrow':
      case 'findUniqueOrThrow':
        return Promise.resolve({ id: 'mock-id', createdAt: new Date(), updatedAt: new Date() })
      case 'create':
      case 'update':
      case 'upsert':
        return Promise.resolve({ id: 'mock-id', createdAt: new Date(), updatedAt: new Date() })
      case 'createMany':
        return Promise.resolve({ count: 1 })
      case 'delete':
      case 'deleteMany':
      case 'updateMany':
        return Promise.resolve({ count: 1 })
      case 'groupBy':
        return Promise.resolve([])
      default:
        return Promise.resolve(null)
    }
  }

  /**
   * 创建方法的 mock 函数
   * 支持复杂的 mock 行为配置，包括调用次数限制、异常处理等
   */
  function createMethodMock(table: string, method: DbMethod) {
    return mockFunction(async (...args: any[]) => {
      const key = `${table}.${method}`
      const config = mockReturnValues.get(key)

      try {
        let result

        if (config) {
          // 检查调用次数限制
          if (config.times !== undefined) {
            const currentCount = callHistory.get(table)?.filter(c => c.method === method).length || 0
            if (currentCount >= config.times) {
              // 超过限制次数，使用默认返回值
              result = getDefaultReturnValue(method)
            } else {
              if (config.shouldThrow) {
                throw config.value
              }
              result = config.isAsync ? Promise.resolve(config.value) : config.value
            }
          } else {
            if (config.shouldThrow) {
              throw config.value
            }
            result = config.isAsync ? Promise.resolve(config.value) : config.value
          }
        } else {
          result = getDefaultReturnValue(method)
        }

        // 确保返回 Promise
        const finalResult = result instanceof Promise ? await result : result
        recordCall(table, method, args, finalResult)
        return finalResult

      } catch (error) {
        recordCall(table, method, args, undefined, error)
        throw error
      }
    })
  }

  /**
   * 动态创建表代理
   */
  function createTableProxy(tableName: string) {
    return new Proxy({} as any, {
      get(target, prop) {
        if (typeof prop === 'string' && DB_METHODS.includes(prop as DbMethod)) {
          if (!target[prop]) {
            target[prop] = createMethodMock(tableName, prop as DbMethod)
          }
          return target[prop]
        }

        // 支持其他可能的 Prisma 属性
        if (typeof prop === 'string') {
          return target[prop] || mockFunction()
        }

        return target[prop]
      }
    })
  }

  /**
   * 创建主数据库代理
   */
  const dbProxy = new Proxy({} as any, {
    get(target, prop) {
      if (typeof prop === 'string') {
        // 测试辅助方法实现
        switch (prop) {
          case '__getCallHistory':
            return (table?: string, method?: DbMethod) => {
              if (!table) {
                const allCalls: (CallRecord & { table: string })[] = []
                for (const [tableName, calls] of callHistory.entries()) {
                  allCalls.push(...calls.map(call => ({ ...call, table: tableName })))
                }
                return allCalls.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime())
              }

              const calls = callHistory.get(table) || []
              return method ? calls.filter(call => call.method === method) : calls
            }

          case '__clearCallHistory':
            return (table?: string) => {
              if (table) {
                callHistory.delete(table)
              } else {
                callHistory.clear()
                accessedTables.clear()
              }
            }

          case '__getLastCall':
            return (table: string, method: DbMethod) => {
              const calls = callHistory.get(table) || []
              const methodCalls = calls.filter(call => call.method === method)
              return methodCalls[methodCalls.length - 1]
            }

          case '__getCallCount':
            return (table: string, method: DbMethod) => {
              const calls = callHistory.get(table) || []
              return calls.filter(call => call.method === method).length
            }

          case '__mockReturnValue':
            return (table: string, method: DbMethod, value: any) => {
              mockReturnValues.set(`${table}.${method}`, { value, isAsync: false })
            }

          case '__mockResolvedValue':
            return (table: string, method: DbMethod, value: any) => {
              mockReturnValues.set(`${table}.${method}`, { value, isAsync: true })
            }

          case '__mockRejectedValue':
            return (table: string, method: DbMethod, error: any) => {
              mockReturnValues.set(`${table}.${method}`, { value: error, shouldThrow: true, isAsync: true })
            }

          case '__mockAdvanced':
            return (table: string, method: DbMethod, config: MockReturnConfig) => {
              mockReturnValues.set(`${table}.${method}`, { ...config })
            }

          case '__resetMocks':
            return (table?: string) => {
              if (table) {
                const keysToDelete = Array.from(mockReturnValues.keys()).filter(key => key.startsWith(`${table}.`))
                keysToDelete.forEach(key => mockReturnValues.delete(key))
              } else {
                mockReturnValues.clear()
              }
            }

          case '__getAccessedTables':
            return () => Array.from(accessedTables)

          case '__wasCalledWith':
            return (table: string, method: DbMethod, times?: number) => {
              const callCount = callHistory.get(table)?.filter(call => call.method === method).length || 0
              return times !== undefined ? callCount === times : callCount > 0
            }

          case '__wasCalledWithArgs':
            return (table: string, method: DbMethod, expectedArgs: any) => {
              const calls = callHistory.get(table) || []
              return calls.some(call =>
                call.method === method &&
                JSON.stringify(call.args) === JSON.stringify(expectedArgs)
              )
            }

          case '__createSnapshot':
            return () => {
              return JSON.stringify({
                callHistory: Array.from(callHistory.entries()),
                mockReturnValues: Array.from(mockReturnValues.entries()),
                accessedTables: Array.from(accessedTables)
              })
            }

          case '__restoreSnapshot':
            return (snapshot: string) => {
              try {
                const data = JSON.parse(snapshot)
                callHistory.clear()
                mockReturnValues.clear()
                accessedTables.clear()

                data.callHistory.forEach(([table, calls]: [string, any[]]) => {
                  callHistory.set(table, calls.map(call => ({
                    ...call,
                    timestamp: new Date(call.timestamp)
                  })))
                })

                data.mockReturnValues.forEach(([key, config]: [string, MockReturnConfig]) => {
                  mockReturnValues.set(key, config)
                })

                data.accessedTables.forEach((table: string) => {
                  accessedTables.add(table)
                })
              } catch (error) {
                throw new Error('无效的快照数据')
              }
            }

          case '__batchMock':
            return (configs: Record<string, MockReturnConfig>) => {
              Object.entries(configs).forEach(([key, config]) => {
                mockReturnValues.set(key, { ...config })
              })
            }

          case '__waitForAsyncOperations':
            return async (ms: number = 10) => {
              await new Promise(resolve => setTimeout(resolve, ms))
            }

          case '__verifyCallSequence':
            return (expectedSequence: Array<{ table: string; method: DbMethod }>) => {
              const allCalls: Array<{ table: string; method: DbMethod; timestamp: Date }> = []

              for (const [tableName, calls] of callHistory.entries()) {
                allCalls.push(...calls.map(call => ({
                  table: tableName,
                  method: call.method,
                  timestamp: call.timestamp
                })))
              }

              // 按时间戳排序
              allCalls.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime())

              if (allCalls.length < expectedSequence.length) {
                return false
              }

              // 检查序列是否匹配
              for (let i = 0; i < expectedSequence.length; i++) {
                const expected = expectedSequence[i]
                const actual = allCalls[i]

                if (actual.table !== expected.table || actual.method !== expected.method) {
                  return false
                }
              }

              return true
            }

          case '__getCallStatistics':
            return () => {
              let totalCalls = 0
              const tableStats: Record<string, number> = {}
              const methodStats: Record<string, number> = {}
              let earliest: Date | null = null
              let latest: Date | null = null

              for (const [tableName, calls] of callHistory.entries()) {
                tableStats[tableName] = calls.length
                totalCalls += calls.length

                calls.forEach(call => {
                  const methodKey = `${tableName}.${call.method}`
                  methodStats[methodKey] = (methodStats[methodKey] || 0) + 1

                  if (!earliest || call.timestamp < earliest) {
                    earliest = call.timestamp
                  }
                  if (!latest || call.timestamp > latest) {
                    latest = call.timestamp
                  }
                })
              }

              return {
                totalCalls,
                tableStats,
                methodStats,
                timeRange: earliest && latest ? { earliest, latest } : null
              }
            }
        }

        // 数据库表代理
        if (!target[prop]) {
          target[prop] = createTableProxy(prop)
        }
        return target[prop]
      }

      return target[prop]
    }
  })

  return dbProxy as MockPrismaClient
}
