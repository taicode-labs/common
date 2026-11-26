import { useSyncExternalStore } from 'react'

import { defineWebShell, useServiceState } from '@taicode/common-web/core'

import { todos } from './todos.service.js'

import type { WebShellProps } from '@taicode/common-web/core'
import type { ReactElement } from 'react'

/**
 * 可选外壳：布局与导航由业务决定，页面内容通过 children 交给 common 的路由出口。
 *
 * shell 自己的 service 依赖用 `uses` 声明，create 时拿到实例并闭包注入；
 * 根应用仍由 common 内置。
 */
export const shell = defineWebShell({
  uses: [todos],
  create: ({ services }) => {
    function Shell({ router, children }: WebShellProps): ReactElement {
      const path = useSyncExternalStore(router.subscribe, router.current)
      const items = useServiceState(services.todos)
      const pending = items.filter((item) => !item.done).length

      return (
        <div className="shell">
          <aside className="sidebar">
            <div className="brand">
              <span className="brand-mark" />
              <div>
                <strong>module demo</strong>
                <small>{pending} 项未完成 · @taicode/common-web</small>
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
              {/* 动态路径无法生成无参链接，导航摘要会跳过它，这里手动补一条 */}
              <a
                href="#/reference"
                className={path === '/reference' || path.startsWith('/reference/') ? 'nav-link active' : 'nav-link'}
              >
                路由参考
              </a>
            </nav>

            <p className="sidebar-note">
              client → service → router → app
              <br />
              根应用由 common 内置，卸载时逆序 dispose
            </p>
          </aside>

          <main>{children}</main>
        </div>
      )
    }

    return Shell
  },
})
