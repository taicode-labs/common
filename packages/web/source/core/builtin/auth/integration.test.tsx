import { act, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { defineAuth } from '../../design/app/auth.js'
import { defineApp } from '../../design/app/define.js'
import { mountApp } from '../../design/app/mount.js'
import { RouteAccessView } from '../../design/router/runtime/access-view.js'
import { defineRoute } from '../../design/router/route.js'
import { defineClient } from '../../design/unit/define.js'
import { browserPlatform } from '../platform/index.js'
import { useAuth } from './context.js'
import { PermissionGuard } from './permission-guard.js'
import { usePermissions } from './use-permission.js'

import type { ReactElement, ReactNode } from 'react'
import type { AuthService } from './index.js'

beforeEach(() => { window.history.replaceState({}, '', '/') })
afterEach(() => { window.history.replaceState({}, '', '/') })

function createAuth() {
  const loadSession = vi.fn(async () => ({
    user: { id: 'user-1' },
    permissions: [
      { service: 'notice', operationId: 'read', effect: 'Allow' as const },
    ],
  }))
  return {
    auth: defineAuth({
      provider: { loadSession },
    }),
    loadSession,
  }
}

describe('应用级 auth provider', () => {
  it('内核持有生命周期，provider 只按 uses 读取依赖并加载快照', async () => {
    const profile = defineClient({
      name: 'profile',
      create: () => ({ source: 'account-client' }),
    })
    const events: string[] = []
    const auth = defineAuth({
      uses: [profile] as const,
      provider: {
        loadSession: async ({ clients }) => {
          events.push(`load:${clients.profile.source}`)
          return { user: { id: 'user-1' }, permissions: [] }
        },
      },
    })

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        clients: [profile],
        routes: [defineRoute({ path: '/', title: '首页', component: () => <main>home</main> })],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

    expect(container.textContent).toBe('home')
    expect(events).toEqual(['load:account-client'])

    await act(async () => { await mount.unmount() })
    expect(events).toEqual(['load:account-client'])
  })

  it('启动时预加载权限快照，并把同一实例注入 useAuth', async () => {
    const { auth, loadSession } = createAuth()
    let layoutInjected: AuthService | undefined
    let pageInjected: AuthService | undefined

    function Layout({ children }: { readonly children?: ReactNode }): ReactElement {
      layoutInjected = useAuth()
      return <>{children}</>
    }

    function Page(): ReactElement {
      pageInjected = useAuth()
      return <main>home</main>
    }

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({
          path: '/',
          component: Layout,
          children: [defineRoute({ path: '', title: '首页', component: Page })],
        })],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

    expect(layoutInjected).toBe(pageInjected)
    expect(layoutInjected?.ready).toBe(true)
    expect(layoutInjected?.user).toEqual({ id: 'user-1' })
    expect(loadSession).toHaveBeenCalledTimes(1)

    await act(async () => { await mount.unmount() })
  })

  it('Hook 与 PermissionGuard 直接读取内核快照，不需要 Provider', async () => {
    const { auth, loadSession } = createAuth()

    function Page(): ReactElement {
      const permissions = usePermissions()
      return (
        <main>
          <span>{permissions.loaded ? String(permissions.allows('notice:read')) : 'loading'}</span>
          <PermissionGuard access="notice:write" fallback={<span>denied</span>}>
            <span>write</span>
          </PermissionGuard>
        </main>
      )
    }

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({ path: '/', title: '首页', component: Page })],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('true') })
    expect(container.textContent).toContain('denied')
    expect(container.textContent).not.toContain('write')
    expect(loadSession).toHaveBeenCalledTimes(1)

    await act(async () => { await mount.unmount() })
  })

  it('无权限时在命中位置渲染内置页，保留外壳且不执行 loader', async () => {
    const { auth } = createAuth()
    const events: string[] = []

    function Layout(props: { readonly children?: ReactNode }): ReactElement {
      return <section>layout-shell{props.children}</section>
    }

    window.history.replaceState({}, '', '/app/secret')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({
          path: '/app',
          title: '应用',
          component: Layout,
          children: [defineRoute({
            path: 'secret',
            title: '机密',
            access: 'notice:write',
            component: () => <main>secret-page</main>,
            loader: () => {
              events.push('loader')
              return null
            },
          })],
        })],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('无权限访问') })
    expect(container.textContent).toContain('layout-shell')
    expect(container.textContent).not.toContain('secret-page')
    expect(events).toEqual([])
    expect(mount.handle.startupErrors).toHaveLength(0)

    await act(async () => { await mount.unmount() })
  })

  it('匿名用户访问 authenticated 页面时渲染内置需要登录页', async () => {
    const auth = defineAuth({
      provider: {
        loadSession: async () => ({ user: null, permissions: [] }),
      },
    })

    window.history.replaceState({}, '', '/protected')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({
          path: '/protected',
          title: '受保护页面',
          access: 'authenticated',
          component: () => <main>protected-page</main>,
        })],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('需要登录') })
    expect(container.textContent).not.toContain('protected-page')

    await act(async () => { await mount.unmount() })
  })

  it('配置票据 provider 后自动拉起登录，并在完成后重试被拦截路由', async () => {
    const signinUrl = 'https://account.taicode.dev/sign-in/ticket-retry'
    let user: { readonly id: string } | null = null
    let checks = 0
    const loadSession = vi.fn(async () => ({ user, permissions: [] }))
    const requestTicket = vi.fn(async () => ({
      ticket: 'ticket-retry',
      signinUrl,
      expiredTime: new Date(Date.now() + 60_000).toISOString(),
    }))
    const inspectTicket = vi.fn(async () => {
      checks += 1
      if (checks === 1) return { status: 'Pending' as const }
      user = { id: 'user-1' }
      return { status: 'Finished' as const, token: 'token-retry' }
    })
    const auth = defineAuth({
      provider: { loadSession, requestTicket, inspectTicket },
    })
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)

    window.history.replaceState({}, '', '/protected')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({
          path: '/protected',
          title: '受保护页面',
          access: 'authenticated',
          component: () => <main>protected-page</main>,
        })],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('protected-page') }, { timeout: 8000 })
    expect(container.textContent).not.toContain('需要登录')
    expect(open).toHaveBeenCalledWith(signinUrl, '_blank')
    expect(requestTicket).toHaveBeenCalledTimes(1)
    expect(loadSession).toHaveBeenCalledTimes(2)

    open.mockRestore()
    await act(async () => { await mount.unmount() })
  })

  it('已有登录快照时，残留的未登录视图不会重新申请票据', async () => {
    const requestTicket = vi.fn(async () => ({
      ticket: 'ticket-stale',
      signinUrl: 'https://account.taicode.dev/sign-in/ticket-stale',
      expiredTime: new Date(Date.now() + 60_000).toISOString(),
    }))
    const inspectTicket = vi.fn(async () => ({ status: 'Pending' as const }))
    const auth = defineAuth({
      provider: {
        loadSession: async () => ({ user: { id: 'user-1' }, permissions: [] }),
        requestTicket,
        inspectTicket,
      },
    })
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({
          path: '/',
          title: '首页',
          component: () => <RouteAccessView kind="unauthenticated" />,
        })],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

    await act(async () => { await new Promise(resolve => setTimeout(resolve, 150)) })
    expect(requestTicket).not.toHaveBeenCalled()
    expect(inspectTicket).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()

    open.mockRestore()
    await act(async () => { await mount.unmount() })
  })

  it('多个未登录视图共享一张票据时只自动打开一次登录窗口', async () => {
    const signinUrl = 'https://account.taicode.dev/sign-in/ticket-shared'
    const requestTicket = vi.fn(async () => ({
      ticket: 'ticket-shared',
      signinUrl,
      expiredTime: new Date(Date.now() + 60_000).toISOString(),
    }))
    const inspectTicket = vi.fn(async () => ({ status: 'Pending' as const }))
    const auth = defineAuth({
      provider: {
        loadSession: async () => ({ user: null, permissions: [] }),
        requestTicket,
        inspectTicket,
      },
    })
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({
          path: '/',
          title: '首页',
          component: () => (
            <>
              <RouteAccessView kind="unauthenticated" />
              <RouteAccessView kind="unauthenticated" />
              <RouteAccessView kind="unauthenticated" />
            </>
          ),
        })],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(open).toHaveBeenCalledWith(signinUrl, '_blank') })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 150)) })
    expect(requestTicket).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledTimes(1)

    open.mockRestore()
    await act(async () => { await mount.unmount() })
  })
})
