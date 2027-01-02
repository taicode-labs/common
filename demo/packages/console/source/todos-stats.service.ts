import { StatefulService, defineService } from '@taicode/common-web/core'

import { todos } from './todos.service.js'

import type { Todo } from './todos.service.js'
import type { StateSource } from '@taicode/common-web/core'

export interface TodosStats {
  readonly total: number
  readonly open: number
  readonly done: number
  readonly byTag: Readonly<Record<string, number>>
}

/** 由任务列表折出来的统计；不持有自己的状态，完全跟随 todos */
function computeStats(items: readonly Todo[]): TodosStats {
  let open = 0
  const byTag: Record<string, number> = {}
  for (const item of items) {
    if (!item.done) open += 1
    for (const tag of item.tags ?? []) {
      byTag[tag] = (byTag[tag] ?? 0) + 1
    }
  }
  return { total: items.length, open, done: items.length - open, byTag }
}

/**
 * 派生 service：自己不保存状态，`follow(todos)` 把来源的变化转成自己的通知。
 *
 * 「两个 service 之间怎么同步」的答案就是 `follow`：来源只订阅一次，`dispose` 统一解绑；
 * 页面照常 `useServiceState(stats)`，不需要知道它是派生的。
 */
export class TodosStatsService extends StatefulService<TodosStats> {
  /** 实验台观测：实例创建时刻；它不依赖 labReady，却被 labReady 的 init 拖后 */
  readonly createdAt = Date.now()

  constructor(private readonly source: StateSource<readonly Todo[]>) {
    super()
    this.follow(source)
  }

  protected build(): TodosStats {
    return computeStats(this.source.snapshot())
  }
}

export const todosStats = defineService({
  name: 'todosStats',
  uses: [todos],
  create: ({ services }) => new TodosStatsService(services.todos),
})