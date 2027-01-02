import { defineCommand, defineOperation } from '@taicode/common-command'
import {
  appIdentity,
  memoryStore,
  profileClient,
  settings,
  todoService,
} from '@taicode/demo-core'
import { z } from 'zod'

const todoIdInput = z.object({
  todoId: z.string().min(1),
})

/** CLI 适配器：按自身需要组合业务单元，不启动 HTTP、不复制业务逻辑。 */
export const demoCommand = defineCommand({
  manifest: {
    identity: appIdentity,
  },
  modules: {
    stores: [memoryStore],
    configs: [settings],
    clients: [profileClient],
    services: [todoService],
    commands: [
      defineOperation({
        name: 'database migrate',
        summary: '初始化演示数据（当前 demo 使用进程内存储，无持久化 schema）',
        uses: [todoService] as const,
        input: z.object({}),
        behavior: {
          runSeeds: true,
          mutates: true,
          confirm: '确认执行演示数据初始化？',
        },
        run: (context) => ({
          storage: 'memory',
          seededTodos: context.services.todo.list().length,
        }),
      }),
      defineOperation({
        name: 'list',
        summary: '列出待办',
        uses: [todoService] as const,
        input: z.object({
          limit: z.coerce.number().int().min(1).max(50).optional(),
        }),
        options: [{
          key: 'limit',
          flags: '--limit <count>',
          description: '最多显示条数',
        }],
        behavior: { runSeeds: true },
        run: (context, input) => context.services.todo.list(input.limit),
      }),
      defineOperation({
        name: 'create',
        summary: '创建一条待办',
        uses: [todoService] as const,
        positionals: [{
          name: 'title',
          description: '待办标题',
          required: true,
        }],
        input: z.object({
          title: z.string().trim().min(1, '待办标题不能为空'),
        }),
        behavior: { runSeeds: true, mutates: true },
        run: (context, input) => context.services.todo.add(input.title),
      }),
      defineOperation({
        name: 'complete',
        summary: '完成一条待办',
        uses: [todoService] as const,
        positionals: [{
          name: 'todoId',
          description: '待办 ID',
          required: true,
        }],
        input: todoIdInput,
        behavior: {
          runSeeds: true,
          mutates: true,
          confirm: '确认完成该待办？',
        },
        run: (context, input) => context.services.todo.complete(input.todoId),
      }),
      defineOperation({
        name: 'remove',
        summary: '删除一条待办',
        uses: [todoService] as const,
        positionals: [{
          name: 'todoId',
          description: '待办 ID',
          required: true,
        }],
        input: todoIdInput,
        behavior: {
          runSeeds: true,
          mutates: true,
          destructive: true,
          confirm: '确认删除该待办？',
        },
        run: (context, input) => {
          context.services.todo.remove(input.todoId)
          return { removed: true, todoId: input.todoId }
        },
      }),
    ],
  },
})
