/**
 * 测试 schema 的结构同步 —— 把「测试库里得有表」这件事收进框架。
 *
 * ## 为什么属于框架
 *
 * 四个仓（`account` / `expense` / `release` / `observai`）每一家都必须做同一件事：在测试
 * 装配期把 `*_test` schema 的表结构铺出来。此前它是四个仓各自的 `global-setup.ts` /
 * `syncTestSchemaStructure()`，贴的是同一段 `execFileSync('pnpm', ['exec', 'prisma', …])`，
 * 只在**命令**上不同。这类「每家都要、只是参数不同」的东西一旦留在仓里，就必然漂移：
 * 一家加了去重、一家加了 `cwd` 解析、一家忘了 schema 闸门，而漂移的地方正好是「会写数据库」
 * 的代码。
 *
 * 所以框架只吃下**机制**（闸门、去重、错误信息、进程调用），把**策略**（用什么命令、坑在哪）
 * 交回调用方：`migrate deploy` 还是 `db push`，只有每个仓自己知道。
 *
 * ## 为什么命令必须是可配置的，而不是框架替你选
 *
 * 两种合法策略，选哪种取决于这个仓有没有迁移历史：
 *
 * | 策略 | 适用 | 代价 |
 * | --- | --- | --- |
 * | `prisma migrate deploy` | 有 `prisma/migrations` 的仓 | 结构真源唯一，但空库首次 ~5.6s |
 * | `prisma db push` | 没有迁移、schema 就是真源的仓 | 快，但不产生 `_prisma_migrations` 基线 |
 *
 * 框架替任何一方拍板都会造出**两份结构真源**：用 `db push` 铺出的库之后再跑一次
 * `migrate deploy`，Prisma 会报 `P3005`（schema 非空却无迁移记录）。谁踩这个坑，只有在
 * 那个仓里才知道，所以框架不猜。
 *
 * ## 两个不能省的护栏
 *
 * 1. **schema 后缀闸门**：目标 schema 不以 `_test` 结尾就直接跳过，绝不写库。判据是
 *    **目标本身**（状态驱动），不是 `if (ENV === 'test')`（环境驱动）——后者在生产
 *    `ENV` 写错时会照样往应用 schema 上推结构。
 * 2. **同进程去重**：`migrate deploy` 幂等但每次约 1.4s，`db push` 更慢。而装配在
 *    `beforeAll` 里发生，一个文件一次；全量跑 40+ 文件时，重复同步会把每条用例的成本
 *    翻倍，最后表现得像「装配超时」。去重键是**命令 + 目标连接串**：不同 schema、不同
 *    策略各同步一次，其余直接返回。
 *
 * 跳过与去重都是**静默**的：两者都是正常路径（生产不铺结构、同库第二次装配），把它们
 * 打成日志只会让真正的失败淹没在噪声里。
 */

import { execFileSync } from 'node:child_process'

import { resolveDatabaseTarget, TEST_SCHEMA_SUFFIX } from './database.js'

/** 进程内已经同步过的目标（键见 `syncKey()`），避免同库重复起子进程 */
const syncedTargets = new Set<string>()

/** `syncTestSchemaStructure()` 入参：只描述「怎么同步」，不含闸门与去重 */
export interface SyncTestSchemaOptions {
  /**
   * 可执行文件（`pnpm` / `npx` / 绝对路径）。
   *
   * 不给默认值：不同仓用不同包管理器，猜错的后果是同步静默不做或直接崩在 `ENOENT`。
   */
  command: string
  /** 参数，如 `['exec', 'prisma', 'migrate', 'deploy']` */
  args: readonly string[]
  /**
   * 子进程工作目录，默认 `process.cwd()`。
   *
   * Prisma CLI 靠 cwd 找 `prisma.config.ts` 与 `prisma/schema.prisma`，cwd 错了就等于
   * 什么都没配。测试里 cwd 就是包根（vitest 从包根启动），所以默认值对绝大多数仓够用；
   * 只有被打包、被从别的目录调用的形态才需要显式传。
   */
  cwd?: string
  /**
   * 失败时追加的修复提示。
   *
   * 各仓的基线策略不同，`P3005` 的解法也就不一样（有迁移的仓该删 schema 重建，没迁移的
   * 仓该改用 `db push`）。框架能给出的是**通用定位**，仓能给出的是**它的解法**。
   */
  hint?: string
}

/**
 * 把 `*_test` schema 的结构同步到「期望状态」。
 *
 * 同步函数、会阻塞（子进程 `stdio: 'inherit'`）。调用的**时机**由调用方决定，因为唯一
 * 正确的时机跟装配顺序绑死：
 *
 * - `ResourceUnit.setup()`：资源构造完成之后、`config` 槽位之前。需要读库的配置（如
 *   account 的 `SystemConfig`）必须在这个位置，早一步表还不存在，晚一步已经读过了。
 * - `globalSetup`：装配之前。没有「装配期读库」的仓走这里最省事。
 *
 * 框架不替你挑：这是装配顺序问题，答案取决于这个仓的 `config` 槽位读不读库。
 *
 * @throws 子进程非零退出。**不吞异常** —— 同步失败意味着后续所有用例都在跟一个结构错误的
 *   库说话，静默继续只会把「迁移失败」伪装成几十条莫名其妙的断言失败。
 */
export function syncTestSchemaStructure(
  connectionString: string,
  options: SyncTestSchemaOptions,
): void {
  const { schema } = resolveDatabaseTarget(connectionString)

  // 不是测试 schema：结构归部署流水线（helm pre-upgrade Job / entrypoint.sh），
  // 装配期一律不碰。这是状态判据，不是环境判据。
  if (!schema.endsWith(TEST_SCHEMA_SUFFIX)) {
    return
  }

  const key = syncKey(connectionString, options)
  if (syncedTargets.has(key)) {
    return
  }

  try {
    execFileSync(options.command, [...options.args], {
      cwd: options.cwd ?? process.cwd(),
      // 只覆盖本次同步的连接串：`prisma.config.ts` 的 `env('DATABASE_URL')` 读它，
      // 其余环境变量原样透传（`PATH` 丢了子进程就起不来）。
      env: { ...process.env, DATABASE_URL: connectionString },
      stdio: 'inherit',
    })
  } catch (error) {
    throw new Error(
      `[test-database] 同步测试 schema "${schema}" 失败：` +
        `${options.command} ${options.args.join(' ')}\n` +
        (options.hint ? `${options.hint}\n` : '') +
        `原始错误：${error instanceof Error ? error.message : String(error)}`,
    )
  }

  // 只有成功才登记：失败时下一次装配还应该重试，把错误如实再抛一遍，
  // 而不是因为「试过了」就静默跳过、让后面的用例去撞一堵结构错误的墙。
  syncedTargets.add(key)
}

/** 去重键：同一策略 + 同一目标才算「已经同步过」 */
function syncKey(connectionString: string, options: SyncTestSchemaOptions): string {
  return [options.command, ...options.args, options.cwd ?? '', connectionString].join('\u0000')
}

/**
 * 仅供测试：清空进程级去重表。
 *
 * 去重是**进程级**状态，而测试要在同一进程里验证「第一次真跑、第二次跳过」，所以必须能
 * 复位。不对外导出（`app` 入口不发它），避免业务侧误用成「强制重跑一次」的按钮。
 */
export function resetSchemaSyncState(): void {
  syncedTargets.clear()
}
