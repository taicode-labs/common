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
 * 测试目标**只来自 env 文件**：`.env.test`（可提交）+ `.env.test.local`（本机覆盖）经
 * `loadEnvironment({ mode: 'test' })` 加载后给出 `DATABASE_URL`。框架不再从应用连接串
 * 派生、也不读第二个变量（如 `TEST_DATABASE_URL`）——「用哪一套连接串」是环境文件的事，
 * 代码里只有一条读取路径。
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

/** 环境闸门（实现在 `core/env.ts`，这里**只转出**：判定只有一份） */
export { CLEANABLE_ENVS, assertCleanableEnvironment } from '../design/env/index.js'
/**
 * schema 闸门：目标 schema 必须以 `_test` 结尾（在**任何**同步 / 迁移 / 清理之前执行）。
 *
 * 连接串为空同样拒绝：测试入口的 `DATABASE_URL` 必须由 `.env.test` / `.env.test.local`
 * 提供，缺失时不能猜、也不能回退到应用连接串。
 */
export function assertTestDatabaseSchema(testDatabaseUrl: string): void {
  if (!testDatabaseUrl) {
    throw new Error(
      '[test-database] 测试连接串为空：请在各仓的 .env.test（可提交）或 .env.test.local' +
        '（本机覆盖）中配置 DATABASE_URL，并让 schema 以 _test 结尾。',
    )
  }

  const { schema } = resolveDatabaseTarget(testDatabaseUrl)
  if (schema.endsWith(TEST_SCHEMA_SUFFIX)) {
    return
  }

  throw new Error(
    `[test-database] 拒绝使用 schema "${schema}"：测试 schema 必须以 ${TEST_SCHEMA_SUFFIX} 结尾` +
      `（当前目标 ${maskDatabaseUrl(testDatabaseUrl)}）。`,
  )
}

export function parseConnectionString(connectionString: string): URL {
  const parsed = tryParseConnectionString(connectionString)
  if (!parsed) {
    throw new Error(
      `[test-database] 无法解析连接串 "${connectionString}"：测试连接目标必须可读，` +
        '否则无法安全地校验。检查 .env.test / .env.test.local 中的 DATABASE_URL 是否为合法 URL。',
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
