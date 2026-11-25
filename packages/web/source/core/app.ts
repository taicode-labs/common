import { createElement, lazy } from 'react'

import { planModules } from '@taicode/common-base/module'

import { defineWebModule, getWebModuleDefinition } from './define.js'
import { webLayers } from './layers.js'
import { WebAppRoot, createHashRouter } from './router.js'

import type { WebClientModule, WebModule, WebPageModule, WebRootModule, WebServiceModule, WebViewOf } from './define.js'
import type { WebLayer } from './layers.js'
import type { WebLayout, WebRouter, WebShell } from './router.js'
import type { ModuleNode, ModulePlan } from '@taicode/common-base/module'
import type { ComponentType, ReactElement } from 'react'

declare const WEB_APP_ENV: unique symbol

/** 页面模块的 value：common 直接渲染，不向页面传 props */
export type WebPageComponent = ComponentType<Record<string, never>>

/** 路由里的页面：已装配的页面模块，或返回页面模块的懒加载函数 */
export type WebPage = WebPageModule<string, WebPageComponent>
export type WebPageLoader = () => Promise<WebPage>

/** 由 `defineRoute` 声明的一条路由：path 与它自己的内容 */
export interface WebAppRoute {
  readonly path: string
  readonly title: string
  readonly page: WebPage | WebPageLoader
  /**
   * 可选布局：包在页面外层。
   *
   * 多条路由共用同一个组件引用时，切换路由会保留它的实例与 state；换成别的布局才会重新挂载。
   */
  readonly layout?: WebLayout
}

const routes = new WeakSet<object>()

function isRoute(value: unknown): value is WebAppRoute {
  return value !== null && typeof value === 'object' && routes.has(value)
}

/**
 * 声明一条路由。
 *
 * ```ts
 * export const homeRoute = defineRoute({
 *   path: '/',
 *   title: '任务',
 *   page: home,
 * })
 * ```
 */
export function defineRoute(definition: WebAppRoute): WebAppRoute {
  if (definition == null) {
    throw new Error('[web] defineRoute 需要定义对象')
  }
  if (typeof definition.path !== 'string' || definition.path === '') {
    throw new Error('[web] defineRoute 的 path 不能为空')
  }
  if (typeof definition.title !== 'string' || definition.title === '') {
    throw new Error(`[web] 路由 "${definition.path}" 缺少 title`)
  }
  if (typeof definition.page !== 'function' && definition.page?.layer !== 'react:page') {
    throw new Error(`[web] 路由 "${definition.path}" 的 page 只接受 react:page 模块或懒加载函数，收到 ${String(definition.page?.layer)} "${String(definition.page?.name)}"`)
  }
  if (definition.layout !== undefined && typeof definition.layout !== 'function') {
    throw new Error(`[web] 路由 "${definition.path}" 的 layout 只接受组件（省略表示不加布局）`)
  }

  const route: WebAppRoute = Object.freeze({
    path: definition.path,
    title: definition.title,
    page: definition.page,
    layout: definition.layout,
  })
  routes.add(route)
  return route
}

/** shell 工厂拿到的 service 视图：只包含它在 `uses` 里声明过的模块 */
export interface WebShellContext<Uses extends readonly WebServiceModule[] = readonly WebServiceModule[]> {
  readonly services: WebViewOf<Uses, 'service'>
}

export interface WebShellDefinition<Uses extends readonly WebServiceModule[] = readonly WebServiceModule[]> {
  /** shell 依赖的 service；create 会在 shell 创建前完成，init 在应用渲染前完成 */
  readonly uses?: Uses
  create(context: WebShellContext<Uses>): WebShell
}

/**
 * `defineWebShell` 的产物：带依赖声明的外壳工厂。
 *
 * 依赖用 `uses` 声明，service 通过 create 参数闭包注入；装配器把它并入内置根模块的
 * 依赖边，因此 shell 与页面一样，不需要任何全局查找。
 */
