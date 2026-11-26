import { useServiceState, useWebCore } from '@taicode/common-web/core'

import { todos } from '../../todos.service.js'
import {
  referenceRoutePath,
  referenceSearch,
  referenceSections,
} from './model.js'

import type { AppEnv } from '../../env.js'
import type { ReferenceData, ReferenceRoutePath, ReferenceSearch, ReferenceSection } from './model.js'
import type { WebRouteComponentProps } from '@taicode/common-web/core'
import type { ReactElement } from 'react'

const sectionNotes: Record<ReferenceSection, { readonly title: string; readonly body: string }> = {
  overview: {
    title: '路由树是唯一的类型来源',
    body: 'path / search / loader / component 写在同一个节点上；节点组件接收的 params、search、data 都由这棵树推导，不需要单独的页面模块，也不需要把 service 逐层传下去。',
  },
  params: {
    title: 'params 只属于当前节点',
    body: '路径里的 :section? 是可选段：没写就是 undefined，写了就解析成字符串。父级路径的参数不会混进 props.params，祖先数据也不会向下继承。',
  },
  search: {
    title: 'search 由内核 schema 解析',
    body: 'view / q / limit 都声明在 referenceSearch 里：default 值不会写进 URL，optional 字段缺省为 undefined，非法值在解析时报错。组件拿到的 search 已经是解析后的类型。',
  },
  data: {
    title: 'loader 的结果就是 props.data',
    body: 'referenceLoader 用 uses 声明依赖 todos；装配器把对应 service 交给 load，返回值原样成为组件的 data。loader 只在节点匹配时执行，不会把数据向子级继承。',
  },
  core: {
    title: '路由之下统一用 useWebCore',
    body: '组件不从上层接收 core：env、router、get 都由 useWebCore() 提供。get(todos) 按模块身份取值，返回类型直接来自模块本身，任意层级都不用重新声明 uses。',
  },
}

const routeSource = `defineRoute({
  path: '${referenceRoutePath}',
  title: '路由参考',
  search: referenceSearch,
  loader: referenceLoader,
  component: ReferencePage,
})`

const propsSource = `function ReferencePage({
  params, // Readonly<{ section?: string }>
  search, // { view: 'cards' | 'json'; q?: string; limit: number }
  data,   // ReferenceData（loader 的返回值）
}: WebRouteComponentProps<
  ReferenceRoutePath,
  ReferenceSearch,
  ReferenceData
>) {
  const core = useWebCore<AppEnv>()
  const service = core.get(todos)
  // ...
}`

function hashOf(
  section: ReferenceSection | null,
  search: ReferenceSearch,
  patch: Partial<ReferenceSearch> = {},
): string {
  const query = new URLSearchParams()
  const record = referenceSearch.serialize({ ...search, ...patch })
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined || value === null) continue
    if (Array.isArray(value)) {
      for (const item of value) query.append(key, item)
      continue
    }
    query.set(key, String(value))
  }

  const path = section === null || section === 'overview' ? '/reference' : `/reference/${section}`
  const text = query.toString()
  return `#${path}${text === '' ? '' : `?${text}`}`
}

