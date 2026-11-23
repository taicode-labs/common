import { useState } from 'react'

import { FilterBar } from '@taicode/common-web/components/filter-bar'
import { defineWebModule, useServiceState } from '@taicode/common-web/module'

import { todos } from '../../todos.service.js'
import { useDraft } from './use-draft.js'

import type { FilterFieldDef } from '@taicode/common-web/components/filter-bar'
import type { TodosService } from '../../todos.service.js'
import type { FormEvent, ReactElement } from 'react'

type Status = 'all' | 'open' | 'done'

const statusOptions: ReadonlyArray<{ value: Status; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'open', label: '未完成' },
  { value: 'done', label: '已完成' },
]

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

/** page 模块把 service 闭包在组件里；组件自己处理渲染，不再向下查找 */
export function createHomePage(service: TodosService): () => ReactElement {
  return function HomePage(): ReactElement {
    const items = useServiceState(service)
    const draft = useDraft('')
    const [keyword, setKeyword] = useState('')
    const [status, setStatus] = useState<Status>('all')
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
      {
        key: 'keyword',
        label: '关键词',
        active: trimmedKeyword !== '',
        defaultActive: true,
        summary: trimmedKeyword,
        placeholder: '输入关键词',
        onRemove: () => { setKeyword('') },
        renderEditor: (close) => (
          <input
            type="text"
            className="chip-editor-input"
            autoFocus
            value={keyword}
            placeholder="按标题过滤"
            onChange={(event) => { setKeyword(event.target.value) }}
            onKeyDown={(event) => { if (event.key === 'Enter') close() }}
          />
        ),
      },
      {
        key: 'status',
        label: '状态',
        active: status !== 'all',
        summary: status === 'all' ? '' : statusOptions.find((option) => option.value === status)?.label ?? '',
        placeholder: '全部状态',
        onRemove: () => { setStatus('all') },
        onAdd: () => { setStatus('open') },
        renderEditor: (close) => (
          <select
            className="chip-editor-select"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as Status)
              close()
            }}
          >
            {statusOptions.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        ),
      },
    ]

    const filtered = items.filter((item) => {
      if (status === 'open' && item.done) return false
      if (status === 'done' && !item.done) return false
      return trimmedKeyword === '' || item.title.includes(trimmedKeyword)
    })

    const remaining = items.filter((item) => !item.done).length
    const filtering = trimmedKeyword !== '' || status !== 'all'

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
            <button
              className="ghost"
              type="button"
              onClick={() => {
                setKeyword('')
                setStatus('all')
              }}
            >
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
            {filtered.map((item) => (
              <li key={item.id} className={item.done ? 'todo done' : 'todo'}>
                <label>
                  <input
                    type="checkbox"
                    checked={item.done}
                    onChange={() => { run(service.toggle(item.id)) }}
                  />
                  <span>{item.title}</span>
                </label>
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
  uses: [todos],
  create: ({ services }) => createHomePage(services.todos),
})
