import { defineWebModule } from '@taicode/common-web/module'

import { http } from './http.client.js'

import type { HttpClient } from './http.client.js'

export interface Todo {
  readonly id: string
  readonly title: string
  readonly done: boolean
  /** 旧数据可能没有增量字段，页面按缺失处理 */
  readonly createdAt?: string
  readonly tags?: readonly string[]
  readonly starred?: boolean
}

/**
 * 业务状态与读写都收在 service 里；组件只通过 subscribe / snapshot 订阅，
 * 不经过任何容器查找。
 */
export class TodosService {
  private items: readonly Todo[] = []
  private readonly listeners = new Set<() => void>()
  /** 供「关于」页展示：client 是 service 的依赖，页面看不到 client */
  readonly apiBaseUrl: string

  constructor(private readonly http: HttpClient) {
    this.apiBaseUrl = http.baseUrl
  }

  async init(): Promise<void> {
    this.items = await this.http.get<Todo[]>('/api/todos')
    this.notify()
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  snapshot = (): readonly Todo[] => this.items

  async add(title: string): Promise<void> {
    this.items = [...this.items, {
      id: crypto.randomUUID(),
      title,
      done: false,
      createdAt: new Date().toISOString(),
      tags: [],
      starred: false,
    }]
    this.notify()
    await this.persist()
  }

  async toggle(id: string): Promise<void> {
    this.items = this.items.map((item) => (item.id === id ? { ...item, done: !item.done } : item))
    this.notify()
    await this.persist()
  }

  async remove(id: string): Promise<void> {
    this.items = this.items.filter((item) => item.id !== id)
    this.notify()
    await this.persist()
  }

  private notify(): void {
    for (const listener of this.listeners) listener()
  }

  private async persist(): Promise<void> {
    await this.http.post('/api/todos', this.items)
  }
}

export const todos = defineWebModule('service', {
  name: 'todos',
  uses: [http],
  create: ({ clients }) => new TodosService(clients.http),
  init: (service) => service.init(),
})
