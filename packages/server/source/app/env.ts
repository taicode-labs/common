import { config } from 'dotenv'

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
 * 解析器与 account / expense / notice / release 四家现状保持一致，统一使用 `dotenv`，
 * 以保证多行值、引号/转义、`export` 前缀等细节语义完全等价（design §6：与现状逐字一致）。
 */
export const ENV_FILE_LAYERS = ['.env.dev', '.env', '.env.local'] as const

/**
 * 首次 import 时的真实环境变量快照（此时还没有任何 .env 文件被加载）。
 * 加载结束后原样恢复，实现「外部注入 > .env.local > .env > .env.dev」。
 */
const EXTERNAL_ENV = new Map(
  Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
)

/**
 * 按分层顺序加载 env 文件（design 决策 #5：独立导出，不塞进 `defineServer`）。
 *
 * 必须在任何 `config` 读取之前调用；测试 / 脚本同样复用本函数。
 *
 * @param extraLayers 追加在最高优先级的额外层，例如测试配置传 `['.env.test.local']`
 */
export function loadEnvFiles(extraLayers: readonly string[] = []): void {
  const layers = [...ENV_FILE_LAYERS, ...extraLayers]
  layers.forEach((path, index) => {
    // 第一层不覆盖已有值，后续层逐层覆盖前一层
    config({ path, override: index > 0 })
  })

  for (const [key, value] of EXTERNAL_ENV) {
    process.env[key] = value
  }
}
