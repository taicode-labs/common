# app 使用文档（server）

> 状态：**推荐标准用法**。server 的公开入口是模块工厂（`createEnvModule` / `createConfigModule` /
> `createFastifyModule` / `createCoreModule` / `createStandardPluginsModule` / `createSystemRoutesModule`）
> 与 `startServer`；**没有** `defineServer` / 槽位 / `createTestServer` / `generateOpenApi`。
> 关联：[`design.md`](./design.md)（Module 图与 LayerPolicy）、[`../create-server/design.md`](../create-server/design.md)。

---

## 0. 先明确映射关系

`@taicode/common-base/app` 是执行器：`defineApp(layers, roots)` 只接收入口模块，依赖闭包由每个模块的
`dependencies` 自动收集；`startServer(app, options)` 跑生命周期、装错误分类器、`ready()` 并按需 `listen`。

server 的标准层（[`packages/server/source/core/runtime/layers.ts`](../../../packages/server/source/core/runtime/layers.ts)）：

| layer | 允许依赖 | 工厂能拿到 | 典型模块 |
|---|---|---|---|
| `env` | — | — | `env`（值模块） |
| `store` | `env` | `env` / `log` | `database`、`redis` |
| `config` | `env` / `store` | `env` / `log` / 声明的 store 值 | `config` |
| `client` | `store` / `config` | `log` / 声明依赖的值 | `upstream`、`cache`、队列生产者 |
| `service` | `store` / `config` / `client` / `service` | `log` / 声明依赖的值 | 业务服务、队列消费者 |
| `fastify` | `env` | `env` / `log` | `fastify`（只建实例） |
| `fastify:plugin` | `env` / `fastify` / `config` / `client` / `service` / `fastify:plugin` | `log` / `identity` | `core`、`standardPlugins` |
| `fastify:router` | `fastify` / `fastify:plugin` / `config` / `client` / `service` | `log` / `identity` | `systemRoutes`、业务路由 |

三条要点：

1. **依赖只能往「更早」的层看**，而且是**显式模块引用**：`dependencies: [database, config]`，消费方写
   `deps.database`。没有 token、没有 `ctx.stores`，也没有「反正运行时能拿到」的旁路。
2. **`env` 只有 store / config / fastify 能拿到**；client / service 想要 env 派生的值，让 `config` 承载。
   `identity` 与 `log` 是装配期输入，出现在声明了它们的层（`fastify:plugin` / `fastify:router`）里。
3. **HTTP 是普通模块链**：`fastify → core → standardPlugins → 路由`。所有 HTTP 模块的 value 都带
   `fastify` 字段，业务路由只依赖「已经装好的最后一个 HTTP 模块」。

---

## 1. 一个服务 = 一份装配

一个服务只在 `source/server.ts` 写一次：建模块、声明 `dependencies`，然后把**入口模块**放进
`defineApp` 的根列表。闭包会把分享的依赖补齐，不必逐项罗列。

```ts
// source/server.ts
import { defineApp } from '@taicode/common-base/app'
import {
  createConfigModule,
  createCoreModule,
  createEnvModule,
  createFastifyModule,
  createStandardPluginsModule,
  createSystemRoutesModule,
  loadEnvironment,
  resolveAppEnv,
  serverLayers,
} from '@taicode/common-server'

import { createDatabase } from './platform/store/database.js'
import { createSystemConfig } from './platform/config/system.js'
import { createUpstreamClient } from './platform/client/upstream.js'
import { createAccountService, createAccountRoutesModule } from './features/account/index.js'

// env 在**建图之前**结算：dotenv 分层 / 测试层 / 进程注入都由入口完成
const env = createEnvModule(resolveAppEnv(loadEnvironment()))
const database = createDatabase(env)

const config = createConfigModule({
  env,
  stores: [database],
  load: createSystemConfig,
})

const upstream = createUpstreamClient(config)
const account = createAccountService({ database, config, upstream })

const fastify = createFastifyModule(env)
const core = createCoreModule({ fastify, env, config })
const standardPlugins = createStandardPluginsModule({ http: core, config })
const systemRoutes = createSystemRoutesModule({ http: standardPlugins, config })
const accountRoutes = createAccountRoutesModule({ http: standardPlugins, account })

// 根列表只写「装配入口」；database / config / upstream / fastify / core 由闭包带进来
export const app = defineApp(serverLayers, [systemRoutes, accountRoutes])
```

