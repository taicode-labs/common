# API 契约设计

本文是跨项目的 API 设计规范。具体业务资源、权限模型和领域词汇由实施项目定义，但不能替代本文的契约原则；目标项目代码用于确认实现与调用方变更范围，不要因为示例名称相似就套用另一个项目的业务语义。

## 生成链路

采用 OpenAPI 或等价契约生成链路的项目通常按以下方式同步：

```text
Fastify router + Zod schema
  -> Swagger/OpenAPI
  -> server/build/openapi-gen.ts
  -> web/build/openapi.json
  -> web/build/api-gen.ts
  -> web/source/clients/<service>
```

修改后端路由、请求 schema、响应 schema 或 `operationId` 后，重新生成契约和客户端，再运行生成物相关检查。

## operationId 设计

当 `operationId` 同时用于 OpenAPI、SDK 方法名、权限标识或审计关联时，优先保证顺序稳定、可机械检查。完整规范见 [`operation-id.md`](../../../../product/features/operation-id.md)。固定结构是：

```text
<ActionFamily><SelectScope?><OwnerType?><ResourceSingular><Qualifier?>
```

- `SelectScope`：`Self` / `Any` / `Shared` / `Inherited`，一个 ID 最多出现一个。
- `OwnerType`：`User` / `Organization` / `System`，一个 ID 最多出现一个；资源归属唯一或命名空间无歧义时可省略。
- `ResourceSingular` 永远使用单数，集合语义由 `list`、`query`、`search` 或 `map` 表达。
- 明确某一个用户或组织时不加 `SelectScope`，直接使用 `OwnerType`，例如 `listUserSetting`、`getUserProfile`。
- `CurrentUser` / `SpecifyUser` / `SpecifiedUser` / `ForUser` / `Me` / `Target` / `All` / `Delegated` / `SharedOut` 均不再使用。
- `Any` 表示当前授权边界内任意匹配的资源，不表示一次操作全部资源，也不表示绕过权限。
- 命名不能代替真实的认证、网络和授权边界。

动作家族应对应真实行为，并同时约束请求与 `data` 的基础形状。标准动作包括 `create` / `get` / `list` / `query` / `search` / `map` / `update` / `upsert` / `save` / `delete` / `set` / `enable` / `disable` / `toggle` / `read` / `preview` / `render` / `apply` / `verify` / `check` / `consume` / `bind` / `unbind` / `revoke` / `add` / `remove` / `move` / `leave` / `trigger` / `send` / `register` / `clean` / `setup` / `test`，以及认证流程动作。完整语义、请求 schema 和返回 `data` 约定见 [`operation-id.md`](../../../../product/features/operation-id.md)。

- `list` 返回当前上下文中的固定集合，不提供分页、业务过滤或用户排序，返回 `data` 使用 `listResultSchema`。
- `query` 表达分页、过滤、排序或时间范围检索，标准分页请求使用 `queryParamsSchema`，返回 `data` 使用 `queryResultSchema`。
- `search` 以关键词为中心，请求使用 `fuzzQueryParamsSchema`，返回 `data` 使用 `queryResultSchema` 或 `fuzzQueryResultSchema`。
- `map` 按有序 key/ID 数组逐项映射资源，返回数组必须与输入等长、同序，缺失项默认使用 `null`；不要使用 `batchGet`。
- `get` 无副作用地读取单个资源或单个聚合快照，直接返回单项 schema。
- `verify` 校验但不消费一次性资源；验证并消费使用 `consume`。
- `toggle` 只用于没有在 body 中明确传入目标状态的切换；明确设置 `enabled` 时使用 `set` 或 `update`。

`batch<Action>` 暂不提供。批量读取使用 `map`；批量写入先拆成明确的业务动作，不要只把资源改成复数，也不要发明通用 `batch` 动作。

## path 设计