/** 参考页：把新路由模型的 props、search、loader、core 放在同一屏里演示 */
export function ReferencePage({
  params,
  search,
  data,
}: WebRouteComponentProps<ReferenceRoutePath, ReferenceSearch, ReferenceData>): ReactElement {
  const core = useWebCore<AppEnv>()
  const service = core.get(todos)
  const items = useServiceState(service)

  const active: ReferenceSection = params.section !== undefined
    && (referenceSections as readonly string[]).includes(params.section)
    ? params.section as ReferenceSection
    : 'overview'
  const note = sectionNotes[active]
  const keyword = search.q ?? ''
  const matched = keyword === ''
    ? items
    : items.filter((item) => item.title.toLowerCase().includes(keyword.toLowerCase()))
  const visible = matched.slice(0, search.limit)

  return (
    <section className="panel reference">
      <header className="panel-head">
        <div>
          <h1>路由参考</h1>
          <p className="muted">一个节点同时演示 params、search、loader 与 useWebCore</p>
        </div>
        <code className="ref-route">{referenceRoutePath}</code>
      </header>

      <nav className="ref-tabs" aria-label="参考小节">
        {referenceSections.map((item) => (
          <a
            key={item}
            href={hashOf(item, search)}
            className={item === active ? 'ref-tab active' : 'ref-tab'}
          >
            {item}
          </a>
        ))}
      </nav>

      <div className="ref-controls">
        <div className="ref-control">
          <span>视图</span>
          <a
            href={hashOf(active, search, { view: 'cards' })}
            className={search.view === 'cards' ? 'ref-chip active' : 'ref-chip'}
          >
            cards
          </a>
          <a
            href={hashOf(active, search, { view: 'json' })}
            className={search.view === 'json' ? 'ref-chip active' : 'ref-chip'}
          >
            json
          </a>
        </div>

        <div className="ref-control">
          <span>limit</span>
          {[1, 3, 6].map((value) => (
            <a
              key={value}
              href={hashOf(active, search, { limit: value })}
              className={search.limit === value ? 'ref-chip active' : 'ref-chip'}
            >
              {value}
            </a>
          ))}
        </div>

        <div className="ref-control">
          <span>q</span>
          <a
            href={hashOf(active, search, { q: 'FilterBar' })}
            className={search.q === 'FilterBar' ? 'ref-chip active' : 'ref-chip'}
          >
            FilterBar
          </a>
          <a
            href={hashOf(active, search, { q: undefined })}
            className={search.q === undefined ? 'ref-chip active' : 'ref-chip'}
          >
            清除
          </a>
        </div>
      </div>

      {search.view === 'json' ? (
        <pre className="ref-code">{JSON.stringify({ params, search, data }, null, 2)}</pre>
      ) : (
        <>
          <div className="ref-grid">
            <article className="ref-card">
              <h2>props.params</h2>
              <dl className="ref-kv">
                <div>
                  <dt>section</dt>
                  <dd>{params.section === undefined ? '(未传)' : params.section}</dd>
                </div>
              </dl>
              <p>可选段 :section?；切换到不同小节会改变路径参数。</p>
            </article>

            <article className="ref-card">
              <h2>props.search</h2>
              <dl className="ref-kv">
                <div>
                  <dt>view</dt>
                  <dd>{search.view}</dd>
                </div>
                <div>
                  <dt>q</dt>
                  <dd>{search.q === undefined ? '(未传)' : search.q}</dd>
                </div>
                <div>
                  <dt>limit</dt>
                  <dd>{search.limit}</dd>
                </div>
              </dl>
              <p>默认值不写进 URL；上面的链接改变 query 后 props 立即更新。</p>
            </article>

            <article className="ref-card">
              <h2>props.data</h2>
              <dl className="ref-kv">
                <div>
                  <dt>section</dt>
                  <dd>{data.section}</dd>
                </div>
                <div>
                  <dt>loadedAt</dt>
                  <dd>{data.loadedAt}</dd>
                </div>
                <div>
                  <dt>total / open</dt>
                  <dd>{data.total} / {data.open}</dd>
                </div>
                <div>
                  <dt>latest</dt>
                  <dd>{data.latest.join(' / ')}</dd>
                </div>
              </dl>
              <p>loader 的返回值；切换小节会重新执行，只改 search 不会。</p>
            </article>

            <article className="ref-card">
              <h2>useWebCore()</h2>
              <dl className="ref-kv">
                <div>
                  <dt>env.apiBaseUrl</dt>
                  <dd>{core.env.apiBaseUrl === '' ? '同源（vite mock）' : core.env.apiBaseUrl}</dd>
                </div>
                <div>
                  <dt>router.current()</dt>
                  <dd>{core.router.current()}</dd>
                </div>
                <div>
                  <dt>get(todos)</dt>
                  <dd>{items.length} 项，{items.filter((item) => !item.done).length} 项未完成</dd>
                </div>
              </dl>
              <p>完整 core 由上下文提供，组件不需要声明 uses。</p>
            </article>
          </div>

          <section className="ref-note">
            <h2>{note.title}</h2>
            <p>{note.body}</p>
          </section>

          <section className="ref-live">
            <h2>search + core 组合</h2>
            <p className="muted">
              用 props.search.q 过滤 core.get(todos) 的实时数据，再按 search.limit 截断。
              {keyword === '' ? ' 当前没有关键词，显示全部。' : ` 关键词 "${keyword}" 命中 ${matched.length} 项。`}
            </p>
            {visible.length === 0 ? (
              <p className="empty">没有匹配的任务，换个关键词试试。</p>
            ) : (
              <ul className="ref-live-list">
                {visible.map((item) => (
                  <li key={item.id}>
                    <span>{item.title}</span>
                    <small>{item.done ? '已完成' : '未完成'}</small>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <section className="ref-source">
        <h2>路由声明</h2>
        <pre className="ref-code">{routeSource}</pre>
        <h2>组件签名</h2>
        <pre className="ref-code">{propsSource}</pre>
      </section>
    </section>
  )
}
