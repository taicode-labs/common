import { lazy } from 'react'
import { describe, expect, it } from 'vitest'

import { startApp } from './assemble.js'
import { defineApp } from '../define.js'
import { defineClient, defineService, defineStore, defineModule, getModuleDefinition } from '../../unit/define.js'
import { layers } from '../../unit/layers.js'
import { createMemoryPlatform, browserPlatform } from '../../../builtin/platform/index.js'
import { defineRoute } from '../../router/route.js'
import { StatefulService } from '../../../builtin/state/index.js'

import type { AppModule } from '../../unit/define.js'
import type { AppRoute } from '../../router/route.js'

interface TestEnv {
  readonly apiBaseUrl: string
}

const testEnv: TestEnv = { apiBaseUrl: 'http://localhost:3000' }

function Page(): null {
  return null
}

function route(path: string): AppRoute {
  return defineRoute({ path, title: path, component: Page })
}

interface TestGraph {
  readonly seen: string[]
  readonly http: AppModule<'client', 'http', { readonly baseUrl: string }, TestEnv>
  readonly account: AppModule<'service', 'account', { readonly baseUrl: string; readonly calls: number }>
  readonly routes: readonly AppRoute[]
}

/** 一套最小应用：client → service；router / root 由 common 内置 */
function createGraph(): TestGraph {
  const seen: string[] = []

  const http = defineModule<'client', 'http', { readonly baseUrl: string }, [], TestEnv>('client', {
    name: 'http',
    create: (ctx) => {
      seen.push('create client:http')
      return { baseUrl: ctx.env.apiBaseUrl }
    },
    init: () => { seen.push('init client:http') },
    dispose: () => { seen.push('dispose client:http') },
  })

  const account = defineModule('service', {
    name: 'account',
    uses: [http],
    create: ({ clients }) => {
      seen.push('create service:account')
      return { baseUrl: clients.http.baseUrl, calls: 0 }
    },
    init: () => { seen.push('init service:account') },
    dispose: () => { seen.push('dispose service:account') },
  })

  return { seen, http, account, routes: [route('/')] }
}

function appOf(graph: TestGraph) {
  return defineApp({
    modules: {
      clients: [graph.http],
      services: [graph.account],
      routes: graph.routes,
    },
  })
}

describe('layers', () => {
  it('声明序即依赖序', () => {
    expect(layers.store.uses).toEqual([])
    expect(layers.client.uses).toEqual(['store'])
    expect(layers.service.uses).toEqual(['store', 'client', 'service'])
    expect(layers['react:router'].uses).toEqual(['service'])
    expect(layers['react:app'].uses).toEqual(['react:router', 'service'])
  })

  it('三层都注入 env，client 独有 fetch', () => {
    expect(layers.store.inputs).toEqual(['env', 'platform'])
    expect(layers.client.inputs).toEqual(['env', 'toaster', 'platform', 'fetch'])
    expect(layers.service.inputs).toEqual(['env', 'toaster', 'platform'])
  })
})

describe('defineModule', () => {
  it('拒绝空名字与缺失的 create', () => {
    expect(() => defineModule('service', { name: '', create: () => 1 })).toThrow('缺少 name')
    expect(() => defineModule('service', { name: 'x' } as never)).toThrow('缺少 create 工厂')
  })

  it('拒绝非数组的 uses', () => {
    expect(() => defineModule('service', { name: 'x', uses: 'bad' as never, create: () => 1 })).toThrow('uses 必须是数组')
  })
})

describe('defineClient / defineService', () => {
  it('是 defineModule 的层内简写', () => {
    const http = defineClient<'http', { readonly baseUrl: string }, [], TestEnv>({
      name: 'http',
      create: ({ env }) => ({ baseUrl: env.apiBaseUrl }),
    })
    const account = defineService({
      name: 'account',
      uses: [http],
      create: ({ clients }) => clients.http.baseUrl,
    })

    expect(http.layer).toBe('client')
    expect(account.layer).toBe('service')
    expect(account.name).toBe('account')
    expect(getModuleDefinition(account).uses).toEqual([http])
  })

  it('沿用 defineModule 的运行期校验', () => {
    expect(() => defineService({ name: '', create: () => 1 })).toThrow('缺少 name')
    expect(() => defineClient({ name: 'x' } as never)).toThrow('缺少 create 工厂')
  })
})