export interface WebShellFactory<Uses extends readonly WebServiceModule[] = readonly WebServiceModule[]> {
  readonly uses: Uses
  create(context: WebShellContext<Uses>): WebShell
}

/**
 * 声明应用外壳（布局、导航、全局 Provider）。
 *
 * ```ts
 * export const shell = defineWebShell({
 *   uses: [account],
 *   create: ({ services }) => function Shell({ router, children }) {
 *     return <Layout user={services.account.current}>{children}</Layout>
 *   },
 * })
 * ```
 */
export function defineWebShell<Uses extends readonly WebServiceModule[] = []>(definition: WebShellDefinition<Uses>): WebShellFactory<Uses> {
  if (definition == null) {
    throw new Error('[web] defineWebShell 需要定义对象')
  }
  if (typeof definition.create !== 'function') {
    throw new Error('[web] defineWebShell 缺少 create 工厂')
  }
  if (definition.uses !== undefined && !Array.isArray(definition.uses)) {
    throw new Error('[web] defineWebShell 的 uses 必须是数组（没有依赖就省略）')
  }

  const uses = (definition.uses ?? []) as Uses
  for (const module of uses) {
    if (module?.layer !== 'service') {
      throw new Error(`[web] defineWebShell 的 uses 只接受 service 模块，收到 ${String(module?.layer)} "${String(module?.name)}"`)
    }
  }

  return Object.freeze({ uses, create: definition.create })
}

/**
 * 一份 web 应用声明：槽位与路由表就是组合根。
 *
 * 与 server 的 `defineServer` 同构——`clients` / `services` / `routes` 都是入口，装配器从
 * 它们出发按 `uses` 收集闭包；被引用但没有登记为入口的模块会直接报「不在本次装配里」，
 * 不再有「列了也不构造」或「没列也能构造」两套语义。
 *
 * 根应用与 router 由 common 内置，不需要用户再写 `react:router` / `react:app`；
 * `routes` 直接声明每个 path 下的页面内容，`shell` 只负责布局和全局包装。
 */
export interface WebAppDefinition<
  Clients extends readonly WebClientModule[] = readonly WebClientModule[],
  Services extends readonly WebServiceModule[] = readonly WebServiceModule[],
> {
  readonly clients?: Clients
  readonly services?: Services
  /**
   * 路由表：每条 path 直接声明自己的页面模块。
   *
   * 已装配的页面模块进入依赖闭包；`() => import()` 返回的页面模块在首次访问时创建，
   * 加载态由根应用的 Suspense 托管。
   */
  readonly routes?: readonly WebAppRoute[]
  /** 可选外壳：布局、导航、全局 Provider；页面内容通过 children 传入 */
  readonly shell?: WebShellFactory
}

/** client 模块上标注的 `Env`（`defineWebModule` 的最后一个泛型） */
type ClientEnv<Module> = Module extends WebModule<'client', string, unknown, infer Env> ? Env : never

type UnionToIntersection<Union> = (Union extends unknown ? (value: Union) => void : never) extends (value: infer Intersection) => void ? Intersection : never

/**
 * 应用级 env：**由 client 模块的 `Env` 泛型合并得出**，交集正是「每个 client 都能读到的字段」。
 *
 * 应用侧在 client 的 `defineWebModule` 上标注一次 `Env`，`startWebApp({ env })` 就自动被约束；
 * 没有 client（或都没标注）时退化成 `object`，不限制。
 */
type DefinitionEnv<Clients extends readonly WebClientModule[]> = [ClientEnv<Clients[number]>] extends [never] ? object : UnionToIntersection<ClientEnv<Clients[number]>> & object

/**
 * `defineWebApp()` 的产物：一份可被 `startWebApp` / `mountWebApp` 消费的定义。
 *
 * 它**不可变**且**没有状态**——同一个应用可以装配多次（测试里换一份 env 重跑就是这样），
 * 每次装配都从这份定义重新开始。
 */
