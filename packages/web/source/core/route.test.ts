import { describe, expect, it } from 'vitest'

import { definePage } from './define.js'
import { defineRoute, defineRoutes, planRoutes } from './route.js'
import { defineSearch, searchField } from './search.js'

import type { RouteParams, RouteSearchOf, WebAppRoute } from './route.js'

function expectType<T>(value: T): void { void value }

function pageOf(name: string, path: string) {
  return definePage({ name, path, render: () => null })
}

describe('defineRoute 形状', () => {
  it('叶子保留 path 字面量与页面模块', () => {
    const page = pageOf('users', '/manage/users/:id')
    const route = defineRoute({ path: '/manage/users/:id', title: '用户', component: page })

    expectType<'/manage/users/:id'>(route.path)
    expect(route.title).toBe('用户')
    expect(route.component).toBe(page)
    expect(Object.isFrozen(route)).toBe(true)
  })

  it("path: '' 是合法的 index 声明，由装配期校验位置", () => {
    const route = defineRoute({ path: '', title: '首页', component: pageOf('home', '/') })
    expect(route.path).toBe('')
  })

  it('分组冻结 children 副本，并可声明 search', () => {
    const schema = defineSearch({ page: searchField.number({ default: 1 }) })
    const child = defineRoute({ path: '', title: '首页', component: pageOf('home', '/manage') })
    const children = [child]
    const group = defineRoute({ path: '/manage', children, search: schema })

    expect(group.children).toEqual([child])
    expect(group.children).not.toBe(children)
    expect(group.component).toBeUndefined()
    expect(Object.isFrozen(group)).toBe(true)
    expect(Object.isFrozen(group.children)).toBe(true)
    expectType<readonly WebAppRoute[]>(group.children)
  })

  it('带 children 的页面节点就是布局，接收 children', () => {
    const child = defineRoute({ path: 'users', title: '用户', component: pageOf('users', '/manage/users') })
    const route = defineRoute({ path: '/manage', title: '管理', component: pageOf('layout', '/manage'), children: [child] })

    expect(route.title).toBe('管理')
    expect(route.children).toEqual([child])
  })

  it('重定向接受字符串或函数', () => {
    const toLogin = defineRoute({ path: '/logout', title: '退出', redirect: '/login' })
    const toLocale = defineRoute({
      path: '/',
      title: '入口',
      redirect: ({ params }) => `/${params.locale ?? 'zh-CN'}`,
    })

    expect(toLogin.redirect).toBe('/login')
    expect(typeof toLocale.redirect).toBe('function')
  })
})

describe('defineRoute 校验', () => {
  it('拒绝非对象与非法 path', () => {
    expect(() => defineRoute(null as never)).toThrow('defineRoute 需要定义对象')
    expect(() => defineRoute({ path: 1 } as never)).toThrow('path 必须是字符串')
  })

  it('叶子必须有 title 与 component', () => {
    expect(() => defineRoute({ path: '/x', component: pageOf('x', '/x') } as never)).toThrow('缺少 title')
    expect(() => defineRoute({ path: '/x', title: 'X' } as never)).toThrow('需要 component、children 或 redirect 之一')
    expect(() => defineRoute({ path: '/x', title: 'X', component: {} } as never))
      .toThrow('component 只接受 react:page 模块或懒加载函数')
  })

  it('有 component 的节点不能再声明 index 子路由', () => {
    const index = defineRoute({ path: '', title: '概览', component: pageOf('overview', '/manage') })
    expect(() => defineRoute({ path: '/manage', title: '管理', component: pageOf('layout', '/manage'), children: [index] }))
      .toThrow('子路由不能再声明')
  })

  it('children 必须是 defineRoute 的产物', () => {
    expect(() => defineRoute({ path: '/manage', children: [{ path: 'x' }] } as never))
      .toThrow('未经 defineRoute 声明')
  })

  it('分组不能同时声明 redirect', () => {
    const child = defineRoute({ path: 'x', title: 'X', component: pageOf('x', '/manage/x') })
    expect(() => defineRoute({ path: '/manage', children: [child], redirect: '/x' } as never))
      .toThrow('重定向必须有独立节点')
  })

  it('重定向必须有 title，目标不能为空', () => {
    expect(() => defineRoute({ path: '/x', redirect: '/y' } as never)).toThrow('缺少 title')
    expect(() => defineRoute({ path: '/x', title: 'X', redirect: '' } as never)).toThrow('目标不能为空')
  })

  it('loader / search / meta 形状不对直接报错', () => {
    const page = pageOf('x', '/x')
    expect(() => defineRoute({ path: '/x', title: 'X', component: page, loader: { uses: [] } } as never))
      .toThrow('loader 只接受函数或')
    expect(() => defineRoute({ path: '/x', title: 'X', component: page, search: {} } as never))
      .toThrow('search 必须是 WebSearchSchema')
    expect(() => defineRoute({ path: '/x', title: 'X', component: page, meta: [] } as never))
      .toThrow('meta 必须是对象')
  })
})

