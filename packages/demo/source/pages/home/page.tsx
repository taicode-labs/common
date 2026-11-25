import { useState } from 'react'

import {
  FilterBar,
  createDateFilterField,
  createDateRangeFilterField,
  createMultiSelectFilterField,
  createSelectFilterField,
  createSortFilterField,
  createSwitchFilterField,
  createTextFilterField,
} from '@taicode/common-web/components/filter-bar'
import { defineWebModule, useServiceState } from '@taicode/common-web/core'

import { todos } from '../../todos.service.js'
import { useDraft } from './use-draft.js'

import type {
  DateRangeValue,
  FilterFieldDef,
  SelectOption,
  SortValue,
} from '@taicode/common-web/components/filter-bar'
import type { TodosService } from '../../todos.service.js'
import type { FormEvent, ReactElement } from 'react'

type Status = 'open' | 'done'

const statusOptions: ReadonlyArray<SelectOption<Status>> = [
  { value: 'open', label: '未完成' },
  { value: 'done', label: '已完成' },
]

const tagOptions = [
  { value: 'kernel', label: '内核' },
  { value: 'service', label: '服务' },
  { value: 'page', label: '页面' },
  { value: 'docs', label: '文档' },
] as const

type Tag = (typeof tagOptions)[number]['value']
type SortKey = 'createdAt' | 'title'

const sortOptions: ReadonlyArray<SelectOption<SortKey>> = [
  { value: 'createdAt', label: '创建时间' },
  { value: 'title', label: '标题' },
]

function tagLabel(value: string): string {
  return tagOptions.find((option) => option.value === value)?.label ?? value
}

function toDayKey(value: Date): string {
  const month = String(value.getMonth() + 1).padStart(2, '0')
  const day = String(value.getDate()).padStart(2, '0')
  return `${value.getFullYear()}-${month}-${day}`
}

function displayDate(value: string | undefined): string {
  return value === undefined ? '无日期' : toDayKey(new Date(value))
}

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

