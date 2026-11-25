import { useState } from 'react'

import type { WebPageComponentProps } from '@taicode/common-web/core'
import type { ReactElement } from 'react'

/** 另一套布局：与共享布局是不同节点，切进来时重新挂载，state 归零 */
export function OtherLayout(params: WebPageComponentProps): ReactElement {
  const [mountedAt] = useState(() => new Date().toLocaleTimeString('zh-CN', { hour12: false }))

  return (
    <section className="layout-frame layout-frame-alt">
      <header className="layout-head">
        <span className="layout-badge">另一套 layout</span>
        <span className="muted">挂载于 {mountedAt}</span>
      </header>
      <p className="layout-hint">
        从共享布局切过来时布局重新挂载：上一个布局的计数消失，挂载时间也会更新。
      </p>
      <div className="layout-body">{params.children}</div>
    </section>
  )
}