describe('defineRoutes', () => {
  it('顶层路由必须以 / 开头，path 不能重复', () => {
    const page = pageOf('x', '/x')
    expect(() => defineRoutes([defineRoute({ path: 'x', title: 'X', component: page })]))
      .toThrow('必须以 / 开头')
    expect(() => defineRoutes([
      defineRoute({ path: '/x', title: 'X', component: page }),
      defineRoute({ path: '/x', title: 'X2', component: page }),
    ])).toThrow('重复的 path')
  })

  it('每一项都必须由 defineRoute 创建', () => {
    expect(() => defineRoutes([{ path: '/x', title: 'X' }] as never)).toThrow('必须由 defineRoute 创建')
  })
})

describe('planRoutes', () => {
  it('算 fullPath、相对路径、参数名、meta 与链', () => {
    const routes = defineRoutes([
      defineRoute({
        path: '/manage',
        title: '管理',
        meta: { requiresAuth: true },
        children: [
          defineRoute({
            path: 'users',
            title: '用户',
            meta: { permission: 'users:list' },
            children: [
              defineRoute({ path: ':id', title: '详情', component: pageOf('user', '/manage/users/:id'), meta: { requiresAuth: false } }),
            ],
          }),
        ],
      }),
    ])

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
    expect(detail?.meta).toEqual({ requiresAuth: false, permission: 'users:list' })
    expect(detail?.chain.map((route) => route.title)).toEqual(['管理', '用户', '详情'])
  })

  it('index 子路由落回父路径，相对路径是 /', () => {
    const group = defineRoute({
      path: '/manage',
      children: [defineRoute({ path: '', title: '概览', component: pageOf('overview', '/manage') })],
    })

    const [node] = planRoutes([group])
    expect(node?.children[0]?.fullPath).toBe('/manage')
    expect(node?.children[0]?.relative).toBe('/')
  })

  it('绝对子路径必须落在父路径之下', () => {
    const group = defineRoute({
      path: '/manage',
      children: [defineRoute({ path: '/other', title: '其他', component: pageOf('other', '/other') })],
    })

    expect(() => planRoutes([group])).toThrow('不在父路径')
  })

  it('重复页面路径、空分组与未声明节点都会报错', () => {
    const page = pageOf('x', '/x')
    expect(() => planRoutes([
      defineRoute({ path: '/x', title: 'X', component: page }),
      defineRoute({ path: '/x', title: 'X2', component: page }),
    ])).toThrow('页面路径 "/x" 重复')
    expect(() => planRoutes([defineRoute({ path: '/empty', children: [] })])).toThrow('没有子路由')
    expect(() => planRoutes([{ path: '/x' }] as never)).toThrow('未经 defineRoute 声明')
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
    const routes = defineRoutes([
      defineRoute({ path: '/records', title: '记录', component: pageOf('records', '/records'), search: schema }),
      defineRoute({ path: '/plain', title: '普通', component: pageOf('plain', '/plain') }),
    ])

    type Search = RouteSearchOf<typeof routes, '/records'>
    expectType<Search>({ page: 1, keyword: undefined })

    type Fallback = RouteSearchOf<typeof routes, '/plain'>
    expectType<Fallback>({ anything: ['a'] })

    expect(routes).toHaveLength(2)
  })
})
