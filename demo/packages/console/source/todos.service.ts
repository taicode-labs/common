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
  readonly apiBaseUrl: string

  constructor(private readonly http: HttpClient, private readonly toaster: ToastController) {
    super()
    this.apiBaseUrl = http.baseUrl
  }

  async init(): Promise<void> {
    this.items = await this.http.list()
    this.emit()
  }

  protected build(): readonly Todo[] {
    return this.items
  }

  async add(title: string): Promise<void> {
    const created = await this.http.create(title)
    this.items = [...this.items, created]
    this.emit()
    this.toaster.info(`已添加：${title}`)
  }

  async complete(id: string): Promise<void> {
    const completed = await this.http.complete(id)
    this.items = this.items.map((item) => (item.id === id ? completed : item))
    this.emit()
  }

  async remove(id: string): Promise<void> {
    await this.http.remove(id)
    this.items = this.items.filter((item) => item.id !== id)
    this.emit()
  }
}

export const todos = defineService({
  name: 'todos',
  uses: [http],
  create: ({ clients, toaster }) => new TodosService(clients.http, toaster),
  init: (service) => service.init(),
})
