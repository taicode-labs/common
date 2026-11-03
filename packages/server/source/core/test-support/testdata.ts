import { readdir } from 'node:fs/promises'
import { basename, extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { assertCleanableEnvironment } from '../env.js'

import type { AppEnv, LoggerLike, ResourcesView } from '../types.js'

/**
 * **测试数据（testdata）机制**：`packages/server/testdata/*.ts|js` 下的脚本，在 `development` /
 * `test` 启动时自动加载、在测试用例之间自动清理。
 *
 * ## 为什么是「目录 + 两个约定方法」，而不是资源上的生命周期
 *
 * 「这条用例需要哪些样本数据」与「这份数据怎么删掉」是**同一件事的正反面**，写在同一个文件里
 * 才不容易漏。把 `cleanup` 挂到资源单元上做不到这一点：资源只知道「有哪些表 / 哪些 key」，
 * 不知道「谁往里写了什么」——新增一个 model 就要回去改一次清库清单，漏改只会安静地变脏。
 *
 * 所以机制倒过来：**数据脚本自己负责自己**。
 *
 * ```ts
 * // packages/server/testdata/01-base.ts
 * import type { TestDataContext } from '@taicode/common-server/app'
 * import type { AppResources } from '../source/resources'
 *
 * export async function load(ctx: TestDataContext<AppResources>) { …插入样本数据… }
 * export async function cleanup(ctx: TestDataContext<AppResources>) { …删掉自己插入的数据… }
 * ```
 *
 * ## 契约（只有三条）
 *
 * 1. **目录固定**：`<cwd>/testdata`（`tsx watch ./source/index.ts` 与 `vitest` 的 cwd 都是
 *    `packages/server`）。目录不存在 = 没有脚本。
 * 2. **两个方法都必需**：`load()` 与 `cleanup()` 缺一个就**报错**（不是跳过）。只写 `load`
 *    的脚本意味着「这份数据删不掉」，那正是本机制要消灭的东西。
 * 3. **顺序**：文件名（字典序升序）是默认序；需要「我必须排在某脚本之后」时用
 *    `dependsOn` 显式声明，见下节。
 *
 * ## 顺序：`dependsOn` 是权威，文件名只做同层破平
 *
 * ```ts
 * // packages/server/testdata/02-organization.ts
 * export const dependsOn = ['01-database']
 * ```
 *
 * - **引用名 = 去扩展名的文件名**（`01-base.ts` → `'01-base'`），与 `TestDataUnit.name` 一致。
 * - **只影响顺序，不注入任何东西**：声明依赖**不会**把前一个脚本的客户端/数据递给你——需要共享
 *   资源时用 `ctx.resources`（框架注入的装配产物），而不是依赖另一个脚本。
 * - **`cleanup` 不用声明**：它是装配序的逆序，依赖自动反向成立（后建的先拆）。
 * - **同层按文件名升序**：没有依赖关系的脚本之间的相对顺序由文件名决定，结果确定可复现。
 * - **缺依赖 / 自依赖 / 环一律报错**（不是跳过、不是猜测顺序）：顺序是安全属性，猜错只会
 *   变成偶发的外键冲突。
 *
 * 为什么要有这个字段：数字前缀是「顺序的替身」，中间插一个脚本就得重命名后面全部文件——
 * 纯噪音改动，还会切断 git 历史。依赖声明让「谁必须在谁之后」贴着原因写。
 *
 * > 字段名与已删除的**模块装配期** `dependsOn`（连同 `validateLifecycleDependencies`，§11-2）
 * > 无关：那个是资源/模块之间的构造依赖，这个是数据脚本之间的**执行顺序**。
 *
 * ## 两条与「安全」有关的约定
 *
 * - **`_` 开头的文件不是脚本**：它们是脚本之间共享的 helper（`_client.ts`），不会被 `load` /
 *   `cleanup`。否则扫描目录就会把工具文件也当成脚本执行。
 * - **只在可清理环境执行**：`load` / `cleanup` / `reset` 三个执行入口的**第 0 步**都是
 *   `assertCleanableEnvironment(ctx.env.ENV)`。判据是装配期的 `ctx.env` 快照（事后改写
 *   `process.env` 不影响结论）。
 *
 * ## 执行顺序与失败语义
 *
 * | 入口 | 顺序 | 失败 |
 * | --- | --- | --- |
 * | `loadTestData` | **执行序**（`dependsOn` 拓扑序，同层按文件名升序） | 立即冒泡 |
 * | `cleanupTestData` | **执行序逆序** | 立即冒泡 |
 * | `resetTestData` | 先整体 `cleanup`（逆序），再整体 `load`（正序） | 立即冒泡 |
 *
 * `cleanup` 逆序是「后建的先拆」，依赖因此不必反向声明；`reset` 合成一个入口是给
 * `beforeEach` 用的——一条语句就能拿到干净基线，不需要调用方自己记「先清后载」。
 *
 * 失败**一律冒泡**，不降级成「跳过这条脚本」：数据没准备好时静默继续只会让后续用例读到脏状态，
 * 制造伪绿。
 *
 * ## 脚本拿到什么：`ctx`（与 `resources` 槽位同一个口径）
 *
 * 脚本不再自己读 env、不再自己建连接——框架把装配好的东西注入进来：
 *
 * | 字段 | 是什么 | 为什么给 |
 * | --- | --- | --- |
 * | `env` | 装配快照 `AppEnv<Env>` | 脚本不碰 `process.env`；看到的就是应用看到的那份 |
 * | `resources` | `ResourcesView<Resources>`（单元已解包） | 脚本写数据的地方就是被测服务读数据的地方 |
 * | `log` | `ctx.log` | 日志与装配期同一路输出 |
 *
 * 「脚本自己建一份客户端」是**错的**：同一份数据经两条连接写/读，缓存与连接级状态对不上
 * （account 曾经的 `globalThis` 重置注册表就是这个坑的产物）。所以注入 `resources` 是结构性的，
 * 不是便利。
 */
export interface TestDataContext<Resources = object, Env = object> {
  /** 本次装配的 env 快照（框架固定约定 + 应用扩展字段）；脚本**不必也不该**再读 `process.env` */
  readonly env: AppEnv<Env>
  /** 装配好的资源（单元已解包）：写数据 / 清缓存都用它，而不是另建一份客户端 */
  readonly resources: ResourcesView<Resources>
  /** 记录型 logger（与装配期同一个） */
  readonly log: LoggerLike
}

/** 一个测试数据脚本（`testdata/*.ts` 的两个约定导出） */
export interface TestDataScript<Resources = object, Env = object> {
  /** 加载本脚本负责的测试数据（可重复执行：`reset` 会反复调它） */
  load(ctx: TestDataContext<Resources, Env>): void | Promise<void>
  /** 清理本脚本负责的测试数据（必须能把 `load()` 的效果完全撤销） */
  cleanup(ctx: TestDataContext<Resources, Env>): void | Promise<void>
  /**
   * 必须在哪些脚本**之后**执行（去扩展名的文件名；缺省 = 无要求）。
   *
   * 只影响排序：`load` 按依赖拓扑序（同层按文件名升序），`cleanup` 取其逆序。
   * 校验严格：引用不存在的脚本、引用自己、循环依赖都会让装载阶段**抛错**。
   */
  readonly dependsOn?: readonly string[]
}

/** 一个已从磁盘装载好的脚本单元（含名字，用于日志与报错定位） */
export interface TestDataUnit<Resources = object, Env = object> extends TestDataScript<Resources, Env> {
  /** 脚本文件名去掉扩展名（`01-base.ts` → `01-base`） */
  readonly name: string
}

/** 三个执行入口的共同入参 */
export interface TestDataRunParams<Resources = object, Env = object> {
  /**
   * 本次装配的 ctx（`env` + `resources` + `log`）。**必填**：
   *
   * - 闸门读 `ctx.env.ENV`：非 `CLEANABLE_ENVS`（`development` / `test`）一律抛错，一个脚本都不跑；
   * - 脚本拿到的就是这份 ctx，所以它看到的环境 / 资源与本次装配完全一致。
   */
  ctx: TestDataContext<Resources, Env>
  /** 已装载的脚本（`discoverTestDataModules()` 的产物）；缺省 = 没有脚本 */
  units?: readonly TestDataUnit<Resources, Env>[]
  /** 日志标签（`defineServer({ app: { service } })`） */
  service?: string
}

/** 默认脚本目录（相对 `process.cwd()`） */
export function resolveTestDataDirectory(): string {
  return resolve(process.cwd(), DEFAULT_TESTDATA_DIRECTORY)
}

const DEFAULT_TESTDATA_DIRECTORY = 'testdata'

/** 会被当作脚本的扩展名 */
const TESTDATA_EXTENSIONS: readonly string[] = ['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs']

/** `_` 前缀 = 共享 helper，不参与 load / cleanup */
const HELPER_PREFIX = '_'

function isTestDataFile(name: string): boolean {
  if (name.startsWith(HELPER_PREFIX)) {
    return false
  }
  // `.d.ts` 是纯声明，没有运行期实现
  if (name.endsWith('.d.ts')) {
    return false
  }
  return TESTDATA_EXTENSIONS.includes(extname(name))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** 读一个脚本模块的 `dependsOn` 导出（缺省 = 空数组；类型不对直接报错） */
function readDependsOn(file: string, loaded: Record<string, unknown>): readonly string[] {
  const value = loaded.dependsOn
  if (value === undefined) {
    return []
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new Error(`[testdata] "${file}" 的 dependsOn 必须是字符串数组（引用其它脚本的去扩展名文件名）`)
  }
  return value as readonly string[]
}

/**
 * 按 `dependsOn` 做**稳定**拓扑排序（Kahn）：同层取文件名升序。
 *
 * 三个不变式：
 * - **依赖是权威**：只要 A 声明依赖 B，A 一定排在 B 之后，文件名管不了它。
 * - **同层可复现**：没有依赖关系的脚本按文件名升序，跑多少次都是同一个序。
 * - **坏图直接报错**：未知依赖 / 自依赖 / 循环依赖都在装载期抛错，不猜顺序——
 *   猜错只会变成偶发的外键冲突，比当场失败难查得多。
 */
function sortByDependencies<Resources, Env>(units: readonly TestDataUnit<Resources, Env>[]): TestDataUnit<Resources, Env>[] {
  const known = new Set(units.map((unit) => unit.name))
  const pending = new Map<string, number>()
  const dependents = new Map<string, string[]>()

  for (const unit of units) {
    const deps = [...new Set(unit.dependsOn ?? [])]
    for (const dep of deps) {
      if (dep === unit.name) {
        throw new Error(`[testdata] "${unit.name}" 依赖了自己：dependsOn 只能引用其它脚本`)
      }
      if (!known.has(dep)) {
        throw new Error(`[testdata] "${unit.name}" 依赖的 "${dep}" 不存在：dependsOn 用去扩展名的文件名`)
      }
    }

    pending.set(unit.name, deps.length)
    for (const dep of deps) {
      dependents.set(dep, [...(dependents.get(dep) ?? []), unit.name])
    }
  }

  // 候选池保持升序：同层先跑文件名小的
  const ready = units.filter((unit) => pending.get(unit.name) === 0).map((unit) => unit.name).sort()
  const order: string[] = []

  while (ready.length > 0) {
    const name = ready.shift() as string
    order.push(name)

    for (const next of dependents.get(name) ?? []) {
      const rest = (pending.get(next) ?? 0) - 1
      pending.set(next, rest)
      if (rest === 0) {
        ready.push(next)
      }
    }
    ready.sort()
  }

  if (order.length !== units.length) {
    const stuck = units.filter((unit) => !order.includes(unit.name)).map((unit) => unit.name)
    throw new Error(`[testdata] 存在循环依赖：${stuck.join(' → ')}`)
  }

  return order.map((name) => units.find((unit) => unit.name === name) as TestDataUnit<Resources, Env>)
}

/**
 * 扫描目录并**装载**全部脚本（`import()` 一次，模块本身由 ESM 缓存复用）。
 *
 * 目录不存在 → 空数组（不是错误：没写测试数据的服务是合法的）。
 * 文件存在但 `load` / `cleanup` 缺一个 → **抛错**，并指出是哪个文件缺哪个方法。
 *
 * 返回的顺序就是**执行序**：`dependsOn` 拓扑序 + 同层文件名升序（`load` 直接正序跑，
 * `cleanup` 直接逆序跑）。
 */
export async function discoverTestDataModules<Resources = object, Env = object>(directory: string = resolveTestDataDirectory()): Promise<TestDataUnit<Resources, Env>[]> {
  let entries: string[]
  try {
    entries = (await readdir(directory, { withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
  } catch (error) {
    if (isRecord(error) && error.code === 'ENOENT') {
      return []
    }
    throw error
  }

  const files = entries.filter(isTestDataFile).sort()

  const units: TestDataUnit<Resources, Env>[] = []
  for (const file of files) {
    const name = basename(file, extname(file))
    const moduleUrl = pathToFileURL(join(directory, file)).href

    let loaded: unknown
    try {
      loaded = await import(moduleUrl)
    } catch (error) {
      throw new Error(`[testdata] 装载 "${file}" 失败：${error instanceof Error ? error.message : String(error)}`, {
        cause: error,
      })
    }

    if (!isRecord(loaded)) {
      throw new Error(`[testdata] "${file}" 没有导出任何东西：必须同时导出 load 与 cleanup`)
    }
    if (typeof loaded.load !== 'function') {
      throw new Error(`[testdata] "${file}" 缺少 load 导出：load 与 cleanup 两个都必须有`)
    }
    if (typeof loaded.cleanup !== 'function') {
      throw new Error(`[testdata] "${file}" 缺少 cleanup 导出：load 与 cleanup 两个都必须有`)
    }

    units.push({
      name,
      dependsOn: readDependsOn(file, loaded),
      load: loaded.load as TestDataScript<Resources, Env>['load'],
      cleanup: loaded.cleanup as TestDataScript<Resources, Env>['cleanup'],
    })
  }

  return sortByDependencies(units)
}

/** 跑一个脚本步骤（统一日志，失败冒泡给调用方决定） */
async function runTestDataUnit<Resources, Env>(params: TestDataRunParams<Resources, Env>, unit: TestDataUnit<Resources, Env>, phase: 'load' | 'cleanup'): Promise<void> {
  const fields = { service: params.service ?? '', unit: unit.name, stage: 'testdata', phase }
  params.ctx.log.debug(fields, `[testdata] ${phase} "${unit.name}" start`)
  try {
    await unit[phase](params.ctx)
    params.ctx.log.debug(fields, `[testdata] ${phase} "${unit.name}" done`)
  } catch (error) {
    params.ctx.log.error({ ...fields, error }, `[testdata] ${phase} "${unit.name}" failed`)
    throw error
  }
}

/**
 * 加载测试数据：按**执行序**逐项 `await load(ctx)`（依赖在前，同层按文件名升序）。
 *
 * 在 `createTestServer()` / `startServer()` 装配完成后自动执行一次；也可以由测试自己再调。
 */
export async function loadTestData<Resources, Env>(params: TestDataRunParams<Resources, Env>): Promise<void> {
  // 闸门先于一切：非可清理环境下一个脚本都不许跑
  assertCleanableEnvironment(params.ctx.env.ENV)

  for (const unit of sortByDependencies(params.units ?? [])) {
    await runTestDataUnit(params, unit, 'load')
  }
}

/**
 * 清理测试数据：按执行序**逆序**逐项 `await cleanup()`（后建的先拆）。
 *
 * 依赖不必反向声明：`load` 的拓扑序取逆就是安全的拆除序。
 *
 * 单独调用它的场景很少（多半是要 `resetTestData`）：它与 `loadTestData` 成对，
 * 语义是「把脚本插入的数据撤掉」，而不是「把整个库清空」。
 */
export async function cleanupTestData<Resources, Env>(params: TestDataRunParams<Resources, Env>): Promise<void> {
  assertCleanableEnvironment(params.ctx.env.ENV)

  for (const unit of sortByDependencies(params.units ?? []).reverse()) {
    await runTestDataUnit(params, unit, 'cleanup')
  }
}

/**
 * 重置测试数据：先**整体** `cleanup`（逆序），再**整体** `load`（正序）。
 *
 * 这是 `beforeEach` 的标准动作（`TestServer.resetTestData()` 的底层实现）：
 * 先全部撤掉再全部重建，而不是「逐脚本 cleanup + load」——后者会让前一个脚本重新插入的数据
 * 被后一个脚本的 `cleanup` 顺手删掉（顺序依赖）。分两趟就没有这个问题。
 *
 * ## 两点与「安全」有关的说明
 *
 * - **先在清理阶段**：万一 `load` 失败，库里留下的是「干净」而不是「半套数据 + 半套旧数据」。
 * - **闸门只判一次**（三个入口各自开头），不做逐脚本判定：同一批脚本在同一环境里跑，
 *   逐个判只是把一次判定复制 N 次。
 */
export async function resetTestData<Resources, Env>(params: TestDataRunParams<Resources, Env>): Promise<void> {
  assertCleanableEnvironment(params.ctx.env.ENV)

  const units = sortByDependencies(params.units ?? [])

  for (const unit of [...units].reverse()) {
    await runTestDataUnit(params, unit, 'cleanup')
  }
  for (const unit of units) {
    await runTestDataUnit(params, unit, 'load')
  }
}