path 表达资源定位、层级和参数关系；`operationId` 表达动作、范围和授权语义。两者应相互印证，但不要求逐字相同。资源层级、动态参数和用户范围必须能被读者理解。

通用结构：

```text
/<resource>/<action>
/<resource>/<action>/<resourceId>
/<ownerResource>/<childResource>/<action>/<ownerId>/<childId>
```

- 不要用 `/all`、`/any`、`/self` 这类伪资源段表达授权范围；`Self`、`Any` 由 operationId、action 和鉴权上下文共同表达。
- `Shared` / `Inherited` 可以使用关系命名空间：`/shared/<owner-type>/<resource>/<action>`、`/inherited/<owner-type>/<resource>/<action>`。
- 当前认证主体或当前上下文主体不写 owner-id；明确某一个主体时，把 owner-id 放在 action 后面，例如 `/user/setting/list/:userId`、`/organization/setting/list/:organizationId`。
- `Any` 表示跨主体受权查询，不使用 `/any` 路径前缀，也不伪造目标 ID；使用 `query` action，实际过滤条件放在 query/body 中。
- 单个子资源把 owner-id 和子资源 id 按 owner → 子资源顺序放在 action 后面，例如 `/organization/event/get/:organizationId/:eventId`。
- `operationId` 的动作家族与 path 的 action segment 保持一致，例如 `listSelfUserSetting` 对应 `/user/setting/list`、`queryAnyUserSetting` 对应 `/user/setting/query`、`mapUserProfile` 对应 `/user/profile/map`、`signUp` 对应 `/sign-up`。
- 资源和动作使用 `kebab-case`，路径段不使用 `camelCase`。
- 动态参数使用完整资源名，例如 `:userId`、`:roleId`、`:apiKeyId`，不要使用无法判断类型的 `:id`。
- action 前的资源层级保持稳定，便于 Nginx、网关和鉴权中间件按固定前缀分流；不要把 ID 插到资源段和 action 中间。
- action 后的 pathParams 按归属顺序排列，例如 `:userId/:resourceId`。
- 过滤、排序和分页放在 query/body，不把条件拼进 path。
- `get` 适合单资源；`list`/`query`/`search` 适合集合；动作型 path 适合认证、验证和明确的领域动作。

指定主体或子资源时优先采用：

```text
/<owner-resource>/<resource>/<action>/:<owner-id>
/<owner-resource>/<child-resource>/<action>/:<owner-id>/:<child-id>
```

例如 `/user/setting/list/:userId`、`/organization/event/get/:organizationId/:eventId`。

`Self` / `Any` / `Shared` / `Inherited` 的范围语义必须与鉴权逻辑一致。明确主体时直接使用 `OwnerType`；`Self` 表示当前认证主体。跨用户分页查询可由过滤条件和权限决定范围。`operationId` 的作用域命名与 path 设计分开评审。

需要显式命名空间时，管理聚合能力可使用 `/manage/<resource>`，公开能力可使用 `/public/<resource>`，内部能力可使用 `/internal/<resource>`。这些前缀只表达接口定位，不能替代权限检查；普通资源 CRUD 不应仅因调用者具有管理员角色就全部放入管理域。认证、验证码、权限验证、状态转换等非 CRUD 行为可以保留动作 path，但动作名称必须与真实副作用一致。

## HTTP 方法与行为

