import { toaster } from '../../../builtin/toast/index.js'
import { getModuleDefinition } from '../../unit/define.js'
import { layers } from '../../unit/layers.js'
import { authModuleOf } from '../auth.js'

import type { Platform } from '../../../builtin/platform/index.js'
import type { AnyAppDefinition } from '../define.js'
import type { AppModule } from '../../unit/define.js'
import type { AppLayer } from '../../unit/layers.js'
import type { ModuleNode } from '@taicode/common-base/internal/module'

export interface GraphNode extends ModuleNode<AppLayer, AppModule> {
  readonly module: AppModule
}

export function entriesOf(definition: AnyAppDefinition): readonly AppModule[] {
  const authModule = authModuleOf(definition.config?.auth)
  return [
    ...(definition.layers.stores ?? []),
    ...(definition.layers.clients ?? []),
    ...(definition.layers.services ?? []),
    ...(authModule === undefined ? [] : [authModule]),
  ]
}

/**
 * client / service 必须登记在对应槽位：槽位就是组合根，也是 env 推导的唯一依据。
 *
 * 如果只靠 `uses` 悄悄进图，槽位视图与实际实例就会产生第二套真相。
 */
export function assertCompositionRoots(definition: AnyAppDefinition, modules: readonly AppModule[]): void {
  const stores = new Set<AppModule>(definition.layers.stores ?? [])
  const clients = new Set<AppModule>(definition.layers.clients ?? [])
  const services = new Set<AppModule>(definition.layers.services ?? [])
  const authModule = authModuleOf(definition.config?.auth)
  if (authModule !== undefined) {
    services.add(authModule)
  }

  for (const module of modules) {
    const layer = getModuleDefinition(module).layer
    if (layer === 'store' && !stores.has(module)) {
      throw new Error(`[web] store "${module.name}" 必须登记在 stores 槽位：槽位即组合根`)
    }
    if (layer === 'client' && !clients.has(module)) {
      throw new Error(`[web] client "${module.name}" 必须登记在 clients 槽位：未登记的 client 会静默失去 env 约束`)
    }
    if (layer === 'service' && !services.has(module)) {
      throw new Error(`[web] service "${module.name}" 必须登记在 layers.services，或由 config.auth 内部编译：组合根必须显式登记每个入口`)
    }
  }
}

/**
 * 从入口模块收集依赖闭包（DFS 后序）。
 *
 * 后序保证依赖永远排在引用者之前，因此同层「只能引用更早声明的模块」这条约束由收集过程
 * 自动满足；`planModules` 再复核层规则与重名。环在这里显式报错——闭包收集带 `seen`，
 * 不拦的话环会被静默压平，错误就落到后面的同层顺序校验上，信息完全错位。
 */
export function collectModules(entries: readonly AppModule[]): readonly AppModule[] {
  const collected: AppModule[] = []
  const states = new Map<AppModule, 'visiting' | 'done'>()

  const visit = (module: AppModule, path: readonly string[]): void => {
    const state = states.get(module)
    if (state === 'done') return

    const definition = getModuleDefinition(module)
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

export function buildNodes(modules: readonly AppModule[]): readonly GraphNode[] {
  return modules.map((module) => {
    const definition = getModuleDefinition(module)
    return { layer: definition.layer, name: definition.name, uses: definition.uses, module }
  })
}

/** 按层、按名字挑出 `uses` 里属于该层的模块视图 */
function pick(uses: readonly AppModule[], layer: AppLayer, values: Readonly<Record<AppLayer, Record<string, unknown>>>): Record<string, unknown> {
  const view: Record<string, unknown> = {}
  for (const module of uses) {
    if (module.layer === layer) {
      view[module.name] = values[layer][module.name]
    }
  }
  return view
}

export function prepareContext(
  node: GraphNode,
  env: object,
  values: Readonly<Record<AppLayer, Record<string, unknown>>>,
  platform: Platform,
): Record<string, unknown> {
  const definition = getModuleDefinition(node.module)
  // 内核注入的公共输入：`env` 由 store / client / service 共享，`toaster` 是 client / service
  // 共享的同一实例，`platform` 由应用定义提供（默认浏览器实现），`fetch` 是 client 专用的
  // `platform.fetch` 快捷入口
  const available: Record<string, unknown> = { env, toaster, platform, fetch: platform.fetch }
  const context: Record<string, unknown> = {}
  for (const input of layers[definition.layer].inputs) {
    if (!(input in available)) {
      throw new Error(`[web] ${definition.layer} 层声明了未知的环境输入 "${input}"`)
    }
    context[input] = available[input]
  }

  const uses = definition.uses
  if (definition.layer === 'client') {
    context.stores = pick(uses, 'store', values)
  } else if (definition.layer === 'service') {
    context.stores = pick(uses, 'store', values)
    context.clients = pick(uses, 'client', values)
    context.services = pick(uses, 'service', values)
  } else if (definition.layer === 'react:router') {
    context.services = pick(uses, 'service', values)
  } else if (definition.layer === 'react:app') {
    context.services = pick(uses, 'service', values)
    context.routers = pick(uses, 'react:router', values)
  }

  return context
}