`defineApp` 是**纯定义**：不读 env、不建连、不注册路由，放在模块顶层没有副作用。真正的副作用发生在
`startServer`。

```ts
// source/index.ts
import { startServer } from '@taicode/common-server'

import { app } from './server.js'

const handle = await startServer(app, {
  identity: { title: 'account', service: 'account', version: process.env.VERSION ?? '0.0.0' },
})

// 监听模式下 SIGINT / SIGTERM 已由框架接管；close() 幂等，手动再调一次也安全
await handle.close()
```

服务级角色声明在 `identity.roles` 里写一次，路由上只写 key 引用：

```ts
await startServer(app, {
  identity: {
    title: 'account',
    service: 'account',
    version: '1.0.0',
    roles: [{ key: 'account.basic', name: '基础用户权限', description: '…', global: true }],
  },
})
```

---

## 2. 目录：按功能分类，功能下按 layer 分子目录

```
source/
  server.ts                 # 唯一的装配定义
  index.ts                  # 进程启动入口
  platform/                 # 跨功能共享的基础设施
    store/
      database.ts
      redis.ts
    config/
      system.ts
    client/
      upstream.ts
    service/
      auth.ts
  features/
    account/
      store/
        index.ts            # 本功能拥有的存储（如 account 专属表）
      client/
        index.ts            # 本功能调用的外部服务
      service/
        index.ts            # 业务逻辑
      router/
        index.ts            # 本功能路由（fastify:router 模块）
      index.ts              # 功能汇总，仅供外部引用
    expense/
      service/
        index.ts
      router/
        index.ts
      index.ts
  shared/                   # 可选的纯函数 / 类型，无生命周期
```

规则：

1. **子目录承载哪一层是明确的**（`store/` → `store`、`config/` → `config`、`client/` → `client`、
   `service/` → `service`、`router/` → `fastify:router`）。需要新的业务目录，先在 `serverLayers` 里加规则，
   再建目录——目录不是自由命名空间。
2. **`index.ts` 是功能的唯一出口**。跨功能只允许 `import … from '../account/index.js'`，不得深入
   `../account/service/xxx.js`。这样功能内部调整不会散成全局 diff。
3. **`platform/` 只放共享基础设施**（数据库、配置、上游客户端）。业务逻辑留在 `features/`。
4. **一个功能拥有自己的数据**。别的功能要读，走对方 `service`，不要直接拿它的 `store`。
5. **路由跟着功能走**。`router/index.ts` 导出模块工厂（`createXxxRoutesModule({ http, … })`），
   由 `server.ts` 放进根列表；不要在功能模块顶层注册路由。
6. 只有一个功能使用的子目录，**不要**提前放进 `platform/`。共享是从「第二个使用方出现」开始的。

---

## 3. 写一个功能

功能的 `index.ts` 只做转出，不写实现：

```ts
// features/account/index.ts
export { createAccountStores } from './store/index.js'
export { createAccountService } from './service/index.js'
export { createAccountRoutesModule } from './router/index.js'
```

### 3.1 服务

服务是本仓自己写的对象。**模块只包一层 lifecycle，业务对象本身不继承任何东西**：

```ts
// features/account/service/index.ts
import { UserError } from '@taicode/common-base'
import { defineModule, readConfigKey } from '@taicode/common-server'

import type { DatabaseModule } from '../../platform/store/database.js'
import type { ConfigModule } from '../../platform/config/system.js'
import type { UpstreamModule } from '../../platform/client/upstream.js'

export interface AccountService {
  getById(id: string): Promise<Account>
  disable(id: string): Promise<void>
}

export function createAccountService(modules: {
  database: DatabaseModule
  config: ConfigModule
  upstream: UpstreamModule
}) {
  return defineModule('service', {
    name: 'account',
    dependencies: [modules.database, modules.config, modules.upstream],
    setup: ({ deps }) => {
      const account: AccountService = {
        async getById(id) {
          const row = await deps.database.account.findUnique({ where: { id } })
          if (!row) {
            throw new UserError('ACCOUNT_NOT_FOUND')
          }
          return row
        },
        async disable(id) {
          const rules = readConfigKey(deps.config, 'account') as { allowDisable?: boolean } | undefined
          if (rules?.allowDisable !== true) {
            throw new UserError('ACCOUNT_DISABLE_FORBIDDEN')
          }
          await deps.database.account.update({ where: { id }, data: { disabled: true } })
        },
      }

      return { value: account }
    },
  })
}

export type AccountModule = ReturnType<typeof createAccountService>
```

