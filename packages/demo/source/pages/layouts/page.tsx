import { defineWebModule } from '@taicode/common-web/core'

import type { WebPage } from '@taicode/common-web/core'
import type { ReactElement } from 'react'

function createDemoPage(name: string, title: string, description: string): WebPage {
  return defineWebModule('react:page', {
    name,
    create: () => function LayoutDemoPage(): ReactElement {
      return (
        <section className="panel">
          <header className="panel-head">
            <div>
              <h1>{title}</h1>
              <p className="muted">{description}</p>
            </div>
          </header>
          <p className="layout-hint">
            布局由路由声明，页面只负责自己的内容；换路由时是否重新挂载由 layout 组件引用决定。
          </p>
        </section>
      )
    },
  })
}

export const sharedA = createDemoPage('layouts-shared-a', '布局 A', '与「布局 B」共用同一个 layout 组件。')
export const sharedB = createDemoPage('layouts-shared-b', '布局 B', '与「布局 A」共用同一个 layout 组件。')
export const other = createDemoPage('layouts-other', '另一套布局', '换用不同的 layout 组件，用来对比重新挂载。')