/** page 模块把 service 闭包在组件里；组件自己处理渲染，不再向下查找 */
export function createHomePage(service: TodosService): () => ReactElement {
  return function HomePage(): ReactElement {
    const items = useServiceState(service)
    const draft = useDraft('')
    const [keyword, setKeyword] = useState('')
    const [sort, setSort] = useState<SortValue<SortKey> | undefined>({ key: 'createdAt', direction: 'desc' })
    const [status, setStatus] = useState<Status | undefined>(undefined)
    const [tags, setTags] = useState<readonly Tag[]>([])
    const [createdOn, setCreatedOn] = useState<Date | undefined>(undefined)
    const [createdRange, setCreatedRange] = useState<DateRangeValue | undefined>(undefined)
    const [starredOnly, setStarredOnly] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [pending, setPending] = useState(false)

    const run = (task: Promise<void>): void => {
      task.catch((cause: unknown) => { setError(describe(cause)) })
    }

    const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
      event.preventDefault()
      const title = draft.value.trim()
      if (title === '') return

      setPending(true)
      setError(null)
      try {
        await service.add(title)
        draft.reset()
      } catch (cause) {
        setError(describe(cause))
      } finally {
        setPending(false)
      }
    }

    // 筛选条件属于页面级临时状态，不进模块图
    const trimmedKeyword = keyword.trim()
    const fields: FilterFieldDef[] = [
      createTextFilterField({
        key: 'keyword',
        label: '关键词',
        defaultActive: true,
        value: keyword,
        onChange: setKeyword,
        inputPlaceholder: '按标题过滤',
      }),
      createSortFilterField<SortKey>({
        key: 'sort',
        label: '排序',
        defaultActive: true,
        value: sort,
        options: sortOptions,
        onChange: setSort,
        defaultDirection: 'desc',
      }),
      createSelectFilterField<Status>({
        key: 'status',
        label: '状态',
        value: status,
        options: statusOptions,
        onChange: setStatus,
        allLabel: '全部状态',
      }),
      createMultiSelectFilterField<Tag>({
        key: 'tags',
        label: '标签',
        value: tags,
        options: tagOptions,
        onChange: setTags,
        searchable: true,
      }),
      createDateFilterField({
        key: 'createdOn',
        label: '创建日期',
        value: createdOn,
        onChange: setCreatedOn,
      }),
      createDateRangeFilterField({
        key: 'createdRange',
        label: '创建时间范围',
        value: createdRange,
        onChange: setCreatedRange,
      }),
      createSwitchFilterField({
        key: 'starred',
        label: '重点',
        checked: starredOnly,
        onChange: setStarredOnly,
        switchLabel: '只看重点任务',
        summaryOn: '只看重点',
        summaryOff: '全部任务',
      }),
    ]

    const filtered = items.filter((item) => {
      if (status === 'open' && item.done) return false
      if (status === 'done' && !item.done) return false
      if (trimmedKeyword !== '' && !item.title.includes(trimmedKeyword)) return false
      if (tags.length > 0) {
        const itemTags = item.tags ?? []
        if (!tags.some((tag) => itemTags.includes(tag))) return false
      }
      if (starredOnly && item.starred !== true) return false

      const day = item.createdAt === undefined ? undefined : toDayKey(new Date(item.createdAt))
      if (createdOn !== undefined && day !== toDayKey(createdOn)) return false
      if (createdRange !== undefined) {
        if (day === undefined) return false
        if (createdRange.from !== undefined && day < toDayKey(createdRange.from)) return false
        if (createdRange.to !== undefined && day > toDayKey(createdRange.to)) return false
      }
      return true
    })

    const sorted = filtered.slice().sort((left, right) => {
      if (sort === undefined) return 0
      const compared = sort.key === 'title'
        ? left.title.localeCompare(right.title, 'zh-CN')
        : (left.createdAt ?? '').localeCompare(right.createdAt ?? '')
      return sort.direction === 'asc' ? compared : -compared
    })

    const remaining = items.filter((item) => !item.done).length
    const filtering = trimmedKeyword !== ''
      || status !== undefined
      || tags.length > 0
      || createdOn !== undefined
      || createdRange !== undefined
      || starredOnly

    const clearFilters = (): void => {
      setKeyword('')
      setStatus(undefined)
      setTags([])
      setCreatedOn(undefined)
      setCreatedRange(undefined)
      setStarredOnly(false)
    }

    return (
      <section className="panel">
        <header className="panel-head">
          <div>
            <h1>任务</h1>
            <p className="muted">
              {remaining} 项未完成 · 共 {items.length} 项
              {filtering ? ` · 筛出 ${filtered.length} 项` : ''}
            </p>
          </div>
        </header>

        <FilterBar
          className="filters"
          fields={fields}
          actions={filtering ? (
            <button className="ghost" type="button" onClick={clearFilters}>
              清空条件
            </button>
          ) : undefined}
        />

        <form className="composer" onSubmit={(event) => { run(submit(event)) }}>
          <input
            value={draft.value}
            placeholder="新增一项任务，回车提交"
            onChange={(event) => { draft.set(event.target.value) }}
          />
          <button type="submit" disabled={pending || draft.value.trim() === ''}>
            {pending ? '保存中…' : '添加'}
          </button>
        </form>

        {error === null ? null : <p className="error">{error}</p>}

        {filtered.length === 0 ? (
          <p className="empty">
            {items.length === 0 ? '还没有任务，先加一项。' : '没有符合筛选条件的任务。'}
          </p>
        ) : (
          <ul className="todo-list">
            {sorted.map((item) => (
              <li key={item.id} className={item.done ? 'todo done' : 'todo'}>
                <label>
                  <input
                    type="checkbox"
                    checked={item.done}
                    onChange={() => { run(service.toggle(item.id)) }}
                  />
                  <span>{item.title}</span>
                </label>
                <span className="todo-meta">
                  {item.starred === true ? '重点 · ' : ''}
                  {displayDate(item.createdAt)}
                  {item.tags === undefined || item.tags.length === 0
                    ? ''
                    : ` · ${item.tags.map(tagLabel).join('、')}`}
                </span>
                <button className="ghost" onClick={() => { run(service.remove(item.id)) }}>删除</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    )
  }
}

export const home = defineWebModule('react:page', {
  name: 'home',
  path: '/',
  uses: [todos],
  create: ({ services }) => createHomePage(services.todos),
})
