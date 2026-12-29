import { describe, expect, it } from 'vitest'

import { defineRoute, planRoutes } from './route.js'
import { defineSearch, searchField } from './search.js'
import { defineService, defineStore } from '../unit/define.js'

import type { SearchRecord, RouteParams, RouteSearchOf, AppRoute } from './route.js'
import type { ReactNode } from 'react'

function expectType<T>(value: T): void { void value }

function Page(): null {
  return null
}

describe('defineRoute 形状', () => {
  it('叶子保留 path 字面量与组件引用', () => {
    const route = defineRoute({ path: '/manage/users/:id', title: '用户', component: Page })

    expectType<'/manage/users/:id'>(route.path)
    expect(route.title).toBe('用户')
    expect(route.component).toBe(Page)
    expect(Object.isFrozen(route)).toBe(true)
  })

  it("path: '' 是合法的 index 声明，由装配期校验位置", () => {
    const route = defineRoute({ path: '', title: '首页', component: Page })
    expect(route.path).toBe('')
  })

  it('分组冻结 children 副本，并可声明 search', () => {
    const schema = defineSearch({ page: searchField.number({ default: 1 }) })
    const child = defineRoute({ path: '', title: '首页', component: Page })
    const children = [child]
    const group = defineRoute({ path: '/manage', children, search: schema })

    expect(group.children).toEqual([child])
    expect(group.children).not.toBe(children)
    expect(group.component).toBeUndefined()
    expect(Object.isFrozen(group)).toBe(true)
    expect(Object.isFrozen(group.children)).toBe(true)
    expectType<readonly AppRoute[]>(group.children)
  })

  it('带 children 的页面节点就是布局，组件会收到 children', () => {
    const child = defineRoute({ path: 'users', title: '用户', component: Page })
    const route = defineRoute({ path: '/manage', title: '管理', component: ({ children }) => {
      expectType<ReactNode>(children)
      return children
    }, children: [child] })

    expect(route.title).toBe('管理')
    expect(route.children).toEqual([child])
  })

  it('重定向接受字符串或函数', () => {
    const toLogin = defineRoute({ path: '/logout', title: '退出', redirect: '/login' })
    const toLocale = defineRoute({
      path: '/:locale?',
      title: '入口',
      redirect: ({ params }) => `/${params.locale ?? 'zh-CN'}`,
    })

    expect(toLogin.redirect).toBe('/login')
    expect(typeof toLocale.redirect).toBe('function')
  })

  it('title 函数可以读取本节点 params / search / loader data', () => {
    const schema = defineSearch({ page: searchField.number({ default: 1 }) })
    const route = defineRoute({
      path: '/records/:recordId',
      title: ({ params, search, data }) => `${data.label}-${params.recordId}-${search.page}`,
      search: schema,
      loader: ({ params }) => ({ label: params.recordId }),
      component: Page,
    })

    expect(typeof route.title).toBe('function')
  })
})

describe('defineRoute 组件 props 推导', () => {
  it('params / search / data 都来自本节点声明', () => {
    const schema = defineSearch({ page: searchField.number({ default: 1 }) })

    defineRoute({
      path: '/records/:id',
      title: '记录',
      search: schema,
      loader: ({ params, search }) => {
        expectType<string>(params.id)
        expectType<number>(search.page)
        return { id: params.id, page: search.page }
      },
      component: ({ params, search, data }) => {
        expectType<string>(params.id)
        expectType<number>(search.page)
        expectType<{ id: string; page: number }>(data)
        return null
      },
    })
  })

  it('没有 search / loader 时退回通用 record 与 undefined', () => {
    defineRoute({
      path: '/plain',
      title: '普通',
      component: ({ search, data }) => {
        expectType<SearchRecord>(search)
        expectType<undefined>(data)
        return null
      },
    })
  })

  it('React.lazy 与内联组件都能通过重载', () => {
    const Lazy = (() => null) as unknown as import('react').ExoticComponent<{ readonly data: undefined }>
    const route = defineRoute({ path: '/lazy', title: '懒加载', component: Lazy })
    expect(route.component).toBe(Lazy)
  })
})

