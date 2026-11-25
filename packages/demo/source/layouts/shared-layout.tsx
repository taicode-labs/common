import { useState } from 'react'

import type { WebPageComponentProps } from '@taicode/common-web/core'
import type { ReactElement } from 'react'

/**
 * 共享布局：「布局 A」「布局 B」「懒加载布局」三条路由挂在同一个页面节点下。
 *
 * 切换这些路由时 Layout 不重新挂载，计数与挂载时间都会保留；懒加载页面等待期间
 * 布局也一直挂在页面上。
 */
export function SharedLayout(params: WebPageComponentProps): ReactElement {
  const [count, setCount] = useState(0)
  const [mountedAt] = useState(() => new Date().toLocaleTimeString('zh-CN', { hour12: false }))

  return (
    <section className="layout-frame">
      <header className="layout-head">
        <span className="layout-badge">共享 layout</span>
        <span className="muted">挂载于 {mountedAt} · 计数 {count}</span>
        <button className="ghost" type="button" onClick={() => { setCount((value) => value + 1) }}>
          计数 +1
        </button>
      </header>
      <p className="layout-hint">
        在「布局 A」「布局 B」「懒加载布局」之间切换：计数和挂载时间不变，说明布局实例被复用了。
      </p>
      <div className="layout-body">{params.children}</div>
    </section>
  )
}
