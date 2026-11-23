import { describe, expect, it } from 'vitest'

import { defineWebApp, startWebApp } from './app.js'
import { defineWebModule } from './define.js'
import { webLayers } from './layers.js'

import type { WebModule } from './define.js'
import type { ReactElement } from 'react'

interface TestEnv {
  readonly apiBaseUrl: string
}

const testEnv: TestEnv = { apiBaseUrl: 'http://localhost:3000' }

interface TestGraph {
  readonly seen: string[]
  readonly http: WebModule<'client', 'http', { readonly baseUrl: string }, TestEnv>
  readonly account: WebModule<'service', 'account', { readonly baseUrl: string; readonly calls: number }>
  readonly users: WebModule<'react:page', 'users', string>
  readonly router: WebModule<'react:router', 'router', string>
  readonly root: WebModule<'react:app', 'root', string>
}

/** 一套完整的最小应用：client → service → page → router → root，每层都带 init / dispose */
function createGraph(): TestGraph {
  const seen: string[] = []

  const http = defineWebModule<'client', 'http', { readonly baseUrl: string }, [], TestEnv>('client', {
    name: 'http',
    create: (ctx) => {
      seen.push('create client:http')
      return { baseUrl: ctx.env.apiBaseUrl }
    },
    init: () => { seen.push('init client:http') },
    dispose: () => { seen.push('dispose client:http') },
  })

  const account = defineWebModule('service', {
    name: 'account',
    uses: [http],
    create: ({ clients }) => {
      seen.push('create service:account')
      return { baseUrl: clients.http.baseUrl, calls: 0 }
    },
    init: () => { seen.push('init service:account') },
    dispose: () => { seen.push('dispose service:account') },
  })

  const users = defineWebModule('react:page', {
    name: 'users',
    uses: [account],
    create: ({ services }) => {
      seen.push('create react:page:users')
      return `users@${services.account.baseUrl}`
    },
    dispose: () => { seen.push('dispose react:page:users') },
  })

  const router = defineWebModule('react:router', {
    name: 'router',
    uses: [users, account],
    create: ({ pages, services }) => {
      seen.push('create react:router:router')
      return `router(${pages.users},${services.account.calls})`
    },
    dispose: () => { seen.push('dispose react:router:router') },
  })

  const root = defineWebModule('react:app', {
    name: 'root',
    uses: [router, account],
    create: ({ routers, services }) => {
      seen.push('create react:app:root')
      return `root(${routers.router},${services.account.baseUrl})`
    },
    dispose: () => { seen.push('dispose react:app:root') },
  })

  return { seen, http, account, users, router, root }
}

function appOf(graph: TestGraph) {
  return defineWebApp({
    clients: [graph.http],
    services: [graph.account],
    routers: [graph.router],
    app: graph.root,
  })
}

describe('webLayers', () => {
  it('声明序即依赖序', () => {
    expect(webLayers.client.uses).toEqual([])
    expect(webLayers.service.uses).toEqual(['client', 'service'])
    expect(webLayers['react:page'].uses).toEqual(['service', 'react:page'])
    expect(webLayers['react:router'].uses).toEqual(['react:page', 'service'])
    expect(webLayers['react:app'].uses).toEqual(['react:router', 'service'])
  })
})

describe('defineWebModule', () => {
  it('拒绝空名字与缺失的 create', () => {
    expect(() => defineWebModule('service', { name: '', create: () => 1 })).toThrow('缺少 name')
    expect(() => defineWebModule('service', { name: 'x' } as never)).toThrow('缺少 create 工厂')
  })

  it('拒绝非数组的 uses', () => {
    expect(() => defineWebModule('service', { name: 'x', uses: 'bad' as never, create: () => 1 })).toThrow('uses 必须是数组')
  })
})

describe('defineWebApp', () => {
  it('app 必须是 react:app 模块', () => {
    const service = defineWebModule('service', { name: 'x', create: () => 1 })
    expect(() => defineWebApp({ app: service } as never)).toThrow('app 只接受 react:app 模块')
  })

  it('槽位拒绝别的层的模块', () => {
    const root = defineWebModule<'react:app', 'root', ReactElement, []>('react:app', { name: 'root', create: () => ({}) as ReactElement })
    const service = defineWebModule('service', { name: 'x', create: () => 1 })
    const page = defineWebModule('react:page', { name: 'page', create: () => 'page' })
    expect(() => defineWebApp({ app: root, services: [service] })).not.toThrow()
    expect(() => defineWebApp({ app: root, clients: [service] } as never)).toThrow('clients 只接受 client 模块')
    expect(() => defineWebApp({ app: root, routers: [page] } as never)).toThrow('routers 只接受 react:router 模块')
  })

  it('槽位必须是数组', () => {
    const root = defineWebModule<'react:app', 'root', ReactElement, []>('react:app', { name: 'root', create: () => ({}) as ReactElement })
    expect(() => defineWebApp({ app: root, services: 'bad' } as never)).toThrow('services 必须是数组')
  })
})

