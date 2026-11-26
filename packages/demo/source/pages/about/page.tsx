import { useWebCore } from '@taicode/common-web/core'

import type { DemoApp } from '../../app.js'
import type { ReactElement } from 'react'

const layers = [
  ['client', 'http：读 env，构造接口客户端'],
  ['service', 'todos：持有状态、init 时加载、读写走 client'],
  ['react:router', 'common 内置：按 routes 组装路由表，把 params / search / data 作为 props 交给组件'],
  ['react:app', 'common 内置：路由出口 + Suspense + error boundary，可选 shell'],
]

/** 关于页：service 通过 core 上下文取，路由只负责懒加载与渲染 */
export function AboutPage(): ReactElement {
  const service = useWebCore<DemoApp>().services.todos
  return (
    <section className="panel">
      <header className="panel-head">
        <div>
          <h1>关于这个 demo</h1>
          <p className="muted">验证 @taicode/common-web/core 的四层装配与组件上下文</p>
        </div>
      </header>

      <dl className="facts">
        <div>
          <dt>接口地址</dt>
          <dd>{service.apiBaseUrl === '' ? '同源（vite mock 插件）' : service.apiBaseUrl}</dd>
        </div>
        <div>
          <dt>组件拿 service 的方式</dt>
          <dd>useWebCore&lt;DemoApp&gt;().services.todos：路由之下任意层级都能按名字取 service，不用层层传 uses</dd>
        </div>
        <div>
          <dt>页面级临时状态</dt>
          <dd>首页草稿用 useDraft：挂载即存在，卸载即消失，不在模块图里</dd>
        </div>
        <div>
          <dt>路由级 lazy</dt>
          <dd>routes 里的 about 用 React.lazy + import()，首次访问才加载组件，加载态由 common 托管</dd>
        </div>
        <div>
          <dt>路由数据</dt>
          <dd>「路由参考」页演示可选参数、search schema、loader 与 useWebCore 的完整用法</dd>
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
