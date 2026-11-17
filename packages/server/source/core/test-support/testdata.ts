import { readdir } from 'node:fs/promises'
import { basename, extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { assertCleanableEnvironment } from '../env.js'

import type { LoggerLike } from '../logger.js'

/**
 * **测试数据（testdata）机制**：`packages/server/testdata/*.ts|js` 下的脚本，在 `development` /
 * `test` 启动时自动加载，并在用例之间被重新加载。
 *
 * ## 为什么是「目录 + 约定方法」，而不是存储上的生命周期
 *
 * 「这条用例需要哪些样本数据」与「这份数据怎么删掉」是**同一件事的正反面**，写在同一个文件里
 * 才不容易漏。把 `cleanup` 挂到存储单元上做不到这一点：存储只知道「有哪些表 / 哪些 key」，
 * 不知道「谁往里写了什么」——新增一个 model 就要回去改一次清库清单，漏改只会安静地变脏。
 *
 * 所以机制倒过来：**数据脚本自己负责自己**。
 *
 * ```ts
 * // packages/server/testdata/01-base.ts（推荐写法）
 * import { defineTestData, type AppValues } from '@taicode/common-server'
 *
 * export default defineTestData<AppValues>({
 *   async load(ctx) { …插入样本数据… },
 * })
 * ```
 *
 * 命名导出 `load(ctx)` / `cleanup(ctx)`（+ 可选 `dependsOn`）继续支持；两者都有时默认导出优先。
 *
 * ## 契约（只有三条）
 *
 * 1. **目录固定**：`<cwd>/testdata`（`tsx watch ./source/index.ts` 与 `vitest` 的 cwd 都是
 *    `packages/server`）。目录不存在 = 没有脚本。
 * 2. **`load` 必需，`cleanup` 可选**：只写 `load` 的脚本是**合法**的——它的数据由存储模块的
 *    `clean()`（典型实现 `TRUNCATE ... CASCADE`）在重装前清掉。需要「存储清不掉的东西」
 *    （下游 mock 预置、临时文件）时才写 `cleanup`。
 * 3. **顺序**：文件名（字典序升序）是默认序；需要「我必须排在某脚本之后」时用
 *    `dependsOn` 显式声明，见下节。
 *
 * ## 顺序：`dependsOn` 是权威，文件名只做同层破平
 *
 * ```ts
 * // packages/server/testdata/02-organization.ts
 * import { defineTestData } from '@taicode/common-server'
 *
 * export default defineTestData({
 *   dependsOn: ['01-database'],
 *   async load(ctx) { … },
 * })
 * ```
 *
 * - **引用名 = 去扩展名的文件名**（`01-base.ts` → `'01-base'`），与 `TestDataUnit.name` 一致。
 * - **只影响顺序，不注入任何东西**：声明依赖**不会**把前一个脚本的模块值递给你——需要共享
 *   资源时用 `ctx.values.<name>`（框架注入的模块值），而不是依赖另一个脚本。
 * - **`cleanup` 不用声明**：它是装配序的逆序，依赖自动反向成立（后建的先拆）。
 * - **同层按文件名升序**：没有依赖关系的脚本之间的相对顺序由文件名决定，结果确定可复现。
 * - **缺依赖 / 自依赖 / 环一律报错**（不是跳过、不是猜测顺序）：顺序是安全属性，猜错只会
 *   变成偶发的外键冲突。
 *
 * 为什么要有这个字段：数字前缀是「顺序的替身」，中间插一个脚本就得重命名后面全部文件——
 * 纯噪音改动，还会切断 git 历史。依赖声明让「谁必须在谁之后」贴着原因写。
 *
 * ## 两条与「安全」有关的约定
 *
 * - **`_` 开头的文件不是脚本**：它们是脚本之间共享的 helper（`_client.ts`），不会被 `load` /
 *   `cleanup`。否则扫描目录就会把工具文件也当成脚本执行。
 * - **只在可清理环境执行**：`load` / `cleanup` 两个执行入口的**第 0 步**都是读取
 *   `ctx.values.env.ENV` 并交给 `assertCleanableEnvironment`。判据是装配期的 env 模块值
 *   （事后改写 `process.env` 不影响结论）。
 *
 * ## 执行顺序与失败语义
 *
 * | 入口 | 顺序 | 失败 |
 * | --- | --- | --- |
 * | `loadTestData` | **执行序**（`dependsOn` 拓扑序，同层按文件名升序） | 立即冒泡 |
 * | `cleanupTestData` | **执行序逆序**（无 `cleanup` 的脚本跳过） | 立即冒泡 |
 *
 * `cleanup` 逆序是「后建的先拆」，依赖因此不必反向声明。
 *
 * 失败**一律冒泡**，不降级成「跳过这条脚本」：数据没准备好时静默继续只会让后续用例读到脏状态，
 * 制造伪绿。
 *
 * ## 脚本拿到什么：`ctx`
 *
 * 脚本拿到的是 `start()` 之后的**模块值表**与同一路日志：
 *
 * | 字段 | 是什么 | 为什么给 |
 * | --- | --- | --- |
 * | `values` | `AppHandle['values']`（模块名 → 模块值） | 脚本写数据的地方就是被测服务读数据的地方；`values.env` 同时用于环境闸门 |
 * | `log` | `LoggerLike` | 日志与装配期同一路输出 |
 *
 * 「脚本自己建一份客户端」是**错的**：同一份数据经两条连接写/读，缓存与连接级状态对不上
 * （account 曾经的 `globalThis` 重置注册表就是这个坑的产物）。所以注入模块值是结构性的，
 * 不是便利。
 *
 * **为什么不给 `app`**：拿到 `app` 就能 `inject()`，等于「跑一条业务链路来造数据」。那会一次性
 * 引入中间件链（鉴权 / 限流 / requestId）、响应信封与错误映射，让基线脚本的失败语义、执行顺序、
 * 耗时全部失控——而这三样正是 `dependsOn` 与「失败直接冒泡」想守住的东西。要跑链路请写在用例里。
 *
 * ## 三条使用边界
 *
 * 1. **首选 store 模块的原始写，service 模块只在「必须满足业务不变量」时用**，并在文件头写明
 *    原因。同一个目录里一半 raw write、一半走 service，数据形状迟早会不一致。
 * 2. **config 模块值是活视图**：请求期改配置表对已启动实例生效，但脚本读到的仍是当前视图，
 *    需要「装配期快照」时自行拷贝。
 * 3. **client 模块只用于预置 / 清理下游 mock**：`development` 会跑同一批脚本，误发就是真的发出去了。
 */
export interface TestDataContext<Values = Record<string, unknown>> {
  /** `start()` 之后的模块值表（模块名 → 模块值）；环境闸门读 `values.env.ENV` */
  readonly values: Values
  /** 记录型 logger（与装配期同一个） */
  readonly log: LoggerLike
}

/** 一个测试数据脚本（`testdata/*.ts` 的约定导出） */
export interface TestDataScript<Values = Record<string, unknown>> {
  /** 加载本脚本负责的测试数据（可重复执行） */
  load(ctx: TestDataContext<Values>): void | Promise<void>
  /**
   * 清理本脚本负责的测试数据（可选）。
   *
   * **大多数脚本不需要它**：内存数据库的行由存储模块的 `clean()`（典型实现
   * `TRUNCATE ... CASCADE`）在重新装配前清掉。只有「存储清不掉的东西」才需要自己写
   * `cleanup`——下游 mock 的预置状态、临时文件、外部队列的 key。
   *
   * 提供时必须能把 `load()` 的效果完全撤销；不提供时重装前由存储兜底。
   */
  cleanup?(ctx: TestDataContext<Values>): void | Promise<void>
  /**
   * 必须在哪些脚本**之后**执行（去扩展名的文件名；缺省 = 无要求）。
   *
   * 只影响排序：`load` 按依赖拓扑序（同层按文件名升序），`cleanup` 取其逆序。
   * 校验严格：引用不存在的脚本、引用自己、循环依赖都会让装载阶段**抛错**。
   */
  readonly dependsOn?: readonly string[]
}

/**
 * 声明一个测试数据脚本（**唯一正当的写法**）。
 *
 * ```ts
 * // packages/server/testdata/03-system-config.ts
 * import { defineTestData, type AppValues } from '@taicode/common-server'
 *
 * export default defineTestData<AppValues>({
 *   dependsOn: ['01-database'],
 *   async load(ctx) { …插入样本数据… },
 *   async cleanup(ctx) { …删掉自己插入的数据… },
 * })
 * ```
 *
 * 泛型写应用侧导出的 `AppValues`（= `AppHandle<...>['values']`）：`ctx.values` 上的每个模块值
 * 一次到位。只想声明局部时也可以写 `defineTestData<{ database: Database }>({ … })`。
 *
 * ## 它解决什么
 *
 * 命名导出 `load` 是**约定**，写错只在装载期才会暴露（少写 `load` = 启动直接失败）。
 * `defineTestData` 把这份约定变成**定义期**就检查的东西：
 *
 * 1. **缺 `load` 当场报错**（不是等到 `discoverTestDataModules()` 扫描到它）；
 * 2. **`dependsOn` 当场校验**（必须是字符串数组、不能有重复项；引用不存在的脚本 / 自依赖 /
 *    环属于跨文件问题，仍在装载期由 `sortByDependencies()` 统一判定）；
 * 3. **结果冻结**：脚本之间不会互相改写 `load` / `cleanup`（执行器拿到的就是定义时那份）。
 *
 * ## 与「命名导出」的关系
 *
 * 两种写法都合法，`defineTestData` 只是把结构显式化：
 *
 * ```ts
 * // 推荐：默认导出一个定义对象
 * export default defineTestData<AppValues>({ load })
 *
 * // 等价：命名导出（旧写法，继续支持）
 * export async function load(ctx: TestDataContext<AppValues>) { … }
 * export const dependsOn = ['01-database']
 * ```
 *
 * 同一个文件里两者都有时，**默认导出优先**——避免「改了默认导出、命名导出还在生效」的歧义。
 */
export function defineTestData<Values = Record<string, unknown>>(definition: TestDataScript<Values>): TestDataScript<Values> {
  // 类型上 `load` 必填，但脚本是纯 JS 生态：运行期仍要挡一次（写错时在定义期就炸，而不是装载期）
  const script = definition as unknown as Record<string, unknown>

  if (typeof script.load !== 'function') {
    throw new Error('[testdata] defineTestData 缺少 load：必须导出 load(ctx)')
  }
  if (script.cleanup !== undefined && typeof script.cleanup !== 'function') {
    throw new Error('[testdata] defineTestData 的 cleanup 必须是函数（不需要清理就不写）')
  }

  const dependsOn = script.dependsOn
  if (dependsOn === undefined) {
    return Object.freeze({ load: definition.load, cleanup: definition.cleanup })
  }
  if (!Array.isArray(dependsOn) || dependsOn.some((item) => typeof item !== 'string' || item.length === 0)) {
    throw new Error('[testdata] defineTestData 的 dependsOn 必须是非空字符串数组（引用其它脚本的去扩展名文件名）')
  }
  if (new Set(dependsOn).size !== dependsOn.length) {
    throw new Error(`[testdata] defineTestData 的 dependsOn 有重复项：${dependsOn.join(', ')}`)
  }

  return Object.freeze({
    load: definition.load,
    cleanup: definition.cleanup,
    dependsOn: Object.freeze([...dependsOn]),
  })
}

/** 一个已从磁盘装载好的脚本单元（含名字，用于日志与报错定位） */
export interface TestDataUnit<Values = Record<string, unknown>> extends TestDataScript<Values> {
  /** 脚本文件名去掉扩展名（`01-base.ts` → `01-base`） */
  readonly name: string
}

/** 两个执行入口的共同入参 */
export interface TestDataRunParams<Values = Record<string, unknown>> {
  /**
   * 本次装配的 ctx（`values` + `log`）。**必填**：
   *
   * - 闸门读 `ctx.values.env.ENV`：非 `CLEANABLE_ENVS`（`development` / `test`）一律抛错，一个脚本都不跑；
   * - 脚本拿到的就是这份 ctx，所以它看到的模块与本次装配完全一致。
   */
  ctx: TestDataContext<Values>
  /** 已装载的脚本（`discoverTestDataModules()` 的产物）；缺省 = 没有脚本 */
  units?: readonly TestDataUnit<Values>[]
  /** 日志标签（装配该实例的服务名） */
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

/** 读一个脚本模块的 `dependsOn`（缺省 = 空数组；类型不对直接报错） */
function readDependsOn(file: string, script: Record<string, unknown>): readonly string[] {
  const value = script.dependsOn
  if (value === undefined) {
    return []
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new Error(`[testdata] "${file}" 的 dependsOn 必须是字符串数组（引用其它脚本的去扩展名文件名）`)
  }
  return value as readonly string[]
}

/**
 * 从一个已 `import()` 的模块里取出脚本本体。
 *
 * **默认导出优先**：`export default defineTestData({ … })` 是推荐写法；同一个文件里还留着
 * 命名导出时以默认导出为准，避免「改了默认导出、命名导出仍在生效」这种看不见的分裂。
 */
function readScript(file: string, loaded: Record<string, unknown>): Record<string, unknown> {
  const candidate = loaded.default
  if (isRecord(candidate) && typeof candidate.load === 'function') {
    return candidate
  }
  return loaded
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
function sortByDependencies<Values>(units: readonly TestDataUnit<Values>[]): TestDataUnit<Values>[] {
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

  return order.map((name) => units.find((unit) => unit.name === name) as TestDataUnit<Values>)
}

/**
 * 扫描目录并**装载**全部脚本（`import()` 一次，模块本身由 ESM 缓存复用）。
 *
 * 目录不存在 → 空数组（不是错误：没写测试数据的服务是合法的）。
 * 文件存在但缺 `load` → **抛错**，并指出是哪个文件。
 *
 * 返回的顺序就是**执行序**：`dependsOn` 拓扑序 + 同层文件名升序（`load` 直接正序跑，
 * `cleanup` 直接逆序跑）。
 */
export async function discoverTestDataModules<Values = Record<string, unknown>>(directory: string = resolveTestDataDirectory()): Promise<TestDataUnit<Values>[]> {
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

  const units: TestDataUnit<Values>[] = []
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
      throw new Error(`[testdata] "${file}" 没有导出任何东西：必须导出 load（或用 defineTestData 作为默认导出）`)
    }

    const script = readScript(file, loaded)

    if (typeof script.load !== 'function') {
      throw new Error(`[testdata] "${file}" 缺少 load 导出：必须导出 load(ctx)`)
    }
    if (script.cleanup !== undefined && typeof script.cleanup !== 'function') {
      throw new Error(`[testdata] "${file}" 的 cleanup 必须是函数（不需要清理就删掉这个导出）`)
    }

    units.push({
      name,
      dependsOn: readDependsOn(file, script),
      load: script.load as TestDataScript<Values>['load'],
      cleanup: script.cleanup as TestDataScript<Values>['cleanup'],
    })
  }

  return sortByDependencies(units)
}

/** 跑一个脚本步骤（统一日志，失败冒泡给调用方决定） */
async function runTestDataUnit<Values>(params: TestDataRunParams<Values>, unit: TestDataUnit<Values>, phase: 'load' | 'cleanup'): Promise<void> {
  const step = unit[phase]
  if (!step) {
    // `cleanup` 可选：没写的脚本由存储模块的 `clean()` 兜底
    return
  }

  const fields = { service: params.service ?? '', unit: unit.name, stage: 'testdata', phase }
  params.ctx.log.debug(fields, `[testdata] ${phase} "${unit.name}" start`)
  try {
    await step(params.ctx)
    params.ctx.log.debug(fields, `[testdata] ${phase} "${unit.name}" done`)
  } catch (error) {
    params.ctx.log.error({ ...fields, error }, `[testdata] ${phase} "${unit.name}" failed`)
    throw error
  }
}

/**
 * 从模块值表里读环境名（`env` 模块的 `ENV`）。
 *
 * 缺 `env` 模块说明装配里根本没带环境，**拒绝执行**：静默放行会让 `production` 也跑一遍
 * 造数据脚本，那是这套机制最不能接受的失败。
 */
function readCleanableEnvironment(values: Record<string, unknown>): string {
  const env = values.env as { ENV?: unknown } | undefined
  if (env === undefined || env === null || typeof env.ENV !== 'string') {
    throw new Error('[testdata] values 里没有 env 模块（或缺少 ENV）：无法判定环境，拒绝执行 load / cleanup')
  }
  return env.ENV
}

/**
 * 加载测试数据：按**执行序**逐项 `await load(ctx)`（依赖在前，同层按文件名升序）。
 *
 * 在 `startServer()` 装配完成后自动执行一次；也可以由测试自己再调。
 */
export async function loadTestData<Values>(params: TestDataRunParams<Values>): Promise<void> {
  // 闸门先于一切：非可清理环境下一个脚本都不许跑
  assertCleanableEnvironment(readCleanableEnvironment(params.ctx.values as Record<string, unknown>))

  for (const unit of sortByDependencies(params.units ?? [])) {
    await runTestDataUnit(params, unit, 'load')
  }
}

/**
 * 清理测试数据：按执行序**逆序**逐项 `await cleanup()`（后建的先拆）。
 *
 * 依赖不必反向声明：`load` 的拓扑序取逆就是安全的拆除序。没有 `cleanup` 的脚本直接跳过。
 *
 * 注意：它只负责「把脚本插入的东西撤掉」，不是「把整个库清空」——库由存储模块的 `clean()` 清。
 */
export async function cleanupTestData<Values>(params: TestDataRunParams<Values>): Promise<void> {
  assertCleanableEnvironment(readCleanableEnvironment(params.ctx.values as Record<string, unknown>))

  for (const unit of sortByDependencies(params.units ?? []).reverse()) {
    await runTestDataUnit(params, unit, 'cleanup')
  }
}
