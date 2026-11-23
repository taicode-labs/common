# 测试客户端与纯装配（方案 C）

> 前置：`design.md` §7.3 / §7.4、`T1-test-support-gaps.md`。
> 状态：**提案，未实现**。本文只设计 API、类型改动与示例，不改代码。
> 结论：在 T1 的边界内补两件事——测试里**按路由定义类型安全地发请求**（`createTestServer(...).api`，
> 由测试入口在装配完成后产出），以及**不监听、env 由调用方给的纯装配**（`buildApp`）；
> 同时修正「没有数据库的应用也必须伪造测试连接串」的闸门。`createTestServer` 仍是**唯一**带清理
> 能力的测试入口；`buildApp` 只做结构初始化、组装与检查，不产出测试便利面。

---

## 0. 现状：三个真实摩擦

| # | 摩擦 | 证据 |
|---|---|---|
| 1 | 测试发请求要手写 method + path + payload，响应用 `response.json() as X` 再断言 | `demo/app.test.ts:33-36`、`entries.test.ts:214-227`；`operationId` 与 `request` / `response` schema 已经写在路由上，测试侧却完全用不到——路径或字段改了，测试照旧编译通过、运行期才红 |
| 2 | 没有数据库的服务也必须伪造 `TEST_DATABASE_URL` 才能装配 | `demo/vitest.config.ts:24` 注入了一个 `todo_demo_test` 连接串，而 demo 只有内存 store，没有任何单元读 `DATABASE_URL` |
| 3 | 装配只能在「测试 env + 两道闸门」之后发生，想用别的 env 跑同一份定义没有入口 | `createTestServer` 内部 `prepareTestDatabase()` 无参数、闸门固定；`startServer` 则一定会 `listen` |

三者都是「框架自己有」的能力，不是某个仓的业务概念（T1 的 C4）：

- 类型化请求的**信息源**是 `defineRouter` 的 `request` / `response` / `operationId`，只有框架拿得到；
- 装配顺序与 env 分层是框架的内部实现，测试不该自己拼一遍；
- 闸门的触发条件属于框架契约（保护数据不丢），只能由框架改写。

---

## 1. 类型化客户端：`TestServer.api`

### 1.1 形态

```ts
const ts = await createTestServer(server)
await ts.api.createTodo({ body: { title: '写文档' } })
```

- 客户端由 **`createTestServer`** 在共享装配完成后产出：它同时持有 `app` 与路由清单，构造它不需要
  调用方再给参数；
- `api` 的方法名 = 路由的 `operationId`，入参由 `request` schema 推出，返回 `TestReply<response>`；
- 对外只导出**类型**（`TestClient` / `TestReply` / `TestCallOptions`）与 `TestHttpError`；
  构造函数留在测试入口内部（`core/test-support/client.ts` 的 `createRouteClient(app, routes)`），不单独导出。

```ts
export interface TestServer<Env, Stores, Configs, Clients, Services, Routers> {
  readonly app: AppInstance
  // …既有字段…
  readonly api: TestClient<Routers>
}
```

`buildApp` **不产出 `api`**：它只负责结构初始化、组装与检查（§2.3），类型化客户端是测试入口的
便利面，不属于纯装配结果（§7）。

**为什么不做成 `createTestClient(server, app)`**：同一份定义要传两遍，而且两个参数可以互相配错
（A 的定义配 B 的 app，直到请求 404 才发现）。`createTestServer` 已经同时持有二者，客户端就不该
由调用方再拼一次。

**为什么是 `api` 而不是直接摊在 `ts` 上**：`operationId` 是业务自由命名的，路由叫 `reset` / `app`
就会与 `TestServer` 的字段撞名。固定一个命名空间既避免撞名，读起来也正是「这个实例的 HTTP API」。

客户端**不持有装配产物**、不注册钩子、不改 `app`——它只是 `(定义, 实例)` 的一个薄适配器。
`reset()` 不换实例，`ts.api` 继续可用；`reprovision()` 返回新实例，`api` 随之换新——旧 `app`
已关闭，旧 `api` 本来就不该再用。

### 1.2 调用形状

