/**
 * 测试数据库安全检查（强制规则见 `@taicode/skills` 的 `test-database-isolation`）。
 *
 * 三道闸门，缺一不可：
 *
 * | 闸门 | 拒绝条件 | 缺失后的后果 |
 * | --- | --- | --- |
 * | 环境闸门 | `ENV` 不是可清理环境 | 生产 runner 上误跑破坏性测试 |
 * | 隔离闸门 | 测试目标与应用目标的 host / port / database / schema 全同 | 测试直接清空应用数据 |
 * | schema 闸门 | 目标 schema 不以 `_test` 结尾 | 绕过隔离判断的配置仍能同步 / 清理 |
 *
 * ## 为什么在框架里
 *
 * 这套逻辑此前在 `account` / `expense` / `release` / `observai` 各写一遍，互相抄、互相漂移。
 * 它保护的是**数据不丢**，属于「项目可以决定怎么实现，但不能决定要不要实现」的那类规则——
 * 所以实现只能有一份，由框架提供；各仓的 `vitest.config.ts` / `global-setup.ts` 只调用，不复制。
 *
 * ## 为什么用 `throw` 而不是 `process.exit`
 *
 * 本模块被两类进程共用：
 *
 * - `createTestServer`（vitest worker 内）：退出码由 vitest 决定，抛错即该文件失败；
 * - `vitest.config.ts` / `global-setup.ts`（配置与全局初始化）：抛错同样以非零状态结束进程。
 *
 * 抛错在两处都能得到「立刻失败」，而 `process.exit(1)` 在 worker 内会杀掉整个进程池、
 * 丢掉其余文件的报告。错误信息本身必须足够定位，不能靠退出码表达。
 */

/** 测试 schema 的强制后缀（`account` → `account_test`） */
export const TEST_SCHEMA_SUFFIX = '_test'

/**
 * 允许运行「会清理数据库」的测试的环境（`ENV` 取值）。
 *
 * `development` 是本地开发，`test` 是 vitest 入口显式声明的环境开关。除此之外一律拒绝——
 * 只看 `NODE_ENV`、CI 标志或变量名都不构成证明：`NODE_ENV=test` 完全可能连着生产库。
 */
export const CLEANABLE_ENVS: readonly string[] = ['development', 'test']

/** 连接串未写端口时按协议默认端口补齐后再比较（PostgreSQL 默认 5432） */
const DEFAULT_POSTGRES_PORT = '5432'

/** 连接串未写 `?schema=` 时的实际 schema（PostgreSQL 默认 `public`） */
const DEFAULT_DATABASE_SCHEMA = 'public'

const TARGET_DIMENSIONS = ['hostname', 'port', 'database', 'schema'] as const

/**
 * 一个连接串的**全部**连接维度。
 *
 * 比较必须覆盖四个维度：只比字符串会误判（`localhost:5432` 与 `localhost:5432/` 不同、
 * `?schema=` 与默认端口都能让「不同字符串」指向同一 schema）。
 */
export interface DatabaseTarget {
  hostname: string
  /** 已按默认端口补齐 */
  port: string
  /** 路径部分（不含开头的 `/`） */
  database: string
  /** `?schema=`，缺省 `public` */
  schema: string
}