describe('defineStore', () => {
  it('是 store 层的简写，不带 uses', () => {
    const drafts = defineStore({
      name: 'drafts',
      create: ({ platform }) => ({ read: (key: string) => platform.storage.local.get(key) }),
    })

    expect(drafts.layer).toBe('store')
    expect(drafts.name).toBe('drafts')
    expect(getModuleDefinition(drafts).uses).toEqual([])
  })

  it('沿用 defineModule 的运行期校验', () => {
    expect(() => defineStore({ name: '', create: () => 1 })).toThrow('缺少 name')
    expect(() => defineStore({ name: 'x' } as never)).toThrow('缺少 create 工厂')
  })
})

describe('defineRoute', () => {
  it('声明一条路由，返回值被冻结', () => {
    const home = defineRoute({ path: '/', title: '首页', component: Page })

    expect(home.path).toBe('/')
    expect(home.title).toBe('首页')
    expect(home.component).toBe(Page)
    expect(Object.isFrozen(home)).toBe(true)
  })

  it('拒绝空定义、非法 path 与空 title', () => {
    expect(() => defineRoute(undefined as never)).toThrow('需要定义对象')
    expect(() => defineRoute({ path: 1, title: '首页', component: Page } as never)).toThrow('path 必须是字符串')
    expect(() => defineRoute({ path: '/', title: '', component: Page })).toThrow('缺少 title')
  })

  it('component 只接受 React 组件或 React.lazy 的结果', () => {
    const service = defineModule('service', { name: 'x', create: () => 1 })
    expect(() => defineRoute({ path: '/', title: '首页', component: service } as never)).toThrow('必须是 React 组件或 React.lazy 的结果')
  })
})

describe('defineApp', () => {
  it('只接受 modules/runtime 定义，不兼容旧字段', () => {
    expect(() => defineApp({ routes: [] } as never)).toThrow('defineApp 需要 modules')
    expect(() => defineApp({ modules: {}, runtime: 'bad' } as never)).toThrow('runtime 必须是对象')
  })

  it('routes 的每一项都必须由 defineRoute 创建', () => {
    expect(() => defineApp({ modules: { routes: [{ path: '/', title: '首页', component: Page }] } } as never)).toThrow('未经 defineRoute 声明')
  })

  it('routes 拒绝重复的页面路径', () => {
    expect(() => defineApp({
      modules: {
        routes: [route('/'), route('/')],
      },
    })).toThrow('页面路径 "/" 重复')
  })

  it('routes 接受单值或数组，非法值仍拒绝', () => {
    expect(() => defineApp({ modules: { routes: 'bad' } } as never)).toThrow('未经 defineRoute 声明')
  })

  it('槽位拒绝别的层的模块', () => {
    const service = defineModule('service', { name: 'x', create: () => 1 })
    const client = defineModule('client', { name: 'y', create: () => 1 })
    const store = defineStore({ name: 'z', create: () => 1 })
    expect(() => defineApp({
      modules: {
        services: [service],
      },
    })).not.toThrow()
    expect(() => defineApp({ modules: { stores: [client] } } as never)).toThrow('stores 只接受 store 模块')
    expect(() => defineApp({ modules: { clients: [store] } } as never)).toThrow('clients 只接受 client 模块')
    expect(() => defineApp({ modules: { services: [client] } } as never)).toThrow('services 只接受 service 模块')
  })

  it('模块槽位接受单值或数组，非法值仍拒绝', () => {
    expect(() => defineApp({ modules: { services: 'bad' } } as never)).toThrow('modules.services 只接受 service 模块')
  })

  it('拒绝业务 service 占用保留名 auth', () => {
    const auth = defineService({ name: 'auth', create: () => ({}) })
    expect(() => defineApp({
      modules: {
        services: [auth],
      },
    }))
      .toThrow('modules.services 不能声明名为 "auth" 的 service')
  })
})