```ts
await ts.api.getHealth()                                    // 无请求段
await ts.api.listTodos()                                    // query 全可选 → 整个入参可省
await ts.api.listTodos({ query: { limit: 10 } })
await ts.api.createTodo({ body: { title: '写文档' } })       // body 必填 → 入参必填
await ts.api.completeTodo({ params: { id } })                // 路径参数
await ts.api.getHealth({ headers: { 'x-request-id': 'fixed' } }) // 透传请求头
```

规则：

| 项 | 规则 |
|---|---|
| 请求段 | `params` / `query` / `body` 按 `request` 推出。段内 `z.infer` 允许空对象（如 `{ limit?: number }`）时该段可省；整份入参所有段都可省时，参数本身可省 |
| `headers` | 框架**不重写**路由声明的 headers schema（仍由 Fastify 校验）；客户端只提供透传通道，值为 `string` |
| 路径参数 | 从 `path` 的 `:name` 取值并 `encodeURIComponent`；缺参数立即抛 `[test-client] ... 缺少路径参数 "id"`，不发请求 |
| query | 标量（string / number / boolean）与它们的数组；`undefined` 跳过；其它形状直接抛使用错误，不做嵌套对象猜测 |
| body | 原样交给 `app.inject({ payload })`，JSON 序列化仍归 Fastify |
| 响应 | `status` + `headers` + `body`（原始响应体，JSON 已解析）+ `data`（成功信封里的 `data`） |
| 错误响应 | `status >= 400` 抛 `TestHttpError`（带 `operationId` / `status` / `body`）；3xx 原样返回 |
| `raw()` 路由 | 不套信封：读 `body`；`data` 为 `undefined`（类型仍按 `response` 给出，见 §6 边界） |

```ts
export interface TestReply<Data> {
  readonly status: number
  readonly headers: Readonly<Record<string, string | string[] | undefined>>
  readonly body: unknown
  readonly data: Data
}

export interface TestCallOptions {
  readonly headers?: Readonly<Record<string, string>>
}

export class TestHttpError extends Error {
  readonly operationId: string
  readonly status: number
  readonly body: unknown
}
```

**为什么非 2xx 直接抛**：`TestReply.data` 的类型来自 `response` schema，只在成功信封上成立。
让它返回「可能没有 `data`」的联合，等于把 99% 的正常用例降级成需要收窄的代码。契约负向用例
（400 / 401 / 404）要么 `rejects` 断言，要么继续用 `app.inject()` 手写——两条路都明确，没有
「类型说 `Data`、运行期是 `undefined`」的静默区（`raw()` 是唯一例外，见 §6）。

### 1.3 类型推导（实现骨架）

```ts
import type { z } from 'zod'
import type { AnyRouter, Router, RequestSchemas } from '../router.js'

type Infer<Value> = Value extends z.ZodType ? z.infer<Value> : never

/** 路由**声明过**的请求段（`RequestSchemas` 上的可选键在此被滤掉；headers 归 TestCallOptions） */
type SegmentValues<Request extends RequestSchemas> = {
  [Key in keyof Request as Request[Key] extends z.ZodType ? Key : never]: Infer<Request[Key]>
}
type BodyOf<Request> = Omit<SegmentValues<Request>, 'headers'>
type RequiredSegments<Request> = {
  [Key in keyof BodyOf<Request> as Record<never, never> extends BodyOf<Request>[Key] ? never : Key]: BodyOf<Request>[Key]
}
type OptionalSegments<Request> = {
  [Key in keyof BodyOf<Request> as Record<never, never> extends BodyOf<Request>[Key] ? Key : never]?: BodyOf<Request>[Key]
}
type ClientInput<Request extends RequestSchemas> = RequiredSegments<Request> & OptionalSegments<Request>

type CallArgs<Request extends RequestSchemas> = {} extends ClientInput<Request>
  ? [options?: ClientInput<Request> & TestCallOptions]
  : [options: ClientInput<Request> & TestCallOptions]

type ResponseOf<Route> = Route extends Router<any, any, infer ResponseSchema extends z.ZodType, any>
  ? z.infer<ResponseSchema>
  : never
type RequestOf<Route> = Route extends Router<any, infer Request extends RequestSchemas, any, any>
  ? Request
  : RequestSchemas

export type TestClient<Routers extends readonly AnyRouter[]> = {
  readonly [Route in Routers[number] as Route['definition']['operationId']]: (
    ...args: CallArgs<RequestOf<Route>>
  ) => Promise<TestReply<ResponseOf<Route>>>
}
```