约定：

- 示例省略了 `Account` 类型定义；它属于业务自己的类型。
- **构造期不建连、不读库、不发请求**。`setup` 只装配对象；需要常驻资源的动作放 `init()`。
- **运行期不读 `env`**。这是编译期就挡住的：`service` 层拿不到 `env` 模块。需要 env 派生的值，让
  `config` 承载。
- **`config` 是活视图**。handler 里直接读，不要在外层缓存成常量；框架会按节拍重跑 `load` 并原子替换。
- **错误只用 `UserError` / `SystemError`**。前者映射 400，后者映射 500；不要抛普通 `Error` 期待框架分类。
- **service 之间允许依赖，但不推荐**。要共享实例优先放 `client` 层；互相引用时调用期再解析，
  不能假设对方在 `init` 时已就绪。
- **`clean()` 只在测试期调用**，契约是恢复到 `init()` 刚结束的基线（清表 / 重建种子）。
  `dispose()` 在关闭时逆序执行，必须幂等。

### 3.2 路由

路由模块是 `fastify:router` 层：依赖「已经装好的最后一个 HTTP 模块」+ 自己要用的 service，
在 `setup` 里注册。

```ts
// features/account/router/index.ts
import { createSuccessResponse, defineModule, routerSchema } from '@taicode/common-server'

import type { HttpModule } from '@taicode/common-server'
import type { AccountModule } from '../service/index.js'

export function createAccountRoutesModule(modules: { http: HttpModule; account: AccountModule }) {
  return defineModule('fastify:router', {
    name: 'accountRoutes',
    dependencies: [modules.http, modules.account],
    setup: ({ deps }) => {
      deps.http.fastify.get('/accounts/:id', {
        schema: routerSchema({
          operationId: 'getAccount',
          summary: '获取账户',
          description: '按 ID 读取账户；不存在时返回 ACCOUNT_NOT_FOUND。',
          tags: ['account'],
          permissions: ['account.basic'],
        }),
      }, async request => {
        const { id } = request.params as { id: string }
        return createSuccessResponse(await deps.account.getById(id))
      })
      return { value: { fastify: deps.http.fastify } as const }
    },
  })
}
```

- 路由的 `schema` 必须带 `operationId` / `summary` / `description` / `tags` / `x-permissions`（由
  `routerSchema` 产出）；装配期缺任何一项都会在注册处失败。
- **注册期不得调用 service 方法、不得读 config 字段**：只把模块值捕获进 handler，请求期再使用。
- 内置插件（`cors` / `auth` / `requestLimit`）由 `standardPlugins` 默认安装，业务**不要**注册；
  唯一的供给是一个值为 `AuthClient` 的模块（见 §3.4）。
- 响应由框架统一包成 `{ status, message, data }`；业务返回业务数据即可，错误交给 `UserError` / `SystemError`。

### 3.3 存储与错误分类

第三方对象需要生命周期或错误分类时，用模块包一层，并在 `setup` 返回 `classifyError`：

```ts
// platform/store/database.ts
import { SystemError } from '@taicode/common-base'
import { defineModule } from '@taicode/common-server'

import type { EnvModule } from '@taicode/common-server'

export function createDatabase(env: EnvModule) {
  return defineModule('store', {
    name: 'database',
    dependencies: [env],
    setup: ({ deps }) => {
      const client = new PrismaClient({
        adapter: new PrismaPg({ connectionString: deps.env.DATABASE_URL }),
      })

      return {
        value: client,
        init: () => client.$connect(),
        clean: () => truncateAll(client),
        dispose: () => client.$disconnect(),
        classifyError: error =>
          isPrismaError(error) ? new SystemError('DATABASE_ERROR') : null,
      }
    },
  })
}

export type DatabaseModule = ReturnType<typeof createDatabase>
```

- **一个存储一个分类器**，只认领自己的错误域；认领不了返回 `null`，交给下一个。
- 返回值**只能**是 `UserError`（→400）或 `SystemError`（→500），也可以是 `null`。分类器不返回字符串，
  也不返回普通 `Error`；状态码由框架映射。
