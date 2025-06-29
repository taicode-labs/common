import { describe, it, expect, beforeEach } from 'vitest'
import { mockPrismaClient } from './prismaClient'

describe('mockPrismaClient', () => {
  let db: ReturnType<typeof mockPrismaClient>

  beforeEach(() => {
    db = mockPrismaClient()
  })

  it('应支持 mockResolvedValue 并记录调用', async () => {
    db.__mockResolvedValue('user', 'findMany', [{ id: 1, name: '张三' }])
    const users = await db.user.findMany()
    expect(users).toEqual([{ id: 1, name: '张三' }])
    expect(db.__getCallCount('user', 'findMany')).toBe(1)
    const lastCall = db.__getLastCall('user', 'findMany')
    expect(lastCall?.args).toEqual([])
    expect(lastCall?.returnValue).toEqual([{ id: 1, name: '张三' }])
  })

  it('应支持 mockRejectedValue 并捕获异常', async () => {
    db.__mockRejectedValue('user', 'create', new Error('创建失败'))
    await expect(db.user.create({ data: { name: '李四' } })).rejects.toThrow('创建失败')
    expect(db.__getCallCount('user', 'create')).toBe(1)
    const lastCall = db.__getLastCall('user', 'create')
    expect(lastCall?.isError).toBe(true)
    expect(lastCall?.error).toBeInstanceOf(Error)
  })

  it('应支持 mockReturnValue 返回同步值', async () => {
    db.__mockReturnValue('post', 'count', 5)
    const count = await db.post.count()
    expect(count).toBe(5)
  })

  it('应支持 __getCallHistory 和 __clearCallHistory', async () => {
    db.__mockResolvedValue('user', 'findMany', [])
    await db.user.findMany()
    await db.user.findMany({ where: { id: 1 } })
    expect(db.__getCallHistory('user', 'findMany').length).toBe(2)
    db.__clearCallHistory('user')
    expect(db.__getCallHistory('user', 'findMany').length).toBe(0)
  })

  it('应支持 __resetMocks', async () => {
    db.__mockReturnValue('user', 'count', 10)
    await db.user.count()
    db.__resetMocks('user')
    const count = await db.user.count()
    expect(count).toBe(0) // 恢复为默认值
  })

  it('应支持 __batchMock 批量设置', async () => {
    db.__batchMock({
      'user.findMany': { value: [{ id: 1 }], isAsync: true },
      'post.create': { value: { id: 2 }, isAsync: true }
    })
    expect(await db.user.findMany()).toEqual([{ id: 1 }])
    expect(await db.post.create({ data: { title: 't' } })).toEqual({ id: 2 })
  })

  it('应支持 __createSnapshot 和 __restoreSnapshot', async () => {
    db.__mockReturnValue('user', 'count', 7)
    await db.user.count()
    const snapshot = db.__createSnapshot()
    db.__mockReturnValue('user', 'count', 1)
    await db.user.count()
    db.__restoreSnapshot(snapshot)
    expect(await db.user.count()).toBe(7)
  })

  it('应支持 __wasCalledWith 和 __wasCalledWithArgs', async () => {
    db.__mockResolvedValue('user', 'findUnique', { id: 1 })
    await db.user.findUnique({ where: { id: 1 } })
    expect(db.__wasCalledWith('user', 'findUnique')).toBe(true)
    expect(db.__wasCalledWithArgs('user', 'findUnique', [{ where: { id: 1 } }])).toBe(true)
  })

  it('应支持 __verifyCallSequence', async () => {
    db.__mockResolvedValue('user', 'findUnique', { id: 1 })
    db.__mockResolvedValue('post', 'create', { id: 2 })
    await db.user.findUnique({ where: { id: 1 } })
    await db.post.create({ data: { title: 't' } })
    expect(db.__verifyCallSequence([
      { table: 'user', method: 'findUnique' },
      { table: 'post', method: 'create' }
    ])).toBe(true)
  })

  it('应支持 __getCallStatistics', async () => {
    db.__mockResolvedValue('user', 'findMany', [])
    db.__mockResolvedValue('post', 'count', 3)
    await db.user.findMany()
    await db.post.count()
    const stats = db.__getCallStatistics()
    expect(stats.totalCalls).toBe(2)
    expect(stats.tableStats.user).toBe(1)
    expect(stats.tableStats.post).toBe(1)
    expect(stats.methodStats['user.findMany']).toBe(1)
    expect(stats.methodStats['post.count']).toBe(1)
    expect(stats.timeRange).not.toBeNull()
  })
})
