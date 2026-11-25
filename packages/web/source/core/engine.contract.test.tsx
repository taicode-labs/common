import {
  Outlet,
  createBrowserHistory,
  createHashHistory,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
} from '@tanstack/react-router'
import { afterEach, describe, expect, it } from 'vitest'

import type { AnyRouter } from '@tanstack/react-router'

/**
 * 引擎契约（设计文档 5.12）：这里直接装配 TanStack 的原生路由，锁定内核依赖的语义。
 *
 * 这些用例不经过内核，只验证「把内核路由树映射成引擎路由树」时的假设；阶段 1 的编译器
 * 必须以这些结论为准。新增依赖或升级大版本时，这组用例是回归网。
 */
function root(): ReturnType<typeof createRootRoute> {
  return createRootRoute({ component: () => <Outlet /> })
}

function matchedIds(router: AnyRouter): string[] {
  return router.state.matches.map((match) => match.routeId)
}

describe('匹配排名', () => {
  it('静态段优先于参数段', async () => {
    const rootRoute = root()
    const staticRoute = createRoute({ getParentRoute: () => rootRoute, path: '/manage', component: () => <div>static</div> })
    const paramRoute = createRoute({ getParentRoute: () => rootRoute, path: '/$id', component: () => <div>param</div> })
    const router = createRouter({
      routeTree: rootRoute.addChildren([paramRoute, staticRoute]),
      history: createMemoryHistory({ initialEntries: ['/manage'] }),
    })
    await router.load()

    expect(matchedIds(router).at(-1)).toBe('/manage')
  })

  it('参数段优先于通配段', async () => {
    const rootRoute = root()
    const paramRoute = createRoute({ getParentRoute: () => rootRoute, path: '/files/$id', component: () => <div>param</div> })
    const splatRoute = createRoute({ getParentRoute: () => rootRoute, path: '/files/$', component: () => <div>splat</div> })
    const router = createRouter({
      routeTree: rootRoute.addChildren([splatRoute, paramRoute]),
      history: createMemoryHistory({ initialEntries: ['/files/readme'] }),
    })
    await router.load()

    expect(matchedIds(router).at(-1)).toBe('/files/$id')
  })

  it('同形的参数路由按声明顺序，先声明的命中', async () => {
    const rootRoute = root()
    const first = createRoute({ getParentRoute: () => rootRoute, path: '/$first', component: () => <div>first</div> })
    const second = createRoute({ getParentRoute: () => rootRoute, path: '/$second', component: () => <div>second</div> })
    const router = createRouter({
      routeTree: rootRoute.addChildren([first, second]),
      history: createMemoryHistory({ initialEntries: ['/value'] }),
    })
    await router.load()

    expect(matchedIds(router).at(-1)).toBe('/$first')
  })
})

describe('可选参数段', () => {
  function localeTree() {
    const rootRoute = root()
    const locale = createRoute({ getParentRoute: () => rootRoute, path: '/{-$locale}', component: () => <Outlet /> })
    const index = createRoute({ getParentRoute: () => locale, path: '/', component: () => <div>index</div> })
    const manage = createRoute({ getParentRoute: () => locale, path: '/manage', component: () => <div>manage</div> })
    return rootRoute.addChildren([locale.addChildren([index, manage])])
  }

  it('没有 locale 时跳过可选段，静态子路由命中', async () => {
    const router = createRouter({
      routeTree: localeTree(),
      history: createMemoryHistory({ initialEntries: ['/manage'] }),
    })
    await router.load()

    const leaf = router.state.matches.at(-1)
    expect(leaf?.routeId).toBe('/{-$locale}/manage')
    expect(leaf?.params).toEqual({})
  })

  it('有 locale 时消费该段', async () => {
    const router = createRouter({
      routeTree: localeTree(),
      history: createMemoryHistory({ initialEntries: ['/zh-CN/manage'] }),
    })
    await router.load()

    const leaf = router.state.matches.at(-1)
    expect(leaf?.routeId).toBe('/{-$locale}/manage')
    expect(leaf?.params).toEqual({ locale: 'zh-CN' })
  })
})