export interface WebApp<Env extends object = object> {
  readonly definition: WebAppDefinition<readonly WebClientModule[], readonly WebServiceModule[]>
  readonly [WEB_APP_ENV]?: Env
}

function assertSlot(slot: string, layer: WebLayer, modules: readonly WebModule[] | undefined): void {
  if (modules === undefined) return
  if (!Array.isArray(modules)) {
    throw new Error(`[web] defineWebApp 的 ${slot} 必须是数组（没有就省略）`)
  }
  for (const module of modules) {
    if (module?.layer !== layer) {
      throw new Error(`[web] defineWebApp 的 ${slot} 只接受 ${layer} 模块，收到 ${String(module?.layer)} "${String(module?.name)}"`)
    }
  }
}

/**
 * 路由表本身也要做运行期校验：每一项都必须是 `defineRoute` 的产物，路径不能重复。
 *
 * 单条的 path / title / page / layout 已经在 `defineRoute` 里拦过；懒加载函数返回的模块
 * 在真正加载时再校验一次。
 */
function assertRoutes(routeEntries: readonly WebAppRoute[] | undefined): void {
  if (routeEntries === undefined) return
  if (!Array.isArray(routeEntries)) {
    throw new Error('[web] defineWebApp 的 routes 必须是数组（没有路由就省略）')
  }

  const paths = new Set<string>()
  for (const route of routeEntries) {
    if (!isRoute(route)) {
      throw new Error('[web] defineWebApp 的 routes 每一项都必须由 defineRoute 创建')
    }
    if (paths.has(route.path)) {
      throw new Error(`[web] defineWebApp 的 routes 存在重复的 path "${route.path}"`)
    }
    paths.add(route.path)
  }
}

/**
 * 声明一个 web 应用。
 *
 * ```ts
 * export const app = defineWebApp({
 *   clients: [http],
 *   services: [todos],
 *   routes: [
 *     defineRoute({ path: '/', title: '任务', page: home }),
 *     defineRoute({ path: '/about', title: '关于', page: () => import('./about.js') }),
 *   ],
 *   shell,
 * })
 * ```
 *
 * `routes` 与 `services` / `clients` 都是入口；已装配的页面模块会进入依赖闭包，
 * 懒加载函数返回的页面模块在首次访问时创建。
 */
export function defineWebApp<Clients extends readonly WebClientModule[] = [], Services extends readonly WebServiceModule[] = []>(definition: WebAppDefinition<Clients, Services>): WebApp<DefinitionEnv<Clients>> {
  if (definition == null) {
    throw new Error('[web] defineWebApp 需要定义对象')
  }
  assertSlot('clients', 'client', definition.clients)
  assertSlot('services', 'service', definition.services)
  assertRoutes(definition.routes)

  return { definition }
}

function entriesOf(definition: WebAppDefinition): readonly WebModule[] {
  return [
    ...(definition.clients ?? []),
    ...(definition.services ?? []),
  ]
}

/**
 * client / service 必须登记在对应槽位：槽位就是组合根，也是 env 推导的唯一依据。
 *
 * 页面可以由 routes 里的页面模块带入（页面没有 env，也不对外取值），但 client / service
 * 如果只靠 `uses` 悄悄进图，槽位视图与实际实例就会产生第二套真相。
 */
function assertCompositionRoots(definition: WebAppDefinition, modules: readonly WebModule[]): void {
  const clients = new Set<WebModule>(definition.clients ?? [])
  const services = new Set<WebModule>(definition.services ?? [])

  for (const module of modules) {
    const layer = getWebModuleDefinition(module).layer
    if (layer === 'client' && !clients.has(module)) {
      throw new Error(`[web] client "${module.name}" 必须登记在 clients 槽位：未登记的 client 会静默失去 env 约束`)
    }
    if (layer === 'service' && !services.has(module)) {
      throw new Error(`[web] service "${module.name}" 必须登记在 services 槽位：槽位即组合根`)
    }
  }
}

