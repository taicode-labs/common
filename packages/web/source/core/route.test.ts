import { describe, expect, it } from 'vitest'

import { defineWebModule } from './define.js'
import { defineRoute } from './route.js'
import { defineSearch, searchField } from './search.js'

import type { RouteParams, RouteSearchOf, WebAppRoute } from './route.js'

function expectType<T>(value: T): void { void value }

const page = defineWebModule('react:page', {
  name: 'test-page',
  create: () => () => null,
})

describe('defineRoute 形状', () => {
  it('叶子保留 path 字面量与页面模块', () => {
    const route = defineRoute({ path: '/manage/users/:id', title: '用户', page })

    expectType<'/manage/users/:id'>(route.path)
    expect(route.title).toBe('用户')
    expect(route.page).toBe(page)
    expect(Object.isFrozen(route)).toBe(true)
  })

  it("path: '' 是合法的 index 声明，由装配期校验位置", () => {
    const route = defineRoute({ path: '', title: '首页', page })
    expect(route.path).toBe('')
  })

  it('分组冻结 children 副本，并可声明 search', () => {
    const schema = defineSearch({ page: searchField.number({ default: 1 }) })
    const child = defineRoute({ path: '', title: '首页', page })
    const children = [child]
    const group = defineRoute({ path: '/manage', children, search: schema })

    expect(group.children).toEqual([child])
    expect(group.children).not.toBe(children)
    expect(Object.isFrozen(group)).toBe(true)
    expect(Object.isFrozen(group.children)).toBe(true)
    expectType<readonly WebAppRoute[]>(group.children)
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

  it('叶子必须有 title 与 page', () => {
    expect(() => defineRoute({ path: '/x', page } as never)).toThrow('缺少 title')
    expect(() => defineRoute({ path: '/x', title: 'X' } as never)).toThrow('需要 page、children 或 redirect 之一')
    expect(() => defineRoute({ path: '/x', title: 'X', page: {} } as never))
      .toThrow('page 只接受 react:page 模块或懒加载函数')
  })

  it('分组不能渲染页面，也不能直接重定向', () => {
    const child = defineRoute({ path: '', title: '首页', page })
    expect(() => defineRoute({ path: '/manage', children: [child], page } as never))
      .toThrow('分组不能渲染页面')
    expect(() => defineRoute({ path: '/manage', children: [child], redirect: '/x' } as never))
      .toThrow('重定向必须有独立节点')
  })

  it('children 必须是 defineRoute 的产物', () => {
    expect(() => defineRoute({ path: '/manage', children: [{ path: 'x' }] } as never))
      .toThrow('未经 defineRoute 声明')
  })

  it('重定向必须有 title，目标不能为空', () => {
    expect(() => defineRoute({ path: '/x', redirect: '/y' } as never)).toThrow('缺少 title')
    expect(() => defineRoute({ path: '/x', title: 'X', redirect: '' } as never)).toThrow('目标不能为空')
  })

  it('layout / loader / search / meta 形状不对直接报错', () => {
    expect(() => defineRoute({ path: '/x', title: 'X', page, layout: 'div' } as never))
      .toThrow('layout 只接受组件')
    expect(() => defineRoute({ path: '/x', title: 'X', page, loader: { uses: [] } } as never))
      .toThrow('loader 只接受函数或')
    expect(() => defineRoute({ path: '/x', title: 'X', page, search: {} } as never))
      .toThrow('search 必须是 WebSearchSchema')
    expect(() => defineRoute({ path: '/x', title: 'X', page, meta: [] } as never))
      .toThrow('meta 必须是对象')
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

  it('RouteSearchOf 取最近的 search 声明，没有声明时退回通用 record', () => {
    const schema = defineSearch({
      page: searchField.number({ default: 1 }),
      keyword: searchField.string({ optional: true }),
    })
    const route = defineRoute({ path: '/records', title: '记录', page, search: schema })
    const plain = defineRoute({ path: '/plain', title: '普通', page })

    type Search = RouteSearchOf<typeof route>
    expectType<Search>({ page: 1, keyword: undefined })

    type Fallback = RouteSearchOf<typeof plain>
    expectType<Fallback>({ anything: ['a'] })

    expect(route.path).toBe('/records')
    expect(plain.path).toBe('/plain')
  })
})