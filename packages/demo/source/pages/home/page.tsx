import { useSyncExternalStore, useState } from 'react'

import { defineWebModule } from '@taicode/common-web/module'

import { todos } from '../../todos.service.js'
import { useDraft } from './use-draft.js'

import type { TodosService, Todo } from '../../todos.service.js'
import type { FormEvent, ReactElement } from 'react'

function useTodos(service: TodosService): readonly Todo[] {
  return useSyncExternalStore(service.subscribe, service.snapshot)
}

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

/** page 模块把 service 闭包在组件里；组件自己处理渲染，不再向下查找 */
export function createHomePage(service: TodosService): () => ReactElement {
  return function HomePage(): ReactElement {
    const items = useTodos(service)
    const draft = useDraft('')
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

    const remaining = items.filter((item) => !item.done).length

    return (
      <section className="panel">
        <header className="panel-head">
          <div>
            <h1>任务</h1>
            <p className="muted">{remaining} 项未完成 · 共 {items.length} 项</p>
          </div>
        </header>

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

        <ul className="todo-list">
          {items.map((item) => (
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
      </section>
    )
  }
}

export const home = defineWebModule('react:page', {
  name: 'home',
  uses: [todos],
  create: ({ services }) => createHomePage(services.todos),
})