`Record<never, never> extends z.infer<Schema>` 就是「这个段允许空对象」的判据：
`z.object({ limit: z.number().optional() })` → 可省；`z.object({ title: z.string() })` → 必填。

---

## 2. `buildApp(server, { env })`

### 2.1 签名

```ts
export interface BuildAppOptions<Env> {
  /** 本次装配的 env 快照（必填）。`buildApp` 不加载 .env、不结算、不跑闸门 */
  readonly env: AppEnv<Env>
}

export interface BuiltApp<Env, Stores, Configs, Clients, Services> {
  readonly app: AppInstance
  readonly env: AppEnv<Env>
  readonly stores: ViewOf<Stores, 'store'>
  readonly configs: ViewOf<Configs, 'config'>
  readonly clients: ViewOf<Clients, 'client'>
  readonly services: ViewOf<Services, 'service'>
  readonly log: LoggerLike
  readonly routes: readonly RouteInfo[]
}

export async function buildApp<...>(
  server: Server<Env, Stores, Configs, Clients, Services>,
  options: BuildAppOptions<Env>,
): Promise<BuiltApp<Env, Stores, Configs, Clients, Services>>
```

做的事与 `startServer` / `createTestServer` **逐行相同**：stores（create + init）→ core → configs →
clients → services → plugins → routes → `onClose` → `ready()` → readyTasks →
`runSeeds`（T4：仅 `development` / `test` 下装载，其它环境跳过）。不做的事只有三件：
**不加载 env、不 `listen`、不装信号处理器**。

### 2.2 与既有入口的关系

```
startServer     = loadEnvironment()  → buildApp → listen + 信号
createTestServer= prepareTestEnvironment() → assembleApp（与 buildApp 同一条）+ api + reset / reprovision
generateOpenApi = 不构造单元（不变）
buildApp        = 调用方给 env → assembleApp，只返回公开字段
```

实现上抽一层 `assembleApp(server, env)`：返回 `{ built, registry }`。`buildApp` 只把 `built`
交出去；`createTestServer` 在 `built` 之上追加 `api`（§1），并保留 `registry.clean()` 的闭包，
`reset()` / `reprovision()` 因此仍只有它一个出口。**装配顺序不改**（T1 §5 的定序就是安全前提），
改的只是「谁来提供 env」。

### 2.3 为什么跳过闸门是安全的

`buildApp` 不暴露任何**破坏性能力**：没有 `clean()`、没有 `reset()`、没有 `reprovision()`，
也不写全局 `process.env`。它做的事与 `startServer` 等价（装配 + 建连），而 `startServer`
本来就不跑测试闸门——闸门保护的是「清理数据」，不是「连接数据」。

它同样不产出 `api`：类型化客户端是测试入口的便利面，不是装配结果。`buildApp` 只负责结构初始化、
组装与检查，调用方要发请求就用 `built.app.inject()`，要类型化客户端就用 `createTestServer`。

因此判据没有放宽：

- 要**清理 / 重置** → 只能 `createTestServer`，闸门照旧；
- 要**用自定义 env 装配**（自建 supertest harness、工具进程、真实端口）→ `buildApp`，env 由
  调用方显式承担，框架不猜。

### 2.4 示例

```ts
import { buildApp } from '@taicode/common-server'

const built = await buildApp(server, {
  env: {
    ENV: 'test',
    API_PORT: '0',
    LOG_LEVEL: 'silent',
    DATABASE_URL: '', // 没有数据库就留空：框架不再要求伪造一个
    APP_GREETING: 'hi',
  },
})
const settings = await built.app.inject({ method: 'GET', url: '/settings' })
// 用 inject 断言即可；要类型化客户端就换成 createTestServer，它的 ts.api 由测试入口产出
await built.app.close()
```

