import { lazy } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { defineApp } from './define.js'
import { defineModule } from '../unit/define.js'
import { defineGuard } from '../router/guard.js'
import { browserPlatform } from '../../builtin/platform/index.js'
import { renderApp } from './render.js'
import { defineRoute } from '../router/route.js'
import { defineSearch, searchField } from '../router/search.js'
import { StatefulService } from '../../builtin/state/index.js'
import { useServiceState } from '../../builtin/state/use-service-state.js'

import type { RouteComponentProps } from '../router/route.js'
import type { ReactElement } from 'react'

/** React 会在相邻文本节点之间插入 `<!-- -->`，断言前先去掉 */
function textOf(html: string): string {
  return html.replace(/<!-- -->/g, '')
}

describe('renderApp', () => {
  it('按 URL 装配、执行 loader，返回 HTML 与合并后的 head', async () => {
    const disposed: string[] = []
    const settings = defineModule('service', {
      name: 'settings',
      create: () => ({ site: 'taicode' }),
      dispose: () => { disposed.push('settings') },
    })
    const schema = defineSearch({ tab: searchField.string({ optional: true }) })

    const app = defineApp({
      modules: {
        services: [settings],
        routes: [
            defineRoute({
                path: '/about',
                title: '关于',
                head: {
                    title: '关于我们',
                    description: '公司介绍',
                    meta: [{ property: 'og:type', content: 'website' }],
                },
                search: schema,
                loader: ({ search }) => ({ tab: search.tab ?? 'none' }),
                component: ({ data }: RouteComponentProps<'/about', {
                    tab?: string;
                }, {
                    tab: string;
                }>) => (<main>about:{data.tab}</main>),
            }),
        ],
      },
    })

    const result = await renderApp(app, browserPlatform, { url: '/about?tab=intro', env: {} })

    expect(textOf(result.html)).toContain('about:intro')
    expect(result.head).toEqual({
      title: '关于我们',
      description: '公司介绍',
      meta: [{ property: 'og:type', content: 'website' }],
    })
    expect(result.startupErrors).toEqual([])
    // 每次渲染都是独立装配，返回前模块已经释放
    expect(disposed).toEqual(['settings'])
  })

  it('ready 属于浏览器首次提交，SSR 渲染不执行', async () => {
    const ready = vi.fn()
    const settings = defineModule('service', {
      name: 'settings',
      create: () => ({ site: 'taicode' }),
      ready,
    })

    const result = await renderApp(defineApp({
      modules: {
        services: [settings],
        routes: [defineRoute({ path: '/', title: '首页', component: () => <main>server html</main> })],
      },
    }), browserPlatform, { url: '/', env: {} })

    expect(textOf(result.html)).toContain('server html')
    expect(ready).not.toHaveBeenCalled()
  })

  it('守卫与 loader 拿到 request（cookie / header），server: skip 的守卫不执行', async () => {
    const seen: string[] = []
    let guardKeys: string[] = []
    let loaderKeys: string[] = []
    const session = defineModule('service', {
      name: 'session',
      create: () => ({ user: undefined as string | undefined }),
    })

    const app = defineApp({
      modules: {
        services: [session],
        guards: [
            defineGuard({
                uses: [session],
                run: (context) => {
                    guardKeys = Object.keys(context).sort();
                    const { request, services } = context;
                    seen.push(`guard:${request?.cookies.session ?? 'anonymous'}`);
                    services.session.user = request?.cookies.session;
                },
            }),
            defineGuard({
                server: 'skip',
                run: () => { seen.push('skip-guard'); },
            }),
        ],
        routes: [
            defineRoute({
                path: '/private',
                title: '私有',
                loader: {
                    uses: [session],
                    load: (context) => {
                        loaderKeys = Object.keys(context).sort();
                        const { services, request } = context;
                        return { user: services.session.user, referer: request?.headers.referer };
                    },
                },
                component: ({ data }: RouteComponentProps<'/private', Record<string, string | string[]>, {
                    user?: string;
                    referer?: string;
                }>) => (<main>user:{data.user ?? 'none'};from:{data.referer ?? 'none'}</main>),
            }),
        ],
      },
    })

    const result = await renderApp(app, browserPlatform, {
      url: '/private',
      env: {},
      headers: { cookie: 'session=alice; theme=dark', referer: '/records' },
    })

    expect(textOf(result.html)).toContain('user:alice;from:/records')
    expect(seen).toEqual(['guard:alice'])
    expect(guardKeys).toEqual(['match', 'request', 'services', 'signal'])
    expect(loaderKeys).toEqual(['params', 'request', 'search', 'services', 'signal'])
  })

  it('加载 React.lazy 页面后输出真实内容，而不是 fallback', async () => {
    const About = lazy(async () => ({
      default: () => <main>lazy about</main>,
    }))

    const app = defineApp({
      modules: {
        routes: [
            defineRoute({ path: '/', title: '首页', component: () => <main>home</main> }),
            defineRoute({ path: '/about', title: '关于', component: About }),
        ],
      },
    })

    const result = await renderApp(app, browserPlatform, { url: '/about', env: {} })
    expect(result.html).toContain('lazy about')
  })

  it('没有命中的路径输出 404，head 省略', async () => {
    const app = defineApp({
      modules: {
        routes: [defineRoute({ path: '/', title: '首页', component: () => <main>home</main> })],
      },
    })

    const result = await renderApp(app, browserPlatform, { url: '/missing', env: {} })
    expect(result.html).toContain('没有这个页面')
    expect(result.head).toBeUndefined()
  })

  it('useServiceState 在服务端可直接读取快照', async () => {
    class Counter extends StatefulService<{ readonly count: number }> {
      protected build(): { readonly count: number } {
        return { count: 1 }
      }
    }
    const counter = new Counter()
    const counterModule = defineModule('service', { name: 'counter', create: () => counter })
    function CounterPage(): ReactElement {
      const state = useServiceState(counter)
      return <main>count:{state.count}</main>
    }

    const app = defineApp({
      modules: {
        services: [counterModule],
        routes: [
            defineRoute({
                path: '/',
                title: '计数',
                component: CounterPage,
            }),
        ],
      },
    })

    const result = await renderApp(app, browserPlatform, { url: '/', env: {} })
    expect(textOf(result.html)).toContain('count:1')
  })

  it('loader 抛错由错误边界接管，错误进 startupErrors，HTML 照常产出', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const app = defineApp({
      modules: {
        routes: [
            defineRoute({
                path: '/broken',
                title: '错误',
                loader: () => { throw new Error('loader boom'); },
                component: () => <main>never</main>,
                error: ({ error }) => <main>failed:{(error as Error).message}</main>,
            }),
        ],
      },
    })

    const result = await renderApp(app, browserPlatform, { url: '/broken', env: {} })

    expect(textOf(result.html)).toContain('failed:loader boom')
    expect(result.startupErrors).toHaveLength(1)
    expect((result.startupErrors[0] as Error).message).toBe('loader boom')
    spy.mockRestore()
  })

  it('布局路由与 Toaster 都在输出里，且没有 routes 时拒绝渲染', async () => {
    const app = defineApp({
      modules: {
        routes: [defineRoute({
          path: '/',
          component: ({ children }) => <section data-layout="app">{children}</section>,
          children: [defineRoute({ path: '', title: '首页', component: () => <main>home</main> })],
        })],
      },
    })

    const result = await renderApp(app, browserPlatform, { url: '/', env: {} })
    expect(result.html).toContain('data-layout="app"')
    expect(result.html).toContain('home')

    const empty = defineApp({
      modules: {
        services: [defineModule('service', { name: 'noop', create: () => 1 })],
      },
    })
    await expect(renderApp(empty, browserPlatform, { url: '/', env: {} })).rejects.toThrow('renderApp 需要 routes')
  })
})
