import { resolve } from 'node:path'

import { config } from 'dotenv'

import { assertTestDatabaseSchema } from './database.js'

/**
 * 默认 env 文件分层（低 → 高优先级，后者覆盖前者）：
 *
 *   .env.dev   已提交进仓库的 dev 默认值（克隆后 `pnpm run dev` 开箱即用）
 *   .env       本机私有覆盖（已被 gitignore）
 *   .env.local 本机更高优先级覆盖（已被 gitignore）
 *
 * 真实环境变量（进程/容器注入）优先级最高，任何 .env 文件都不会覆盖它们 —— 这条保证让 CI、
 * helm、`docker run -e` 等显式注入始终生效，也避免测试探针
 * （`check-test-database-isolation`）注入的连接串被仓库里的默认值顶掉。
 *
 * 解析器与四家现状保持一致，统一使用 `dotenv`，以保证多行值、引号/转义、`export` 前缀等
 * 细节语义完全等价（设计 §3.1 ①：与现状逐字一致）。
 *
 * **文件位置由调用方的工作目录决定**：默认是 `process.cwd()`，入口也可以显式传入项目根目录。
 * 不向上合并到仓库根目录；monorepo 的每个任务由 workspace runner 在包目录执行时，读到的
 * 就是自己那份 env。
 *
 * **分层是框架的内部实现**：不导出、不参数化。调用方只表达「我要运行期 env」还是「我要测试
 * env」（`mode`），层名与顺序不进入业务代码。
 */
const ENV_FILE_LAYERS = ['.env.dev', '.env', '.env.local'] as const

/**
 * 测试层（叠在 `ENV_FILE_LAYERS` 之上，低 → 高）：
 *
 *   .env.test       测试环境默认值（可提交：`ENV=test`、测试库连接串）
 *   .env.test.local 本机覆盖（已被 gitignore）
 *
 * 测试入口**无条件**加载这两层（不等 `ENV === 'test'`）：测试入口的存在本身就意味着「这是
 * 测试」，让调用方再声明一次是多余且容易漏的。
 */
const TEST_ENV_FILE_LAYERS = ['.env.test', '.env.test.local'] as const

/** `LOG_LEVEL` 未设置时的默认级别（设计 §3.1 ① / §5.1 `logging`） */
export const DEFAULT_LOG_LEVEL = 'info'

/**
 * 允许执行**破坏性 / 不可逆**操作的环境（`ENV` 取值）。
 *
 * 目前覆盖测试数据库清理（`assertTestDatabaseSchema` 那道闸门的同伴）。
 *
 * `development` 是本地开发，`test` 是 vitest 入口显式声明的环境开关。除此之外一律拒绝——
 * 只看 `NODE_ENV`、CI 标志或变量名都不构成证明：`NODE_ENV=test` 完全可能连着生产库。
 */
export const CLEANABLE_ENVS: readonly string[] = ['development', 'test']

/**
 * 环境闸门：非可清理环境立即失败。
 *
 * **不在分支里「跳过清理」**——把破坏性动作降级成静默 no-op，会让同一份代码在生产和测试里
 * 走两条不同的路径，测试结果随即失去意义。要禁就整体失败。
 *
 * 报错必须带上当前值：漏配 `ENV` 时的症状否则会变成「莫名其妙不许跑」。
 */
export function assertCleanableEnvironment(env: string): void {
  if (CLEANABLE_ENVS.includes(env)) {
    return
  }

  throw new Error(
    `[env-gate] 拒绝在 ENV="${env || '<未设置>'}" 下执行会清理数据的操作：` +
      `只接受 ${CLEANABLE_ENVS.join(' / ')}。` +
      '会写入 / 清理 / truncate / reset 数据库的操作绝不能指向非开发环境。',
  )
}

/**
 * 首次 import 时的真实环境变量快照（此时还没有任何 .env 文件被加载）。
 * 加载结束后原样恢复，实现「外部注入 > .env.local > .env > .env.dev」。
 */
const EXTERNAL_ENV = new Map(
  Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
)

/**
 * 按分层顺序加载 env 文件（内部实现，见上方「分层不导出」的约定）。
 *
 * @param extraLayers 追加在最高优先级的额外层
 * @param cwd 读取 env 文件的工作目录
 */
function loadLayers(extraLayers: readonly string[] = [], cwd = process.cwd()): void {
  const layers = [...ENV_FILE_LAYERS, ...extraLayers]
  layers.forEach((file, index) => {
    // 第一层不覆盖已有值，后续层逐层覆盖前一层
    // dotenv 17 默认会把加载提示写到 stdout；工具进程（尤其 --json CLI）
    // 的输出契约不能被环境加载日志污染。
    config({ path: resolve(cwd, file), override: index > 0, quiet: true })
  })

  for (const [key, value] of EXTERNAL_ENV) {
    process.env[key] = value
  }
}

/**
 * 框架在配置前固定加载的 env（N2 §2.2）。
 *
 * 只读固定约定值：`ENV` / `API_PORT` / `LOG_LEVEL` / `DATABASE_URL` / `REDIS_URL`；
 * `debug` 由 `ENV === 'development'` 派生；**绝不回退 `PORT`**（`PORT` 属 nginx）。
 *
 * **不给索引签名**：访问 `env.XXX` 拼错即编译错误。各仓若有额外 env，不扩展这个类型 ——
 * 走 `process.env.XXX`（在 `resources(ctx)` 里读），框架不背书。
 */
