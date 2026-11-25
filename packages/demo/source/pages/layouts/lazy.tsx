import { defineWebModule } from '@taicode/common-web/core'

import type { ReactElement } from 'react'

/** 懒加载页面：chunk 加载期间共享布局保持挂载，Suspense 只替换页面内容 */
export const lazyPage = defineWebModule('react:page', {
  name: 'layouts-lazy',
  create: () => function LazyLayoutDemoPage(): ReactElement {
    return (
      <section className="panel">
        <header className="panel-head">
          <div>
            <h1>懒加载布局</h1>
            <p className="muted">页面模块由 import() 在首次访问时加载，布局一直挂载。</p>
          </div>
        </header>
        <p className="layout-hint">
          首次进入时页面内容会短暂显示「加载中…」，但布局头部和计数不会消失。
        </p>
      </section>
    )
  },
})
