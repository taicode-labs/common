/**
 * 演示应用自己的 env 扩展。
 *
 * 框架固定 env 之外的东西不进 `ConfigEnv`：应用在 store / config 单元的泛型上标注
 * `DemoEnv`（见 `settings/config.ts`），`defineServer` 自动合并成服务级 env，config / store
 * 单元通过 `ctx.env` 读到「框架固定值 + 应用扩展值」的同一份快照。
 */
export interface DemoEnv {
  /** 问候语前缀；缺省 `你好` */
  APP_GREETING?: string
  /** 列表默认条数；缺省 `10` */
  APP_PAGE_SIZE?: string
  /** 下游资料服务地址（演示用假地址）；缺省 `mem://profile` */
  PROFILE_SERVICE_URL?: string
}
