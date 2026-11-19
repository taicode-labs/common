import { defineConfig } from '../../output/index.js'

import type { DemoEnv } from '../env.ts'

/** 一份配置的取值 */
export interface Settings {
  readonly greeting: string
  readonly pageSize: number
  readonly profileServiceUrl: string
  /** 每次重跑 +1：用来肉眼确认 `refreshConfig()` 生效 */
  readonly revision: number
}

/** 模拟「每次读取都会变化」的外部配置源（真实场景是数据库 / 配置中心） */
let revision = 0

/**
 * config 层：可刷新、可被下游读取。
 *
 * `ctx.env` 只有 store / config 可见；显式泛型把 `DemoEnv` 带进来，`APP_GREETING` 拼错即编译错误。
 */
export const settings = defineConfig<'settings', Settings, [], DemoEnv>({
  name: 'settings',
  create(ctx) {
    revision += 1
    return {
      greeting: ctx.env.APP_GREETING ?? '你好',
      pageSize: Number(ctx.env.APP_PAGE_SIZE ?? 10),
      profileServiceUrl: ctx.env.PROFILE_SERVICE_URL ?? 'mem://profile',
      revision,
    }
  },
})
