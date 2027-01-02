import { z } from 'zod'

import { defineRouter } from '@taicode/common-server'
import { settings } from '@taicode/demo-core'

/** 配置只读视图：`refreshConfig()` 之后 revision 立即 +1 */
export const settingsRoute = defineRouter({
  method: 'GET',
  path: '/settings/get',
  operationId: 'getSetting',
  summary: '当前配置（每次重跑 revision +1）',
  tags: ['system'],
  access: 'public',
  uses: [settings] as const,
  response: z.object({
    greeting: z.string(),
    pageSize: z.number(),
    profileServiceUrl: z.string(),
    revision: z.number(),
  }),
  handler: (_request, ctx) => ctx.configs.settings,
})
