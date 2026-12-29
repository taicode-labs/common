import { act, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { catchIt } from '@taicode/common-base'

import { defineApp } from '../../design/app/define.js'
import { mountApp } from '../../design/app/mount.js'
import { defineRoute } from '../../design/router/route.js'
import { useCore } from '../../design/router/runtime/context.js'
import { defineClient } from '../../design/unit/define.js'
import { browserPlatform } from '../platform/index.js'
import { DefaultAuthService } from './service.js'
import { useAuth } from './context.js'
import { PermissionGuard } from './permission-guard.js'
import { usePermissions } from './use-permission.js'

import type { ReactElement, ReactNode } from 'react'
import type { AuthConfig, AuthServiceBinding } from '../../design/app/auth.js'
import type { SigninApiError } from './signin.js'
import type { AuthService, AuthState, SigninCheckResult, SigninTicket } from './index.js'

beforeEach(() => { window.history.replaceState({}, '', '/') })
afterEach(() => { window.history.replaceState({}, '', '/') })

const redirects = {
  onUnauthenticated: () => '/sign-in',
  onDenied: () => '/forbidden',
} satisfies AuthServiceBinding

function createAuth(binding: AuthServiceBinding = redirects) {
  const loader = vi.fn(async () => ({
    user: { id: 'user-1' },
    permissions: [
      { service: 'notice', operationId: 'read', effect: 'Allow' as const },
    ],
  }))
  const service = new DefaultAuthService({ loader, ttlMs: 60_000 })
  const auth = { ...binding, create: () => service } satisfies AuthConfig
  return { auth, service, loader }
}

describe('应用级 auth service', () => {
  it('modules.auth 按 uses 装配，并执行 create / init / dispose', async () => {
    const profile = defineClient({
      name: 'profile',
      create: () => ({ source: 'account-client' }),
    })
    const events: string[] = []
    const auth = {
      uses: [profile] as const,
      create: ({ clients }) => {
        events.push(`create:${clients.profile.source}`)
        return new DefaultAuthService({
          loader: async () => ({ user: { id: 'user-1' }, permissions: [] }),
        })
      },
      init: () => {
        events.push('init')
      },
      dispose: () => {
        events.push('dispose')
      },
    } satisfies AuthConfig<[typeof profile]>

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        clients: [profile],
        routes: [defineRoute({ path: '/', title: '首页', component: () => <main>home</main> })],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

    expect(container.textContent).toBe('home')
    expect(events).toEqual(['create:account-client', 'init'])

    await act(async () => { await mount.unmount() })
    expect(events).toEqual(['create:account-client', 'init', 'dispose'])
  })

  it('接受普通对象实现 AuthService，不要求继承 DefaultAuthService', async () => {
    const load = vi.fn(async () => {})
    const user = { id: 'user-1' }
    const state: AuthState<typeof user> = {
      ready: true,
      loading: false,
      user,
      authenticated: true,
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
      allows: () => true,
      allowsAny: () => true,
      authorize: async () => 'allowed',
    } satisfies AuthService
    const auth = { ...redirects, create: () => service } satisfies AuthConfig

    function Page(): ReactElement {
      const permissions = usePermissions()
      return <main>{String(permissions.allows('notice:read'))}</main>
    }

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({ path: '/', title: '首页', component: Page })],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

    expect(container.textContent).toBe('true')
    expect(load).toHaveBeenCalled()

    await act(async () => { await mount.unmount() })
  })

  it('useAuth<typeof app>() 保留业务 auth service 的登录扩展方法', async () => {
    class SigninAuth extends DefaultAuthService<{ readonly id: string }> {
      signIn(): string {
        return 'signed-in'
      }
    }
    const service = new SigninAuth({
      loader: async () => ({ user: { id: 'user-1' }, permissions: [] }),
    })
    const auth = { ...redirects, create: () => service } satisfies AuthConfig

    function Page(): ReactElement {
      const current = useAuth<typeof app>()
      return <main>{current.signIn()}</main>
    }

    const app = defineApp({
      modules: {
        routes: [defineRoute({ path: '/', title: '首页', component: Page })],
        auth,
      },
    })

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(app, browserPlatform, { container, env: {} }))

    expect(container.textContent).toBe('signed-in')

    await act(async () => { await mount.unmount() })
  })

  it('auth 只通过 modules.auth 登记，不接受旧 service 字段', () => {
    const { auth } = createAuth()

    expect(() => defineApp({
      modules: {
        services: [auth] as never,
      },
    })).toThrow(/只接受 service 模块/)
    expect(() => defineApp({
      modules: {
        auth: { ...auth, service: {} } as never,
      },
    })).toThrow(/不再接受 service/)
  })

  it('启动时预加载权限快照，并通过 useAuth 注入应用级 auth service', async () => {
    const { auth, service, loader } = createAuth()
    let layoutInjected: unknown
    let pageInjected: unknown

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

    expect(layoutInjected).toBe(service)
    expect(pageInjected).toBe(service)
    expect(loader).toHaveBeenCalledTimes(1)
    expect(service.ready).toBe(true)

    await act(async () => { await mount.unmount() })
  })

  it('Hook 与 PermissionGuard 直接读取应用级快照，不需要再包 Provider', async () => {
    const { auth, loader } = createAuth()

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
    expect(loader).toHaveBeenCalledTimes(1)

    await act(async () => { await mount.unmount() })
  })

  it('路由 access 自动执行权限守卫，拒绝后进入业务指定页面', async () => {
    const { auth, loader } = createAuth()
    const forbidden = (): ReactElement => <main>forbidden-page</main>
    const protectedPage = (): ReactElement => <main>protected-page</main>

    window.history.replaceState({}, '', '/protected')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [
            defineRoute({
                path: '/protected',
                title: '受保护页面',
                component: protectedPage,
                access: 'notice:write',
            }),
            defineRoute({ path: '/forbidden', title: '无权访问', component: forbidden }),
        ],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('forbidden-page') })
    expect(container.textContent).not.toContain('protected-page')
    expect(loader).toHaveBeenCalledTimes(1)

    await act(async () => { await mount.unmount() })
  })

  it('access: authenticated 由同一 auth service 判定，匿名用户进入登录页', async () => {
    const loader = vi.fn(async () => ({ user: null, permissions: [] }))
    const service = new DefaultAuthService({ loader })
    const auth = { ...redirects, create: () => service } satisfies AuthConfig

    window.history.replaceState({}, '', '/protected')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [
            defineRoute({
                path: '/protected',
                title: '受保护页面',
                component: () => <main>protected-page</main>,
                access: 'authenticated',
            }),
            defineRoute({ path: '/sign-in', title: '登录', component: () => <main>sign-in-page</main> }),
        ],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('sign-in-page') })
    expect(container.textContent).not.toContain('protected-page')
    expect(loader).toHaveBeenCalledTimes(1)

    await act(async () => { await mount.unmount() })
  })

  it('access: authenticated 放行 auth service 已登录用户', async () => {
    const { auth } = createAuth()

    window.history.replaceState({}, '', '/protected')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [
            defineRoute({
                path: '/protected',
                title: '受保护页面',
                component: () => <main>protected-page</main>,
                access: 'authenticated',
            }),
            defineRoute({ path: '/sign-in', title: '登录', component: () => <main>sign-in-page</main> }),
        ],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('protected-page') })
    expect(container.textContent).not.toContain('sign-in-page')

    await act(async () => { await mount.unmount() })
  })

  it('没有权限声明的页面仍按全局配置预加载快照', async () => {
    const { auth, loader } = createAuth()
    let injected: AuthService | undefined

    function Page(): ReactElement {
      injected = useAuth()
      return <main>home</main>
    }

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({ path: '/', title: '首页', component: Page })],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

    expect(loader).toHaveBeenCalledTimes(1)
    expect(injected?.ready).toBe(true)

    await act(async () => { await mount.unmount() })
  })

  it('全局预加载失败不阻断无权限要求的页面，并进入 startupErrors', async () => {
    const failure = new Error('preload failed')
    class BrokenAuth extends DefaultAuthService {
      override async load(): Promise<void> {
        throw failure
      }
    }
    const auth = {
      create: () => new BrokenAuth({ loader: async () => ({ user: null, permissions: [] }) }),
    } satisfies AuthConfig

    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [defineRoute({ path: '/', title: '首页', component: () => <main>home</main> })],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('home') })
    expect(mount.handle.startupErrors).toContain(failure)

    await act(async () => { await mount.unmount() })
  })

  it('preload: false 时由首个权限守卫懒加载，业务页面不会先于权限快照渲染', async () => {
    const { auth, service, loader } = createAuth({ ...redirects, preload: false })
    const seen: string[] = []

    window.history.replaceState({}, '', '/protected')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [
            defineRoute({
                path: '/protected',
                title: '受保护页面',
                access: 'notice:read',
                component: () => {
                    seen.push(`page:${String(service.ready)}`);
                    return <main>protected-page</main>;
                },
            }),
        ],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('protected-page') })
    expect(loader).toHaveBeenCalledTimes(1)
    expect(seen).toEqual(['page:true'])

    await act(async () => { await mount.unmount() })
  })

  it('strategy: refresh 复用启动快照，再次进入受保护路由时刷新', async () => {
    const { auth, loader } = createAuth({ ...redirects, strategy: 'refresh' })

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
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [
            defineRoute({ path: '/', title: '首页', component: Home }),
            defineRoute({
                path: '/protected',
                title: '受保护页面',
                access: 'notice:read',
                component: Protected,
            }),
        ],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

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
    const { auth, loader } = createAuth({ ...redirects, strategy: 'refresh' })

    window.history.replaceState({}, '', '/protected')
    const container = document.createElement('div')
    const mount = await act(async () => mountApp(defineApp({
      modules: {
        routes: [
            defineRoute({
                path: '/protected',
                title: '受保护页面',
                access: 'notice:read',
                component: () => <main>protected-page</main>,
            }),
        ],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('protected-page') })
    expect(loader).toHaveBeenCalledTimes(1)

    await act(async () => { await mount.unmount() })
  })

  it('未配置 onDenied 时在被拦截页面内渲染内置无权限页，保留外壳且不执行 loader', async () => {
    const { auth } = createAuth({})
    const events: string[] = []

    interface LayoutProps {
      readonly children?: ReactNode
    }
    function Layout(props: LayoutProps): ReactElement {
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
                        loader: () => { events.push('loader'); return null; },
                    })],
            })],
        auth,
      },
    }), browserPlatform, { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('无权限访问') })
    // 布局外壳仍在，只有被拦截的页面被换成内置说明页
    expect(container.textContent).toContain('layout-shell')
    expect(container.textContent).not.toContain('secret-page')
    expect(events).toEqual([])
    // 权限拒绝是正常结果，不应计入启动错误
    expect(mount.handle.startupErrors).toHaveLength(0)

    await act(async () => { await mount.unmount() })
  })

  it('未配置 onUnauthenticated 时渲染内置需要登录页', async () => {
    const loader = vi.fn(async () => ({ user: null, permissions: [] }))
    const service = new DefaultAuthService({ loader })
    const auth = { create: () => service } satisfies AuthConfig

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

  it('内置「需要登录」页自动拉起票据登录并打开登录页', async () => {
    const signinUrl = 'https://account.taicode.dev/sign-in/ticket-auto'
    const applySignin = vi.fn(() => catchIt<SigninTicket, SigninApiError>(Promise.resolve({
      ticket: 'ticket-auto',
      signinUrl,
      expiredTime: new Date(Date.now() + 60_000).toISOString(),
    })))
    const checkStatus = vi.fn(() => catchIt<SigninCheckResult, SigninApiError>(Promise.resolve({ status: 'Pending' })))
    const loader = vi.fn(async () => ({ user: null, permissions: [] }))
    const service = new DefaultAuthService({ loader, signin: { applySignin, checkStatus, pollInterval: 60_000 } })
    const auth = { create: () => service } satisfies AuthConfig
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

    await waitFor(() => { expect(container.textContent).toContain('需要登录') })
    await waitFor(() => { expect(open).toHaveBeenCalledWith(signinUrl, '_blank') })
    expect(applySignin).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('立即登录')

    open.mockRestore()
    await act(async () => { await mount.unmount() })
  })

  it('autoSignin: false 时内置「需要登录」页不自动发起登录', async () => {
    const applySignin = vi.fn(() => catchIt<SigninTicket, SigninApiError>(Promise.resolve({
      ticket: 'ticket-manual',
      signinUrl: 'https://account.taicode.dev/sign-in/ticket-manual',
      expiredTime: new Date(Date.now() + 60_000).toISOString(),
    })))
    const checkStatus = vi.fn(() => catchIt<SigninCheckResult, SigninApiError>(Promise.resolve({ status: 'Pending' })))
    const loader = vi.fn(async () => ({ user: null, permissions: [] }))
    const service = new DefaultAuthService({ loader, signin: { applySignin, checkStatus, pollInterval: 60_000 } })
    const auth = { autoSignin: false, create: () => service } satisfies AuthConfig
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

    await waitFor(() => { expect(container.textContent).toContain('需要登录') })
    expect(container.textContent).toContain('立即登录')
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 150)) })
    expect(applySignin).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()

    open.mockRestore()
    await act(async () => { await mount.unmount() })
  })

  it('登录成功后自动重试被未登录拦下的路由', async () => {
    const signinUrl = 'https://account.taicode.dev/sign-in/ticket-retry'
    let user: { readonly id: string } | null = null
    let checks = 0
    const loader = vi.fn(async () => ({ user, permissions: [] }))
    const applySignin = vi.fn(() => catchIt<SigninTicket, SigninApiError>(Promise.resolve({
      ticket: 'ticket-retry',
      signinUrl,
      expiredTime: new Date(Date.now() + 60_000).toISOString(),
    })))
    const checkStatus = vi.fn(() => {
      checks += 1
      if (checks === 1) return catchIt<SigninCheckResult, SigninApiError>(Promise.resolve({ status: 'Pending' }))
      user = { id: 'user-1' }
      return catchIt<SigninCheckResult, SigninApiError>(Promise.resolve({ status: 'Finished', token: 'token-retry' }))
    })
    const service = new DefaultAuthService({
      loader,
      signin: { applySignin, checkStatus, pollInterval: 5, successDisplayDuration: 1 },
    })
    const auth = { create: () => service } satisfies AuthConfig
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

    await waitFor(() => { expect(container.textContent).toContain('protected-page') })
    expect(container.textContent).not.toContain('需要登录')
    expect(open).toHaveBeenCalledWith(signinUrl, '_blank')
    expect(applySignin).toHaveBeenCalledTimes(1)
    expect(loader).toHaveBeenCalledTimes(2)

    open.mockRestore()
    await act(async () => { await mount.unmount() })
  })
})
