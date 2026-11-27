import { useCore, useI18n, useRouteMatch, useRoutePath, useServiceState, useTheme } from '@taicode/common-web/core'

import { labLeafPath, labRoutePath } from './model.js'

import type { DemoApp } from '../../app.js'
import type { LabLeafData, LabLeafPath, LabLeafParams, LabLeafSearch, LabPath, LabProbeData } from './model.js'
import type { DefaultSearch, WebRouteComponentProps } from '@taicode/common-web/core'
import type { ReactElement, ReactNode } from 'react'

function timeOf(value: number): string {
  return new Date(value).toLocaleTimeString('zh-CN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    fractionalSecondDigits: 3,
  })
}

function LeafLink({ href, children }: { readonly href: string; readonly children: ReactNode }): ReactElement {
  return <a className="ref-chip" href={href}>{children}</a>
}

/**
 * 实验台根节点：`/lab/:scope`。
 *
 * 故意在这里放了一整套「复杂情况」：慢 init 的 service、派生 service、失败 loader、
 * 祖先参数、meta 与 head。每张卡片都把观测值直接摊开，方便对照设计文档。
 */
export function LabPage({
  params,
  data,
  children,
}: WebRouteComponentProps<LabPath, DefaultSearch, LabProbeData>): ReactElement {
  const core = useCore<DemoApp>()
  const live = useServiceState(core.services.labReady)
  const stats = useServiceState(core.services.todosStats)
  const items = useServiceState(core.services.todos)
  const statsCreatedAt = core.services.todosStats.createdAt
  const match = useRouteMatch()
  const path = useRoutePath()
  const lazyStats = items.filter((item) => !item.done).length
  const theme = useTheme()
  const i18n = useI18n<DemoApp>()

  return (
    <section className="panel reference">
      <header className="panel-head">
        <div>
          <h1>内核实验台</h1>
          <p className="muted">慢 init、派生 service、多层参数、失败 loader、重定向、meta 与 head</p>
        </div>
        <code className="ref-route">{labRoutePath}</code>
      </header>

      <div className="ref-grid">
        <article className="ref-card">
          <h2>① loader 与 service init</h2>
          <dl className="ref-kv">
            <div>
              <dt>labReady.init 开始于</dt>
              <dd>{live.bootedAt === 0 ? '尚未开始' : timeOf(live.bootedAt)}</dd>
            </div>
            <div>
              <dt>labReady.init 完成于</dt>
              <dd>{live.settledAt === undefined ? '尚未完成' : timeOf(live.settledAt)}</dd>
            </div>
            <div>
              <dt>labReady.ready 执行于</dt>
              <dd>{live.warmedAt === undefined ? '尚未执行' : timeOf(live.warmedAt)}</dd>
            </div>
            <div>
              <dt>todosStats 创建于</dt>
              <dd>{timeOf(statsCreatedAt)}</dd>
            </div>
            <div>
              <dt>loader 执行于</dt>
              <dd>{timeOf(data.loaderAt)}</dd>
            </div>
            <div>
              <dt>loader 看到的 ready</dt>
              <dd>{String(data.ready)}</dd>
            </div>
          </dl>
          <p className="muted">
            todosStats 只依赖 todos，与 labReady 毫无关系：调度按依赖逐节点推进后，它不再等
            labReady.init（差值为负即表示先于 init 完成创建）。首屏仍会等全部 init 结束；
            ready 在首次提交后才执行，所以 warmedAt 必定晚于 settledAt。
          </p>
        </article>

        <article className="ref-card">
          <h2>② 派生 service（follow）</h2>
          <dl className="ref-kv">
            <div>
              <dt>todos.length</dt>
              <dd>{items.length}</dd>
            </div>
            <div>
              <dt>todosStats.total / open</dt>
              <dd>{stats.total} / {stats.open}</dd>
            </div>
            <div>
              <dt>loader 时 stats.total</dt>
              <dd>{data.stats.total}</dd>
            </div>
            <div>
              <dt>按标签</dt>
              <dd>{Object.entries(stats.byTag).map(([tag, count]) => `${tag}:${count}`).join(' ') || '(空)'}</dd>
            </div>
          </dl>
          <p className="muted">
            todosStats 不存状态，构造时 follow(todos)；todos 变化即同步，页面订阅它和订阅 todos 没有区别。
          </p>
          <p>
            <button type="button" onClick={() => { void core.services.todos.add(`实验台任务 ${items.length + 1}`) }}>
              加一条任务
            </button>
          </p>
        </article>

        <article className="ref-card">
          <h2>③ 参数的作用域</h2>
          <dl className="ref-kv">
            <div>
              <dt>props.params</dt>
              <dd>{JSON.stringify(params)}</dd>
            </div>
            <div>
              <dt>useRouteMatch()?.params</dt>
              <dd>{JSON.stringify(match?.params ?? null)}</dd>
            </div>
            <div>
              <dt>当前路径</dt>
              <dd>{path}</dd>
            </div>
          </dl>
          <p className="muted">
            props.params 只含本节点声明的参数；useRouteMatch() 是应用级视图，params 是完整 URL
            参数（含祖先节点），两者语义不同。
          </p>
        </article>

        <article className="ref-card">
          <h2>④ meta / head / 导航摘要</h2>
          <dl className="ref-kv">
            <div>
              <dt>match().meta</dt>
              <dd>{JSON.stringify(match?.meta ?? null)}</dd>
            </div>
            <div>
              <dt>document.title</dt>
              <dd>{document.title}</dd>
            </div>
            <div>
              <dt>router.routes</dt>
              <dd>{core.router.routes.map((item) => item.path).join(' ')}</dd>
            </div>
          </dl>
          <p className="muted">
            节点声明了 meta 与 head（title/description），meta 只是被原样合并出来，没有守卫读取；
            head 由内核同步到 document.title / meta 标签。含参数的路径也不会进导航摘要。
          </p>
          <p>
            <button type="button" onClick={() => { core.toaster.success('来自 core 的统一 toast') }}>
              success
            </button>
            {' '}
            <button type="button" onClick={() => { core.toaster.info('普通信息提示', { description: 'toast.info 与 message 同一层级' }) }}>
              info
            </button>
            {' '}
            <button type="button" onClick={() => { core.toaster.warning('这一步会覆盖已有配置', { description: '还有 3 秒可撤销' }) }}>
              warning
            </button>
            {' '}
            <button type="button" onClick={() => { core.toaster.error('错误也能这样提示', { description: 'Toaster 由内核挂载一次' }) }}>
              error
            </button>
            {' '}
            <button
              type="button"
              onClick={() => {
                void core.toaster.promise(
                  new Promise<string>((resolve) => {
                    setTimeout(() => { resolve('已保存') }, 1200)
                  }),
                  {
                    loading: '保存中…',
                    success: (message) => message,
                    error: '保存失败',
                  },
                )
              }}
            >
              promise
            </button>
          </p>
        </article>

        <article className="ref-card">
          <h2>⑤ 主题与语言</h2>
          <dl className="ref-kv">
            <div>
              <dt>useTheme().theme</dt>
              <dd>{theme.theme}</dd>
            </div>
            <div>
              <dt>resolvedTheme</dt>
              <dd>{theme.resolvedTheme}</dd>
            </div>
            <div>
              <dt>useI18n().locale</dt>
              <dd>{i18n.locale}</dd>
            </div>
            <div>
              <dt>t('lab.greeting', '…', {'{name}'})</dt>
              <dd>{i18n.t('lab.greeting', '{name}，你好', { name: '内核' })}</dd>
            </div>
          </dl>
          <p className="muted">
            Provider 由内核挂在外层，中文直接写在 t() 的兜底参数里；英文语言包按需加载，
            切换在左侧栏。toast 文案不经过内核，需要应用自己用 t() 组装。
          </p>
        </article>
      </div>

      <section className="ref-live">
        <h2>子路由探针</h2>
        <p className="muted">
          子节点会把祖先参数、错误边界、loader 失败三件事一起暴露出来：
        </p>
        <p>
          <LeafLink href={`#/lab/${params.scope}/${labLeafPath.replace(':id', '1')}`}>叶子 leaf/1</LeafLink>
          {' '}
          <LeafLink href={`#/lab/${params.scope}/leaf/2?fail=true`}>叶子 leaf/2（loader 抛错）</LeafLink>
          {' '}
          <LeafLink href={`#/lab-go/${params.scope}`}>经 /lab-go/:scope 重定向过来</LeafLink>
        </p>
        <p className="muted">
          父节点（本节点）声明了自定义 error 组件；leaf loader 失败时应显示「父级错误边界」。
          只有整条链都没声明 error 时，才落到应用级 ui.error / 内置兜底。
        </p>
      </section>

      <section className="ref-note">
        <h2>状态对照</h2>
        <p>
          实时未完成数 {lazyStats}，派生统计 {stats.open}：
          {lazyStats === stats.open ? '相等，follow 生效。' : '不相等，派生链路有问题。'}
        </p>
      </section>

      {children}
    </section>
  )
}