/**
 * common 内置的 router 与根应用：把 routes 与可选的 shell 组合成 React 元素。
 *
 * router 不是公开层，用户不再传 `react:router` 模块；需要替换成 react-router 等实现时，
 * 后续再用高级逃生口承载。
 */
interface ShellState {
  shell?: WebShell
}

interface RootModuleOptions {
  readonly definition: WebAppDefinition
  readonly resolveLazyPage: (page: WebPage) => Promise<WebPageComponent>
  /** 身份未变时沿用的 shell 组件；省略表示重新创建 */
  readonly reuseShell?: WebShell
  /** create 时把实际使用的 shell 组件回填给装配器，下一次更新可以继续沿用 */
  readonly shellState: ShellState
}

function createRootModule(options: RootModuleOptions): WebRootModule<'app', ReactElement> | undefined {
  const { definition, resolveLazyPage, reuseShell, shellState } = options
  const routeEntries = definition.routes
  if (routeEntries === undefined || routeEntries.length === 0) return undefined

  const eagerPages = routeEntries
    .map((route) => route.page)
    .filter((page): page is WebPage => typeof page !== 'function')

  const routerModule = defineWebModule<'react:router', 'router', WebRouter, readonly WebPage[]>('react:router', {
    name: 'router',
    uses: eagerPages,
    create: ({ pages }) => createHashRouter(routeEntries.map((route) => {
      const page = route.page
      if (typeof page === 'function') {
        return {
          path: route.path,
          title: route.title,
          layout: route.layout,
          page: lazy(async () => ({ default: await resolveLazyPage(await page()) })),
        }
      }
      return { path: route.path, title: route.title, layout: route.layout, page: pages[page.name] }
    })),
  })

  const shell = definition.shell
  const uses = [routerModule, ...(shell?.uses ?? [])] as const

  return defineWebModule<'react:app', 'app', ReactElement, typeof uses>('react:app', {
    name: 'app',
    uses,
    create: ({ routers, services }) => {
      const shellComponent = shell === undefined ? undefined : (reuseShell ?? shell.create({ services }))
      shellState.shell = shellComponent
      return createElement(WebAppRoot, {
        router: routers.router,
        shell: shellComponent,
      })
    },
  })
}

export interface StartWebAppOptions<Env extends object = object> {
  readonly env: Env
  /**
   * 上一次装配的 handle：模块身份相同的直接沿用实例，不重新 create / init（HMR 用）。
   *
   * 被沿用的实例会转交给本次装配，旧 handle 释放时跳过它们；因此 `mountWebApp.update`
   * 是先切换 React 树、再释放旧 handle。上一次装配失败或已释放时不复用。
   */
  readonly previous?: WebAppHandle
}

export interface WebAppHandle {
  /** 按模块身份取值；模块不在本次装配里时抛错 */
  get<Value>(module: WebModule<WebLayer, string, Value>): Value
  /** common 内置根应用产出的元素；没有声明 routes 时为 undefined */
  readonly root?: ReactElement
  /** 逆拓扑序释放全部模块；重复调用无副作用 */
  dispose(): Promise<void>
}

/** handle 的内部状态：复用上一次装配时需要原值，以及判断旧 handle 是否已释放 */
interface HandleState {
  readonly values: Map<WebModule, unknown>
  readonly shell?: WebShell
  readonly shellFactory?: WebShellFactory
  readonly isDisposed: () => boolean
}

const handleStates = new WeakMap<WebAppHandle, HandleState>()

interface GraphNode extends ModuleNode<WebLayer, WebModule> {
  readonly module: WebModule
}

/**
 * 从入口模块收集依赖闭包（DFS 后序）。
 *
 * 后序保证依赖永远排在引用者之前，因此同层「只能引用更早声明的模块」这条约束由收集过程
 * 自动满足；`planModules` 再复核层规则与重名。环在这里显式报错——闭包收集带 `seen`，
 * 不拦的话环会被静默压平，错误就落到后面的同层顺序校验上，信息完全错位。
 */
