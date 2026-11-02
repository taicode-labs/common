import { readdir } from 'node:fs/promises'
import { basename, extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { assertCleanableEnvironment } from '../env.js'

import type { LoggerLike } from '../types.js'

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
 * import { PrismaClient } from '@prisma/generated/client'
 *
 * export async function load() { …插入样本数据… }
 * export async function cleanup() { …删掉自己插入的数据… }
 * ```
 *
 * ## 契约（只有三条）
 *
 * 1. **目录固定**：`<cwd>/testdata`（`tsx watch ./source/index.ts` 与 `vitest` 的 cwd 都是
 *    `packages/server`）。目录不存在 = 没有脚本。
 * 2. **两个方法都必需**：`load()` 与 `cleanup()` 缺一个就**报错**（不是跳过）。只写 `load`
 *    的脚本意味着「这份数据删不掉」，那正是本机制要消灭的东西。
 * 3. **文件名即执行序**（字典序升序）。需要先后就加数字前缀：`01-base.ts`、`02-organization.ts`。
 *
 * ## 两条与「安全」有关的约定
 *
 * - **`_` 开头的文件不是脚本**：它们是脚本之间共享的 helper（`_client.ts`），不会被 `load` /
 *   `cleanup`。否则扫描目录就会把工具文件也当成脚本执行。
 * - **只在可清理环境执行**：`load` / `cleanup` / `reset` 三个执行入口的**第 0 步**都是
 *   `assertCleanableEnvironment(env)`。`env` 是**必填参数**而不是从 `process.env` 现读——
 *    漏传即编译错误，且判据是装配期的快照（事后改写 `process.env` 不影响结论）。
 *
 * ## 执行顺序与失败语义
 *
 * | 入口 | 顺序 | 失败 |
 * | --- | --- | --- |
 * | `loadTestData` | **正序**（文件名升序） | 立即冒泡 |
 * | `cleanupTestData` | **逆序** | 立即冒泡 |
 * | `resetTestData` | 先整体 `cleanup`（逆序），再整体 `load`（正序） | 立即冒泡 |
 *
 * `cleanup` 逆序是「后建的先拆」；`reset` 合成一个入口是给 `beforeEach` 用的——一条语句就能
 * 拿到干净基线，不需要调用方自己记「先清后载」。
 *
 * 失败**一律冒泡**，不降级成「跳过这条脚本」：数据没准备好时静默继续只会让后续用例读到脏状态，
 * 制造伪绿。
 */
export interface TestDataScript {
  /** 加载本脚本负责的测试数据（可重复执行：`reset` 会反复调它） */
  load(): void | Promise<void>
  /** 清理本脚本负责的测试数据（必须能把 `load()` 的效果完全撤销） */
  cleanup(): void | Promise<void>
}

/** 一个已从磁盘装载好的脚本单元（含名字，用于日志与报错定位） */
export interface TestDataUnit extends TestDataScript {
  /** 脚本文件名去掉扩展名（`01-base.ts` → `01-base`） */
  readonly name: string
}

/** 三个执行入口的共同入参 */
export interface TestDataRunParams {
  /**
   * 本次装配的 `env.ENV`（`ctx.env.ENV`）。**必填**：破坏性动作没有环境就没法判断该不该跑。
   *
   * 非 `CLEANABLE_ENVS`（`development` / `test`）一律抛错，一个脚本都不跑。
   */
  env: string
  /** 已装载的脚本（`discoverTestDataModules()` 的产物）；缺省 = 没有脚本 */
  units?: readonly TestDataUnit[]
  /** 日志标签（`defineServer({ app: { service } })`） */
  service?: string
  /** 记录型 logger（`ctx.log`）；缺省 = 不打日志 */
  log?: LoggerLike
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

/**
 * 扫描目录并按字典序**装载**全部脚本（`import()` 一次，模块本身由 ESM 缓存复用）。
 *
 * 目录不存在 → 空数组（不是错误：没写测试数据的服务是合法的）。
 * 文件存在但 `load` / `cleanup` 缺一个 → **抛错**，并指出是哪个文件缺哪个方法。
 */
export async function discoverTestDataModules(directory: string = resolveTestDataDirectory()): Promise<TestDataUnit[]> {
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

  const units: TestDataUnit[] = []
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
      load: loaded.load as () => void | Promise<void>,
      cleanup: loaded.cleanup as () => void | Promise<void>,
    })
  }

  return units
}

/** 跑一个脚本步骤（统一日志，失败冒泡给调用方决定） */
async function runTestDataUnit(params: TestDataRunParams, unit: TestDataUnit, phase: 'load' | 'cleanup'): Promise<void> {
  const fields = { service: params.service ?? '', unit: unit.name, stage: 'testdata', phase }
  params.log?.debug(fields, `[testdata] ${phase} "${unit.name}" start`)
  try {
    await unit[phase]()
    params.log?.debug(fields, `[testdata] ${phase} "${unit.name}" done`)
  } catch (error) {
    params.log?.error({ ...fields, error }, `[testdata] ${phase} "${unit.name}" failed`)
    throw error
  }
}

/**
 * 加载测试数据：按**文件名升序**逐项 `await load()`。
 *
 * 在 `createTestServer()` 装配完成（`ready()` 之后）自动执行一次；也可以由测试自己再调。
 */
export async function loadTestData(params: TestDataRunParams): Promise<void> {
  // 闸门先于一切：非可清理环境下一个脚本都不许跑
  assertCleanableEnvironment(params.env)

  for (const unit of params.units ?? []) {
    await runTestDataUnit(params, unit, 'load')
  }
}

/**
 * 清理测试数据：按文件名**逆序**逐项 `await cleanup()`（后建的先拆）。
 *
 * 单独调用它的场景很少（多半是要 `resetTestData`）：它与 `loadTestData` 成对，
 * 语义是「把脚本插入的数据撤掉」，而不是「把整个库清空」。
 */
export async function cleanupTestData(params: TestDataRunParams): Promise<void> {
  assertCleanableEnvironment(params.env)

  for (const unit of [...(params.units ?? [])].reverse()) {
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
export async function resetTestData(params: TestDataRunParams): Promise<void> {
  assertCleanableEnvironment(params.env)

  const units = params.units ?? []

  for (const unit of [...units].reverse()) {
    await runTestDataUnit(params, unit, 'cleanup')
  }
  for (const unit of units) {
    await runTestDataUnit(params, unit, 'load')
  }
}
