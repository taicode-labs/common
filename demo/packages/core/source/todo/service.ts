import { randomUUID } from 'node:crypto'

import { UserError } from '@taicode/common-base'
import { defineService } from '@taicode/common-core'

import { memoryStore } from './store.js'
import { profileClient } from '../profile/client.js'
import { settings } from '../settings/config.js'

import type { Todo } from './store.js'
import type { Profile } from '../profile/client.js'

export interface Health {
  readonly service: string
  readonly storeConnected: boolean
  readonly uptimeSeconds: number
}

export interface Greeting {
  readonly message: string
  readonly profile: Profile
}

/**
 * service 层：业务单元，可引用 store / config / client / 更早声明的 service。
 *
 * `ctx.configs.settings` / `ctx.stores.memory` 都是**活引用**：在方法里读，读到的是当前值，
 * 而不是 `create` 那一刻的快照。
 */
export const todoService = defineService({
  name: 'todo',
  uses: [memoryStore, settings, profileClient] as const,
  create(ctx) {
    const { memory } = ctx.stores
    const current = ctx.configs.settings
    const { profile } = ctx.clients

    return {
      async health(): Promise<boolean> {
        return memory.connected
      },
      getHealth(): Health {
        return {
          service: 'todo-demo',
          storeConnected: memory.connected,
          uptimeSeconds: Math.round(process.uptime()),
        }
      },
      list(limit?: number): Todo[] {
        return [...memory.todos.values()].slice(0, limit ?? current.pageSize)
      },
      add(title: string): Todo {
        const todo: Todo = { id: randomUUID(), title: title.trim(), done: false, createdAt: new Date().toISOString() }
        if (todo.title === '') {
          // 业务校验失败是「用户错误」：本单元抛出，响应层映射成 400
          throw new UserError('TODO_TITLE_REQUIRED', { title }, '待办标题不能为空')
        }
        memory.todos.set(todo.id, todo)
        return todo
      },
      complete(id: string): Todo {
        const todo = memory.todos.get(id)
        if (todo === undefined) {
          throw new UserError('TODO_NOT_FOUND', { id }, '待办不存在')
        }
        const completed: Todo = { ...todo, done: true }
        memory.todos.set(id, completed)
        return completed
      },
      remove(id: string): void {
        if (!memory.todos.delete(id)) {
          throw new UserError('TODO_NOT_FOUND', { id }, '待办不存在')
        }
      },
      async greet(name: string): Promise<Greeting> {
        const userProfile = await profile.fetchProfile(name)
        return { message: `${current.greeting}，${userProfile.name}`, profile: userProfile }
      },
    }
  },
})
