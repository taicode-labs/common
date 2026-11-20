import { SystemError } from '@taicode/common-base'

import { defineClient } from '../../output/index.js'

import { settings } from '../settings/config.ts'

/** 下游资料服务的返回 */
export interface Profile {
  readonly name: string
  readonly level: number
}

/**
 * client 层：**我们调用的外部服务**，只能引用 store / config（`uses` 的类型限制）。
 *
 * 这里演示错误归属：下游异常在**调用边界**由本单元翻译成 `SystemError`，不留给响应层猜。
 * 固定用名字 `boom` 触发失败路径，让 demo 每次都能稳定复现 500。
 */
export const profileClient = defineClient({
  name: 'profile',
  uses: [settings] as const,
  create(ctx) {
    return {
      async fetchProfile(name: string): Promise<Profile> {
        try {
          if (name === 'boom') {
            // 读的是配置活视图：config 重跑后这里拿到的就是新地址
            throw new Error(`upstream ${ctx.configs.settings.profileServiceUrl} responded 502`)
          }
          return { name, level: name.length }
        } catch (error) {
          throw new SystemError('PROFILE_UPSTREAM_UNAVAILABLE', { cause: error, name }, '用户资料服务不可用')
        }
      },
    }
  },
})
