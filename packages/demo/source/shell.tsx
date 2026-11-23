import { useSyncExternalStore } from 'react'

import type { HashRouter } from './router.js'
import type { ReactElement } from 'react'

export function Shell({ router }: { readonly router: HashRouter }): ReactElement {
  const path = useSyncExternalStore(router.subscribe, router.current)
  const route = router.routes.find((item) => item.path === path)

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" />
          <div>
            <strong>module demo</strong>
            <small>@taicode/common-web</small>
          </div>
        </div>

        <nav>
          {router.routes.map((item) => (
            <a
              key={item.path}
              href={`#${item.path}`}
              className={item.path === path ? 'nav-link active' : 'nav-link'}
            >
              {item.title}
            </a>
          ))}
        </nav>

        <p className="sidebar-note">
          client → service → page → router → app
          <br />
          卸载时逆序调用 dispose
        </p>
      </aside>

      <main>
        {route === undefined ? (
          <section className="panel">
            <h1>没有这个页面</h1>
            <p className="muted">当前路径：{path}</p>
            <button onClick={() => { router.navigate('/') }}>回到任务</button>
          </section>
        ) : route.render()}
      </main>
    </div>
  )
}