describe('startWebApp', () => {
  it('只写 app 也会按 uses 收集整条依赖闭包', async () => {
    const graph = createGraph()
    const handle = await startWebApp(defineWebApp({ app: graph.root }), { env: testEnv })

    expect(graph.seen.filter((event) => event.startsWith('create'))).toEqual([
      'create client:http',
      'create service:account',
      'create react:page:users',
      'create react:router:router',
      'create react:app:root',
    ])
    expect(handle.get(graph.http)).toEqual({ baseUrl: 'http://localhost:3000' })
    expect(handle.get(graph.users)).toBe('users@http://localhost:3000')
    expect(handle.get(graph.root)).toBe('root(router(users@http://localhost:3000,0),http://localhost:3000)')

    await handle.dispose()
  })

  it('每层先全部 create 再全部 init', async () => {
    const seen: string[] = []
    const first = defineWebModule('service', {
      name: 'first',
      create: () => { seen.push('create first') },
      init: () => { seen.push('init first') },
    })
    const second = defineWebModule('service', {
      name: 'second',
      uses: [first],
      create: () => { seen.push('create second') },
      init: () => { seen.push('init second') },
    })

    const handle = await startWebApp(defineWebApp({ services: [first, second] }), { env: {} })

    expect(seen).toEqual(['create first', 'create second', 'init first', 'init second'])
    await handle.dispose()
  })

  it('client 能读 env，service 的 ctx 上没有 env', async () => {
    const keys: string[][] = []
    const http = defineWebModule<'client', 'http', string, [], TestEnv>('client', {
      name: 'http',
      create: ({ env }) => env.apiBaseUrl,
    })
    const probe = defineWebModule('service', {
      name: 'probe',
      uses: [http],
      create: (ctx) => { keys.push(Object.keys(ctx)) },
    })

    const app = defineWebApp({ clients: [http], services: [probe] })
    const handle = await startWebApp(app, { env: testEnv })

    expect(keys).toEqual([['clients', 'services']])
    expect(handle.get(http)).toBe('http://localhost:3000')
    await handle.dispose()
  })

  it('释放完全逆序：层逆序、层内也逆序', async () => {
    const graph = createGraph()
    const handle = await startWebApp(appOf(graph), { env: testEnv })

    await handle.dispose()

    expect(graph.seen.filter((event) => event.startsWith('dispose'))).toEqual([
      'dispose react:app:root',
      'dispose react:router:router',
      'dispose react:page:users',
      'dispose service:account',
      'dispose client:http',
    ])
  })

  it('dispose 失败会继续释放其余模块，最后聚合抛错', async () => {
    const seen: string[] = []
    const client = defineWebModule<'client', 'client', number, [], TestEnv>('client', {
      name: 'client',
      create: () => 1,
      dispose: () => { seen.push('dispose client') },
    })
    const bad = defineWebModule('service', {
      name: 'bad',
      uses: [client],
      create: () => 2,
      dispose: () => { seen.push('dispose bad'); throw new Error('boom') },
    })

    const handle = await startWebApp(defineWebApp({ clients: [client], services: [bad] }), { env: testEnv })
    await expect(handle.dispose()).rejects.toThrow('1 个模块释放失败')
    expect(seen).toEqual(['dispose bad', 'dispose client'])
  })

  it('重复 dispose 无副作用', async () => {
    const graph = createGraph()
    const handle = await startWebApp(appOf(graph), { env: testEnv })

    await handle.dispose()
    const count = graph.seen.filter((event) => event.startsWith('dispose')).length
    await handle.dispose()

    expect(graph.seen.filter((event) => event.startsWith('dispose')).length).toBe(count)
  })

  it('拒绝依赖环', async () => {
    const bUses: WebModule[] = []
    const b = defineWebModule('service', { name: 'b', uses: bUses as never, create: () => 1 })
    const a = defineWebModule('service', { name: 'a', uses: [b], create: () => 2 })
    bUses.push(a)

    await expect(startWebApp(defineWebApp({ services: [a] }), { env: {} })).rejects.toThrow('模块依赖存在环')
  })

  it('拒绝同层重名', async () => {
    const first = defineWebModule('service', { name: 'same', create: () => 1 })
    const second = defineWebModule('service', { name: 'same', create: () => 2 })

    await expect(startWebApp(defineWebApp({ services: [first, second] }), { env: {} })).rejects.toThrow('重复的 name "same"')
  })

  it('拒绝越层引用', async () => {
    const http = defineWebModule<'client', 'http', string, [], TestEnv>('client', { name: 'http', create: ({ env }) => env.apiBaseUrl })
    // 类型层写不出来，运行期由策略兜底
    const router = defineWebModule('react:router', { name: 'router', uses: [http] as never, create: () => 'router' })

    await expect(startWebApp(defineWebApp({ routers: [router] }), { env: testEnv })).rejects.toThrow('不能引用 client "http"')
  })

  it('get 只认本次装配里的模块', async () => {
    const inside = defineWebModule('service', { name: 'inside', create: () => 1 })
    const outside = defineWebModule('service', { name: 'outside', create: () => 2 })
    const handle = await startWebApp(defineWebApp({ services: [inside] }), { env: {} })

    expect(handle.get(inside)).toBe(1)
    expect(() => handle.get(outside)).toThrow('不在本次装配里')

    await handle.dispose()
  })

  it('create 失败时释放已构造的模块，并标明失败模块', async () => {
    const seen: string[] = []
    const client = defineWebModule<'client', 'client', number, [], TestEnv>('client', {
      name: 'client',
      create: () => 1,
      dispose: () => { seen.push('dispose client') },
    })
    const broken = defineWebModule('service', {
      name: 'broken',
      uses: [client],
      create: () => { throw new Error('network down') },
    })

    await expect(startWebApp(defineWebApp({ clients: [client], services: [broken] }), { env: testEnv })).rejects.toThrow('service:broken 的 create 失败：network down')
    expect(seen).toEqual(['dispose client'])
  })

  it('模块定义是无状态的：同一份 app 可以装配多次', async () => {
    const graph = createGraph()
    const app = appOf(graph)

    const first = await startWebApp(app, { env: testEnv })
    const second = await startWebApp(app, { env: { apiBaseUrl: 'http://other' } })

    expect(first.get(graph.http).baseUrl).toBe('http://localhost:3000')
    expect(second.get(graph.http).baseUrl).toBe('http://other')
    await first.dispose()
    await second.dispose()
  })
})
