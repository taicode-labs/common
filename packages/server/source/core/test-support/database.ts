/**
 * 测试数据库安全检查（强制规则见 `@taicode/skills` 的 `test-database-isolation`）。
 *
 * 两道闸门，缺一不可：
 *
 * | 闸门 | 拒绝条件 | 缺失后的后果 |
 * | --- | --- | --- |
 * | 环境闸门 | `ENV` 不是可清理环境 | 生产 runner 上误跑破坏性测试 |
 * | schema 闸门 | 目标 schema 不以 `_test` 结尾 | 绕过命名约定后仍能同步 / 清理应用 schema |
 *
 * 不需要「应用目标 vs 测试目标」比对：测试目标只由 `DATABASE_URL` **派生**得到（schema
 * 追加 `_test`，幂等），再由 schema 闸门只放行 `*_test`。两条合起来，测试目标结构上不可能
 * 是应用目标；再拿两个连接串互相比较，比的也只是同一份派生结果。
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
 * 应用 schema 本身就以 `_test` 结尾时**直接拒绝**：此时派生结果与应用目标完全相同，测试会
 * 清空应用数据。这是唯一需要「应用目标」才能发现的情况，所以把它固化成派生的一步——不需要
 * 调用方额外传应用连接串、也不需要另开一道闸门。
 */
export function deriveTestDatabaseUrl(appDatabaseUrl: string): string {
  const parsed = parseConnectionString(appDatabaseUrl)
  const schema = parsed.searchParams.get('schema') ?? DEFAULT_DATABASE_SCHEMA

  if (schema.endsWith(TEST_SCHEMA_SUFFIX)) {
    throw new Error(
      `[test-database] 应用连接串的 schema 已是 "${schema}"（以 ${TEST_SCHEMA_SUFFIX} 结尾），` +
        `派生出的测试目标会与应用目标完全相同（${maskDatabaseUrl(appDatabaseUrl)}）。` +
        '应用运行时 schema 绝不能以 _test 结尾：请修正 DATABASE_URL，而不是放宽守卫。',
    )
  }

  parsed.searchParams.set('schema', `${schema}${TEST_SCHEMA_SUFFIX}`)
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
      `（当前目标 ${maskDatabaseUrl(testDatabaseUrl)}）。`,
  )
}

/** `resolveTestDatabase()` 入参 */
export interface TestDatabaseResolutionOptions {
  /** 环境标记（`ENV`）；非可清理环境直接拒绝 */
  env: string
  /** 显式测试连接串（`TEST_DATABASE_URL`）；优先级最高 */
  testDatabaseUrl?: string
}

/**
 * 结算测试连接串，并**顺序**跑两道闸门：环境 → schema 命名。
 *
 * 顺序是刻意的：环境闸门决定「这台机器能不能做破坏性操作」，schema 闸门决定「目标名字是否
 * 表示测试库」。
 *
 * 派生规则：显式 `testDatabaseUrl` 优先；否则由 `process.env.DATABASE_URL` 派生（schema
 * 追加 `_test`，**幂等**）；两者都没有即拒绝——「猜一个连接串」在会清理数据的场景里不可接受。
 */
export function resolveTestDatabase(options: TestDatabaseResolutionOptions): string {
  assertCleanableEnvironment(options.env)

  const explicit = options.testDatabaseUrl || process.env.TEST_DATABASE_URL
  const base = process.env.DATABASE_URL
  const testDatabaseUrl = explicit || (base ? deriveTestDatabaseUrl(base) : '')

  if (!testDatabaseUrl) {
    throw new Error(
      '[test-database] 无法确定测试连接串：TEST_DATABASE_URL 与 DATABASE_URL 都为空。' +
        '会清理数据库的测试必须显式指向一个独立的 *_test schema。',
    )
  }

  assertTestDatabaseSchema(testDatabaseUrl)

  return testDatabaseUrl
}

export function parseConnectionString(connectionString: string): URL {
  const parsed = tryParseConnectionString(connectionString)
  if (!parsed) {
    throw new Error(
      `[test-database] 无法解析连接串 "${connectionString}"：测试连接目标必须可读，` +
        '否则无法安全地派生 / 校验。检查 DATABASE_URL / TEST_DATABASE_URL 是否为合法 URL。',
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