function collectModules(entries: readonly WebModule[]): readonly WebModule[] {
  const collected: WebModule[] = []
  const states = new Map<WebModule, 'visiting' | 'done'>()

  const visit = (module: WebModule, path: readonly string[]): void => {
    const state = states.get(module)
    if (state === 'done') return

    const definition = getWebModuleDefinition(module)
    const label = `${definition.layer}:${definition.name}`
    if (state === 'visiting') {
      throw new Error(`[web] 模块依赖存在环：${[...path, label].join(' → ')}`)
    }

    states.set(module, 'visiting')
    for (const dependency of definition.uses) {
      visit(dependency, [...path, label])
    }
    states.set(module, 'done')
    collected.push(module)
  }

  for (const entry of entries) {
    visit(entry, [])
  }
  return collected
}

function buildNodes(modules: readonly WebModule[]): readonly GraphNode[] {
  return modules.map((module) => {
    const definition = getWebModuleDefinition(module)
    return { layer: definition.layer, name: definition.name, uses: definition.uses, module }
  })
}

/** 按层、按名字挑出 `uses` 里属于该层的模块视图 */
function pick(uses: readonly WebModule[], layer: WebLayer, values: Readonly<Record<WebLayer, Record<string, unknown>>>): Record<string, unknown> {
  const view: Record<string, unknown> = {}
  for (const module of uses) {
    if (module.layer === layer) {
      view[module.name] = values[layer][module.name]
    }
  }
  return view
}

function prepareContext(node: GraphNode, env: object, values: Readonly<Record<WebLayer, Record<string, unknown>>>): Record<string, unknown> {
  const definition = getWebModuleDefinition(node.module)
  const available: Record<string, unknown> = { env }
  const context: Record<string, unknown> = {}
  for (const input of webLayers[definition.layer].inputs) {
    if (!(input in available)) {
      throw new Error(`[web] ${definition.layer} 层声明了未知的环境输入 "${input}"`)
    }
    context[input] = available[input]
  }

  const uses = definition.uses
  if (definition.layer === 'service') {
    context.clients = pick(uses, 'client', values)
    context.services = pick(uses, 'service', values)
  } else if (definition.layer === 'react:page') {
    context.services = pick(uses, 'service', values)
    context.pages = pick(uses, 'react:page', values)
  } else if (definition.layer === 'react:router') {
    context.services = pick(uses, 'service', values)
    context.pages = pick(uses, 'react:page', values)
  } else if (definition.layer === 'react:app') {
    context.services = pick(uses, 'service', values)
    context.routers = pick(uses, 'react:router', values)
  }

  return context
}

/**
 * 装配器的核心：把模块图变成一份可运行的实例。
 *
 * 调度按依赖边而不是层屏障推进：`create` 只等依赖的 `create`，`init` 只等依赖的 `init`；
 * 互不依赖的模块在同一批里并行。失败后不再调度新节点，等在飞任务结束后按逆拓扑序释放。
 *
 * 路由懒加载的页面模块不在初始图里：首次访问时按它自己的 `uses` 创建，服务实例从本次
 * 装配里取；创建过的页面会加入释放队列。
 */