`env` 的字段全写出来是刻意的：`buildApp` 不读任何来源，调用方看得见自己连的是哪儿。
日常用例仍应优先 `createTestServer`——它多给的 `api` / `reset()` / `reprovision()` 才是测试
真正需要的东西。

---

## 3. 闸门修正：没有数据库就不结算数据库

### 3.1 现状

`prepareTestDatabase()` 无条件调用 `resolveTestDatabase()`；后者在
`TEST_DATABASE_URL` 与 `DATABASE_URL` 都为空时**拒绝装配**。于是只有内存 store 的 demo 也必须
在 `vitest.config.ts` 里编一个连接串（`demo/vitest.config.ts:24`）——这个连接串谁都不读，
但它让「没有数据库」这个事实在配置里看不出来。

### 3.2 新语义（`prepareTestEnvironment()`，由 `prepareTestDatabase` 改名）

```
1. loadEnvironment({ mode: 'test' })
2. assertCleanableEnvironment(loaded.ENV)          // 保留：reset() 也可能清 Redis 等非 DB 资源
3. 若 TEST_DATABASE_URL 与 DATABASE_URL 都为空：
     return resolveConfigEnv()                    // DATABASE_URL = ''；不派生、不闸门、不注入
   否则：
     return { ...resolveConfigEnv(), DATABASE_URL: resolveTestDatabase({ env: loaded.ENV }) }
```

- **环境闸门不随数据库一起消失**：`reset()` 清的是「所有服务数据」，内存 store 无所谓，
  Redis / 队列不是；
- 两个连接串都没有时，`resolveConfigEnv()` 给出的就是 `DATABASE_URL: ''`——与生产一致；
- 某个单元若仍然需要连接串，它自己的 `create()` 会因为没有 URL 而失败，错误与生产同一口径，
  框架**不替它编一个**；
- `resolveTestDatabase()` 本身不变：只要给了 URL，派生规则、`_test` schema 闸门、显式优先全部照旧。

**env 优先级（T5 §1.1）**：`mode: 'test'` 下由「进程注入最高」改为「进程注入铺底 → `.env*`
逐层覆盖」，只有 `ENV` 仍以进程注入为准；`mode: 'runtime'` 不变。这一改动与
`prepareTestDatabase` → `prepareTestEnvironment` 同一步落地（T5 §5 第 0 步）。

### 3.3 连带清理

`demo/vitest.config.ts` 删掉 `TEST_DATABASE_URL` 注入。demo 的测试就是「无数据库应用」的
回归用例：删掉之后 `createTestServer(server)` 仍必须装配成功。

`TestServer` 的就绪日志曾经无条件打印 `maskDatabaseUrl(env.DATABASE_URL)`；空串会打印
`<无法解析的连接串>`。

> **口径（现行）**：脱敏打印也不保留——连接串任何形态（含掩码）都不进日志，`maskDatabaseUrl`
> 已删除；就绪日志只带 `schema` 名与 bool。见 `design.md`「导出原则」。

---

## 4. 类型层改动

这是本方案唯一的「跨文件成本」，也是当初把类型擦除掉时留下的账。

### 4.1 `Router` 保留请求 / 响应 / operationId 字面量

现状（`router.ts:129-132`、`router.ts:150-160`）：`Router` 只有 `Uses` 一个泛型，
`definition` 被断言成 `RouterDefinition<RequestSchemas, z.ZodType, Uses>`，`operationId` 退化为
`string`。测试客户端拿不到任何 schema。

```ts
export interface RouterDefinition<
  Request extends RequestSchemas,
  ResponseSchema extends z.ZodType,
  Uses extends RouteUses = [],
  OperationId extends string = string,
> {
  readonly operationId: OperationId
  // 其余不变
}

export interface Router<
  Uses extends RouteUses = RouteUses,
  Request extends RequestSchemas = RequestSchemas,
  ResponseSchema extends z.ZodType = z.ZodType,
  OperationId extends string = string,
> {
  readonly __brand: typeof ROUTER_BRAND
  readonly definition: RouterDefinition<Request, ResponseSchema, Uses, OperationId>
}

export function defineRouter<Request, ResponseSchema, Uses, OperationId extends string = string>(
  definition: RouterDefinition<Request, ResponseSchema, Uses, OperationId>,
): Router<Uses, Request, ResponseSchema, OperationId>
```

