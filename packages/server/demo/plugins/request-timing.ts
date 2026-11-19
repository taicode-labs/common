import { definePlugin } from '../../output/index.js'

import { settings } from '../units/settings.ts'
import { todoService } from '../units/todo-service.ts'

/**
 * 装饰器是应用自己的名字，框架不预先声明：在 fastify 的接口上扩一次，
 * 之后 `app.demoStartedAt` / `request.demoStartsAt` 就有类型（与 `app.decorate` 同一处）。
 */
declare module 'fastify' {
  interface FastifyInstance {
    /** 装配时刻（`Date.now()`），演示 `app.decorate` */
    demoStartedAt: number
  }
  interface FastifyRequest {
    /** 进入请求链路的时刻，`onSend` 用它算耗时 */
    demoStartsAt: number
  }
}

export const DEMO_DURATION_HEADER = 'x-demo-duration-ms'

/**
 * 插件：**服务级唯一的 Fastify 逃生口**，与单元同一形状（`kind` + `name`）。
 *
 * 三件事都挂在 `setup` 里：
 *
 * - `app.decorate` / `app.decorateRequest`：给实例与请求挂应用自己的值；
 * - `app.addHook`：全局钩子（每一条响应都会经过）；
 * - `ctx.onReady`：`ready()` 之后的基线任务，`reset()` 会重放，所以必须幂等。
 *
 * 依赖用 `uses` 声明，`ctx` 上只出现声明过的单元——与路由同一道边界，只是插件还握着根 `app`。
 * 业务路由（`routes`）看不到 Fastify，需要框架级能力时只往 `plugins` 数组里加。
 */
export const requestTimingPlugin = definePlugin({
  name: 'request-timing',
  uses: [settings, todoService] as const,
  setup(app, ctx) {
    app.decorate('demoStartedAt', Date.now())
    app.decorateRequest('demoStartsAt', 0)

    app.addHook('onRequest', async (request) => {
      request.demoStartsAt = Date.now()
    })

    app.addHook('onSend', async (request, reply, payload) => {
      const duration = request.demoStartsAt === 0 ? 0 : Date.now() - request.demoStartsAt
      reply.header(DEMO_DURATION_HEADER, String(duration))
      return payload
    })

    ctx.onReady(() => {
      // `configs` 是活视图，`services` 已全部构造完成：这里读到的是首份配置与真实实例
      ctx.log.info(
        {
          greeting: ctx.configs.settings.greeting,
          pageSize: ctx.configs.settings.pageSize,
          todos: ctx.services.todo.list().length,
        },
        '[plugin] baseline ready',
      )
    })
  },
})
