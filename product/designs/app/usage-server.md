# app 使用文档（server）

> 状态：**推荐标准用法**。server 的公开入口是 `defineServer` / `startServer` / `createTestServer` /
> `generateOpenApi`；本文描述如何把业务按 Module 的依赖关系组织起来。
> 关联：[`design.md`](./design.md)（Module 图与 LayerPolicy）、[`../create-server/design.md`](../create-server/design.md)（server 完整设计）。

---

## 0. 先明确映射关系

`@taicode/common-base/app` 是执行器：`defineApp(layers, modules)` 定义依赖图，`start(app)` 按拓扑
层级并行初始化、逆序释放。server 不是另一套机制，它把业务提供的四个槽位映射成同一张图：

```
env → store → config → client → service
```

| 槽位 | layer | 允许依赖 | 工厂能拿到 |
|---|---|---|---|
| `stores` | `store` | `env` | `env` / `log` |
| `config` | `config` | `env` / `store` | `env` / `log` / `stores` |
| `clients` | `client` | `store` / `config` | `log` / `config` / `stores` |
| `services` | `service` | `store` / `config` / `client` / `service` | `log` / `config` / `stores` / `clients` |
| `assemble` | 无（HTTP 入口，未来拆为 `fastify` 系列层） | `config` / `client` / `service` | 原生 Fastify `app` / `log` / `config` / `clients` / `services` |

这份映射就是 `serverLayers` 的现行定义。业务**不要**手写 `defineApp`——server 的运行时已经替你完成；
你只需要按槽位提供工厂，并遵守下面的依赖规则。layer 名只在
[`packages/server/source/core/runtime/layers.ts`](../../../packages/server/source/core/runtime/layers.ts)
声明一次，业务代码里不出现 `defineApp(layers, …)`。

> HTTP 层目前仍是 `assemble` 中的原生 Fastify 代码。后续会收敛为三个 Module：`fastify`（宿主实例）、
> `fastify:plugin`（内置 / 业务插件）、`fastify:router`（路由注册）；层名按「宿主 + 角色」命名，
> 但**目录组织和依赖规则不变**，只换注册入口。

---

## 1. 一个服务 = 一份定义

一个服务只在 `source/server.ts` 写一次：

```ts
// source/server.ts
import { defineServer } from '@taicode/common-server'

import { createDatabase } from './platform/store/database.js'
import { createSystemConfig } from './platform/config/system.js'
import { createUpstreamClient } from './platform/client/upstream.js'
import { createAccountService, registerAccountRoutes } from './features/account/index.js'

export const server = defineServer(
  {
    app: { service: 'account', version: '1.0.0' },
    stores: ctx => ({
      database: createDatabase(ctx),
    }),
    config: createSystemConfig,
    clients: ctx => ({
      upstream: createUpstreamClient(ctx),
    }),
    services: ctx => ({
      account: createAccountService(ctx),
    }),
  },
  ctx => {
    registerAccountRoutes(ctx)
  },
)
```

同一份定义喂给三个入口：

```ts
// source/index.ts
const app = await startServer(server)       // 真启动（会自动 listen）

// build/openapi-gen.ts
const spec = await generateOpenApi(server)  // 只出文档，不建连

// features/account/service.test.ts
const testServer = await createTestServer(server)
```

`defineServer` 是**纯定义**：不读 env、不建连、不注册路由，放在模块顶层没有副作用。

功能自有的 `store` / `client` 同样从功能 `index.ts` 导入，在对应槽位展开，例如
`stores: ctx => ({ ...createPlatformStores(ctx), ...createAccountStores(ctx) })`。不要给某个功能单独
开一套启动流程——所有功能共用同一条 `startServer`。

服务级角色用 `roles` 槽位声明一次，路由上只写 key 引用：

```ts
defineServer({
  app: { service: 'account', version: '1.0.0' },
  roles: [{ key: 'account.basic', name: '基础用户权限', description: '…', global: true }],
  // …
})
```

---

## 2. 目录：按功能分类，功能下按槽位分子目录