describe('分组与 index', () => {
  it('无路径分组用 id 挂 layout，index 子路由承载页面', async () => {
    const rootRoute = root()
    const layout = createRoute({ getParentRoute: () => rootRoute, id: 'layout', component: () => <Outlet /> })
    const index = createRoute({ getParentRoute: () => layout, path: '/', component: () => <div>index</div> })
    const router = createRouter({
      routeTree: rootRoute.addChildren([layout.addChildren([index])]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    })
    await router.load()

    expect(matchedIds(router)).toEqual(['__root__', '/layout', '/layout/'])
  })

  it('只命中分组而没有 index 时不会命中页面', async () => {
    const rootRoute = root()
    const layout = createRoute({ getParentRoute: () => rootRoute, id: 'layout', component: () => <Outlet /> })
    const child = createRoute({ getParentRoute: () => layout, path: '/child', component: () => <div>child</div> })
    const router = createRouter({
      routeTree: rootRoute.addChildren([layout.addChildren([child])]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    })
    await router.load()

    // 引擎只留下根匹配：没有 index 的分组不会独立成为一个可渲染的终点
    expect(matchedIds(router)).toEqual(['__root__'])
  })
})

describe('守卫位置', () => {
  it('beforeLoad 按根 → 叶顺序执行', async () => {
    const order: string[] = []
    const rootRoute = createRootRoute({
      component: () => <Outlet />,
      beforeLoad: () => { order.push('root') },
    })
    const group = createRoute({
      getParentRoute: () => rootRoute,
      path: '/manage',
      component: () => <Outlet />,
      beforeLoad: () => { order.push('group') },
    })
    const leaf = createRoute({
      getParentRoute: () => group,
      path: '/users',
      component: () => <div>users</div>,
      beforeLoad: () => { order.push('leaf') },
    })
    const router = createRouter({
      routeTree: rootRoute.addChildren([group.addChildren([leaf])]),
      history: createMemoryHistory({ initialEntries: ['/manage/users'] }),
    })
    await router.load()

    expect(order).toEqual(['root', 'group', 'leaf'])
  })

  it('beforeLoad 抛 redirect 时直接提交到目标地址', async () => {
    const rootRoute = root()
    const login = createRoute({ getParentRoute: () => rootRoute, path: '/login', component: () => <div>login</div> })
    const guarded = createRoute({
      getParentRoute: () => rootRoute,
      path: '/manage',
      component: () => <div>manage</div>,
      beforeLoad: () => { throw redirect({ to: '/login' }) },
    })
    const router = createRouter({
      routeTree: rootRoute.addChildren([login, guarded]),
      history: createMemoryHistory({ initialEntries: ['/manage'] }),
    })
    await router.load()

    expect(router.state.location.pathname).toBe('/login')
    expect(matchedIds(router).at(-1)).toBe('/login')
  })
})

describe('search 管线', () => {
  it('router.parseSearch 负责解析，validateSearch 只看到已解析的值', async () => {
    const seen: unknown[] = []
    const rootRoute = root()
    const route = createRoute({
      getParentRoute: () => rootRoute,
      path: '/records',
      component: () => <div>records</div>,
      validateSearch: (search: Record<string, unknown>) => {
        seen.push(search)
        return { page: search.page ?? 1 }
      },
    })
    const router = createRouter({
      routeTree: rootRoute.addChildren([route]),
      history: createMemoryHistory({ initialEntries: ['/records?page=2&unknown=1'] }),
      parseSearch: (raw) => {
        const params = new URLSearchParams(raw)
        return { page: Number(params.get('page') ?? '1') }
      },
      stringifySearch: (search) => new URLSearchParams(search as Record<string, string>).toString(),
    })
    await router.load()

    expect(seen).toEqual([{ page: 2 }])
    expect(router.state.location.search).toEqual({ page: 2 })
  })
})

describe('浏览器历史', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/')
  })

  it('history + basepath：匹配剥离 basename，重定向写回带 basename 的地址', async () => {
    window.history.replaceState({}, '', '/console/manage')

    const rootRoute = root()
    const login = createRoute({ getParentRoute: () => rootRoute, path: '/login', component: () => <div>login</div> })
    const guarded = createRoute({
      getParentRoute: () => rootRoute,
      path: '/manage',
      component: () => <div>manage</div>,
      beforeLoad: () => { throw redirect({ to: '/login' }) },
    })
    const router = createRouter({
      routeTree: rootRoute.addChildren([login, guarded]),
      basepath: '/console',
      history: createBrowserHistory(),
    })
    await router.load()

    expect(matchedIds(router).at(-1)).toBe('/login')
    expect(window.location.pathname).toBe('/console/login')
  })

  it('hash 模式：路由在 # 之后', async () => {
    window.location.hash = '#/console/manage'

    const rootRoute = root()
    const route = createRoute({ getParentRoute: () => rootRoute, path: '/manage', component: () => <div>manage</div> })
    const router = createRouter({
      routeTree: rootRoute.addChildren([route]),
      basepath: '/console',
      history: createHashHistory(),
    })
    await router.load()

    expect(matchedIds(router).at(-1)).toBe('/manage')
  })
})

describe('basename', () => {
  it('basepath 从匹配路径中剥离', async () => {
    const rootRoute = root()
    const route = createRoute({ getParentRoute: () => rootRoute, path: '/manage', component: () => <div>manage</div> })
    const router = createRouter({
      routeTree: rootRoute.addChildren([route]),
      basepath: '/console',
      history: createMemoryHistory({ initialEntries: ['/console/manage'] }),
    })
    await router.load()

    expect(matchedIds(router).at(-1)).toBe('/manage')
    expect(router.state.location.pathname).toBe('/manage')
  })
})