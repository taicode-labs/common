# API 契约规范

> 状态：现行规范。Common 的 OpenAPI 结构校验已实现；业务语义仍由项目级契约测试验收。本文定义 `@taicode/common-server` 服务的接口形状、OpenAPI 验收链路和 common / 项目的职责边界。动作命名与授权范围见 [`operation-id.md`](./operation-id.md)，源码是机械规则的最终依据。

接口变更的 `MAJOR` / `MINOR` / `PATCH` 判定、同大版本双向兼容要求和服务发布通道见[版本与接口兼容规范](./versioning-and-compatibility.md)。

## 1. OpenAPI 是唯一接口契约

服务端通过 `defineRouter` 声明的路由，经 `generateOpenApi(server)` 生成完整 OpenAPI。OpenAPI 同时是：

- 权限目录的来源；
- 生成客户端 SDK 的唯一输入；
- 构建期与测试期契约验收的对象。

不要再维护手写的接口清单、前端 DTO 映射或第二套请求方法表。路由、permission catalog 和客户端发生漂移时，应修改服务端 schema 并重新生成，而不是在消费方补兼容。

## 2. common 自动校验什么

服务启动和权限注册会执行 `assertPermissionOpenApi`。当前可稳定机械化判断的契约由 common 自动阻断：

- OpenAPI 身份：非空 kebab-case `x-service`、非空 `info.version`、至少一个 HTTP operation；
- 每条路由的 `operationId`、`summary`、`description`、`tags`、`x-roles`；
- `operationId` 的 camelCase、唯一性、scope / owner / resource 命名规则；
- 动作词与 path 最后一个静态 action 段一致；
- path 参数位于 action 之后、连续排列、不得使用裸 `{id}`，并声明为 `required: true`；
- 响应至少声明一个状态且每个状态带 `description`；凡使用参数、请求体、媒体类型或响应内容，必须声明实际 schema 对象，不能只写名称。

common 不自动判断业务语义是否正确，例如：

- 某条 `list` 是否真的只是固定集合；
- `filter` 的字段是否符合业务；
- 一个删除接口应返回 `boolean` 还是删除结果 DTO；
- 两个聚合数据应该合并还是拆分；
- 一个自定义动作词是否比标准动作更准确。

这些规则中可跨项目稳定执行的，由项目级契约测试补齐；无法脱离业务语义判断的，由接口评审负责。

## 3. HTTP 与路由

### 3.1 方法

业务接口默认全部使用 `POST`。框架内置端点是固定例外：

```text
GET /
GET /health
GET /system/openapi
GET /system/health
GET /system/info
```

不使用 GET query 承载业务过滤条件，也不使用 PUT / PATCH / DELETE 表示业务动作。这样鉴权、参数编码、审计和生成客户端只维护一套调用方式。

### 3.2 动作与 path

`operationId` 的动作词必须与 path 最后一个静态段一致：

```text
listCassette             -> /cassette/list
queryTestRun             -> /test/run/query
getAnyUserProfile        -> /user/profile/get/:userId
importCassette           -> /cassette/import
refreshDataset           -> /dataset/refresh
runTestTask              -> /test/task/run/:taskId
cancelTestRun            -> /test/run/cancel/:runId
```

前三条优先使用 common 标准动作；后四条是合法领域动作。标准动作表是推荐词表，不是硬白名单。领域动作只要语义准确、稳定、可审计即可保留，不能为了套标准词把业务命令改成更宽泛的动作。

禁止：

- 使用 `do`、`manage`、`operation`、`process` 等泛词；
- 为同一语义保留 `import` / `ingest` 等同义动作；
- 把动作写进请求体，而 path 最后一段只是资源名；
- 使用 `batch<Action>` 或 `batch-*` path。

### 3.3 path 参数

- path 参数只能紧跟在最后一个静态 action 段之后。
- 参数必须使用完整资源名，例如 `{userId}`、`{organizationId}`、`{eventId}`，禁止 `{id}`。
- 多个参数按 owner → 子资源顺序排列。
- 目标 ID 不放进请求体来规避 path 规则。

## 4. 请求与响应

### 4.1 统一信封

路由的 `response` 只声明业务 `data`；框架统一封装成功响应。错误响应的 `data` 固定为 `null`。不要在路由 schema 中手写第二层 `{ status, message, data }`。

### 4.2 `list`

`list` 表示当前上下文中的固定集合：

