import { defineService, StatefulService } from '@taicode/common-web/core'

import { http } from './http.client.js'

import type { ToastController } from '@taicode/common-web/core'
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
export class TodosService extends StatefulService<readonly Todo[]> {
  private items: readonly Todo[] = []
  /** 供「关于」页展示：client 是 service 的依赖，页面看不到 client */
  readonly apiBaseUrl: string

  constructor(private readonly http: HttpClient, private readonly toaster: ToastController) {
    super()
    this.apiBaseUrl = http.baseUrl
  }

  async init(): Promise<void> {
    this.items = await this.http.get<Todo[]>('/api/todos')
    this.emit()
  }

  protected build(): readonly Todo[] {
    return this.items
  }

  async add(title: string): Promise<void> {
    this.items = [...this.items, {
      id: crypto.randomUUID(),
      title,
      done: false,
      createdAt: new Date().toISOString(),
      tags: [],
      starred: false,
    }]
    this.emit()
    // 非 React 的 service 从 ctx 拿到的是与 useCore().toaster 同一个实例
    this.toaster.info(`已添加：${title}`)
    await this.persist()
  }

  async toggle(id: string): Promise<void> {
    this.items = this.items.map((item) => (item.id === id ? { ...item, done: !item.done } : item))
    this.emit()
    await this.persist()
  }

  async remove(id: string): Promise<void> {
    this.items = this.items.filter((item) => item.id !== id)
    this.emit()
    await this.persist()
  }

  private async persist(): Promise<void> {
    await this.http.post('/api/todos', this.items)
  }
}

export const todos = defineService({
  name: 'todos',
  uses: [http],
  create: ({ clients, toaster }) => new TodosService(clients.http, toaster),
  init: (service) => service.init(),
})