- 产品 API 默认统一使用 `POST`。读取单资源、列表、分页查询、创建、更新、删除、状态设置和领域动作都通过 path 与 `operationId` 表达行为，不根据 CRUD 语义切换 HTTP 方法。
- `GET` 仅用于调用协议明确要求浏览器、平台或外部系统直接发起 GET 的特殊入口，例如服务根信息、负载均衡或编排平台健康探针、OAuth 跳转与回调、需要浏览器直接访问的重定向链接。GET 必须无 request body，并保持可安全重复调用；OAuth callback 等协议流程即使产生业务副作用，也必须依赖一次性 code、state 或等价重放保护。
- 同一能力如果同时服务平台和产品调用，可以提供独立入口：平台探针使用 `GET /health`，受产品契约管理的健康检查仍使用 POST action path。两者可以复用 service，但 schema、认证、超时和可观测性应按调用方分别定义。
- 不新增 `PUT`、`PATCH` 或 `DELETE` 产品路由来表达普通 CRUD。修改存量非 POST 业务路由时，评估并同步升级全部内部调用方；迁移完成后删除旧方法和旧入口，不保留 legacy route。
- 外部 webhook、对象存储回调、支付回调或第三方协议若强制指定方法，可以按协议例外处理，并在路由旁记录协议来源、签名校验、重放保护和响应时限。
- 创建接口应说明重复请求策略；支付、票据、任务提交等高风险写操作应设计幂等键或等价机制。
- 查询、分页和排序字段必须进入 schema，默认值和上限属于公开契约。

## 请求、响应与错误

- path、query、headers、body 和 response 都应由结构化 schema 描述。
- 响应只暴露调用方需要的字段；敏感字段不能依靠前端隐藏。
- 错误响应保持稳定的机器可读 code，消息用于人类理解，不让调用方解析自然语言。
- 列表响应明确 items、分页游标/页码和总数语义；不要让同一字段在不同接口表示不同单位或时间格式。
- 日期时间、金额、枚举、可空值和缺省值要在契约中明确，避免依赖实现语言的隐式转换。

## 内部契约升级

path、`operationId`、SDK 方法名、权限标识和响应结构变更时，先搜索全部内部调用方，再在同一工作项中同步修改 router/schema、OpenAPI、生成 client、前端或服务调用、权限配置、测试和监控。生成完成并通过验证后直接删除旧 path、旧方法名、旧字段和旧权限标识，不默认保留 legacy route、兼容字段、别名或双 handler。

只有存在仓库控制范围之外的调用方、第三方协议、无法同步发布的独立系统，或生产部署无法做到原子切换时，才允许短期兼容入口。例外必须记录具体调用方、负责人、截止日期、观测方式和删除条件；新旧入口复用同一 service 和权限事实，禁止演变为长期双实现。

## 变更检查

- OpenAPI 中 `operationId` 必须唯一。
- 生成 client 不手改，修改源 schema/router 后重新生成。
- 权限绑定、前端权限检查、审计历史和 SDK 调用都要评估影响。
- 契约重命名后搜索并清除旧 path、旧 operationId、旧 SDK 方法和旧权限事实。

## 设计决策顺序

设计新接口时按以下顺序作决定，避免先写 path 再被动补权限和数据语义：

1. **定义资源和所有权**：说明资源代表什么、唯一键是什么、是否属于用户/组织/租户，以及调用方能看到的边界。
2. **区分读取集合与单资源**：明确返回一个资源还是一组资源；如果是集合，定义过滤、排序、分页、稳定顺序和总数语义。
3. **定义状态转换**：区分创建、部分更新、幂等设置和领域动作。需要状态机时列出允许的前置状态、目标状态和重复调用结果。
4. **定义授权决策点**：先确定主体、资源、动作和范围，再决定 route 层检查还是 service 层检查；service 不能因为被内部调用就默认跳过授权边界。
5. **定义错误和可观测字段**：为参数错误、未认证、无权限、资源不存在、冲突、限流、依赖失败和未知错误确定稳定 code、HTTP status、日志等级与 request id。
6. **最后命名和生成**：根据前述语义确定 `operationId`、path、HTTP method 和 schema，再生成 OpenAPI 与 client。

## 资源建模规则

