import { defineSearch, searchField } from '@taicode/common-web/core'

import { labReady } from '../../lab-ready.service.js'
import { todos } from '../../todos.service.js'
import { todosStats } from '../../todos-stats.service.js'

import type { TodosStats } from '../../todos-stats.service.js'
import type { RouteParams, SearchOf, WebRouteLoaderDefinition } from '@taicode/common-web/core'

/** 实验台全路径；节点挂在 `/lab` 分组下，自己只写相对路径 */
export const labRoutePath = '/lab/:scope'
export const labLeafPath = 'leaf/:id'
export const labGoPath = '/lab-go/:scope'

export type LabPath = ':scope'
export type LabParams = RouteParams<LabPath>

/**
 * loader 观测点：`labReady` 在 init 里故意等 800ms，
 * 这份数据记录 loader 执行时它到底完成了没有。
 */
export interface LabProbeData {
  readonly ready: boolean
  readonly settledAt: number | undefined
  readonly loaderAt: number
  readonly stats: TodosStats
}

export const labProbeLoader: WebRouteLoaderDefinition<
  readonly [typeof labReady, typeof todosStats],
  LabProbeData,
  LabParams
> = {
  uses: [labReady, todosStats],
  load: ({ services }) => ({
    ready: services.labReady.snapshot().ready,
    settledAt: services.labReady.snapshot().settledAt,
    loaderAt: Date.now(),
    stats: services.todosStats.snapshot(),
  }),
}

/** 叶子节点自己的 search：`fail=true` 让本节点的 loader 抛错 */
export const labLeafSearch = defineSearch({
  fail: searchField.boolean({ default: false }),
})
export type LabLeafSearch = SearchOf<typeof labLeafSearch>

export type LabLeafPath = typeof labLeafPath
export type LabLeafParams = RouteParams<LabLeafPath>

export interface LabLeafData {
  readonly id: string
  readonly seenAt: string
}

export const labLeafLoader: WebRouteLoaderDefinition<
  readonly [typeof todos],
  LabLeafData,
  LabLeafParams,
  LabLeafSearch
> = {
  uses: [todos],
  load: ({ params, search, services }) => {
    if (search.fail) {
      throw new Error('leaf loader 故意失败：search.fail = true')
    }
    return {
      id: params.id,
      seenAt: `${new Date().toLocaleTimeString('zh-CN', { hour12: false })} · ${services.todos.snapshot().length} 条任务`,
    }
  },
}