export interface ConfigEnv {
  /** 运行环境标记；`debug` 由 `ENV === 'development'` 派生 */
  ENV: string
  /** 监听端口；**只读 `API_PORT`，绝不回退 `PORT`** */
  API_PORT: string
  /** 日志级别；默认 `info` */
  LOG_LEVEL: string
  /** 数据层连接串（`resources` 只读它构造数据层客户端） */
  DATABASE_URL: string
  /** Redis 连接串；缺省 → redis 资源为 `undefined` */
  REDIS_URL?: string
}

/** 读取固定 env（不加载文件）；入口会先 `loadEnvironment()` 再调用本函数 */
export function resolveConfigEnv(): ConfigEnv {
  return {
    ENV: process.env.ENV ?? '',
    API_PORT: process.env.API_PORT ?? '',
    LOG_LEVEL: process.env.LOG_LEVEL ?? DEFAULT_LOG_LEVEL,
    DATABASE_URL: process.env.DATABASE_URL ?? '',
    REDIS_URL: process.env.REDIS_URL,
  }
}

/**
 * env 加载模式：
 *
 * - `runtime`（默认）`startServer` 与工具进程用：三层开发分层，`ENV=test` 时再叠测试层。
 * - `test` 测试入口用：**无条件**叠测试层，且三/五层都没给出 `ENV` 时兜底成 `test`。
 */
export type EnvironmentMode = 'runtime' | 'test'

/** `loadEnvironment()` 的选项 */
export interface LoadEnvironmentOptions {
  mode?: EnvironmentMode
  /** 项目根目录；省略时使用当前工作目录。server 与 command 使用同一套加载规则。 */
  cwd?: string
}

/**
 * 加载 env 文件并在加载后返回固定约定值。
 *
 * **这是 env 的唯一出口**：层名、顺序、覆盖规则全在框架内部，业务与工具进程只表达
 * 「我要运行期 env」还是「我要测试 env」（`mode: 'test'`），不接触 `.env.dev` /
 * `.env.test.local` 这些文件名。
 *
 * 三种调用方：
 *
 * - `startServer`：`loadEnvironment()`（最早阶段固定调用）；
 * - `createTestServer`：`loadEnvironment({ mode: 'test' })`（两道闸门就在其中）；
 * - 工具进程（`vitest.config.ts` / `prisma.config.ts` / `scripts/*.ts`）：调
 *   `loadRuntimeEnvironment()`（它只是本函数的具名包装）—— 它们不被任何入口覆盖。
 *
 * `mode: 'test'` 的语义顺序：
 *
 * 1. 先加载三层开发分层，再叠测试层（两套 .env.test 逐层覆盖）；
 * 2. `loadLayers` 末尾把**外部注入**（进程 / 容器 / CI）原样恢复 —— 所以线上注入的
 *    `ENV=production` 一定压过仓库里的 `.env.test`，随后的环境闸门照旧拒绕启动；
 * 3. 前面都没给出 `ENV` 时才兜底成 `test`：测试入口的默认身份就是测试，不该要求调用方
 *    额外声明一次（否则漏写就变成「环境必须是 development/test」的莫名报错）；
 * 4. **内置两道闸门**：`ENV` 必须可清理，`DATABASE_URL` 必须存在且 schema 以 `_test`
 *    结尾。闸门放在这里而不是包装函数里：只要以 `mode: 'test'` 加载 env，就不可能绕过。
 *
 * `mode: 'runtime'` 不跑测试闸门：生产启动也是这个模式，`ENV=production` 必须能正常加载。
 *
 * `generateOpenApi` **不**调用本函数（它不要求配置有效，设计 §3.2 规则 A/B）。
 */
export function loadEnvironment(options: LoadEnvironmentOptions = {}): ConfigEnv {
  const test = options.mode === 'test'
  const cwd = resolve(options.cwd ?? process.cwd())

  loadLayers(test ? TEST_ENV_FILE_LAYERS : undefined, cwd)
  if (!test && (process.env.ENV ?? '') === 'test') {
    loadLayers(TEST_ENV_FILE_LAYERS, cwd)
  }
  if (test && (process.env.ENV ?? '') === '') {
    process.env.ENV = 'test'
  }
  if (test) {
    assertCleanableEnvironment(process.env.ENV ?? '')
    assertTestDatabaseSchema(process.env.DATABASE_URL ?? '')
  }

  return resolveConfigEnv()
}

/**
 * **工具进程**的环境出口。
 *
 * `startServer` / `createTestServer` 覆盖不到的进程（`prisma.config.ts`、`scripts/*.ts`、以及被
 * 它们静态 import 的配置模块）只能自己开口要 env：ES 模块顶层求值早于入口函数执行，所以
 * 「入口里加载 env」救不了这些文件。
 *
 * 只加载、不做任何闸门——运行期配置不该带上测试闸门，那会给正常启动平白加一道无关检查。
 * 幂等：重复调用只是重复读 `dotenv`。
 */
export function loadRuntimeEnvironment(): ConfigEnv {
  return loadEnvironment()
}