- 原有写法 `Router<[configA]>` 全部保持可用（后三个泛型有默认值）；`AnyRouter` 仍表示集合位置的
  擦除，定义为 `Router<any, any, any, any>`；
- `defineRouter` 不再需要 `as unknown as`：返回的 `definition` 就是入参本身；
- `OperationId` 从对象字面量推断为字面量类型，无需调用方写泛型。

### 4.2 `Server` 保留 routes 元组

现状 `ServerDefinition.routes: readonly AnyRouter[]` 会把元组拍平，客户端因此无法枚举路由。

```ts
export interface ServerDefinition<..., Routers extends readonly AnyRouter[] = readonly AnyRouter[]> {
  readonly routes: Routers
}
export interface Server<Env, ..., Routers extends readonly AnyRouter[] = readonly AnyRouter[]> {
  readonly definition: ServerDefinition<..., Routers>
}

export type ServerRoutes<S> = S extends Server<AnySlot, AnySlot, AnySlot, AnySlot, AnySlot, infer R> ? R : never
```

`ServerEnv` / `ServerStores` / … / `AnyServer` 的条件类型同步加第六个 `AnySlot`。只有
`createTestServer` 需要把 `Routers` 带进返回类型（它产出 `api`）；`startServer` /
`generateOpenApi` / `buildApp` 停留在默认的擦除形态，不因客户端而扩泛型。

### 4.3 `operationId` 全定义唯一

客户端的方法名就是 `operationId`；重复会让后注册的路由静默覆盖前一个。`defineServer` 增加
装配期校验（与插件重名同一位置、同一风格）：

```
[server] 重复的 operationId "createTodo"：测试客户端按 operationId 生成方法，必须全定义唯一
```

---

## 5. 示例测试代码

以下按 demo 的真实路由书写（`demo/routes.ts` / `demo/app.test.ts` 的迁移形态）。

```ts
import { describe, expect, it } from 'vitest'

import { createTestServer, TestHttpError } from '../output/index.js'

import { server } from './app.ts'

describe('Todo Demo · 类型化测试客户端', () => {
  it('创建 → 列表 → 完成：请求与响应都从路由定义推出', async () => {
    const ts = await createTestServer(server)
    const api = ts.api

    try {
      const created = await api.createTodo({ body: { title: '写一条 demo 测试' } })
      expect(created.status).toBe(201)
      expect(created.data).toMatchObject({ title: '写一条 demo 测试', done: false })

      // query 的所有字段都可选 → 可以整个省略，也可以只写片段
      const listed = await api.listTodos()
      expect(listed.data.map((todo) => todo.id)).toContain(created.data.id)

      const completed = await api.completeTodo({ params: { id: created.data.id } })
      expect(completed.data.done).toBe(true)

      const removed = await api.removeTodo({ params: { id: created.data.id } })
      expect(removed.data.removed).toBe(true)
    } finally {
      await ts.app.close()
    }
  })

  it('错误契约：UserError 映射成 400，客户端带出 operationId 与原始信封', async () => {
    const ts = await createTestServer(server)
    const api = ts.api

    try {
      await expect(api.createTodo({ body: { title: '' } })).rejects.toMatchObject({
        operationId: 'createTodo',
        status: 400,
        body: { status: 'TODO_TITLE_REQUIRED', message: '待办标题不能为空', data: null },
      })
      await expect(api.createTodo({ body: { title: '' } })).rejects.toBeInstanceOf(TestHttpError)
    } finally {
      await ts.app.close()
    }
  })

  it('信封原文仍可断言；raw() 路由读 body', async () => {
    const ts = await createTestServer(server)
    const api = ts.api

    try {
      const health = await api.getHealth()
      expect(health.body).toMatchObject({ status: 'SUCCESS', message: 'ok' })

      // raw() 不套信封：data 为 undefined，断言看 body
      // （demo 目前没有 raw 路由；形状见 entries.test.ts 的 rawPing）
    } finally {
      await ts.app.close()
    }
  })

  it('类型边界由编译期兜住', async () => {
    const ts = await createTestServer(server)
    const api = ts.api

    try {
      // @ts-expect-error body.title 必填
      await api.createTodo({ body: {} })
      // @ts-expect-error 路径参数名来自路由，拼错即编译错误
      await api.completeTodo({ params: { todoId: crypto.randomUUID() } })
    } finally {
      await ts.app.close()
    }
  })
})
```

