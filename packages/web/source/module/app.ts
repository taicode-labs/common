import { planModules } from '@taicode/common-base/module'

import { getWebModuleDefinition } from './define.js'
import { webLayers } from './layers.js'

import type { WebLayer } from './layers.js'
import type { WebModule } from './define.js'
import type { ModuleNode, ModulePlan } from '@taicode/common-base/module'

declare const WEB_APP_ENV: unique symbol

/**
 * 一个 web 应用的模块清单。
 *
 * 只写**入口模块**：装配器按 `uses` 收集依赖闭包，被引用到的东西不必再列一遍。
 * `Env` 是 client 层能读到的环境输入（接口地址、构建期开关等），由应用显式声明，
 * 不从 `import.meta.env` 直接读——这样测试可以换掉地址，模块也不必知道构建工具。
 */
export interface WebApp<Env extends object = object> {
  readonly entries: readonly WebModule[]
  readonly [WEB_APP_ENV]?: Env
}

export function defineWebApp<Env extends object = object>(entries: readonly WebModule[]): WebApp<Env> {
  if (!Array.isArray(entries)) {
    throw new Error('[web] defineWebApp 需要模块数组')
  }
  return { entries }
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
  if (app == null || !Array.isArray(app.entries)) {
    throw new Error('[web] startWebApp 需要 defineWebApp 的产物')
  }

  const nodes = buildNodes(collectModules(app.entries))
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
