import { createDefaultModules } from './default-modules.js'
import { MODULE_NAMES, PENDING_MODULES } from './module.js'

import type { DatabaseModule, ModuleAssembly, ModuleName, ServerModule } from './module.js'

/** 装配结果：注册顺序、按名索引、被 `false` 跳过的名字、以及数据层模块句柄 */
export interface ResolvedModules {
  order: ModuleName[]
  byName: Partial<Record<ModuleName, ServerModule>>
  disabled: ModuleName[]
  database?: DatabaseModule
}

type AssemblyRecord = Partial<Record<ModuleName, false | ServerModule>>

function isModuleName(value: string): value is ModuleName {
  return (MODULE_NAMES as readonly string[]).includes(value)
}

function assertKnownNames(provided: AssemblyRecord): void {
  for (const key of Object.keys(provided)) {
    if (!isModuleName(key)) {
      throw new Error(`Unknown module "${key}". Allowed: ${MODULE_NAMES.join(', ')}`)
    }
  }
}

function assertNamesMatch(provided: AssemblyRecord): void {
  const seen = new Set<string>()
  for (const key of Object.keys(provided)) {
    const value = (provided as Record<string, false | ServerModule | undefined>)[key]
    if (value === undefined || value === false) {
      continue
    }
    if (seen.has(value.name)) {
      throw new Error(`Module "${value.name}" registered twice`)
    }
    if (value.name !== key) {
      throw new Error(`Module key "${key}" != module.name "${value.name}"`)
    }
    seen.add(value.name)
  }
}

function assertNoCycles(provided: AssemblyRecord): void {
  const visiting = new Set<ModuleName>()
  const visited = new Set<ModuleName>()

  function visit(name: ModuleName, path: ModuleName[]): void {
    if (visited.has(name)) {
      return
    }
    if (visiting.has(name)) {
      throw new Error(`Module dependency cycle detected: ${[...path, name].join(' -> ')}`)
    }
    visiting.add(name)
    const value = provided[name]
    const deps = value === undefined || value === false ? [] : value.dependsOn ?? []
    for (const dep of deps) {
      if (isModuleName(dep)) {
        visit(dep, [...path, name])
      }
    }
    visiting.delete(name)
    visited.add(name)
  }

  for (const key of Object.keys(provided)) {
    if (isModuleName(key)) {
      visit(key, [])
    }
  }
}

function assertDependencies(provided: AssemblyRecord): void {
  for (const key of Object.keys(provided)) {
    const value = (provided as Record<string, false | ServerModule | undefined>)[key]
    if (value === undefined || value === false) {
      continue
    }
    for (const dep of value.dependsOn ?? []) {
      if (!isModuleName(dep)) {
        throw new Error(`Module "${value.name}" depends on unknown module "${dep}"`)
      }
      if (provided[dep] === false) {
        throw new Error(`Module "${value.name}" depends on "${dep}" which is disabled`)
      }
    }
  }
  assertNoCycles(provided)
}

function assertPendingProvided(provided: AssemblyRecord): void {
  for (const [name, stage] of Object.entries(PENDING_MODULES)) {
    if (provided[name as ModuleName] === undefined) {
      throw new Error(`Module "${name}" is not implemented until ${stage}; pass false to opt out`)
    }
  }
}

function assertDatabaseProvided(provided: AssemblyRecord): void {
  if (provided.database === undefined) {
    throw new Error('Module "database" requires createPrismaDatabaseModule({...}) or false')
  }
}

function resolveModules(provided: AssemblyRecord): ResolvedModules {
  const defaults = createDefaultModules()
  const byName: Partial<Record<ModuleName, ServerModule>> = {}
  const disabled: ModuleName[] = []

  for (const name of MODULE_NAMES) {
    const value = provided[name]
    if (value === false) {
      disabled.push(name)
      continue
    }
    if (value) {
      byName[name] = value
      continue
    }
    const fallback = defaults[name]
    if (fallback) {
      byName[name] = fallback
    }
  }

  const order = MODULE_NAMES.filter((name) => byName[name] !== undefined)
  const candidate = byName.database as DatabaseModule | undefined
  // `database` 已由 `assertDatabaseProvided` 强制显式：走到这里要么是 `DatabaseModule`，要么是 `false`
  const database = typeof candidate?.createClient === 'function' ? candidate : undefined
  return { order, byName, disabled, database }
}

/**
 * 装配期校验 + 槽位解析（design §3.2）。
 *
 * 报错**发生在 `defineServer()` 装配阶段**（返回 promise resolve 之前），不拖到 `listen` 才炸。
 * 校验顺序：未知名 → 重复 / 键名不符 → 依赖被跳过 / 依赖环 → 未实现模块未显式 false → database 未提供。
 */
export function assembleModules(assembly?: ModuleAssembly): ResolvedModules {
  const provided = (assembly ?? {}) as AssemblyRecord
  assertKnownNames(provided)
  assertNamesMatch(provided)
  assertDependencies(provided)
  assertPendingProvided(provided)
  assertDatabaseProvided(provided)
  return resolveModules(provided)
}