纯装配（自定义 env，不经过测试闸门）：

```ts
import { buildApp } from '@taicode/common-server'

it('自定义 env 装配：同一份定义，不 listen', async () => {
  const built = await buildApp(server, {
    env: { ENV: 'test', API_PORT: '0', LOG_LEVEL: 'silent', DATABASE_URL: '', APP_GREETING: 'hello' },
  })

  try {
    const settings = await built.app.inject({ method: 'GET', url: '/settings' })
    expect((settings.json() as { data: { greeting: string } }).data.greeting).toBe('hello')
    expect(built.app.server.listening).toBe(false)
  } finally {
    await built.app.close()
  }
})
```

需要重置时仍是 `createTestServer` 的 `reset()` / `reprovision()`；`buildApp` 没有对应方法。

---

## 6. 与 T1 的关系

| T1 已裁定的原则 | 本提案如何保持 |
|---|---|
| `createTestServer` 是**唯一**测试入口 | 不变。`buildApp` 不提供 `reset` / `clean` / `reprovision`，没有破坏性能力；要清数据只能回到 `createTestServer` |
| 不提供槽位覆盖参数 | 不变。客户端**只读** `definition.routes`，连 `app` 都不改；替换叶子仍靠组合定义 |
| env 结算在框架内部、顺序即安全 | 不变。`prepareTestEnvironment()` 仍不导出；`buildApp` 接收**已结算的 env 快照**，不加载文件、不做派生、不写 `process.env` |
| 装配只有一条路径 | 强化。抽出 `assembleApp()`，`startServer` / `createTestServer` / `buildApp` 共用；顺序逐行不变 |
| `reprovision()` 是唯一重置路径 | 不变 |
| `TestServer` 不外漏装配期产物 | 不变。`BuiltApp` 只是既有公开字段；`api` 由测试入口在装配结果上追加，`registry` 仍活在 `assembleApp` 闭包里 |

T1 的「三个入口消费同一份定义」在本文变成四个：`startServer` / `createTestServer` /
`generateOpenApi` / `buildApp`。定义仍然纯：多出来的入口只改变 env 来源与是否 `listen`。

---

## 7. 边界（明确不做）

| 项 | 理由 |
|---|---|
| 覆盖某个单元 / 路由 / 插件的工厂 | T1 已裁定：覆盖一开，装配就不再证明生产接线 |
| 单独导出的 `createTestClient(server, app)` | 装配已经同时持有定义与实例；外部工厂要多传一遍 `server`，而且两个参数能配错（§1.1） |
| `buildApp` 产出 `api` | `buildApp` 只做结构初始化、组装与检查（§2.3）；类型化客户端是测试入口的便利面，不属于纯装配结果 |
| 把客户端方法直接摊在 `TestServer` 上 | `operationId` 与 `reset` / `app` 等字段可能撞名；`api` 命名空间把派生面与实例面分开 |
| 自动 `reset()` / 自动断言信封 | T1 §11：重置由用例显式调用（且不作为 `beforeEach` 默认动作），断言交给显式测试，不做语法糖 |
| `client.call('operationId', …)` 字符串入口 | 动态字符串会让方法名退化成 `string`，类型安全全部丢失；要动态就用 `app.inject()` |
| 按 OpenAPI 生成客户端代码 | 构建链多一步、产物要版本对齐；类型从 `defineRouter` 直接推即可，无需中间文档 |
| query 的嵌套对象序列化 | 只支持标量与数组；其它形状抛使用错误，不猜测 Fastify 的 parser 配置 |
| `buildApp` 里 `listen` / 信号 / 优雅关闭 | 那是 `startServer`；`buildApp` 的价值就是「只装配」 |
| `raw()` 路由的类型化返回 | handler 的返回联合在编译期保留不到 `Router` 上；`data` 给 `undefined`，断言用 `body`（文档明写） |
| 真实端口 / 网络请求的测试客户端 | `inject()` 覆盖完整请求链路，且不需要端口生命周期；真实端口归各仓 harness |
| 认证辅助（`signIn()` 等） | 与本文无关；按 T1 §6 的裁定走真实登录路由 |