- 不接受业务请求体；
- 不接受 `filter` / `paging` / `sort` query 参数；
- `data` 严格为 `{ total, list }`，使用 `createListResultSchema`。

不得写成：

```ts
// 错误：破坏标准集合契约，也不利于客户端复用
createListResultSchema(CassetteSummarySchema).extend({ stats })
```

列表页面还需要统计、趋势或配置状态时，增加独立的 `get` 接口，例如：

```text
listCassette     -> /cassette/list
getCassetteStats -> /cassette/stats/get
```

### 4.3 `query`

标准分页查询使用 `createQueryParamsSchema` 与 `createQueryResultSchema`：

- 请求体使用 `{ filter, paging, sort }`；`sort` 是否可省略由 schema 选项明确声明；
- `data` 严格为 `{ total, list }`；
- 不允许在返回对象上追加趋势、总计卡片或配置元数据。

数据量过大、无法承担精确 `count` 时使用游标分页：

- 请求使用 `createCursorQueryParamsSchema`，返回使用 `createCursorQueryResultSchema`；
- `data` 严格为 `{ list, next }`，不得夹带 `total`、`hasMore`、`cursor` 或聚合块；
- `next: null` 表示已到底，客户端不得解析游标内容；
- Web 呈现固定为“加载更多”，不能伪装成页码分页。

时间范围查询和统计查询仍是动作 `query`，分别使用 `rangeQuery*`、`statisticQuery*` 专用工厂；它们的专用结果结构同样不能临时夹带无关业务聚合。

### 4.4 其他动作

- `get` 返回一个明确资源或一个边界清晰的聚合快照；不要用 `get` 返回标准分页集合。
- `map` 接收有序 key / ID 数组，返回等长、同序数组；缺失项默认 `null`。
- `delete` 用 pathParams 定位目标，不使用业务请求体。没有继续回显需求时返回 `boolean`；确需返回业务结果时必须在契约中声明稳定 DTO，不能返回随意的混合对象。
- `create` / `update` / `upsert` / `save` 默认返回保存后的资源；只写一次的敏感凭据除外。
- 领域动作使用明确的请求和结果 DTO，但不能借此改变 `list` / `query` / `map` 的基础契约。

## 5. 构建期阻断

OpenAPI 生成脚本必须先生成、再校验、最后写文件：

```ts
import { generateOpenApi } from '@taicode/common-server'
import { assertPermissionOpenApi } from '@taicode/common-server/core'

const spec = await generateOpenApi(server)
assertPermissionOpenApi(spec)
await writeOpenApi(spec)
```

`assertPermissionOpenApi` 失败时构建必须失败。不要把契约错误留到服务启动或部署后才发现。

## 6. 项目级契约测试

项目需要保留一份机械契约测试，直接审计 `generateOpenApi(server)` 的结果；不要通过真实 HTTP 启动服务再猜 schema。最小入口：

```ts
import { generateOpenApi } from '@taicode/common-server'
import { validatePermissionOpenApi } from '@taicode/common-server/core'

beforeAll(async () => {
  spec = await generateOpenApi(server)
})

it('满足 common OpenAPI 契约', () => {
  expect(validatePermissionOpenApi(spec)).toEqual([])
})
```

在此基础上，至少检查以下项目约束：

- 除五个框架端点外，所有业务接口只使用 `POST`；
- `list` 没有业务请求体、筛选 query 和额外返回字段；
- 标准分页 `query` 严格返回 `{ total, list }`，游标查询严格返回 `{ list, next }`；
- 所有 `operationId` 的动作与 path action 一致，领域动作没有被误写成同义动作；
- path 参数完整命名、非裸 `id`，且位于 action 之后；
- `map` 的输入输出约定、领域命令的返回 DTO 与错误码均有明确 schema。

审计失败时修改路由或 schema，不通过白名单跳过。只有框架固定端点可以豁免业务动作规则。

## 7. 错误边界

- 业务错误统一通过 `UserError.define` 建立目录，系统错误统一通过 `SystemError.define` 建立目录。
- service、store、client 对外边界的异常必须翻译成稳定错误类型与错误码，禁止裸抛普通 `Error`。
- 下游 HTTP / SDK 错误在 client 翻译；数据库错误在 store 翻译；业务校验与状态冲突在 service 翻译。
- 框架按 `UserError` / `SystemError` 类型映射状态码，不按具体业务错误码逐个判断。