- 一个 endpoint 只应有一个主要业务意图。不要用一个“万能查询”接口同时承载详情、搜索、导出和统计。
- 资源标识必须在边界处校验格式和归属。不能只通过数据库查询结果为空来代替参数校验。
- 父子 path 表达强归属关系；如果子资源可以脱离父资源独立定位，应提供稳定的顶层定位方式，避免层级过深。
- “当前用户”是调用上下文，不是 path 中的伪造用户 id。指定用户 path 必须在授权检查中验证调用者是否有权访问该用户。
- 跨范围查询必须显式限制可见字段、最大窗口和排序字段。禁止通过改变 query 参数名称绕过默认数据范围。
- 导入、导出、异步任务和批量操作应显式表达任务生命周期，不把长时间工作伪装成普通同步 CRUD。

## 查询与分页

查询契约至少要明确：

| 项目 | 必须说明 |
| --- | --- |
| 过滤 | 每个字段的比较方式、大小写、空值和组合关系 |
| 排序 | 默认排序、允许字段、同值时的稳定 tie-breaker |
| 分页 | cursor 或 page/size，最大 size，越界行为 |
| 总数 | 是否返回、计算口径、是否允许近似或延迟 |
| 时间 | 时区、闭区间/开区间、日期与时间戳格式 |
| 权限 | 过滤前授权还是逐项过滤，以及结果是否可能因权限变化而漂移 |

优先使用能保持稳定顺序的 cursor 分页处理可变化数据集。page/size 适合结果规模受控且允许页间漂移的场景。无论哪种方式，都要测试空集合、最后一页、重复记录、删除记录和边界 size。

当数据量庞大到精确 `count` 本身不可接受时，使用 `cursorQueryParamsSchema` + `cursorQueryResultSchema`：请求为 `{ filter, paging: { size, cursor? }, sort? }`，返回为 `{ list, next }`。`next` 本身就是下一批游标，`next: null` 表示到底；不额外返回 `hasMore` 之类的重复字段。服务端必须以稳定排序和唯一 tie-breaker 生成游标，分页切片统一走 `queryCursorPage`（内部 `LIMIT size + 1` 探测，业务不要自己多取或多算），前端固定使用“加载更多”，不得显示页码或总数。

## 写操作、幂等和并发

- 创建资源应说明重复请求是返回已有资源、返回冲突，还是创建多个资源；高风险操作使用幂等键并定义键的有效期和作用域。
- `PUT`、`PATCH` 或动作接口涉及并发覆盖时，使用版本号、`If-Match`、更新时间或等价的乐观锁策略，并为冲突返回稳定 code。
- 批量接口说明部分成功策略：全量事务、逐项结果、失败重试和重复执行结果必须在响应中可判断。
- 外部副作用应通过事务内事件、outbox 或项目已有可靠机制协调，不能在数据库事务回滚后留下已发送但未记录的事实。
- 重试策略必须区分客户端超时、服务端 5xx、限流和业务冲突；不要让非幂等请求被通用重试器盲目重放。

## 授权与契约同步

实现一个受保护接口时，逐项确认：

```text
请求身份 -> 资源解析 -> 资源归属 -> 操作权限 -> 字段/状态限制 -> 业务执行 -> 审计
```

授权检查必须发生在任何敏感数据返回或副作用之前。列表接口不能只检查“能访问列表”而不检查每项资源范围；更新接口不能只检查资源存在而跳过归属和字段级限制。若前端以 `operationId` 或能力码驱动显示，后端契约变更必须同时检查导航、路由守卫、按钮和缓存中的旧标识。

## 接口变更实施模板

提交 API 变更前，在变更说明中记录：

```text
资源/动作：
调用主体与数据范围：
operationId：
path + HTTP method：
请求/响应 schema：
错误 code：
幂等与并发策略：
权限、审计和敏感字段影响：
客户端与生成物：
是否存在外部/非同步调用方；若有，过渡截止日期与删除条件：
验证命令与关键用例：
```

只有当实现、OpenAPI、生成 client、调用方和权限事实都完成同步，接口变更才算完成；只改 router 或只改前端调用都不算交付。
