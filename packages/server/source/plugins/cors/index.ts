import cors from '@fastify/cors'

import { asGlobalPlugin } from '../global.js'

import type { FastifyPluginAsync } from 'fastify'

/**
 * 内置插件 `cors`（**框架默认安装**：业务不注册、也没有 options、也没有配置键）。
 *
 * **一律放行任意源**（`origin: true` 回显请求方 `origin`），`credentials` 固化为 `true`。
 *
 * 为什么不做可配置的白名单：CORS 在这里的用途是「让浏览器端能直连本服务」，真正的访问
 * 控制是 `auth`（token + 权限）。留一份域名清单只会造出「浏览器被挡住、curl 能打通」的
 * 二等故障，并且每个服务都要维护一遍。因此不读任何配置：**没有配置键、没有 options、
 * 也没有告警**，装上行为即固定（构造期不读配置，出 spec 路径也不受影响）。
 *
 * `credentials: true` 与「放行任意源」并不冲突：`origin: true` 是**逐请求回显**来源，
 * 而不是返回字面量 `*`（带凭证的响应不允许 `*`）。跨站请求的鉴权安全仍由 `auth` 负责。
 */
export const corsPlugin: FastifyPluginAsync = asGlobalPlugin('taicode/cors', async (app) => {
  await app.register(cors, { origin: true, credentials: true })
})
