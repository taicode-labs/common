import { useMemo } from 'react'

import { createFuzzySearch } from '../../utils/fuzzy/index.js'

export interface SearchableOptionsConfig<T> {
  readonly options: readonly T[]
  readonly query: string
  readonly getFields: (item: T) => readonly string[]
  readonly maxVisibleOptions: number
}

export interface SearchableOptionsResult<T> {
  readonly matched: readonly T[]
  readonly visible: readonly T[]
  readonly hiddenCount: number
}

/** 单选与多选共用的本地模糊搜索和渲染上限。 */
export function useSearchableOptions<T>(config: SearchableOptionsConfig<T>): SearchableOptionsResult<T> {
  const { options, query, getFields, maxVisibleOptions } = config
  const search = useMemo(
    () => createFuzzySearch(options.map((item) => {
      const fields = getFields(item)
      return { item, text: fields.join(' '), fields }
    })),
    [getFields, options],
  )
  const matched = query.trim() === '' ? options : search(query)
  const visible = matched.slice(0, maxVisibleOptions)

  return {
    matched,
    visible,
    hiddenCount: matched.length - visible.length,
  }
}