export async function startWebApp<Env extends object = object>(app: WebApp<Env>, options: StartWebAppOptions<Env>): Promise<WebAppHandle> {
  if (app == null || app.definition == null) {
    throw new Error('[web] startWebApp 需要 defineWebApp 的产物')
  }

  const values = new Map<WebModule, unknown>()
  const layerValues: Record<WebLayer, Record<string, unknown>> = { client: {}, service: {}, 'react:page': {}, 'react:router': {}, 'react:app': {} }
  const dynamicModules: WebModule[] = []
  const pagePromises = new Map<WebModule, Promise<WebPageComponent>>()
  let disposed = false

  /** 懒加载页面在首次访问时才创建；同一个页面模块只创建一次 */
  const ensurePage = async (module: WebPage): Promise<WebPageComponent> => {
    if (disposed) throw new Error('[web] 应用已释放，不能再加载页面')
    if (values.has(module)) return values.get(module) as WebPageComponent

    const pending = pagePromises.get(module)
    if (pending !== undefined) return pending

    const promise = (async (): Promise<WebPageComponent> => {
      const definition = getWebModuleDefinition(module)
      if (definition.layer !== 'react:page') {
        throw new Error(`[web] 路由懒加载只能返回 react:page 模块，收到 ${definition.layer} "${definition.name}"`)
      }
      if (definition.name in layerValues['react:page']) {
        throw new Error(`[web] 懒加载页面 "${definition.name}" 与已装配的页面重名`)
      }
      for (const dependency of definition.uses) {
        const dependencyDefinition = getWebModuleDefinition(dependency)
        if (dependencyDefinition.layer !== 'service' && dependencyDefinition.layer !== 'react:page') {
          throw new Error(`[web] 懒加载页面 "${definition.name}" 不能引用 ${dependencyDefinition.layer} "${dependencyDefinition.name}"`)
        }
        if (!values.has(dependency)) {
          throw new Error(`[web] 懒加载页面 "${definition.name}" 依赖的 ${dependencyDefinition.layer} "${dependencyDefinition.name}" 不在本次装配里：client / service 必须先登记在槽位`)
        }
      }

      const node: GraphNode = { layer: 'react:page', name: definition.name, uses: definition.uses, module }
      const created = await runStage(module, 'create', () => definition.create(prepareContext(node, options.env, layerValues)))
      const value = created as WebPageComponent
      values.set(module, value)
      layerValues['react:page'][definition.name] = value
      dynamicModules.push(module)
      if (definition.init !== undefined) {
        await runStage(module, 'init', () => definition.init?.(value))
      }
      return value
    })()

    pagePromises.set(module, promise)
    try {
      return await promise
    } catch (error) {
      pagePromises.delete(module)
      throw error
    }
  }

  const previousState = options.previous === undefined ? undefined : handleStates.get(options.previous)
  const reusable = previousState === undefined || previousState.isDisposed() ? undefined : previousState

  // shell 与它依赖的 service 都没变时沿用旧组件，React 才能保住 shell / layout 的实例与状态。
  const shell = app.definition.shell
  let reuseShell: WebShell | undefined
  if (
    shell !== undefined
    && reusable?.shell !== undefined
    && reusable.shellFactory === shell
    && shell.uses.every((module) => reusable.values.has(module))
  ) {
    reuseShell = reusable.shell
  }
  const shellState: ShellState = {}

  const rootModule = createRootModule({ definition: app.definition, resolveLazyPage: ensurePage, reuseShell, shellState })
  const entries = rootModule === undefined ? entriesOf(app.definition) : [...entriesOf(app.definition), rootModule]
  const modules = collectModules(entries)
  assertCompositionRoots(app.definition, modules)

  const nodes = buildNodes(modules)
  const byModule = new Map(nodes.map((node) => [node.module, node]))
  const plan: ModulePlan<WebLayer, GraphNode> = planModules(webLayers, nodes, (reference: WebModule) => byModule.get(reference))

  const created = new Set<WebModule>()
  const initialized = new Set<WebModule>()
  const reused = new Set<WebModule>()

  // 身份相同的模块沿用旧实例：不重新 create / init，所有权也转给本次装配。
  if (reusable !== undefined) {
    for (const node of nodes) {
      if (!reusable.values.has(node.module)) continue
      const value = reusable.values.get(node.module)
      values.set(node.module, value)
      layerValues[node.layer][node.name] = value
      created.add(node.module)
      initialized.add(node.module)
      reused.add(node.module)
    }
    for (const module of reused) reusable.values.delete(module)
  }
  const dependenciesOf = (node: GraphNode): readonly GraphNode[] => plan.dependencies.get(node) ?? []
  let failure: unknown

  const createNode = async (node: GraphNode): Promise<void> => {
    const definition = getWebModuleDefinition(node.module)
    try {
      const value = await runStage(node.module, 'create', () => definition.create(prepareContext(node, options.env, layerValues)))
      values.set(node.module, value)
      layerValues[definition.layer][node.name] = value
      created.add(node.module)
      if (definition.init === undefined) initialized.add(node.module)
    } catch (error) {
      failure ??= error
    }
  }

  const initNode = async (node: GraphNode): Promise<void> => {
    const definition = getWebModuleDefinition(node.module)
    try {
      await runStage(node.module, 'init', () => definition.init?.(values.get(node.module)))
      initialized.add(node.module)
    } catch (error) {
      failure ??= error
    }
  }

  while (created.size < nodes.length || initialized.size < nodes.length) {
    if (failure !== undefined) break

    const createBatch = nodes.filter((node) => (
      !created.has(node.module)
      && dependenciesOf(node).every((dependency) => created.has(dependency.module))
    ))
    const initBatch = nodes.filter((node) => (
      created.has(node.module)
      && !initialized.has(node.module)
      && dependenciesOf(node).every((dependency) => initialized.has(dependency.module))
    ))

    if (createBatch.length === 0 && initBatch.length === 0) {
      failure = new Error('[web] 模块调度无法继续：依赖关系未就绪')
      break
    }

    await Promise.all([
      ...createBatch.map((node) => createNode(node)),
      ...initBatch.map((node) => initNode(node)),
    ])
  }

  const staticDisposeOrder = plan.order
    .slice()
    .reverse()
    .flatMap((layer) => [...plan.layers[layer]].reverse().map((node) => node.module))

  if (failure !== undefined) {
    // 沿用的实例属于上一次装配，失败时不能释放，所有权也要还回去。
    await disposeBuilt(staticDisposeOrder.filter((module) => !reused.has(module)), values).catch(() => {})
    for (const module of reused) reusable?.values.set(module, values.get(module))
    throw failure
  }

  const root = rootModule === undefined ? undefined : values.get(rootModule) as ReactElement | undefined

  const handle: WebAppHandle = {
    root,
    get<Value>(module: WebModule<WebLayer, string, Value>): Value {
      if (!values.has(module)) {
        throw new Error(`[web] "${module.name}" 不在本次装配里：只有组合根及其依赖闭包会被构造`)
      }
      return values.get(module) as Value
    },
    async dispose(): Promise<void> {
      if (disposed) return
      disposed = true
      const order = [...new Set([...dynamicModules.slice().reverse(), ...staticDisposeOrder])]
      await disposeBuilt(order, values)
    },
  }

  handleStates.set(handle, {
    values,
    shell: shellState.shell,
    shellFactory: app.definition.shell,
    isDisposed: () => disposed,
  })

  return handle
}

/** 给 create / init 的失败补上模块与阶段，原始错误留在 `cause` 里 */
async function runStage<Value>(module: WebModule, stage: 'create' | 'init', run: () => Value | Promise<Value>): Promise<Value> {
  try {
    return await run()
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw Object.assign(new Error(`[web] ${module.layer}:${module.name} 的 ${stage} 失败：${detail}`), { cause: error })
  }
}

/** 按逆拓扑序释放已构造的模块；失败全部收集后一次性抛出，不打断其余释放 */
async function disposeBuilt(order: readonly WebModule[], values: ReadonlyMap<WebModule, unknown>): Promise<void> {
  const failures: Error[] = []
  for (const module of order) {
    if (!values.has(module)) continue
    const definition = getWebModuleDefinition(module)
    if (definition.dispose === undefined) continue
    try {
      await definition.dispose(values.get(module))
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      failures.push(Object.assign(new Error(`[web] ${module.layer}:${module.name} 的 dispose 失败：${detail}`), { cause: error }))
    }
  }
  if (failures.length > 0) {
    throw Object.assign(new Error(`[web] ${failures.length} 个模块释放失败`), { errors: failures })
  }
}