```
source/
  server.ts                 # 唯一的服务定义
  index.ts                  # 进程启动入口
  platform/                 # 跨功能共享的基础设施
    store/
      database.ts
      cache.ts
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
        index.ts            # 本功能路由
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
   `service/` → `service`）。需要新的业务子目录，先在 `serverLayers` 里加规则，再建目录——目录不是
   自由命名空间。`router/` 是当前 HTTP 尚未 Module 化时的唯一例外；HTTP 收敛为 `fastify:router` 后，
   它与其他子目录遵循同一规则（目录名仍可叫 `router/`，不必与层名相同）。
2. **`index.ts` 是功能的唯一出口**。跨功能只允许 `import … from '../account/index.js'`，不得深入
   `../account/service/xxx.js`。这样功能内部调整不会散成全局 diff。
3. **`platform/` 只放共享基础设施**（数据库、配置、上游客户端）。业务逻辑留在 `features/`。
4. **一个功能拥有自己的数据**。别的功能要读，走对方 `service`，不要直接拿它的 `store`。
5. **路由跟着功能走**。`router/index.ts` 只导出 `registerXxxRoutes(ctx)`，由 `server.ts` 的
   `assemble` 统一调用；不要在功能模块顶层注册路由。
6. 只有一个功能使用的子目录，**不要**提前放进 `platform/`。共享是从「第二个使用方出现」开始的。

---

## 3. 写一个功能

功能的 `index.ts` 只做转出，不写实现：

```ts
// features/account/index.ts
export { createAccountStores } from './store/index.js'
export { createAccountService } from './service/index.js'
export { registerAccountRoutes } from './router/index.js'
```

`server.ts` 只从这里引用功能，不深入子目录。

### 3.1 服务

服务是本仓自己写的对象，直接在对象上挂生命周期方法即可，不必包 `defineService`。

```ts
// features/account/service/index.ts
import { SystemError, UserError } from '@taicode/common-base'

import type { ServiceContext } from '@taicode/common-server'

export interface AccountService {
  getById(id: string): Promise<Account>
  disable(id: string): Promise<void>
}

export function createAccountService(
  { stores, config, log }: ServiceContext<{ database: Database }, { account: AccountConfig }>,
): AccountService {
  return {
    async getById(id) {
      const row = await stores.database.account.findUnique({ where: { id } })
      if (!row) {
        throw new UserError('ACCOUNT_NOT_FOUND')
      }
      return row
    },

    async disable(id) {
      if (!config.account.allowDisable) {
        throw new UserError('ACCOUNT_DISABLE_FORBIDDEN')
      }
      await stores.database.account.update({ where: { id }, data: { disabled: true } })
      log.debug({ id }, '[account] disabled')
    },
  }
}
```

约定：

- 示例省略了 `Account` / `Database` / `AccountConfig` 的 import；它们属于业务自己的类型。
- **构造期不建连、不读库、不发请求**。`createAccountService` 只装配对象；需要常驻资源的动作放
  `init()`，不要写在工厂里。
- **运行期不读 `ctx.env`**。这是编译期就挡住的：`ServiceContext` 上没有 `env`。需要 env 派生的值，
  让 `config` 承载。
- **`config` 是活视图**。handler 里直接读 `config.account.xxx`，不要在外层缓存成常量；框架会按节拍
  重跑配置工厂并原子替换。
- **错误只用 `UserError` / `SystemError`**。前者映射 400，后者映射 500；不要抛普通 `Error` 期待框架分类。
- **service 之间允许依赖，但不推荐**。要共享实例优先放 `clients`；确实需要互相引用时，调用期再解析，
  不能假设对方在 `init` 时已就绪。
- **`clean()` 只在测试期调用**，契约是恢复到 `init()` 刚结束的基线（清表 / 重建种子），不是「清空一切」。
  `dispose()` 在关闭时逆序执行，必须幂等。

### 3.2 路由

```ts
// features/account/router/index.ts
import { createSuccessResponse, routerSchema } from '@taicode/common-server'

import type { ServerContext } from '@taicode/common-server'
import type { AccountService } from '../service/index.js'

