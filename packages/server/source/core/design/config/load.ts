import { defineConfig } from '../unit/define.js'

import type { ConfigContextFor, ConfigUnit, StoreUnit } from '../unit/define.js'

/**
 * 高阶 config 声明的入参。
 *
 * `defineConfig` 要写的是一个 `create`：从数据源取值、校验、兜底。几乎所有「从库里读一段
 * JSON 配置」的单元都在重复这三步，于是这里把「读什么」与「怎么校验、缺省是什么」拆开：
 *
 * - `load`：**每次刷新都会重跑**，只管把原始值读出来（`null` / `undefined` = 尚未配置）；
 * - `parse`：把原始值校验并归一成完整值（抛错即视为不可用）；
 * - `fallback`：尚未配置或校验失败时的值。**必须完整**——下游会直接读字段，
 *   不存在「配置为空就让调用方判空」这种形态。
 *
 * 返回的就是普通 `ConfigUnit`，因此以下能力全部来自框架、不需要单元自己实现：
 *
 * 1. **自动刷新**：框架按固定节拍（`DEFAULT_CONFIG_REFRESH_INTERVAL_MS`）重跑 `load`；
 * 2. **主动刷新**：`await refreshConfig(app)` 立刻重跑，写配置后「要马上生效」就走它；
 * 3. **深层活视图**：`ctx.configs.<name>` 是按路径解析的稳定 Proxy——解构、深嵌套、
 *    把子对象存进局部变量，读到的都还是当前那份；整体替换时不会留下旧引用。
 *
 * ```ts
 * export const accountConfig = loadConfig({
 *   name: 'account',
 *   uses: [databaseStore] as const,
 *   fallback: DEFAULT_ACCOUNT_CONFIG,
 *   parse: (raw) => AccountServiceConfigSchema.parse(raw),
 *   load: async (ctx) => (await ctx.stores.database.systemConfig.findUnique({ where: { key: 'account' } }))?.value,
 * })
 * ```
 */
export interface LoadConfigDefinition<
  Name extends string,
  Value,
  Uses extends readonly StoreUnit[] = [],
  Env = object,
> {
  /** 配置名：`ctx.configs.<name>` 的键 */
  readonly name: Name
  /** 读取所需的数据源（只能引用 store） */
  readonly uses?: Uses
  /**
   * 读原始值。**每次刷新都会执行**，因此必须始终反映数据源的当前状态；
   * 返回 `null` / `undefined` 表示「尚未配置」，直接回退 `fallback`（不告警）。
   */
  load(ctx: ConfigContextFor<Uses, Env>): unknown | Promise<unknown>
  /** 校验 + 归一；抛错即视为不可用，记一条 `warn` 后回退 `fallback` */
  parse(raw: unknown): Value
  /** 尚未配置 / 校验失败时的完整值（下游会直接读字段，不能是 `null`） */
  fallback: Value
}

/**
 * 声明一个「加载式」config 单元：只写 `load` / `parse` / `fallback`，
 * 自动刷新、主动刷新、深层 Proxy 都由框架提供（见 {@link LoadConfigDefinition}）。
 */
export function loadConfig<
  Name extends string,
  Value,
  Uses extends readonly StoreUnit[] = [],
  Env = object,
>(
  definition: LoadConfigDefinition<Name, Value, Uses, Env>,
): ConfigUnit<Name, Value, Env> {
  return defineConfig<Name, Value, Uses, Env>({
    name: definition.name,
    uses: definition.uses,
    async create(ctx) {
      const raw = await definition.load(ctx)
      if (raw === undefined || raw === null) {
        return definition.fallback
      }

      try {
        return definition.parse(raw)
      } catch (error) {
        // 配置写坏不能拖垮整个进程：回退默认值，下一次刷新还会再试
        ctx.log.warn(
          { stage: 'config', key: definition.name, err: error },
          `[config] ${definition.name} 配置无法解析，回退默认值`,
        )
        return definition.fallback
      }
    },
  })
}