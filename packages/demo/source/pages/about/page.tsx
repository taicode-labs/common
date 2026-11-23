import { defineWebModule } from '@taicode/common-web/module'

import { todos } from '../../todos.service.js'

import type { TodosService } from '../../todos.service.js'
import type { ReactElement } from 'react'

const layers = [
  ['client', 'http：读 env，构造接口客户端'],
  ['service', 'todos：持有状态、init 时加载、读写走 client'],
  ['react:page', 'home / about：create 时把 service 交给组件'],
  ['react:router', 'router：把 page 组件挂到 hash 路由上'],
  ['react:app', 'root：唯一的根模块，mountWebApp 渲染它的元素'],
]

export function createAboutPage(service: TodosService): () => ReactElement {
  return function AboutPage(): ReactElement {
    return (
      <section className="panel">
        <header className="panel-head">
          <div>
            <h1>关于这个 demo</h1>
            <p className="muted">验证 @taicode/common-web/module 的五层装配</p>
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

export const about = defineWebModule('react:page', {
  name: 'about',
  uses: [todos],
  create: ({ services }) => createAboutPage(services.todos),
})