export function registerAccountRoutes(
  ctx: ServerContext<AccountConfig, unknown, { account: AccountService }>,
): void {
  ctx.app.get('/accounts/:id', {
    schema: routerSchema({
      operationId: 'getAccount',
      summary: '获取账户',
      description: '按 ID 读取账户；不存在时返回 ACCOUNT_NOT_FOUND。',
      tags: ['account'],
      permissions: ['account.basic'],
    }),
  }, async request => {
    const { id } = request.params as { id: string }
    return createSuccessResponse(await ctx.services.account.getById(id))
  })
}
```

- 路由的 `schema` 必须带 `operationId` / `summary` / `description` / `tags` / `x-permissions`（由
  `routerSchema` 产出）；装配期缺任何一项都会在注册处失败。
- **注册期不得调用 service 方法、不得读 config 字段**。`generateOpenApi` 不构造 `clients` / `services` /
  `config`；把值捕获进 handler、请求期使用。
- 内置插件（`cors` / `auth` / `requestLimit`）由框架默认安装，业务**不要**注册；唯一供给是 `services.auth`。
- 响应由框架统一包成 `{ status, message, data }`；业务返回业务数据即可，错误交给 `UserError` / `SystemError`。

### 3.3 存储与错误分类

第三方对象需要生命周期或错误分类时，用 `defineStore` 包一层：

```ts
// platform/store/database.ts
import { SystemError } from '@taicode/common-base'
import { defineStore } from '@taicode/common-server'

import type { StoresContext } from '@taicode/common-server'

export function createDatabase({ env }: StoresContext) {
  const database = new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
  })

  return defineStore(database, {
    init: () => database.$connect(),
    clean: () => truncateAll(database),
    dispose: () => database.$disconnect(),
    classifyError: error =>
      isPrismaError(error) ? new SystemError('DATABASE_ERROR') : null,
  })
}
```

- **一个存储一个分类器**，只认领自己的错误域；认领不了返回 `null`，交给下一个。
- 返回值**只能**是 `UserError`（→400）或 `SystemError`（→500）。分类器不返回字符串，也不返回普通
  `Error`；状态码由框架映射，分类器不参与决定。
- 全部未命中 / 没有声明分类器 → 响应层落 `UNKNOWN_ERROR`。
- `stores` 返回裸对象也可以；只有需要上述能力时才包 `defineStore`。

---

## 4. 生命周期

框架按层构造并执行，业务永远不手调：

1. `stores` 工厂 → `stores` 单元 `init()`（声明序）
2. `config` 工厂
3. `clients` 工厂 → `clients` 单元 `init()`
4. `services` 工厂 → `services` 单元 `init()`（服务对象的 `init` / `clean` / `dispose` 会被识别）
5. 系统路由 → `assemble` → `ready()` → 启动期任务 → （development/test）`testdata/` → `listen`

关闭时按相反顺序 `dispose()`；单个 `dispose` 失败只记日志，不阻断其它模块。

---

## 5. 测试

```ts
// features/account/service.test.ts
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { createTestServer } from '@taicode/common-server'

import { server } from '../../server.js'

const testServer = await createTestServer(server)

beforeEach(async () => {
  await testServer.reset()
})

afterAll(async () => {
  await testServer.app.close()
})

describe('account', () => {
  it('不存在时返回 ACCOUNT_NOT_FOUND', async () => {
    const response = await testServer.app.inject({
      method: 'GET',
      url: '/accounts/missing',
    })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toMatchObject({ status: 'ACCOUNT_NOT_FOUND' })
  })
})
```

- `createTestServer` 跑**完整生产装配**，返回 `app` / `env` / `stores` / `config` / `clients` / `services` / `log`。
- `reset()` 是用例间的默认复位：清数据 → 重放启动期基线 → 重放 `testdata/` → 刷新 `config`。
- 测试用真实 service，不 mock；样本数据放 `testdata/`，每个脚本自带 `load()` / `cleanup()`。
- 需要换掉某个槽位时，用组合定义把那个键替换掉，不要另起一条装配路径。

---

## 6. 检查清单

- [ ] 功能目录下每个子目录的 layer 归属明确；跨功能只从 `index.ts` 引用。
- [ ] 工厂不建连、不读库、不发请求；常驻动作放 `init()`。
- [ ] 运行期代码没有 `process.env` / `ctx.env`；env 派生值在 `config` 里。
- [ ] 错误只抛 `UserError` / `SystemError`；存储分类器只返回这两者或 `null`。
- [ ] 路由带全 `operationId` / `summary` / `description` / `tags` / `permissions`；注册期不读运行期值。
- [ ] `clean()` 恢复到 `init()` 基线；`dispose()` 幂等。
