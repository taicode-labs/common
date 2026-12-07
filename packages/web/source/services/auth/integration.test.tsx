import { act, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { defineWeb, defineWebShell } from '../../core/design/app/define.js'
import { defineService } from '../../core/design/unit/define.js'
import { mountWebApp } from '../../core/design/app/mount.js'
import { browserPlatform } from '../../core/builtin/platform/index.js'
import { defineRoute } from '../../core/design/router/route.js'
import { useCore } from '../../core/design/router/runtime/context.js'
import { AuthService } from './auth.js'
import { useAuth } from './context.js'
import { PermissionGuard } from './permission-guard.js'
import { usePermission } from './use-permission.js'

import type { ReactElement } from 'react'
import type { WebAuthService, WebAuthState } from '../../core/builtin/auth/index.js'

beforeEach(() => { window.history.replaceState({}, '', '/') })
afterEach(() => { window.history.replaceState({}, '', '/') })

function createAuth() {
  const loader = vi.fn(async () => ({
    user: { id: 'user-1' },
    permissions: [
      { service: 'notice', operationId: 'read', effect: 'Allow' as const },
    ],
  }))
  const service = new AuthService({ loader, ttlMs: 60_000 })
  const auth = defineService({ name: 'auth', create: () => service })
  return { auth, service, loader }
}

describe('应用级 auth service', () => {
  it('接受普通对象实现 WebAuthService，不要求继承 AuthService', async () => {
    const load = vi.fn(async () => {})
    const user = { id: 'user-1' }
    const state: WebAuthState<typeof user> = {
      ready: true,
      loading: false,
      user,
      authenticated: true,
      size: 1,
      version: 1,
    }
    const service = {
      ready: true,
      loading: false,
      user,
      authenticated: true,
      subscribe: () => () => {},
      snapshot: () => state,
      load,
      refresh: vi.fn(async () => {}),
      reset: vi.fn(),
      can: () => true,
      allows: () => true,
    } satisfies WebAuthService
    const auth = defineService({ name: 'auth', create: () => service })

    function Page(): ReactElement {
      const { allowed } = usePermission('notice:read')
      return <main>{String(allowed)}</main>
    }

    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      services: [auth],
      auth: {
        service: auth,
        onUnauthenticated: () => '/sign-in',
        onDenied: () => '/forbidden',
      },
      routes: [defineRoute({ path: '/', title: '首页', component: Page })],
    }), { container, env: {} }))

    expect(container.textContent).toBe('true')
    expect(load).toHaveBeenCalled()

    await act(async () => { await mount.unmount() })
  })

  it('useAuth<typeof app>() 保留业务 auth service 的登录扩展方法', async () => {
    class SigninAuth extends AuthService<{ readonly id: string }> {
      signIn(): string {
        return 'signed-in'
      }
    }
    const service = new SigninAuth({
      loader: async () => ({ user: { id: 'user-1' }, permissions: [] }),
    })
    const auth = defineService({ name: 'auth', create: () => service })

    function Page(): ReactElement {
      const current = useAuth<typeof app>()
      return <main>{current.signIn()}</main>
    }

    const app = defineWeb(browserPlatform, {
      services: [auth],
      auth: {
        service: auth,
        onUnauthenticated: () => '/sign-in',
        onDenied: () => '/forbidden',
      },
      routes: [defineRoute({ path: '/', title: '首页', component: Page })],
    })

    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(app, { container, env: {} }))

    expect(container.textContent).toBe('signed-in')

    await act(async () => { await mount.unmount() })
  })

  it('auth.service 必须登记在 services 槽位', () => {
    const { auth } = createAuth()

    expect(() => defineWeb(browserPlatform, {
      services: [],
      auth: {
        service: auth,
        onUnauthenticated: () => '/sign-in',
        onDenied: () => '/forbidden',
      },
      routes: [defineRoute({ path: '/', title: '首页', component: () => <main>home</main> })],
    })).toThrow('auth.service "auth" 必须登记在 services 槽位')
  })

  it('启动时预加载权限快照，并注入 useCore().auth', async () => {
    const { auth, service, loader } = createAuth()
    let shellInjected: unknown
    let pageInjected: unknown

    const shell = defineWebShell({
      create: () => function Shell({ children }) {
        shellInjected = useCore().auth
        return <>{children}</>
      },
    })

    function Page(): ReactElement {
      pageInjected = useCore().auth
      return <main>home</main>
    }

    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      shell,
      services: [auth],
      auth: {
        service: auth,
        onUnauthenticated: () => '/sign-in',
        onDenied: () => '/forbidden',
      },
      routes: [defineRoute({ path: '/', title: '首页', component: Page })],
    }), { container, env: {} }))

    expect(shellInjected).toBe(service)
    expect(pageInjected).toBe(service)
    expect(loader).toHaveBeenCalledTimes(1)
    expect(service.ready).toBe(true)

    await act(async () => { await mount.unmount() })
  })

  it('Hook 与 PermissionGuard 直接读取应用级快照，不需要再包 Provider', async () => {
    const { auth, loader } = createAuth()

    function Page(): ReactElement {
      const result = usePermission('notice:read')
      return (
        <main>
          <span>{result.loaded ? String(result.allowed) : 'loading'}</span>
          <PermissionGuard permission="notice:write" fallback={<span>denied</span>}>
            <span>write</span>
          </PermissionGuard>
        </main>
      )
    }

    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      services: [auth],
      auth: {
        service: auth,
        onUnauthenticated: () => '/sign-in',
        onDenied: () => '/forbidden',
      },
      routes: [defineRoute({ path: '/', title: '首页', component: Page })],
    }), { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('true') })
    expect(container.textContent).toContain('denied')
    expect(container.textContent).not.toContain('write')
    expect(loader).toHaveBeenCalledTimes(1)

    await act(async () => { await mount.unmount() })
  })

  it('路由 meta 自动执行权限守卫，拒绝后进入业务指定页面', async () => {
    const { auth, loader } = createAuth()
    const forbidden = (): ReactElement => <main>forbidden-page</main>
    const protectedPage = (): ReactElement => <main>protected-page</main>

    window.history.replaceState({}, '', '/protected')
    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      services: [auth],
      auth: {
        service: auth,
        onUnauthenticated: () => '/sign-in',
        onDenied: () => '/forbidden',
      },
      routes: [
        defineRoute({
          path: '/protected',
          title: '受保护页面',
          component: protectedPage,
          meta: { permission: 'notice:write' },
        }),
        defineRoute({ path: '/forbidden', title: '无权访问', component: forbidden }),
      ],
    }), { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('forbidden-page') })
    expect(container.textContent).not.toContain('protected-page')
    expect(loader).toHaveBeenCalledTimes(1)

    await act(async () => { await mount.unmount() })
  })

  it('requiresAuth 由同一 auth service 判定，匿名用户进入登录页', async () => {
    const loader = vi.fn(async () => ({ user: null, permissions: [] }))
    const service = new AuthService({ loader })
    const auth = defineService({ name: 'auth', create: () => service })

    window.history.replaceState({}, '', '/protected')
    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      services: [auth],
      auth: {
        service: auth,
        onUnauthenticated: () => '/sign-in',
        onDenied: () => '/forbidden',
      },
      routes: [
        defineRoute({
          path: '/protected',
          title: '受保护页面',
          component: () => <main>protected-page</main>,
          meta: { requiresAuth: true },
        }),
        defineRoute({ path: '/sign-in', title: '登录', component: () => <main>sign-in-page</main> }),
      ],
    }), { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('sign-in-page') })
    expect(container.textContent).not.toContain('protected-page')
    expect(loader).toHaveBeenCalledTimes(1)

    await act(async () => { await mount.unmount() })
  })

  it('requiresAuth 放行 auth service 已登录用户', async () => {
    const { auth } = createAuth()

    window.history.replaceState({}, '', '/protected')
    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      services: [auth],
      auth: {
        service: auth,
        onUnauthenticated: () => '/sign-in',
        onDenied: () => '/forbidden',
      },
      routes: [
        defineRoute({
          path: '/protected',
          title: '受保护页面',
          component: () => <main>protected-page</main>,
          meta: { requiresAuth: true },
        }),
        defineRoute({ path: '/sign-in', title: '登录', component: () => <main>sign-in-page</main> }),
      ],
    }), { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('protected-page') })
    expect(container.textContent).not.toContain('sign-in-page')

    await act(async () => { await mount.unmount() })
  })

  it('没有权限声明的页面仍按全局配置预加载快照', async () => {
    const { auth, loader } = createAuth()

    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      services: [auth],
      auth: {
        service: auth,
        onUnauthenticated: () => '/sign-in',
        onDenied: () => '/forbidden',
      },
      routes: [defineRoute({ path: '/', title: '首页', component: () => <main>home</main> })],
    }), { container, env: {} }))

    expect(loader).toHaveBeenCalledTimes(1)
    expect(mount.handle.get(auth).ready).toBe(true)

    await act(async () => { await mount.unmount() })
  })

  it('全局预加载失败不阻断无权限要求的页面，并进入 startupErrors', async () => {
    const failure = new Error('preload failed')
    class BrokenAuth extends AuthService {
      override async load(): Promise<void> {
        throw failure
      }
    }
    const auth = defineService({
      name: 'auth',
      create: () => new BrokenAuth({ loader: async () => ({ user: null, permissions: [] }) }),
    })

    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      services: [auth],
      auth: {
        service: auth,
        onUnauthenticated: () => '/sign-in',
        onDenied: () => '/forbidden',
      },
      routes: [defineRoute({ path: '/', title: '首页', component: () => <main>home</main> })],
    }), { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('home') })
    expect(mount.handle.startupErrors).toContain(failure)

    await act(async () => { await mount.unmount() })
  })

  it('preload: false 时由首个权限守卫懒加载，业务页面不会先于权限快照渲染', async () => {
    const { auth, service, loader } = createAuth()
    const seen: string[] = []

    window.history.replaceState({}, '', '/protected')
    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      services: [auth],
      auth: {
        service: auth,
        onUnauthenticated: () => '/sign-in',
        onDenied: () => '/forbidden',
        preload: false,
      },
      routes: [
        defineRoute({
          path: '/protected',
          title: '受保护页面',
          meta: { permission: 'notice:read' },
          component: () => {
            seen.push(`page:${String(service.ready)}`)
            return <main>protected-page</main>
          },
        }),
      ],
    }), { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('protected-page') })
    expect(loader).toHaveBeenCalledTimes(1)
    expect(seen).toEqual(['page:true'])

    await act(async () => { await mount.unmount() })
  })

  it('strategy: refresh 复用启动快照，再次进入受保护路由时刷新', async () => {
    const { auth, loader } = createAuth()

    function Home(): ReactElement {
      const router = useCore().router
      return <button type="button" onClick={() => { router.navigate('/protected') }}>open</button>
    }

    function Protected(): ReactElement {
      const router = useCore().router
      return (
        <>
          <main>protected-page</main>
          <button type="button" onClick={() => { router.navigate('/') }}>home</button>
        </>
      )
    }

    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      services: [auth],
      auth: {
        service: auth,
        onUnauthenticated: () => '/sign-in',
        onDenied: () => '/forbidden',
        strategy: 'refresh',
      },
      routes: [
        defineRoute({ path: '/', title: '首页', component: Home }),
        defineRoute({
          path: '/protected',
          title: '受保护页面',
          meta: { permission: 'notice:read' },
          component: Protected,
        }),
      ],
    }), { container, env: {} }))

    expect(loader).toHaveBeenCalledTimes(1)
    await act(async () => {
      fireEvent.click(container.querySelector('button') as HTMLButtonElement)
    })
    await waitFor(() => { expect(container.textContent).toContain('protected-page') })
    expect(loader).toHaveBeenCalledTimes(1)

    await act(async () => {
      fireEvent.click(container.querySelector('button') as HTMLButtonElement)
    })
    await waitFor(() => { expect(container.textContent).toContain('open') })
    await act(async () => {
      fireEvent.click(container.querySelector('button') as HTMLButtonElement)
    })
    await waitFor(() => { expect(container.textContent).toContain('protected-page') })
    expect(loader).toHaveBeenCalledTimes(2)

    await act(async () => { await mount.unmount() })
  })

  it('strategy: refresh 不重复拉取启动时刚预加载的快照', async () => {
    const { auth, loader } = createAuth()

    window.history.replaceState({}, '', '/protected')
    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      services: [auth],
      auth: {
        service: auth,
        onUnauthenticated: () => '/sign-in',
        onDenied: () => '/forbidden',
        strategy: 'refresh',
      },
      routes: [
        defineRoute({
          path: '/protected',
          title: '受保护页面',
          meta: { permission: 'notice:read' },
          component: () => <main>protected-page</main>,
        }),
      ],
    }), { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('protected-page') })
    expect(loader).toHaveBeenCalledTimes(1)

    await act(async () => { await mount.unmount() })
  })
})
