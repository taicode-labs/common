import '@testing-library/jest-dom/vitest'
import { act, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { defineApp } from '../../core/design/app/define.js'
import { mountApp } from '../../core/design/app/mount.js'
import { browserPlatform } from '../../core/builtin/platform/index.js'
import { defineRoute } from '../../core/design/router/route.js'
import { DefaultNavigationLink, RouterNavigationLink } from './index.js'

import type { ReactElement, ReactNode } from 'react'

interface PageProps {
  readonly children: string
}

function Page(props: PageProps): ReactElement {
  return <main>{props.children}</main>
}

beforeEach(() => {
  window.history.replaceState({}, '', '/')
})

afterEach(() => {
  window.history.replaceState({}, '', '/')
})

describe('DefaultNavigationLink', () => {
  it('没有路由内核时渲染普通链接并序列化 search', () => {
    render(
      <DefaultNavigationLink to="/account" search={{ tab: 'security', empty: '' }}>
        账号
      </DefaultNavigationLink>,
    )

    expect(document.querySelector('a')).toHaveAttribute('href', '/account?tab=security')
  })
})

describe('RouterNavigationLink', () => {
  it('路由内核内左键点击走 SPA 导航', async () => {
    function Layout({ children }: { readonly children?: ReactNode }): ReactElement {
      return (
        <div>
          <RouterNavigationLink to="/account" search={{ tab: 'security' }}>
            账号
          </RouterNavigationLink>
          {children}
        </div>
      )
    }

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [
          defineRoute({
            path: '/',
            component: Layout,
            children: [
              defineRoute({ path: '', title: '首页', component: () => <Page>首页内容</Page> }),
              defineRoute({ path: '/account', title: '账号', component: () => <Page>账号内容</Page> }),
            ],
          }),
        ],
      },
    }), browserPlatform, { container, env: {} }))

    const link = container.querySelector('a')
    expect(link).toHaveAttribute('href', '/account?tab=security')
    expect(container.textContent).toContain('首页内容')

    await act(async () => {
      link?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))
    })
    await waitFor(() => {
      expect(container.textContent).toContain('账号内容')
      expect(`${window.location.pathname}${window.location.search}`).toBe('/account?tab=security')
    })

    await act(async () => { await mount.unmount() })
  })
})