describe('defineRoute 校验', () => {
  it('拒绝非对象与非法 path', () => {
    expect(() => defineRoute(null as never)).toThrow('defineRoute 需要定义对象')
    expect(() => defineRoute({ path: 1 } as never)).toThrow('path 必须是字符串')
  })

  it('叶子必须有 title 与 component', () => {
    expect(() => defineRoute({ path: '/x', component: Page } as never)).toThrow('缺少 title')
    expect(() => defineRoute({ path: '/x', title: 'X' } as never)).toThrow('需要 component、children 或 redirect 之一')
    expect(() => defineRoute({ path: '/x', title: 'X', component: {} } as never))
      .toThrow('必须是 React 组件或 React.lazy 的结果')
  })

  it('index 路径不能承载 children，根布局与普通布局都可以承载 index', () => {
    const index = defineRoute({ path: '', title: '概览', component: Page })
    expect(() => defineRoute({ path: '', title: '管理', component: Page, children: [index] }))
      .toThrow('是 index，不能再声明 children')
    expect(() => defineRoute({ path: '/', component: Page, children: [index] })).not.toThrow()
    expect(() => defineRoute({ path: '/manage', title: '管理', component: Page, children: [index] })).not.toThrow()
  })

  it('children 必须是 defineRoute 的产物', () => {
    expect(() => defineRoute({ path: '/manage', children: [{ path: 'x' }] } as never))
      .toThrow('未经 defineRoute 声明')
  })

  it('分组不能同时声明 redirect', () => {
    const child = defineRoute({ path: 'x', title: 'X', component: Page })
    expect(() => defineRoute({ path: '/manage', children: [child], redirect: '/x' } as never))
      .toThrow('重定向必须有独立节点')
  })

  it('重定向必须有 title，目标不能为空', () => {
    expect(() => defineRoute({ path: '/x', redirect: '/y' } as never)).toThrow('缺少 title')
    expect(() => defineRoute({ path: '/x', title: 'X', redirect: '' } as never)).toThrow('目标不能为空')
  })

  it('loader / search / meta 形状不对直接报错', () => {
    expect(() => defineRoute({ path: '/x', title: 'X', component: Page, loader: { uses: [] } } as never))
      .toThrow('loader 只接受函数或')
    expect(() => defineRoute({ path: '/x', title: 'X', component: Page, loader: { uses: 'bad', load: () => null } } as never))
      .toThrow('loader.uses 必须是数组')
    expect(() => defineRoute({ path: '/x', title: 'X', component: Page, search: {} } as never))
      .toThrow('search 必须是 SearchSchema')
    expect(() => defineRoute({ path: '/x', title: 'X', component: Page, meta: [] } as never))
      .toThrow('meta 必须是对象')
  })

  it('loader 的 uses 只接受 service 模块', () => {
    const store = defineStore({ name: 'preferences', create: () => ({}) })
    const service = defineService({ name: 'users', create: () => ({}) })

    expect(() => defineRoute({
      path: '/x',
      title: 'X',
      component: Page,
      loader: { uses: [store], load: () => null },
    } as never)).toThrow('loader.uses 只接受 service 模块')

    const route = defineRoute({
      path: '/x',
      title: 'X',
      component: Page,
      loader: { uses: [service] as const, load: ({ services }) => services.users },
    })
    expect(route.loader).toBeDefined()

    const withoutUses = defineRoute({
      path: '/without-uses',
      title: '无依赖',
      component: Page,
      loader: { load: () => 'ok' },
    })
    expect(withoutUses.loader).toBeDefined()

    expect(() => {
      // @ts-expect-error loader.uses 只接受 service 模块
      defineRoute({ path: '/y', title: 'Y', component: Page, loader: { uses: [store], load: () => null } })
    }).toThrow('loader.uses 只接受 service 模块')
  })

})