describe('startApp', () => {
  it('routes 存在时装配 client、service 与内置 router / app 的完整闭包', async () => {
    const graph = createGraph()
    const handle = await startApp(appOf(graph), browserPlatform, { env: testEnv })

    expect(graph.seen.filter((event) => event.startsWith('create'))).toEqual([
      'create client:http',
      'create service:account',
    ])
    expect(handle.get(graph.http)).toEqual({ baseUrl: 'http://localhost:3000' })
    expect(handle.get(graph.account)).toEqual({ baseUrl: 'http://localhost:3000', calls: 0 })
    expect(handle.root).toBeDefined()

    await handle.dispose()
  })

  it('路由组件不是模块：React.lazy 在装配期不会加载', async () => {
    let loaded = 0
    const LazyPage = lazy(async () => {
      loaded += 1
      return { default: Page }
    })

    const handle = await startApp(defineApp({
      modules: {
        routes: [defineRoute({ path: '/', title: '首页', component: LazyPage })],
      },
    }), browserPlatform, { env: {} })

    expect(loaded).toBe(0)
    expect(handle.root).toBeDefined()

    await handle.dispose()
    expect(loaded).toBe(0)
  })

  it('互不依赖的模块并行 init，不等待彼此', async () => {
    const events: string[] = []
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => { release = resolve })
    let markBothStarted: () => void = () => {}
    const bothStarted = new Promise<void>((resolve) => { markBothStarted = resolve })
    let started = 0

    const make = (name: string) => defineModule('service', {
      name,
      create: () => { events.push(`create ${name}`) },
      init: async () => {
        events.push(`init ${name} start`)
        started += 1
        if (started === 2) markBothStarted()
        await gate
        events.push(`init ${name} end`)
      },
    })

    const first = make('first')
    const second = make('second')
    const handlePromise = startApp(defineApp({
      modules: {
        services: [first, second],
      },
    }), browserPlatform, { env: {} })

    await bothStarted
    expect(events).toEqual(['create first', 'create second', 'init first start', 'init second start'])

    release()
    const handle = await handlePromise
    expect(events).toEqual([
      'create first',
      'create second',
      'init first start',
      'init second start',
      'init first end',
      'init second end',
    ])
    await handle.dispose()
  })

  it('慢 init 不阻塞无关模块的 create / init', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => { release = resolve })
    let slowFinished = false
    let fastFinished = false
    let markFastFinished: () => void = () => {}
    const fastFinishedPromise = new Promise<void>((resolve) => { markFastFinished = resolve })

    const slow = defineModule('service', {
      name: 'slow',
      create: () => ({}),
      init: async () => {
        await gate
        slowFinished = true
      },
    })
    const fast = defineModule('service', {
      name: 'fast',
      create: () => ({}),
      init: () => {
        fastFinished = true
        markFastFinished()
      },
    })

    let settled = false
    const handlePromise = startApp(defineApp({
      modules: {
        services: [slow, fast],
      },
    }), browserPlatform, { env: {} })
    void handlePromise.then(() => { settled = true })

    await fastFinishedPromise
    expect(fastFinished).toBe(true)
    expect(slowFinished).toBe(false)
    expect(settled).toBe(false)

    release()
    const handle = await handlePromise
    expect(slowFinished).toBe(true)
    await handle.dispose()
  })

  it('init 等依赖的 init 完成后再开始', async () => {
    const events: string[] = []
    const first = defineModule('service', {
      name: 'first',
      create: () => { events.push('create first') },
      init: async () => {
        events.push('init first start')
        await Promise.resolve()
        events.push('init first end')
      },
    })
    const second = defineModule('service', {
      name: 'second',
      uses: [first],
      create: () => { events.push('create second') },
      init: () => { events.push('init second') },
    })

    const handle = await startApp(defineApp({
      modules: {
        services: [first, second],
      },
    }), browserPlatform, { env: {} })

    expect(events).toEqual(['create first', 'create second', 'init first start', 'init first end', 'init second'])
    await handle.dispose()
  })

  it('没有 routes 时只装配槽位，不产出根应用', async () => {
    const service = defineModule('service', { name: 'service', create: () => 1 })
    const handle = await startApp(defineApp({
      modules: {
        services: [service],
      },
    }), browserPlatform, { env: {} })

    expect(handle.get(service)).toBe(1)
    expect(handle.root).toBeUndefined()
    await handle.dispose()
  })

  it('未登记的依赖不再被闭包悄悄带入', async () => {
    const http = defineModule<'client', 'http', string, [], TestEnv>('client', { name: 'http', create: ({ env }) => env.apiBaseUrl })
    const account = defineModule('service', { name: 'account', uses: [http], create: ({ clients }) => clients.http })

    await expect(startApp(defineApp({
      modules: {
        services: [account],
      },
    }), browserPlatform, { env: testEnv })).rejects.toThrow('client "http" 必须登记在 clients 槽位')
  })

  it('client 能读 env / fetch，service 能读 env；两边都拿得到同一个 toaster', async () => {
    const platform = createMemoryPlatform()
    const keys: string[][] = []
    const toasters: unknown[] = []
    const fetches: unknown[] = []
    const environments: unknown[] = []
    const http = defineModule<'client', 'http', string, [], TestEnv>('client', {
      name: 'http',
      create: (ctx) => {
        keys.push(Object.keys(ctx))
        toasters.push(ctx.toaster)
        fetches.push(ctx.fetch)
        return ctx.env.apiBaseUrl
      },
    })
    const probe = defineModule<'service', 'probe', void, [typeof http], TestEnv>('service', {
      name: 'probe',
      uses: [http],
      create: (ctx) => {
        keys.push(Object.keys(ctx))
        toasters.push(ctx.toaster)
        environments.push(ctx.env)
      },
    })

    const app = defineApp({
      modules: {
        clients: [http],
        services: [probe],
      },
    })
    const handle = await startApp(app, platform, { env: testEnv })

    expect(keys).toEqual([
      ['env', 'toaster', 'platform', 'fetch', 'stores'],
      ['env', 'toaster', 'platform', 'stores', 'clients', 'services'],
    ])
    expect(fetches).toEqual([platform.fetch])
    expect(environments).toEqual([testEnv])
    expect(toasters[0]).toBe(toasters[1])
    expect(handle.get(http)).toBe('http://localhost:3000')
    await handle.dispose()
  })

  it('platform 由应用定义注入，client / service 拿到同一实例', async () => {
    const platform = createMemoryPlatform()
    const seen: unknown[] = []
    const storage = defineModule('client', {
      name: 'storage',
      create: (ctx) => { seen.push(ctx.platform) },
    })
    const probe = defineModule('service', {
      name: 'probe',
      uses: [storage],
      create: (ctx) => { seen.push(ctx.platform) },
    })

    const handle = await startApp(defineApp({
      modules: {
        clients: [storage],
        services: [probe],
      },
    }), platform, { env: testEnv })

    expect(seen).toEqual([platform, platform])
    await handle.dispose()
  })

  it('store 先于 client / service 构造，两层都能在 ctx 里拿到同一份实例', async () => {
    const platform = createMemoryPlatform()
    const platformSeen: unknown[] = []
    const seen: string[] = []

    const drafts = defineStore({
      name: 'drafts',
      create: (ctx) => {
        platformSeen.push(ctx.platform)
        seen.push('create store:drafts')
        ctx.platform.storage.local.set('draft', 'hello')
        return { read: () => ctx.platform.storage.local.get('draft') }
      },
    })
    const http = defineClient<'http', string, [typeof drafts], TestEnv>({
      name: 'http',
      uses: [drafts],
      create: ({ stores, env }) => {
        seen.push(`create client:http:${String(stores.drafts.read())}`)
        return env.apiBaseUrl
      },
    })
    const probe = defineService({
      name: 'probe',
      uses: [drafts, http],
      create: ({ stores, clients }) => {
        seen.push('create service:probe')
        return { draft: stores.drafts.read(), baseUrl: clients.http }
      },
    })

    const handle = await startApp(
      defineApp({
        modules: {
          stores: [drafts],
          clients: [http],
          services: [probe],
        },
      }), platform,
      { env: testEnv },
    )

    expect(seen).toEqual(['create store:drafts', 'create client:http:hello', 'create service:probe'])
    expect(platformSeen).toEqual([platform])
    expect(handle.get(probe)).toEqual({ draft: 'hello', baseUrl: 'http://localhost:3000' })
    await handle.dispose()
  })

  it('store 必须登记在 stores 槽位', async () => {
    const drafts = defineStore({ name: 'drafts', create: () => ({}) })
    const probe = defineService({ name: 'probe', uses: [drafts], create: ({ stores }) => stores.drafts })

    await expect(startApp(defineApp({
      modules: {
        services: [probe],
      },
    }), browserPlatform, { env: {} })).rejects.toThrow('store "drafts" 必须登记在 stores 槽位')
  })

  it('释放按逆拓扑序：引用者先于被引用者', async () => {
    const graph = createGraph()
    const handle = await startApp(appOf(graph), browserPlatform, { env: testEnv })

    await handle.dispose()

    expect(graph.seen.filter((event) => event.startsWith('dispose'))).toEqual([
      'dispose service:account',
      'dispose client:http',
    ])
  })

  it('service 值继承 StatefulService 时，模块 dispose 之后内核自动释放 store', async () => {
    class Counter extends StatefulService<number> {
      protected build(): number { return 0 }
    }
    let store: Counter | undefined
    const seen: string[] = []
    const counter = defineModule('service', {
      name: 'counter',
      create: () => {
        store = new Counter()
        return store
      },
      dispose: (value) => { seen.push(`module-dispose:${String(value.isDisposed())}`) },
    })

    const handle = await startApp(defineApp({
      modules: {
        services: [counter],
      },
    }), browserPlatform, { env: {} })
    await handle.dispose()

    expect(seen).toEqual(['module-dispose:false'])
    expect(store?.isDisposed()).toBe(true)
  })

  it('dispose 失败会继续释放其余模块，最后聚合抛错', async () => {
    const seen: string[] = []
    const client = defineModule<'client', 'client', number, [], TestEnv>('client', {
      name: 'client',
      create: () => 1,
      dispose: () => { seen.push('dispose client') },
    })
    const bad = defineModule('service', {
      name: 'bad',
      uses: [client],
      create: () => 2,
      dispose: () => { seen.push('dispose bad'); throw new Error('boom') },
    })

    const handle = await startApp(defineApp({
      modules: {
        clients: [client],
        services: [bad],
      },
    }), browserPlatform, { env: testEnv })
    await expect(handle.dispose()).rejects.toThrow('1 个模块释放失败')
    expect(seen).toEqual(['dispose bad', 'dispose client'])
  })

  it('重复 dispose 无副作用', async () => {
    const graph = createGraph()
    const handle = await startApp(appOf(graph), browserPlatform, { env: testEnv })

    await handle.dispose()
    const count = graph.seen.filter((event) => event.startsWith('dispose')).length
    await handle.dispose()

    expect(graph.seen.filter((event) => event.startsWith('dispose')).length).toBe(count)
  })

  it('拒绝依赖环', async () => {
    const bUses: AppModule[] = []
    const b = defineModule('service', { name: 'b', uses: bUses as never, create: () => 1 })
    const a = defineModule('service', { name: 'a', uses: [b], create: () => 2 })
    bUses.push(a)

    await expect(startApp(defineApp({
      modules: {
        services: [a, b],
      },
    }), browserPlatform, { env: {} })).rejects.toThrow('模块依赖存在环')
  })

  it('拒绝同层重名', async () => {
    const first = defineModule('service', { name: 'same', create: () => 1 })
    const second = defineModule('service', { name: 'same', create: () => 2 })

    await expect(startApp(defineApp({
      modules: {
        services: [first, second],
      },
    }), browserPlatform, { env: {} })).rejects.toThrow('重复的 name "same"')
  })

  it('拒绝越层引用', async () => {
    const router = defineModule('react:router', { name: 'router', create: () => 1 })
    // 类型层写不出来，运行期由策略兜底
    const service = defineModule('service', { name: 'service', uses: [router] as never, create: () => 1 })

    await expect(startApp(defineApp({
      modules: {
        services: [service],
      },
    }), browserPlatform, { env: {} })).rejects.toThrow('不能引用 react:router "router"')
  })

  it('get 只认本次装配里的模块', async () => {
    const inside = defineModule('service', { name: 'inside', create: () => 1 })
    const outside = defineModule('service', { name: 'outside', create: () => 2 })
    const handle = await startApp(defineApp({
      modules: {
        services: [inside],
      },
    }), browserPlatform, { env: {} })

    expect(handle.get(inside)).toBe(1)
    expect(() => handle.get(outside)).toThrow('不在本次装配里')

    await handle.dispose()
  })

  it('create 失败时释放已构造的模块，并标明失败模块', async () => {
    const seen: string[] = []
    const client = defineModule<'client', 'client', number, [], TestEnv>('client', {
      name: 'client',
      create: () => 1,
      dispose: () => { seen.push('dispose client') },
    })
    const broken = defineModule('service', {
      name: 'broken',
      uses: [client],
      create: () => { throw new Error('network down') },
    })

    await expect(startApp(defineApp({
      modules: {
        clients: [client],
        services: [broken],
      },
    }), browserPlatform, { env: testEnv })).rejects.toThrow('service:broken 的 create 失败：network down')
    expect(seen).toEqual(['dispose client'])
  })

  it('模块定义是无状态的：同一份 app 可以装配多次', async () => {
    const graph = createGraph()
    const app = appOf(graph)

    const first = await startApp(app, browserPlatform, { env: testEnv })
    const second = await startApp(app, browserPlatform, { env: { apiBaseUrl: 'http://other' } })

    expect(first.get(graph.http).baseUrl).toBe('http://localhost:3000')
    expect(second.get(graph.http).baseUrl).toBe('http://other')
    await first.dispose()
    await second.dispose()
  })
})
