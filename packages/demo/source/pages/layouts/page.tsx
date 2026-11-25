import { definePage } from '@taicode/common-web/core'

import { OtherLayout } from '../../layouts/other-layout.js'
import { SharedLayout } from '../../layouts/shared-layout.js'

import type { ReactElement } from 'react'

function DemoPanel(params: { readonly title: string; readonly description: string }): ReactElement {
  return (
    <section className="panel">
      <header className="panel-head">
        <div>
          <h1>{params.title}</h1>
          <p className="muted">{params.description}</p>
        </div>
      </header>
      <p className="layout-hint">
        页面节点自己带 component；有 children 时它同时是布局，切换子路由是否重新挂载由组件引用决定。
      </p>
    </section>
  )
}

/** 共享布局页面：自身是「布局 A」，子路由从这里渲染，切换时实例保持挂载 */
export const sharedLayoutPage = definePage({
  name: 'layouts-shared',
  path: '/layouts/shared',
  render: ({ children }) => (
    <SharedLayout>
      <DemoPanel title="布局 A" description="与「布局 B」共用同一个布局节点。" />
      {children}
    </SharedLayout>
  ),
})

export const sharedB = definePage({
  name: 'layouts-shared-b',
  path: '/layouts/shared/b',
  render: () => (
    <DemoPanel title="布局 B" description="父节点保持挂载，只替换这一段内容。" />
  ),
})

/** 另一套布局：与共享布局是不同节点，切进来时重新挂载，state 归零 */
export const other = definePage({
  name: 'layouts-other',
  path: '/layouts/other',
  render: () => (
    <OtherLayout>
      <DemoPanel title="另一套布局" description="换用不同的布局节点，用来对比重新挂载。" />
    </OtherLayout>
  ),
})
