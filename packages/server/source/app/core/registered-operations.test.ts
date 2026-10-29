import { describe, expect, it } from 'vitest'

import { defineServer, generateOpenApi, startServer } from '../entries.js'
import { createContextMiddleware } from '../middleware/context.js'
import { readRegisteredOperations, toPermissionOperations } from './permission-operations.js'

import type { OpenApiDocument } from '../types.js'
import type { FastifyInstance, FastifySchema } from 'fastify'

/**
 * 路由注册表 + swagger 时序。
 *
 * 关键点：自定义 `middlewares`（**不含 cors**）时，swagger 插件体也必须在任何路由注册之前执行完
 * （`registerOpenApi` 内 `await app.after()`），路由注册表同样非空——两者都不依赖「恰好有 cors
 * 顺带冲刷队列」这种隐式巧合。
 */

const listWidgetSchema = {
  operationId: 'listWidget',
  summary: 'List widgets',
  tags: ['Widget'],
} as unknown as FastifySchema

/** 未声明 `operationId` 的路由（回落 url，且不进权限目录） */
const plainSchema = {} as unknown as FastifySchema

function createServer() {
  return defineServer({
    app: { service: 'registry', title: 'Registry', version: '1.0.0' },
    resources: () => ({}),
    config: () => ({}),
    services: () => ({}),
    // 自定义中间件：只有 context，**没有 cors**（不得靠 cors 冲刷 swagger 队列）
    middlewares: () => [createContextMiddleware()],
    routers: (ctx) => {
      ctx.app.get('/widget/list', { schema: listWidgetSchema }, () => ({ items: [] }))
      ctx.app.post('/widget/plain', { schema: plainSchema }, () => ({ ok: true }))
    },
  })
}

describe('路由注册表', () => {
  it('自定义 middlewares（无 cors）时，注册表非空且能拿到 operationId', async () => {
    const app: FastifyInstance = await startServer(createServer(), { listen: false })

    try {
      const operations = readRegisteredOperations(app)
      expect(operations.length).toBeGreaterThan(0)

      const listWidget = operations.find((entry) => entry.url === '/widget/list')
      expect(listWidget).toMatchObject({ method: 'GET', url: '/widget/list', operationId: 'listWidget' })
      // Fastify 为 GET 自动生成的 HEAD 路由不进注册表（与 swagger 同口径）
      expect(operations.some((entry) => entry.method === 'HEAD')).toBe(false)

      // 权限目录：业务操作在场，且未声明 operationId 的路由不进目录
      // （框架内置系统路由也会出现在目录里，故用 arrayContaining 而非整体相等）
      const permissionOperations = toPermissionOperations(operations)
      expect(permissionOperations).toEqual(
        expect.arrayContaining([
          { operation: 'listWidget', summary: 'List widgets', description: '', tags: ['Widget'] },
        ]),
      )
      expect(permissionOperations.map((entry) => entry.operation)).not.toContain('/widget/plain')
    } finally {
      await app.close()
    }
  })

  it('自定义 middlewares（无 cors）时，swagger 文档仍包含已注册路由（确定性冲刷）', async () => {
    const spec = (await generateOpenApi(createServer())) as unknown as OpenApiDocument
    const paths = (spec as unknown as { paths?: Record<string, unknown> }).paths ?? {}

    expect(Object.keys(paths)).toEqual(expect.arrayContaining(['/widget/list', '/widget/plain']))
  })
})
