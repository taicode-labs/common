import '@testing-library/jest-dom/vitest'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'

import { defineApp } from '../../core/design/app/define.js'
import { mountApp } from '../../core/design/app/mount.js'
import { browserPlatform } from '../../core/builtin/platform/index.js'
import { defineRoute } from '../../core/design/router/route.js'
import { WorkspaceLayout, WorkspacePageActions } from './index.js'

beforeAll(() => {
  for (const [name, value] of [
    ['hasPointerCapture', () => false],
    ['setPointerCapture', () => {}],
    ['releasePointerCapture', () => {}],
    ['scrollIntoView', () => {}],
  ] as const) {
    if (!(name in Element.prototype)) {
      Object.defineProperty(Element.prototype, name, { configurable: true, writable: true, value })
    }
  }
})

afterEach(() => {
  window.history.replaceState({}, '', '/')
  document.body.replaceChildren()
})

const navigationItems = [
  { title: '活动', url: '/activity' },
  { title: '账号', url: '/account/security', activePath: '/account' },
  { title: '项目', url: '/projects' },
]

describe('WorkspaceLayout', () => {
  it('组合横向产品导航、工作区、全局动作、路由面包屑和内容画布', () => {
    const { container } = render(
      <WorkspaceLayout
        brand={<span>蓄能</span>}
        workspace={<button type="button">个人空间</button>}
        navigationItems={navigationItems}
        navigationActions={<button type="button">连接代理</button>}
        headerActions={<button type="button">搜索</button>}
        breadcrumb={<span>活动</span>}
        activePath="/activity"
      >
        <section aria-label="活动内容">内容</section>
      </WorkspaceLayout>,
    )

    expect(screen.getByRole('button', { name: '个人空间' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '搜索' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '连接代理' })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: '工作区导航' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '活动' })).toHaveAttribute('aria-current', 'page')
    expect(container.querySelector('[data-slot="sidebar-inset"]')).not.toBeInTheDocument()
    expect(container.querySelector('header')).toHaveClass('sticky')
    expect(container.querySelector('[data-slot="workspace-content"]'))
      .toHaveClass('rounded-(--radius-ui-lg)')
    expect(container.querySelector('[data-slot="workspace-content"]'))
      .toHaveClass('bg-background')
    expect(container.querySelector('[data-slot="workspace-content"] > div'))
      .toHaveClass('pt-4')
    expect(screen.getByRole('region', { name: '活动内容' })).toBeInTheDocument()
  })

  it('不传 breadcrumb 和 activePath 时从当前路由自动读取', async () => {
    window.history.replaceState({}, '', '/activity')
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await act(async () => mountApp(defineApp({
      layers: {
        routes: [
          defineRoute({
            path: '/activity',
            title: '活动',
            component: () => (
              <WorkspaceLayout
                brand={<span>蓄能</span>}
                navigationItems={navigationItems}
                breadcrumbTranslateTitle={title => title === '活动' ? 'Activity' : title}
              >
                <section aria-label="活动内容">内容</section>
              </WorkspaceLayout>
            ),
          }),
        ],
      },
    }), browserPlatform, { container, env: {} }))

    expect(screen.getByRole('navigation', { name: '面包屑' })).toHaveTextContent('Activity')
    expect(screen.getByRole('link', { name: '活动' })).toHaveAttribute('aria-current', 'page')

    await act(async () => { await mount.unmount() })
  })

  it('分区入口可用独立激活前缀保持高亮', () => {
    render(
      <WorkspaceLayout
        brand={<span>蓄能</span>}
        navigationItems={navigationItems}
        activePath="/account/preferences"
        breadcrumb={false}
      >
        <section>内容</section>
      </WorkspaceLayout>,
    )

    expect(screen.getByRole('link', { name: '账号' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: '活动' })).not.toHaveAttribute('aria-current')
  })

  it('把页面级操作渲染到面包屑同一行的右侧', () => {
    const { container } = render(
      <WorkspaceLayout
        brand={<span>蓄能</span>}
        navigationItems={navigationItems}
        breadcrumb={<span>API Key</span>}
        activePath="/account/api-keys"
      >
        <WorkspacePageActions>
          <button type="button">创建 API Key</button>
        </WorkspacePageActions>
        <section>内容</section>
      </WorkspaceLayout>,
    )

    const breadcrumbRow = screen.getByText('API Key').parentElement?.parentElement
    expect(breadcrumbRow).toContainElement(screen.getByRole('button', { name: '创建 API Key' }))
    expect(breadcrumbRow).toHaveClass('h-8')
    expect(breadcrumbRow).not.toHaveClass('min-h-7')
    expect(container.querySelector('[data-slot="workspace-content"] button'))
      .toHaveTextContent('创建 API Key')
  })

  it('没有页面操作时面包屑行仍保持固定高度', () => {
    render(
      <WorkspaceLayout
        brand={<span>蓄能</span>}
        navigationItems={navigationItems}
        breadcrumb={<span>API Key</span>}
        activePath="/account/api-keys"
      >
        <section>内容</section>
      </WorkspaceLayout>,
    )

    const breadcrumbRow = screen.getByText('API Key').parentElement?.parentElement
    expect(breadcrumbRow).toHaveClass('h-8')
    expect(breadcrumbRow).not.toHaveClass('min-h-7')
  })
})