---

## 8. 验收

**类型**

1. `pnpm --filter @taicode/common-server typecheck` 通过；`defineRouter` 返回值保留
   `operationId` / `request` / `response` 的具体类型（用 `@ts-expect-error` 反证）。
2. `defineServer` 的 routes 元组不被拍平：`ServerRoutes<typeof server>` 是具体路由联合。
3. 既有写法（`Router<[unit]>`、`AnyRouter`、五个泛型参数的 `Server`）无需改动即可编译。

**运行期**（新增 `core/test-support/client.test.ts`）

4. `createTestServer(...).api` 由测试入口在装配完成后产出，与 `ts.app` 是同一实例；`buildApp(...)` 的返回值**没有** `api`。无段 / 可选 query / 必填 body / 路径参数四类调用形状正确。
5. 路径参数缺省、query 非标量 → 抛使用错误且**不发请求**。
6. 非 2xx 抛 `TestHttpError`，`status` / `body` / `operationId` 与信封一致；3xx 正常返回。
7. `raw()` 路由：`status` / `body` 正确，`data` 为 `undefined`。
8. `headers` 透传（同一条路由带与不带 header，请求侧可见）。
9. 重复 `operationId` 在 `defineServer` 即报错。

**闸门**

10. demo 删除 `TEST_DATABASE_URL` 后，全部用例通过；`env.DATABASE_URL` 为 `''`。
11. 仍保留：`ENV` 非 `development` / `test` 时 `createTestServer` / `reset()` 拒绝执行。
12. 有 `DATABASE_URL` 时派生与 `_test` schema 闸门行为不变（`entries.test.ts:252-266` 原样通过）。

**回归**

13. demo 的普通 `inject` 用例与插件、`refreshConfig` 用例全部保留并通过（客户端不是替代品，
    只是常见路径的收窄）。

---

## 9. 落地顺序（每步独立可提交）

| 步 | 内容 | 波及 |
|---|---|---|
| 1 | `prepareTestDatabase` → `prepareTestEnvironment`，无 URL 即不结算；demo 删除伪造连接串 | `environment.ts`、`test-server.ts`、`demo/vitest.config.ts` |
| 2 | `Router` 四泛型 + `Server` 第六泛型（`Routers`）+ `ServerRoutes` + `operationId` 唯一校验 | `router.ts`、`server.ts`、`entries.ts`、`test-server.ts` 的类型签名 |
| 3 | 抽 `assembleApp()`；`startServer` / `createTestServer` 改为复用；新增公开 `buildApp` | 新 `core/build-app.ts`、`entries.ts`、`test-server.ts`、`index.ts` |
| 4 | 类型化客户端：`createTestServer` 在装配结果上追加 `api`，导出 `TestClient` / `TestHttpError` 等类型 + 测试 | 新 `core/test-support/client.ts`、`boot/modules.ts`、`test-server.ts`、`index.ts` |
| 5 | demo 测试迁移一段到客户端写法（其余保留 `inject` 作对照）；文档同步（`design.md` §7.4、T1 入口表） | `demo/app.test.ts`、`design.md` |

第 1 步单独就消除了 demo 的伪造连接串；第 2 步是纯类型改动，可用现有测试兜住；第 4 步依赖
第 2、3 步（客户端挂在装配产物上，且要路由元组才能推类型）；第 5 步只改文档与示例，不动框架行为。
