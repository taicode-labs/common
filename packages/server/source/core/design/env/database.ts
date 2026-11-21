/**
 * `DATABASE_URL` 的安全校验。
 *
 * 放在 env 域里，而不是 test-support：它校验的是 env 自己的变量，`loadEnvironment({ mode:
 * 'test' })` 必须能直接调用它。这样「测试入口加载 env」与「测试库闸门」是**同一个函数里的
 * 同一步骤**——任何测试入口都不可能只加载、不校验。
 *
 * 两道约束：
 *
 * | 闸门 | 拒绝条件 | 缺失后的后果 |
 * | --- | --- | --- |
 * | 环境闸门 | `ENV` 不是可清理环境 | 生产 runner 上误跑破坏性测试 |
 * | schema 闸门 | 目标 schema 不以 `_test` 结尾 | 绕过命名约定后仍能同步 / 清理应用 schema |
 *
 * 应用 schema 不得以 `_test` 结尾、测试 schema 必须以 `_test` 结尾；两条命名不变式合起来，
 * 测试目标与应用目标结构上不可能相同，因此不需要在运行期比较两个连接串。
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

  // 只报 schema：连接串（哪怕是脱敏后的）对排查没有额外帮助，却可能被原样写进 CI 日志
  throw new Error(`[test-database] 拒绝使用 schema "${schema}"：测试 schema 必须以 ${TEST_SCHEMA_SUFFIX} 结尾。`)
}

export function parseConnectionString(connectionString: string): URL {
  const parsed = tryParseConnectionString(connectionString)
  if (!parsed) {
    // 不回显连接串：它含密码，而错误文本经常被原样贴进 issue / CI 日志
    throw new Error(
      '[test-database] 无法解析 DATABASE_URL：测试连接目标必须合法，否则无法安全地校验。' +
        '检查 .env.test / .env.test.local 中的 DATABASE_URL。',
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