describe('planRoutes', () => {
  it('算 fullPath、相对路径、参数名、access 与链', () => {
    const routes = [
      defineRoute({
        path: '/manage',
        title: '管理',
        access: 'authenticated',
        children: [
          defineRoute({
            path: 'users',
            title: '用户',
            access: 'users:list',
            children: [
              defineRoute({ path: ':id', title: '详情', component: Page }),
            ],
          }),
        ],
      }),
    ]

    const [manage] = planRoutes(routes)
    const users = manage?.children[0]
    const detail = users?.children[0]

    expect(manage?.kind).toBe('group')
    expect(manage?.fullPath).toBe('/manage')
    expect(users?.fullPath).toBe('/manage/users')
    expect(users?.relative).toBe('/users')
    expect(detail?.fullPath).toBe('/manage/users/:id')
    expect(detail?.relative).toBe('/:id')
    expect(detail?.ownParamKeys).toEqual(['id'])
    expect(detail?.access).toEqual(['authenticated', 'users:list'])
    expect(detail?.chain.map((route) => route.title)).toEqual(['管理', '用户', '详情'])
    expect(detail?.trail.map((entry) => entry.path))
      .toEqual(['/manage', '/manage/users', '/manage/users/:id'])
    expect(detail?.trail.map((entry) => entry.title)).toEqual(['管理', '用户', '详情'])
  })

  it('index 子路由落回父路径，相对路径是 /', () => {
    const group = defineRoute({
      path: '/manage',
      children: [defineRoute({ path: '', title: '概览', component: Page })],
    })

    const [node] = planRoutes([group])
    expect(node?.children[0]?.fullPath).toBe('/manage')
    expect(node?.children[0]?.relative).toBe('/')
  })

  it('布局页可以承载自己的 index 页面', () => {
    const layout = defineRoute({
      path: '/:locale?',
      title: '布局',
      component: Page,
      children: [defineRoute({ path: '', title: '首页', component: Page })],
    })

    const [node] = planRoutes([layout])
    expect(node?.kind).toBe('page')
    expect(node?.children[0]?.fullPath).toBe('/:locale?')
    expect(node?.children[0]?.relative).toBe('/')
  })

  it('根布局可以承载 index 与完整子路径，不需要 defineApp 专用的 shell 槽位', () => {
    const rootLayout = defineRoute({
      path: '/',
      component: Page,
      children: [
        defineRoute({ path: '', title: '首页', component: Page }),
        defineRoute({ path: 'about', title: '关于', component: Page }),
        defineRoute({ path: '/reference/:section?', title: '参考', component: Page }),
      ],
    })

    const [node] = planRoutes([rootLayout])
    expect(node?.fullPath).toBe('/')
    expect(node?.children.map((child) => child.fullPath)).toEqual(['/', '/about', '/reference/:section?'])
    expect(node?.children.map((child) => child.relative)).toEqual(['/', '/about', '/reference/:section?'])
  })

  it('绝对子路径必须落在父路径之下', () => {
    const group = defineRoute({
      path: '/manage',
      children: [defineRoute({ path: '/other', title: '其他', component: Page })],
    })

    expect(() => planRoutes([group])).toThrow('不在父路径')
  })

  it('顶层路由必须以 / 开头', () => {
    expect(() => planRoutes([defineRoute({ path: 'x', title: 'X', component: Page })]))
      .toThrow('必须以 / 开头')
  })

  it('重复页面路径、空分组与未声明节点都会报错', () => {
    expect(() => planRoutes([
      defineRoute({ path: '/x', title: 'X', component: Page }),
      defineRoute({ path: '/x', title: 'X2', component: Page }),
    ])).toThrow('页面路径 "/x" 重复')
    expect(() => planRoutes([defineRoute({ path: '/empty', children: [] })])).toThrow('没有子路由')
    expect(() => planRoutes([{ path: '/x' }] as never)).toThrow('未经 defineRoute 声明')
  })

  it('页面、分组、重定向互相占用同一路径都会报错', () => {
    expect(() => planRoutes([
      defineRoute({ path: '/x', title: 'X', component: Page }),
      defineRoute({ path: '/x', children: [defineRoute({ path: 'y', title: 'Y', component: Page })] }),
    ])).toThrow('路径 "/x" 被 page 与 group 同时占用')

    expect(() => planRoutes([
      defineRoute({ path: '/r', title: 'R', component: Page }),
      defineRoute({ path: '/r', title: 'R2', redirect: '/x' }),
    ])).toThrow('路径 "/r" 被 page 与 redirect 同时占用')

    expect(() => planRoutes([
      defineRoute({ path: '/g', children: [defineRoute({ path: 'a', title: 'A', component: Page })] }),
      defineRoute({ path: '/g', children: [defineRoute({ path: 'b', title: 'B', component: Page })] }),
    ])).toThrow('路径 "/g" 被 group 与 group 同时占用')
  })

  it('分组下的 index 页面与分组共享路径是允许的', () => {
    const nodes = planRoutes([
      defineRoute({
        path: '/g',
        children: [defineRoute({ path: '', title: '概览', component: Page })],
      }),
    ])
    expect(nodes[0]?.kind).toBe('group')
    expect(nodes[0]?.children[0]?.fullPath).toBe('/g')
  })
})

describe('类型工具', () => {
  it('RouteParams 只推导本节点的参数，可选参数可省略', () => {
    type Single = RouteParams<'/manage/users/:id'>
    expectType<Single>({ id: '42' })

    type Optional = RouteParams<'/:locale?/manage'>
    expectType<Optional>({})
    expectType<Optional>({ locale: 'zh-CN' })

    type Static = RouteParams<'/manage'>
    expectType<Static>({})

    type Splat = RouteParams<'/files/*'>
    expectType<Splat>({})
  })

  it('RouteParams 拒绝错误类型、要求必填参数', () => {
    type Params = RouteParams<'/:locale?/users/:id'>

    // @ts-expect-error id 是必填
    const missingId: Params = { locale: 'zh-CN' }
    // @ts-expect-error 参数只能是字符串
    const wrongType: Params = { id: 1 }
    expect(missingId).toBeDefined()
    expect(wrongType).toBeDefined()
  })

  it('RouteSearchOf 按叶子路径取 search 声明，没有声明时退回通用 record', () => {
    const schema = defineSearch({
      page: searchField.number({ default: 1 }),
      keyword: searchField.string({ optional: true }),
    })
    const routes = [
      defineRoute({ path: '/records', title: '记录', component: Page, search: schema }),
      defineRoute({ path: '/plain', title: '普通', component: Page }),
    ]

    type Search = RouteSearchOf<typeof routes, '/records'>
    expectType<Search>({ page: 1, keyword: undefined })

    type Fallback = RouteSearchOf<typeof routes, '/plain'>
    expectType<Fallback>({ anything: ['a'] })

    expect(routes).toHaveLength(2)
  })
})
