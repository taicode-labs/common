import { defineClient } from '@taicode/common-web/core'

import { client } from './clients/demo/client.gen.js'
import {
  completeTodo,
  createTodo,
  listTodo,
  removeTodo,
} from './clients/demo/index.js'

import type { FetchLike } from '@taicode/common-web/core'
import type { AppEnv } from './env.js'

export interface TodoDto {
  readonly id: string
  readonly title: string
  readonly done: boolean
  readonly createdAt: string
}

export interface HttpClient {
  readonly baseUrl: string
  list(): Promise<TodoDto[]>
  create(title: string): Promise<TodoDto>
  complete(todoId: string): Promise<TodoDto>
  remove(todoId: string): Promise<void>
}

function createHttpClient(baseUrl: string, fetch: FetchLike): HttpClient {
  client.setConfig({
    baseUrl,
    fetch: fetch as typeof globalThis.fetch,
    headers: {
      Authorization: 'Bearer demo-token',
    },
  })

  return {
    baseUrl,
    async list() {
      const response = await listTodo({ throwOnError: true })
      return response.data.data
    },
    async create(title) {
      const response = await createTodo({
        body: { title },
        throwOnError: true,
      })
      return response.data.data
    },
    async complete(todoId) {
      const response = await completeTodo({
        path: { todoId },
        throwOnError: true,
      })
      return response.data.data
    },
    async remove(todoId) {
      await removeTodo({
        path: { todoId },
        throwOnError: true,
      })
    },
  }
}

/** client 模块是页面与生成式 API SDK 之间的薄适配层。 */
export const http = defineClient<'http', HttpClient, [], AppEnv>({
  name: 'http',
  create: ({ env, fetch }) => createHttpClient(env.apiBaseUrl, fetch),
})
