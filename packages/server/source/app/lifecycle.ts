import { LifecycleDependencyError } from './errors.js'

import type { LifecycleUnit } from './types.js'

/**
 * 装配期依赖校验（设计 §4.1 / §5.3 / D8）。
 *
 * - **依赖图只对 `services` 建**：稳定拓扑排序（同层保持声明序）+ 环 / 缺目标 / 自依赖 / 重名检测。
 * - `middlewares` 的顺序已由数组显式表达，只校验一条：**不得声明 `dependsOn`**。
 * - **有效名字确定性退路**：`services` 用对象键，`middlewares` 用 `<service>:middleware[index]`。
 * - 时机：两个集合都已构造完成、第一个 `init()` 之前；`startServer` / `generateOpenApi` 都执行，
 *   且不建连、不查库。
 * - 违规即 **fail-fast**，抛 `LifecycleDependencyError`。
 */

export const SERVICES_STAGE = 'services'
export const MIDDLEWARES_STAGE = 'middlewares'

interface ServiceEntry {
  /** 对象键（`ctx.services` 的取值键，恒等于工厂返回对象的键） */
  key: string
  /** 有效名字（`name ?? 对象键`） */
  name: string
  dependsOn: string[]
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function readName(value: unknown, fallback: string): string {
  if (isObject(value) && typeof value.name === 'string' && value.name.length > 0) {
    return value.name
  }
  return fallback
}

function readDependsOn(value: unknown): string[] {
  if (!isObject(value)) {
    return []
  }
  const dependsOn = value.dependsOn
  if (!Array.isArray(dependsOn)) {
    return []
  }
  return dependsOn.filter((item): item is string => typeof item === 'string')
}

function describe(service: string, stage: string, detail: string): string {
  return `[${service}] ${stage}: ${detail}`
}

function collectServiceEntries(service: string, services: Record<string, unknown> | undefined): ServiceEntry[] {
  const keys = Object.keys(services ?? {})
  const entries: ServiceEntry[] = []
  const seen = new Map<string, string>()

  for (const key of keys) {
    const value = (services ?? {})[key]
    const name = readName(value, key)
    const previous = seen.get(name)
    if (previous !== undefined) {
      throw new LifecycleDependencyError(
        describe(service, SERVICES_STAGE, `duplicate unit name "${name}" (keys: ${previous}, ${key})`),
      )
    }
    seen.set(name, key)
    entries.push({ key, name, dependsOn: readDependsOn(value) })
  }

  return entries
}

/** 检测环路并返回环路路径（`a → b → a`），无环路返回 `null` */
function findCycle(entries: ServiceEntry[], byName: Map<string, ServiceEntry>): string[] | null {
  const visiting = new Set<string>()
  const visited = new Set<string>()
  let cycle: string[] | null = null

  const visit = (name: string, path: string[]): void => {
    if (cycle) {
      return
    }
    if (visited.has(name)) {
      return
    }
    if (visiting.has(name)) {
      const start = path.indexOf(name)
      cycle = [...path.slice(start), name]
      return
    }
    visiting.add(name)
    const entry = byName.get(name)
    for (const dependency of entry?.dependsOn ?? []) {
      visit(dependency, [...path, name])
    }
    visiting.delete(name)
    visited.add(name)
  }

  for (const entry of entries) {
    visit(entry.name, [])
    if (cycle) {
      break
    }
  }

  return cycle
}

/** 稳定拓扑排序（同层保持声明序） */
function topologicalOrder(entries: ServiceEntry[], byName: Map<string, ServiceEntry>): string[] {
  const indegree = new Map<string, number>()
  for (const entry of entries) {
    indegree.set(entry.name, 0)
  }
  for (const entry of entries) {
    for (const dependency of entry.dependsOn) {
      indegree.set(entry.name, (indegree.get(entry.name) ?? 0) + 1)
      void dependency
    }
  }

  const order: string[] = []
  const declared = entries.map((entry) => entry.name)
  const remaining = new Set(declared)

  while (remaining.size > 0) {
    // 每轮取「入度 0 且声明序最前」的节点
    const next = declared.find((name) => remaining.has(name) && (indegree.get(name) ?? 0) === 0)
    if (next === undefined) {
      break
    }
    remaining.delete(next)
    order.push(next)
    // 依赖方向为 unit → dependency，故解除「把 next 当作依赖」的单元的入度
    for (const entry of entries) {
      if (remaining.has(entry.name) && entry.dependsOn.includes(next)) {
        indegree.set(entry.name, (indegree.get(entry.name) ?? 0) - 1)
      }
    }
  }

  void byName
  return order
}

export interface LifecycleValidation {
  /** `services` 有效名字（声明序） */
  serviceNames: string[]
  /** `services` 对象键（稳定拓扑序，用于 `init`） */
  serviceOrder: string[]
  /** `middlewares` 有效名字（数组序） */
  middlewareNames: string[]
  /** `middlewares` 对象键 = 数组索引（用于 `init` / `dispose`）；此处即数组索引序 */
  middlewareOrder: number[]
}

export interface ValidateLifecycleParams {
  service: string
  services?: Record<string, unknown>
  middlewares: readonly LifecycleUnit[]
}

/**
 * 校验 `services` / `middlewares` 的生命周期依赖，返回拓扑序（设计 §4.1 / §5.3）。
 */
export function validateLifecycleDependencies(params: ValidateLifecycleParams): LifecycleValidation {
  const { service, services, middlewares } = params

  // ① middlewares：数组即顺序，不得声明 dependsOn
  const middlewareNames: string[] = []
  middlewares.forEach((unit, index) => {
    const name = readName(unit, `${service}:middleware[${index}]`)
    if ((unit.dependsOn?.length ?? 0) > 0) {
      throw new LifecycleDependencyError(
        describe(
          service,
          MIDDLEWARES_STAGE,
          `unit "${name}" must not declare "dependsOn"; express dependency with array order`,
        ),
      )
    }
    if (middlewareNames.includes(name)) {
      throw new LifecycleDependencyError(
        describe(service, MIDDLEWARES_STAGE, `duplicate unit name "${name}"`),
      )
    }
    middlewareNames.push(name)
  })

  // ② services：建图 + 校验 + 稳定拓扑排序
  const entries = collectServiceEntries(service, services)
  const byName = new Map(entries.map((entry) => [entry.name, entry]))
  const validNames = entries.map((entry) => entry.name)

  for (const entry of entries) {
    for (const dependency of entry.dependsOn) {
      if (dependency === entry.name) {
        throw new LifecycleDependencyError(
          describe(
            service,
            SERVICES_STAGE,
            `unit "${entry.name}" depends on itself (valid names: ${validNames.join(', ')})`,
          ),
        )
      }
      if (!byName.has(dependency)) {
        throw new LifecycleDependencyError(
          describe(
            service,
            SERVICES_STAGE,
            `unit "${entry.name}" depends on unknown unit "${dependency}" (valid names: ${validNames.join(', ')})`,
          ),
        )
      }
    }
  }

  const cycle = findCycle(entries, byName)
  if (cycle) {
    throw new LifecycleDependencyError(
      describe(service, SERVICES_STAGE, `dependency cycle detected: ${cycle.join(' \u2192 ')}`),
    )
  }

  const orderedNames = topologicalOrder(entries, byName)
  if (orderedNames.length !== entries.length) {
    throw new LifecycleDependencyError(
      describe(service, SERVICES_STAGE, 'dependency cycle detected'),
    )
  }

  const orderByKey = new Map(entries.map((entry) => [entry.name, entry.key]))
  const serviceOrder = orderedNames.map((name) => orderByKey.get(name) ?? name)

  return {
    serviceNames: validNames,
    serviceOrder,
    middlewareNames,
    middlewareOrder: middlewares.map((_, index) => index),
  }
}

/** `initLifecycleUnits` 入参（参数签名内联对象类型已按 lint 规则外提） */
export interface InitLifecycleUnitsParams {
  services?: Record<string, unknown>
  serviceOrder: readonly string[]
  middlewares: readonly LifecycleUnit[]
}

/**
 * 启动序（设计 §4.1）：`services` 按依赖**稳定拓扑序** → `middlewares` 按数组序；逐项 `await init?.()`。
 */
export async function initLifecycleUnits(params: InitLifecycleUnitsParams): Promise<void> {
  for (const key of params.serviceOrder) {
    await callInit(params.services?.[key])
  }
  for (const unit of params.middlewares) {
    await callInit(unit)
  }
}

async function callInit(unit: unknown): Promise<void> {
  if (isObject(unit) && typeof unit.init === 'function') {
    await (unit.init as () => void | Promise<void>)()
  }
}

/** `buildDisposeOrder` 入参（参数签名内联对象类型已按 lint 规则外提） */
export interface BuildDisposeOrderParams {
  services?: Record<string, unknown>
  serviceOrder: readonly string[]
  middlewares: readonly LifecycleUnit[]
}

/**
 * 关闭序（设计 §7.3）：`middlewares` 按数组**逆序** → `services` 按拓扑序**逆序**；
 * 每步 `Promise.allSettled` 语义（失败记日志、不阻断后续）由调用方聚合。
 */
export function buildDisposeOrder(params: BuildDisposeOrderParams): Array<() => void | Promise<void>> {
  const steps: Array<() => void | Promise<void>> = []
  for (const unit of [...params.middlewares].reverse()) {
    steps.push(() => callDispose(unit))
  }
  for (const key of [...params.serviceOrder].reverse()) {
    steps.push(() => callDispose(params.services?.[key]))
  }
  return steps
}

async function callDispose(unit: unknown): Promise<void> {
  if (isObject(unit) && typeof unit.dispose === 'function') {
    await (unit.dispose as () => void | Promise<void>)()
  }
}
