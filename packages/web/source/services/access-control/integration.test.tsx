import { act, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { defineWeb, defineWebShell } from '../../core/app.js'
import { defineService } from '../../core/define.js'
import { mountWebApp } from '../../core/mount.js'
import { browserPlatform } from '../../core/platform.js'
import { defineRoute } from '../../core/route.js'
import { useCore } from '../../core/router.js'
import { AccessControl } from './access-control.js'
import { PermissionGuard } from './permission-guard.js'
import { usePermission } from './use-permission.js'

import type { ReactElement } from 'react'

beforeEach(() => { window.history.replaceState({}, '', '/') })
afterEach(() => { window.history.replaceState({}, '', '/') })

function createAccess() {
  const loader = vi.fn(async () => [
    { service: 'notice', operationId: 'read', effect: 'Allow' as const },
  ])
  const control = new AccessControl({ loader, ttlMs: 60_000 })
  const accessControl = defineService({ name: 'accessControl', create: () => control })
  return { accessControl, control, loader }
}

describe('应用级权限上下文', () => {
  it('启动时预加载快照，并注入 useCore().accessControl', async () => {
    const { accessControl, control, loader } = createAccess()
    let shellInjected: unknown
    let pageInjected: unknown

    const shell = defineWebShell({
      create: () => function Shell({ children }) {
        shellInjected = useCore().accessControl
        return <>{children}</>
      },
    })

    function Page(): ReactElement {
      pageInjected = useCore().accessControl
      return <main>home</main>
    }

    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      shell,
      services: [accessControl],
      accessControl: {
        control: accessControl,
        onDenied: () => '/forbidden',
      },
      routes: [defineRoute({ path: '/', title: '首页', component: Page })],
    }), { container, env: {} }))

    expect(shellInjected).toBe(control)
    expect(pageInjected).toBe(control)
    expect(loader).toHaveBeenCalledTimes(1)
    expect(control.inited).toBe(true)

    await act(async () => { await mount.unmount() })
  })

  it('Hook 与 PermissionGuard 直接读取应用级快照，不需要再包 Provider', async () => {
    const { accessControl, loader } = createAccess()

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
      services: [accessControl],
      accessControl: {
        control: accessControl,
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
    const { accessControl, loader } = createAccess()
    const forbidden = (): ReactElement => <main>forbidden-page</main>
    const protectedPage = (): ReactElement => <main>protected-page</main>

    window.history.replaceState({}, '', '/protected')
    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      services: [accessControl],
      accessControl: {
        control: accessControl,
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

  it('没有权限声明的页面仍按全局配置预加载快照', async () => {
    const { accessControl, loader } = createAccess()

    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      services: [accessControl],
      accessControl: {
        control: accessControl,
        onDenied: () => '/forbidden',
      },
      routes: [defineRoute({ path: '/', title: '首页', component: () => <main>home</main> })],
    }), { container, env: {} }))

    expect(loader).toHaveBeenCalledTimes(1)
    expect(mount.handle.get(accessControl).inited).toBe(true)

    await act(async () => { await mount.unmount() })
  })

  it('全局预加载失败不阻断无权限要求的页面，并进入 startupErrors', async () => {
    const failure = new Error('preload failed')
    class BrokenControl extends AccessControl {
      override async load(): Promise<void> {
        throw failure
      }
    }
    const accessControl = defineService({
      name: 'accessControl',
      create: () => new BrokenControl({ loader: async () => [] }),
    })

    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      services: [accessControl],
      accessControl: {
        control: accessControl,
        onDenied: () => '/forbidden',
      },
      routes: [defineRoute({ path: '/', title: '首页', component: () => <main>home</main> })],
    }), { container, env: {} }))

    await waitFor(() => { expect(container.textContent).toContain('home') })
    expect(mount.handle.startupErrors).toContain(failure)

    await act(async () => { await mount.unmount() })
  })

  it('preload: false 时由首个权限守卫懒加载，业务页面不会先于权限快照渲染', async () => {
    const { accessControl, control, loader } = createAccess()
    const seen: string[] = []

    window.history.replaceState({}, '', '/protected')
    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      services: [accessControl],
      accessControl: {
        control: accessControl,
        onDenied: () => '/forbidden',
        preload: false,
      },
      routes: [
        defineRoute({
          path: '/protected',
          title: '受保护页面',
          meta: { permission: 'notice:read' },
          component: () => {
            seen.push(`page:${String(control.inited)}`)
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
    const { accessControl, loader } = createAccess()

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
      services: [accessControl],
      accessControl: {
        control: accessControl,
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
    const { accessControl, loader } = createAccess()

    window.history.replaceState({}, '', '/protected')
    const container = document.createElement('div')
    const mount = await act(async () => mountWebApp(defineWeb(browserPlatform, {
      services: [accessControl],
      accessControl: {
        control: accessControl,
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