/** 叶节点：只写自己的 `:id`，用来暴露祖先参数不可见 */
export function LabLeafPage({
  params,
  search,
  data,
}: WebRouteComponentProps<LabLeafPath, LabLeafSearch, LabLeafData>): ReactElement {
  const match = useRouteMatch()
  const path = useRoutePath()
  const scope = match?.path.split('/')[2]

  return (
    <section className="panel" style={{ marginTop: 16 }}>
      <header className="panel-head">
        <div>
          <h1>叶子 {params.id}</h1>
          <p className="muted">路径 {path}</p>
        </div>
        <code className="ref-route">{labLeafPath}</code>
      </header>

      <div className="ref-grid">
        <article className="ref-card">
          <h2>props.params</h2>
          <dl className="ref-kv">
            <div>
              <dt>id</dt>
              <dd>{params.id}</dd>
            </div>
            <div>
              <dt>scope（祖先）</dt>
              <dd>{'scope' in params ? String((params as unknown as Record<string, unknown>).scope) : '拿不到，类型里也没有'}</dd>
            </div>
          </dl>
          <p className="muted">WebRouteComponentProps.params 只含本节点自己的参数。</p>
        </article>

        <article className="ref-card">
          <h2>useRouteMatch()?.params</h2>
          <dl className="ref-kv">
            <div>
              <dt>JSON</dt>
              <dd>{JSON.stringify(match?.params ?? null)}</dd>
            </div>
            <div>
              <dt>路径里的 scope</dt>
              <dd>{scope ?? '(没有)'}</dd>
            </div>
          </dl>
          <p className="muted">
            useRouteMatch() 是应用级视图：params 含祖先的 scope；props.params 仍只含本节点的 id。
          </p>
        </article>

        <article className="ref-card">
          <h2>search + loader data</h2>
          <dl className="ref-kv">
            <div>
              <dt>search.fail</dt>
              <dd>{String(search.fail)}</dd>
            </div>
            <div>
              <dt>data.id</dt>
              <dd>{data.id}</dd>
            </div>
            <div>
              <dt>data.seenAt</dt>
              <dd>{data.seenAt}</dd>
            </div>
          </dl>
          <p>
            <LeafLink href={`#${path}?fail=${search.fail ? 'false' : 'true'}`}>
              {search.fail ? '关掉 fail' : '打开 fail 让 loader 抛错'}
            </LeafLink>
          </p>
        </article>
      </div>
    </section>
  )
}

/**
 * 父级声明的自定义错误边界。
 *
 * 如果子节点 loader 失败时能显示这块内容，说明错误会向上冒泡到最近的声明者；
 * 否则说明每个节点都自带 errorComponent，父级的声明永远不会生效。
 */
export function LabBoundary({ error }: { readonly error: unknown; readonly reset: () => void }): ReactElement {
  return (
    <section className="panel">
      <header className="panel-head">
        <div>
          <h1>父级错误边界</h1>
          <p className="muted">能显示这一屏，说明错误冒泡到了 /lab/:scope 节点。</p>
        </div>
      </header>
      <pre className="ref-code">{error instanceof Error ? error.message : String(error)}</pre>
    </section>
  )
}