- 内核按模块收集分类器，`startServer` 写进 `core`，响应层按模块序「第一个非 null 生效」。
- 全部未命中 / 没有声明分类器 → 响应层落 `UNKNOWN_ERROR`。

### 3.4 私有服务：插件依赖自己的 service

`fastify:plugin` 允许依赖 `service` 层。当插件需要一个**不对外暴露**的伴侣服务（限流计数、连接池）
时，在插件工厂内部创建那个 service 模块，放进 `dependencies`，但**不从包里导出**：

```ts
// core/framework/standard-plugins.ts（简化）
export function createStandardPluginsModule(options) {
  // 私有模块：调用者看不见，闭包自己会带进来
  const rateLimit = createRateLimitModule(options.config)

  return defineModule('fastify:plugin', {
    name: 'standardPlugins',
    dependencies: [options.http, options.config, rateLimit],
    setup: async ({ deps }) => {
      await deps.http.fastify.register(rateLimitPlugin, { service: deps.rateLimit })
      return { value: { fastify: deps.http.fastify } as const }
    },
  })
}

// 不导出：内部结构不是公开契约
function createRateLimitModule(config: AnyModule) {
  return defineModule('service', {
    name: 'rateLimit',
    dependencies: [config],
    setup: ({ deps, log }) => {
      const service = createRateLimitService({ readDefaultRule: () => readConfigKey(deps.config, 'rateLimit'), log })
      return { value: service, clean: () => service.clean(), dispose: () => service.dispose() }
    },
  })
}
```

好处是**分层与生命周期都不破例**：`fastify:plugin → service → config` 仍然由定义期类型校验拦住越层；
`clean` / `dispose` 由内核按模块调用，不需要框架级旁表，也不需要业务在根列表里多写一项。

调用者能看到的只有插件模块本身——**不要**把服务值塞进插件 value、再让业务传回来，那等于把内部结构
升格成公开契约。

---

## 4. 生命周期

框架按层构造并执行，业务永远不手调：

1. `startServer` → `start(app)`：按依赖层级分批，同批并行 `setup` + `init`，收集 `classifyError`
2. 分类器写入 `core`（响应层在请求期读取，不存在「还没写进来」的窗口）
3. `fastify.ready()`（schema / 插件 / `onReady` 钩子全部完成，包括 `auth` 的权限目录自注册）
4. 可清理环境（`ENV` 为 `test` / `development` 等）加载 `testdata/`
5. `listen`（`listen: false` 时跳过，测试直接用 `inject()`）

关闭时 `close()` → 逆序 `dispose()`（含 `fastify.close()`）；单个 `dispose` 失败只记日志，不阻断其它模块。
`clean()` 只用于测试，按装配序调用各模块的 `clean()`。

日志：`setup` 里的 `log` 类型是 `LoggerLike`（`debug` / `info` / `warn` / `error`）。`startServer` 传的是完整
logger；若你直接调 `start()`（自定义入口 / 单模块测试），用 `normalizeLogger(log)` 包一层，四个级别才都
安全可调用。

---

## 5. redis 与队列

`redis` / `cache` / 队列都是普通模块，没有第二套装配机制。

```ts
import { createCacheModule, createRedisModule } from '@taicode/common-server/redis'
import { createQueueProviderModule, createQueueConsumerModule } from '@taicode/common-server/redis-queue'

const env = createEnvModule(...)
const redis = createRedisModule(env)                 // store；无 REDIS_URL 时值为 undefined

const cache = createCacheModule({
  name: 'cache',
  redis,
  prefix: 'account',
  defaultTtlSeconds: 60,
  nullTtlSeconds: 5,
})                                                   // client；无 Redis 时退化为纯 L1

const emailQueue = createQueueProviderModule({
  name: 'emailQueue',
  redis,
  queueKey: 'email-queue',
})                                                   // client；只入队，不建连

const emailConsumer = createQueueConsumerModule({
  name: 'emailConsumer',
  redis,
  queueKey: 'email-queue',
  concurrency: 2,
  handler: task => sendEmail(task),
})                                                   // service；init 连接并轮询，dispose 停轮询
```

- **生产者的队列键要进注册表**，这样 handler 的 `task` 才有精确类型：

  ```ts
  declare module '@taicode/common-server/redis-queue' {
    interface RedisQueueRegistry {
      'email-queue': { to: string; subject: string; body: string }
    }
  }
  ```

