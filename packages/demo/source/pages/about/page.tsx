import { defineWebModule } from '@taicode/common-web/core'

import { todos } from '../../todos.service.js'

import type { TodosService } from '../../todos.service.js'
import type { ReactElement } from 'react'

const layers = [
  ['client', 'http：读 env，构造接口客户端'],
  ['service', 'todos：持有状态、init 时加载、读写走 client'],
  ['react:page', 'home 与 about 都是页面模块；about 由路由用 import() 懒加载'],
  ['react:router', 'common 内置：按 routes 组装路由表，首次访问时创建页面模块'],
  ['react:app', 'common 内置：路由出口 + Suspense + error boundary，可选 shell'],
]

export function createAboutPage(service: TodosService): () => ReactElement {
  return function AboutPage(): ReactElement {
    return (
      <section className="panel">
        <header className="panel-head">
          <div>
            <h1>关于这个 demo</h1>
            <p className="muted">验证 @taicode/common-web/core 的五层装配</p>
          </div>
        </header>

        <dl className="facts">
          <div>
            <dt>接口地址</dt>
            <dd>{service.apiBaseUrl === '' ? '同源（vite mock 插件）' : service.apiBaseUrl}</dd>
          </div>
          <div>
            <dt>页面拿 service 的方式</dt>
            <dd>page 模块 create 时闭包传入，组件用 useServiceState 订阅，没有 Provider 查找</dd>
          </div>
          <div>
            <dt>页面级临时状态</dt>
            <dd>首页草稿用 useDraft：挂载即存在，卸载即消失，不在模块图里</dd>
          </div>
          <div>
            <dt>路由级 lazy</dt>
            <dd>routes 里的 page 返回页面模块，common 在首次访问时创建并托管加载态</dd>
          </div>
        </dl>

        <ol className="layers">
          {layers.map(([layer, description]) => (
            <li key={layer}>
              <code>{layer}</code>
              <span>{description}</span>
            </li>
          ))}
        </ol>
      </section>
    )
  }
}

/** 路由懒加载返回的页面模块；service 依赖仍走模块图 */
export const about = defineWebModule('react:page', {
  name: 'about',
  path: '/about',
  uses: [todos],
  create: ({ services }) => createAboutPage(services.todos),
})
