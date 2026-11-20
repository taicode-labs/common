import { z } from 'zod'

import { created, defineRouter } from '../output/index.js'

import { settings } from './units/settings.ts'
import { todoService } from './units/todo-service.ts'

const todoSchema = z.object({
  id: z.string(),
  title: z.string(),
  done: z.boolean(),
  createdAt: z.string(),
})

/**
 * 路由尝到的 ctx 只含 `uses` 里声明过的键（没有 stores / env：路由只能穿过 service）。
 *
 * `/health` 是框架系统路由（遍历各 service 的 `health()`），demo 的业务健康检查因此挂在
 * `/demo/health`，避免与框架路由冲突。
 */
export const healthRoute = defineRouter({
  method: 'GET',
  path: '/demo/health',
  operationId: 'getDemoHealth',
  summary: '健康检查（store 的 init 是否已执行）',
  tags: ['system'],
  access: 'public',
  uses: [todoService] as const,
  response: z.object({
    service: z.string(),
    storeConnected: z.boolean(),
    uptimeSeconds: z.number(),
  }),
  handler: (_request, ctx) => {
     return ctx.services.todo.health()
  },
})

export const settingsRoute = defineRouter({
  method: 'GET',
  path: '/settings',
  operationId: 'getSettings',
  summary: '当前配置（每次重跑 revision +1）',
  tags: ['system'],
  access: 'public',
  uses: [settings] as const,
  response: z.object({
    greeting: z.string(),
    pageSize: z.number(),
    profileServiceUrl: z.string(),
    revision: z.number(),
  }),
  handler: (_request, ctx) => ctx.configs.settings,
})

export const listTodosRoute = defineRouter({
  method: 'GET',
  path: '/todos',
  operationId: 'listTodos',
  summary: '列出待办（limit 缺省取 config 里的 pageSize）',
  tags: ['todos'],
  access: 'public',
  uses: [todoService] as const,
  request: {
    query: z.object({
      limit: z.coerce.number().int().min(1).max(50).optional(),
    }),
  },
  response: z.array(todoSchema),
  handler: (request, ctx) => ctx.services.todo.list(request.query.limit),
})

export const createTodoRoute = defineRouter({
  method: 'POST',
  path: '/todos',
  operationId: 'createTodo',
  summary: '创建待办（201）',
  tags: ['todos'],
  // 角色只写 key：元数据在 defineServer({ roles }) 里声明一次
  access: { roles: ['demo.user'] },
  uses: [todoService] as const,
  request: {
    // 刻意只限长度：空标题留给 service 抛 UserError，才能看到「模块自己翻译错误」
    body: z.object({ title: z.string().max(80) }),
  },
  response: todoSchema,
  handler: (request, ctx) => created(ctx.services.todo.add(request.body.title)),
})

export const completeTodoRoute = defineRouter({
  method: 'POST',
  path: '/todos/:id/complete',
  operationId: 'completeTodo',
  summary: '把待办标记为完成',
  tags: ['todos'],
  access: { roles: ['demo.user'] },
  uses: [todoService] as const,
  request: { params: z.object({ id: z.string() }) },
  response: todoSchema,
  handler: (request, ctx) => ctx.services.todo.complete(request.params.id),
})

export const removeTodoRoute = defineRouter({
  method: 'DELETE',
  path: '/todos/:id',
  operationId: 'removeTodo',
  summary: '删除待办',
  tags: ['todos'],
  access: { roles: ['demo.user'] },
  uses: [todoService] as const,
  request: { params: z.object({ id: z.string() }) },
  response: z.object({ removed: z.boolean() }),
  handler: (request, ctx) => {
    ctx.services.todo.remove(request.params.id)
    return { removed: true }
  },
})

export const helloRoute = defineRouter({
  method: 'GET',
  path: '/hello/:name',
  operationId: 'sayHello',
  summary: '打招呼（config + client；name=boom 触发下游错误）',
  tags: ['greeting'],
  access: 'public',
  uses: [todoService] as const,
  request: { params: z.object({ name: z.string().min(1) }) },
  response: z.object({
    message: z.string(),
    profile: z.object({ name: z.string(), level: z.number() }),
  }),
  handler: (request, ctx) => ctx.services.todo.greet(request.params.name),
})