- **缓存可以没有 Redis，队列不行**：`createCacheModule` 在没有客户端时只走 L1；队列模块在 `setup` 里
  直接抛 `SystemError`——「进程在跑但不消费」是更糟的故障。
- **连接归 `redis` 模块**：队列消费者 `dispose` 只停止轮询并等待在途任务，不关闭共享连接；
  连接由 `redis` 模块的 `dispose` 关闭。
- 低层产物（`RedisCache` / `RedisQueueProvider` / `RedisQueueConsumer` / `createRedis` / `createCache`）
  仍然可用，用于不在模块图里的进程或工具脚本。

---

## 6. 测试

测试直接组装模块：**只把被测模块放进根列表**，依赖闭包自动补齐；用 `listen: false` 拿 `inject()`。
没有 `createTestServer` / `reset()` / `reprovision()` 这类第二套路径。

```ts
// features/account/router/index.test.ts
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { defineApp } from '@taicode/common-base/app'
import {
  createConfigModule,
  createCoreModule,
  createEnvModule,
  createFastifyModule,
  defineModule,
  loadEnvironment,
  resolveAppEnv,
  serverLayers,
  startServer,
} from '@taicode/common-server'

import { createAccountRoutesModule } from './index.js'
import { createFakeAccountService } from '../service/fake.js'

const identity = { title: 'account-test', service: 'account', version: 'test' }

const env = createEnvModule(resolveAppEnv(loadEnvironment({ mode: 'test' })))
const config = createConfigModule({ env, load: async () => ({}) })
const fastify = createFastifyModule(env)
const core = createCoreModule({ fastify, env, config })

// 替身也是一个模块：测试替换的是「装配里放哪个模块」，不是某个槽位
const account = defineModule('service', {
  name: 'account',
  dependencies: [],
  setup: () => ({ value: createFakeAccountService() }),
})
const accountRoutes = createAccountRoutesModule({ http: core, account })

const handle = await startServer(defineApp(serverLayers, [accountRoutes]), { identity, listen: false })

beforeEach(async () => {
  await handle.clean()
})

afterAll(async () => {
  await handle.close()
})

describe('account', () => {
  it('不存在时返回 ACCOUNT_NOT_FOUND', async () => {
    const response = await handle.values.core.fastify.inject({
      method: 'GET',
      url: '/accounts/missing',
    })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ status: 'ACCOUNT_NOT_FOUND' })
  })
})
```

- `handle.values` 的 key 是闭包里**全部**模块名；`core` 的 value 带 `fastify`，只装 `fastify` 模块时
  直接是 `handle.values.fastify`。
- **按需换实现就换模块**：把 `createFakeAccountService()` 换成真实的模块依赖即可，不需要替换槽位。
- **不需要数据库的测试就别建 `database`**：闭包只包含你给的根和它们的依赖。
- 用真实 service、不 mock 业务逻辑；样本数据放 `testdata/`，`defineTestData` 脚本自带
  `load()` / `cleanup()`，由 `startServer` 在可清理环境装载。
- 需要完整生产装配就复用 `app.ts` 导出的 `app`；只为单个功能写测试就只组装它。
- 跑单测时无 `REDIS_URL` 也能跑：`createRedisModule` 的值为 `undefined`，缓存退化为 L1；
  但用到队列模块的图需要真实 Redis（队列没有 L1 退化）。

---

## 7. 检查清单

- [ ] `server.ts` 只把入口模块放进 `defineApp` 的根列表；共享依赖由闭包补齐，没有手工罗列。
- [ ] 每个模块的 `dependencies` 与消费的 `deps.xxx` 一致；没有从旁路拿「反正运行时存在」的值。
- [ ] 功能目录下每个子目录的 layer 归属明确；跨功能只从 `index.ts` 引用。
- [ ] 工厂不建连、不读库、不发请求；常驻动作放 `init()`。
- [ ] 运行期代码没有 `process.env` / env 模块引用；env 派生值在 `config` 里。
- [ ] 错误只抛 `UserError` / `SystemError`；存储分类器只返回这两者或 `null`。
- [ ] 路由带全 `operationId` / `summary` / `description` / `tags` / `permissions`；注册期不读运行期值。
- [ ] `clean()` 恢复到 `init()` 基线；`dispose()` 幂等。
- [ ] 内部服务不导出；调用者只登记插件模块。
