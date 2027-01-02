import { describe, expect, it } from 'vitest'

import { createTestServer, refreshConfig } from '@taicode/common-server'

import { server } from './server.ts'
import { DEMO_DURATION_HEADER } from './request-timing/plugin.ts'

/**
 * demo 的单测示例：**用 `createTestServer` 跑生产同一条装配**。
 *
 * 这里不另建 app、不 mock 任何单元：`createTestServer(server)` 装配的就是 `main.ts` 启动的
 * 同一份 `server` 定义，只是改用 `app.inject()` 发请求、不监听端口。
 *
 * 四个入口覆盖了测试最常需要的四件事：
 *
 * - `inject()`：请求走完整链路（schema 校验 → handler → 信封 → 错误映射）；
 * - `reset()`：用例之间清数据，实例与连接不变；
 * - `reprovision()`：需要干净内存态（限流桶、缓存）时重新装配；
 * - `refreshConfig()`：立刻重跑 config，断言活视图的新值。
 */
describe('Todo Demo · 单测入口', () => {
  it('装配 → inject → 读各层视图', async () => {
    const ts = await createTestServer(server)

    try {
      expect(ts.app.server.listening).toBe(false)
      expect(ts.env.ENV).toBe('test')

      const health = await ts.app.inject({ method: 'GET', url: '/demo/health/get' })
      expect(health.statusCode).toBe(200)
      expect(health.json()).toMatchObject({ status: 'SUCCESS', data: { service: 'todo-demo', storeConnected: true } })

      const created = await ts.app.inject({ method: 'POST', url: '/todos/create', headers: { authorization: 'Bearer demo-token' }, payload: { title: '写一条 demo 测试' } })
      expect(created.statusCode).toBe(201)
      const todo = created.json().data as { id: string; title: string; done: boolean }
      expect(todo).toMatchObject({ title: '写一条 demo 测试', done: false })

      // 视图中看到的就是请求里操作的那份实例
      expect(ts.stores.memory.todos.get(todo.id)).toMatchObject({ title: '写一条 demo 测试' })
      // 两条来自 store seeds 基线，一条是刚创建的
      expect(ts.services.todo.list()).toHaveLength(3)

      const list = await ts.app.inject({ method: 'GET', url: '/todos/list' })
      const data = list.json().data as { id: string; done: boolean }[]
      expect(data).toHaveLength(3)
      expect(data).toContainEqual(expect.objectContaining({ id: todo.id, done: false }))
    } finally {
      await ts.app.close()
    }

    // 关闭后 dispose 已执行
    expect(ts.stores.memory.connected).toBe(false)
  })

  it('错误契约：service 自己抛的 UserError 映射成 400', async () => {
    const ts = await createTestServer(server)

    try {
      const response = await ts.app.inject({ method: 'POST', url: '/todos/create', headers: { authorization: 'Bearer demo-token' }, payload: { title: '' } })

      expect(response.statusCode).toBe(400)
      expect(response.json()).toEqual({ status: 'TODO_TITLE_REQUIRED', message: '待办标题不能为空', data: null })
    } finally {
      await ts.app.close()
    }
  })

  it('reset 回到基线：用例新增的行消失，样本数据仍在', async () => {
    const ts = await createTestServer(server)

    try {
      ts.services.todo.add('会被 reset 清掉')
      expect(ts.services.todo.list()).toHaveLength(3)

      await ts.reset()

      const titles = ts.services.todo.list().map((todo) => todo.title)
      expect(titles).toEqual(['买牛奶', '写文档'])
      expect(ts.stores.memory.connected).toBe(true)
    } finally {
      await ts.app.close()
    }
  })

  it('store seeds：装配完成即有基线数据，顺序确定', async () => {
    const ts = await createTestServer(server)

    try {
      expect(ts.services.todo.list().map(({ id, title, done }) => ({ id, title, done }))).toEqual([
        { id: 'seed-milk', title: '买牛奶', done: false },
        { id: 'seed-docs', title: '写文档', done: true },
      ])
    } finally {
      await ts.app.close()
    }
  })

  it('reprovision 换一份干净内存态：旧实例已关闭', async () => {
    const first = await createTestServer(server)
    first.services.todo.add('旧实例的数据')

    const second = await first.reprovision()

    try {
      expect(second).not.toBe(first)
      expect(first.stores.memory.connected).toBe(false)
      expect(second.stores.memory.connected).toBe(true)
      // 重新装配会重放 store seeds：新实例看到的是基线，而不是旧实例留下的数据
      expect(second.services.todo.list().map((todo) => todo.title)).toEqual(['买牛奶', '写文档'])
    } finally {
      await second.app.close()
    }
  })

  it('plugin：装饰器挂到 app，钩子给每条响应加耗时 header', async () => {
    const ts = await createTestServer(server)

    try {
      // app.decorate 的值在测试拿到的就是生产那个实例上的值
      expect(ts.app.demoStartedAt).toBeGreaterThan(0)

      const health = await ts.app.inject({ method: 'GET', url: '/demo/health/get' })
      expect(health.statusCode).toBe(200)
      // onSend 钩子对每条响应生效（含错误响应）
      expect(health.headers[DEMO_DURATION_HEADER]).toMatch(/^\d+$/)

      const missing = await ts.app.inject({ method: 'GET', url: '/not-exist' })
      expect(missing.statusCode).toBe(404)
      expect(missing.headers[DEMO_DURATION_HEADER]).toMatch(/^\d+$/)
    } finally {
      await ts.app.close()
    }
  })

  it('refreshConfig 让配置活视图立即更新', async () => {
    const ts = await createTestServer(server)

    try {
      const before = ts.configs.settings.revision

      await refreshConfig(ts.app)

      expect(ts.configs.settings.revision).toBe(before + 1)
      const response = await ts.app.inject({ method: 'GET', url: '/settings/get' })
      expect(response.json()).toMatchObject({ data: { revision: before + 1 } })
    } finally {
      await ts.app.close()
    }
  })
})