/** 解析连接串的连接维度（解析失败即抛错：配置错误不该被当成「不同的目标」放过去） */
export function resolveDatabaseTarget(connectionString: string): DatabaseTarget {
  const parsed = parseConnectionString(connectionString)

  return {
    hostname: parsed.hostname,
    port: parsed.port || DEFAULT_POSTGRES_PORT,
    database: parsed.pathname.replace(/^\//, ''),
    schema: parsed.searchParams.get('schema') ?? DEFAULT_DATABASE_SCHEMA,
  }
}

/**
 * 打印用的连接串（**密码一律替换为 `***`**）。
 *
 * 报错要能定位「连的是哪儿」，但不能把密码写进 CI 日志。
 */
export function maskDatabaseUrl(connectionString: string): string {
  const parsed = tryParseConnectionString(connectionString)
  if (!parsed) {
    return '<无法解析的连接串>'
  }
  if (parsed.password) {
    parsed.password = '***'
  }
  return parsed.toString()
}

/**
 * 由应用连接串派生测试连接串：只改 schema，`host` / `port` / `database` 保持与应用一致。
 *
 * 派生是**幂等**的（`account` → `account_test`，`account_test` → `account_test`），
 * 这样重复调用不会产生 `account_test_test`。
 *
 * ⚠️ 幂等同时是陷阱：若应用自身 schema 已以 `_test` 结尾，派生结果与应用相同，隔离闸门会
 * （正确地）拒绝启动测试。**因此应用运行时 schema 绝不能以 `_test` 结尾**——那是配置错误，
 * 不是放宽守卫的理由。
 */
export function deriveTestDatabaseUrl(appDatabaseUrl: string): string {
  const parsed = parseConnectionString(appDatabaseUrl)
  const schema = parsed.searchParams.get('schema') ?? DEFAULT_DATABASE_SCHEMA
  const testSchema = schema.endsWith(TEST_SCHEMA_SUFFIX) ? schema : `${schema}${TEST_SCHEMA_SUFFIX}`

  parsed.searchParams.set('schema', testSchema)
  return parsed.toString()
}

/** 环境闸门：非可清理环境立即失败（不在分支里「跳过清理」——那会让结果不可重复） */
export function assertCleanableEnvironment(env: string): void {
  if (CLEANABLE_ENVS.includes(env)) {
    return
  }

  throw new Error(
    `[test-database] 拒绝在 ENV="${env || '<未设置>'}" 下运行会清理数据库的测试：` +
      `只接受 ${CLEANABLE_ENVS.join(' / ')}。` +
      '会写入 / 清理 / truncate / reset 数据库的测试绝不能指向非开发环境。',
  )
}

/** schema 闸门：目标 schema 必须以 `_test` 结尾（在**任何**同步 / 迁移 / 清理之前执行） */
export function assertTestDatabaseSchema(testDatabaseUrl: string): void {
  const { schema } = resolveDatabaseTarget(testDatabaseUrl)
  if (schema.endsWith(TEST_SCHEMA_SUFFIX)) {
    return
  }

  throw new Error(
    `[test-database] 拒绝使用 schema "${schema}"：测试 schema 必须以 ${TEST_SCHEMA_SUFFIX} 结尾` +
      `（当前目标 ${maskDatabaseUrl(testDatabaseUrl)}）。` +
      '该闸门独立于隔离比较：即使隔离比较因配置写法未命中，命名检查仍会拦截。',
  )
}

/** 隔离闸门：应用与测试目标的四个维度全部相同即拒绝（并指出相同的维度） */
export function assertIsolatedDatabase(appDatabaseUrl: string, testDatabaseUrl: string): void {
  const appTarget = resolveDatabaseTarget(appDatabaseUrl)
  const testTarget = resolveDatabaseTarget(testDatabaseUrl)
  const identical = TARGET_DIMENSIONS.filter((dimension) => appTarget[dimension] === testTarget[dimension])

  if (identical.length !== TARGET_DIMENSIONS.length) {
    return
  }

  throw new Error(
    '[test-database] 测试目标与应用目标完全相同，测试会清空应用数据：\n' +
      `  应用：${maskDatabaseUrl(appDatabaseUrl)}\n` +
      `  测试：${maskDatabaseUrl(testDatabaseUrl)}\n` +
      `  相同维度：${identical.join(' / ')}\n` +
      '修正方向：让 TEST_DATABASE_URL 指向独立的 *_test schema，或移除显式测试变量让派生逻辑生效；' +
      '不要因为「连接串字符串不同」就认为已隔离。',
  )
}

/** `resolveTestDatabase()` 入参 */
export interface TestDatabaseResolutionOptions {
  /** 环境标记（`ENV`）；非可清理环境直接拒绝 */
  env: string
  /** 应用运行连接串；给出时额外执行隔离闸门（不给则不比较，见 `resolveTestDatabase`） */
  appDatabaseUrl?: string
  /** 显式测试连接串（`TEST_DATABASE_URL`）；优先级最高 */
  testDatabaseUrl?: string
}

/**
 * 结算测试连接串，并**顺序**跑三道闸门：环境 → schema 命名 → 隔离。
 *
 * 顺序是刻意的：环境闸门决定「这台机器能不能做破坏性操作」，schema 闸门决定「目标名字是否
 * 表示测试库」，隔离闸门需要应用目标（`appDatabaseUrl`）才成立。
 *
 * 派生规则：显式 `testDatabaseUrl` 优先；否则由 `appDatabaseUrl` 派生（schema 追加 `_test`，
 * **幂等**）；两者都没有即拒绝——「猜一个连接串」在会清理数据的场景里不可接受。
 *
 * ## 为什么隔离闸门是可选的
 *
 * 隔离闸门需要**应用目标的真实值**。在 vitest worker 内运行时，`process.env.DATABASE_URL`
 * 往往已被 `vitest.config.ts` 覆写成测试目标（各仓现状），应用目标在进程里已经不可见——
 * 此时再比较只会拿测试目标跟自己比，永远「相同」。按强制规则，隔离闸门的正确位置就是
 * `vitest.config.ts`（那里两者都可见），本函数只在调用方**显式给出** `appDatabaseUrl` 时
 * 再验一次（例如配置把两个变量都设成同一个值时，作为最后一道拦截）。
 *
 * 因此调用方在 worker 内可以不传 `appDatabaseUrl`，但必须保证 `vitest.config.ts` 已经跑过
 * `assertIsolatedDatabase()`；不传不等于跳过，而是「已在上游完成」。
 */
export function resolveTestDatabase(options: TestDatabaseResolutionOptions): string {
  assertCleanableEnvironment(options.env)

  const explicit = options.testDatabaseUrl || process.env.TEST_DATABASE_URL
  const base = options.appDatabaseUrl || process.env.DATABASE_URL
  const testDatabaseUrl = explicit || (base ? deriveTestDatabaseUrl(base) : '')

  if (!testDatabaseUrl) {
    throw new Error(
      '[test-database] 无法确定测试连接串：TEST_DATABASE_URL 与 DATABASE_URL 都为空。' +
        '会清理数据库的测试必须显式指向一个独立的 *_test schema。',
    )
  }

  assertTestDatabaseSchema(testDatabaseUrl)

  if (options.appDatabaseUrl) {
    assertIsolatedDatabase(options.appDatabaseUrl, testDatabaseUrl)
  }

  return testDatabaseUrl
}

export function parseConnectionString(connectionString: string): URL {
  const parsed = tryParseConnectionString(connectionString)
  if (!parsed) {
    throw new Error(
      `[test-database] 无法解析连接串 "${connectionString}"：测试与应用的连接目标必须可读，` +
        '否则隔离判断只能靠猜。检查 DATABASE_URL / TEST_DATABASE_URL 是否为合法 URL。',
    )
  }
  return parsed
}

function tryParseConnectionString(connectionString: string): URL | null {
  try {
    return new URL(connectionString)
  } catch {
    return null
  }
}
