import { planModules } from '@taicode/common-base/module'

import { getWebModuleDefinition } from './define.js'
import { webLayers } from './layers.js'

import type { WebLayer } from './layers.js'
import type { WebClientModule, WebModule, WebPageModule, WebRootModule, WebRouterModule, WebServiceModule } from './define.js'
import type { ModuleNode, ModulePlan } from '@taicode/common-base/module'

declare const WEB_APP_ENV: unique symbol

/**
 * 一份 web 应用声明：按层收拢模块，**根模块唯一**。
 *
 * 与 server 的 `ServerDefinition` 同构——槽位只决定「写在哪」，装配期再按 `webLayers`
 * 复核一遍；真正被构造的是从 `app` 出发的依赖闭包，槽位里多列的模块不会进图。
 *
 * 类型层已经用 `WebClientModule` / `WebServiceModule` 这些带层的模块类型限制槽位，
 * 运行期校验只是兜底（JavaScript 调用方、`as never` 这类绕过）。
 */
export interface WebAppDefinition<
  Clients extends readonly WebClientModule[] = readonly WebClientModule[],
  Services extends readonly WebServiceModule[] = readonly WebServiceModule[],
  Pages extends readonly WebPageModule[] = readonly WebPageModule[],
  Routers extends readonly WebRouterModule[] = readonly WebRouterModule[],
  Root = unknown,
> {
  /** 应用入口：唯一的 `react:app` 模块，它的值就是 `mountWebApp` 要渲染的元素 */
  readonly app?: WebRootModule<string, Root>
  readonly clients?: Clients
  readonly services?: Services
  readonly pages?: Pages
  readonly routers?: Routers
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
export interface WebApp<Env extends object = object, Root = unknown> {
  readonly definition: WebAppDefinition<readonly WebClientModule[], readonly WebServiceModule[], readonly WebPageModule[], readonly WebRouterModule[], Root>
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
 * 声明一个 web 应用。
 *
 * ```ts
 * export const app = defineWebApp({
 *   clients: [http],
 *   services: [todos],
 *   pages: [home, about],
 *   routers: [router],
 *   app: root,
 * })
 * ```
 *
 * 槽位可以只写关心的那些：装配器从 `app` 出发按 `uses` 收集闭包，漏列的模块照样会被构造。
 */
export function defineWebApp<Clients extends readonly WebClientModule[] = [], Services extends readonly WebServiceModule[] = [], Pages extends readonly WebPageModule[] = [], Routers extends readonly WebRouterModule[] = [], Root = unknown>(definition: WebAppDefinition<Clients, Services, Pages, Routers, Root>): WebApp<DefinitionEnv<Clients>, Root> {
  if (definition == null) {
    throw new Error('[web] defineWebApp 需要定义对象')
  }
  const root: WebModule | undefined = definition.app
  if (root !== undefined && root.layer !== 'react:app') {
    throw new Error(`[web] defineWebApp 的 app 只接受 react:app 模块，收到 ${root.layer} "${root.name}"`)
  }
  assertSlot('clients', 'client', definition.clients)
  assertSlot('services', 'service', definition.services)
  assertSlot('pages', 'react:page', definition.pages)
  assertSlot('routers', 'react:router', definition.routers)

  return { definition }
}

function entriesOf(definition: WebAppDefinition): readonly WebModule[] {
  return [...(definition.clients ?? []), ...(definition.services ?? []), ...(definition.pages ?? []), ...(definition.routers ?? []), ...(definition.app === undefined ? [] : [definition.app])]
}

export interface StartWebAppOptions<Env extends object = object> {
  readonly env: Env
}

export interface WebAppHandle {
  /** 按模块身份取值；模块不在本次装配里时抛错 */
  get<Value>(module: WebModule<WebLayer, string, Value>): Value
  /** 逆序释放全部模块；重复调用无副作用 */
  dispose(): Promise<void>
}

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

/**
 * 装配器的核心：把模块图变成一份可运行的实例。
 *
 * 顺序全部来自 `webLayers` + `planModules`：先 client，再 service，最后三层 React；
 * 同层按依赖闭包的后序。每层先全部 `create`，再全部 `init`——`init` 里同层的实例都已存在。
 * 任一步失败都会先释放已经构造出来的模块，再把原始错误抛出。
 */
export async function startWebApp<Env extends object = object>(app: WebApp<Env>, options: StartWebAppOptions<Env>): Promise<WebAppHandle> {
  if (app == null || app.definition == null) {
    throw new Error('[web] startWebApp 需要 defineWebApp 的产物')
  }

  const nodes = buildNodes(collectModules(entriesOf(app.definition)))
  const byModule = new Map(nodes.map((node) => [node.module, node]))
  const plan: ModulePlan<WebLayer, GraphNode> = planModules(webLayers, nodes, (reference: WebModule) => byModule.get(reference))

  const values = new Map<WebModule, unknown>()
  const layerValues: Record<WebLayer, Record<string, unknown>> = { client: {}, service: {}, 'react:page': {}, 'react:router': {}, 'react:app': {} }
  const constructed: WebModule[] = []

  const createContext = (node: GraphNode): Record<string, unknown> => {
    const definition = getWebModuleDefinition(node.module)
    const available: Record<string, unknown> = { env: options.env }
    const context: Record<string, unknown> = {}
    for (const input of webLayers[definition.layer].inputs) {
      if (!(input in available)) {
        throw new Error(`[web] ${definition.layer} 层声明了未知的环境输入 "${input}"`)
      }
      context[input] = available[input]
    }

    const uses = definition.uses
    if (definition.layer === 'service') {
      context.clients = pick(uses, 'client', layerValues)
      context.services = pick(uses, 'service', layerValues)
    } else if (definition.layer === 'react:page') {
      context.services = pick(uses, 'service', layerValues)
      context.pages = pick(uses, 'react:page', layerValues)
    } else if (definition.layer === 'react:router') {
      context.services = pick(uses, 'service', layerValues)
      context.pages = pick(uses, 'react:page', layerValues)
    } else if (definition.layer === 'react:app') {
      context.services = pick(uses, 'service', layerValues)
      context.routers = pick(uses, 'react:router', layerValues)
    }

    return context
  }

  try {
    for (const layer of plan.order) {
      const layerNodes = plan.layers[layer]
      for (const node of layerNodes) {
        const definition = getWebModuleDefinition(node.module)
        const value = await runStage(node.module, 'create', () => definition.create(createContext(node)))
        values.set(node.module, value)
        layerValues[layer][node.name] = value
        constructed.push(node.module)
      }
      for (const node of layerNodes) {
        const definition = getWebModuleDefinition(node.module)
        await runStage(node.module, 'init', () => definition.init?.(values.get(node.module)))
      }
    }
  } catch (error) {
    await disposeBuilt(constructed, values).catch(() => {})
    throw error
  }

  let disposed = false
  return {
    get<Value>(module: WebModule<WebLayer, string, Value>): Value {
      if (!values.has(module)) {
        throw new Error(`[web] "${module.name}" 不在本次装配里：只有入口的依赖闭包会被构造`)
      }
      return values.get(module) as Value
    },
    async dispose(): Promise<void> {
      if (disposed) return
      disposed = true
      await disposeBuilt(constructed, values)
    },
  }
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

/** 逆序释放已构造的模块；失败全部收集后一次性抛出，不打断其余释放 */
async function disposeBuilt(constructed: readonly WebModule[], values: ReadonlyMap<WebModule, unknown>): Promise<void> {
  const failures: Error[] = []
  for (const module of [...constructed].reverse()) {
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
