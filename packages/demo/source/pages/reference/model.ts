import { defineSearch, searchField } from '@taicode/common-web/core'

import { todos } from '../../todos.service.js'

import type {
  RouteParams,
  SearchOf,
  WebRouteLoaderDefinition,
} from '@taicode/common-web/core'

export const referenceRoutePath = '/reference/:section?'
export type ReferenceRoutePath = typeof referenceRoutePath
export type ReferenceParams = RouteParams<ReferenceRoutePath>

export const referenceSections = ['overview', 'params', 'search', 'data', 'core'] as const
export type ReferenceSection = (typeof referenceSections)[number]

/** 节点自己声明的 search：默认值不写进 URL，未知键直接丢弃 */
export const referenceSearch = defineSearch({
  view: searchField.enum(['cards', 'json'], { default: 'cards' }),
  q: searchField.string({ optional: true, trim: true }),
  limit: searchField.number({ default: 3, integer: true, min: 1, max: 6 }),
})
export type ReferenceSearch = SearchOf<typeof referenceSearch>

export interface ReferenceData {
  readonly section: string
  readonly loadedAt: string
  readonly total: number
  readonly open: number
  readonly latest: readonly string[]
}

/** loader 声明自己用的 service；返回值直接成为组件的 `data` prop */
export const referenceLoader: WebRouteLoaderDefinition<
  readonly [typeof todos],
  ReferenceData,
  ReferenceParams,
  ReferenceSearch
> = {
  uses: [todos],
  load: ({ params, services }) => {
    const items = services.todos.snapshot()
    return {
      section: params.section ?? 'overview',
      loadedAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      total: items.length,
      open: items.filter((item) => !item.done).length,
      latest: items.slice(0, 3).map((item) => item.title),
    }
  },
}
