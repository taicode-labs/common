# operationId 规范

> 状态：现行规范。`operationId` 同时承载 OpenAPI 标识、生成 SDK 方法名、权限目录键和审计关联；命名规则由 `@taicode/common-server` 在权限目录注册前机械校验，不合规直接阻断启动。

## 1. 目标

`operationId` 不追求英文句子通顺，而追求：

- 顺序固定，可机械拆分和检查；
- 同一类资源在 account、notice、release 等服务里使用同一套写法；
- 能直接看出操作范围、归属对象和资源，不把授权来源、调用者角色和资源范围混在一起；
- 重命名时能明确定位 OpenAPI、SDK、权限绑定和审计影响。

## 2. 固定格式

```text
<ActionFamily><SelectScope?><OwnerType?><ResourceSingular><Qualifier?>
```

三个维度的含义互相独立：

| 维度 | 作用 | 可选值 |
| --- | --- | --- |
| `SelectScope` | 选择哪一组资源 | `Self` / `Any` / `Shared` / `Inherited` |
| `OwnerType` | 资源归属于哪类主体 | `User` / `Organization` / `System` |
| `ActionFamily` | 本次操作做什么；定义见第 3 节 | `get` / `list` / `query` / `create` / `map` 等 |
| `Resource` | 操作什么资源 | 单数名词 |

规则：

- 一个 `operationId` 最多出现一个 `SelectScope`，最多出现一个 `OwnerType`。
- 两者同时出现时，`SelectScope` 必须在 `OwnerType` 前面，例如 `listSelfUserSetting`。
- `User` / `Organization` 归属必须显式带 `SelectScope`。指定某一个 userId / organizationId 时使用 `Any`，由 pathParams 表达选中了哪一个主体，例如 `listAnyUserSetting`、`getAnyUserProfile`。
- 动作家族必须位于 `SelectScope` / `OwnerType` / `Resource` 之前；供应商认证等既有流程允许 `emailSignIn` 这类表示方式，但前置词必须来自 path 的稳定命名空间。
- `Resource` 永远使用单数；集合语义由 `list` / `query` / `search` / `map` 等动作表达。
- `Qualifier` 只能补足同一资源的语义，例如 `Profile`、`Status`、`History`，不能重新引入另一个范围。
- `query` 是合法动作：它表示“在当前选择范围内过滤、分页、搜索”，不表示范围词。`querySelfUserMessage`、`queryAnyUserEvent`、`queryAnyUserContact` 都是标准写法。
- `list` 用于固定集合或不需要过滤语义的列表；`query` 用于带过滤、分页、搜索条件的集合检索。
- `operationId` 必须是以小写字母开头的 ASCII camelCase。

标准 `operationId` 示例：

```text
listSelfUserSetting
querySelfUserSetting
listAnyUserSetting
queryAnyUserSetting
mapAnyUserProfile
listSharedUserSetting
listInheritedUserSetting

listSelfOrganizationSetting
queryAnyOrganizationSetting
listSharedOrganizationSetting
listInheritedOrganizationSetting
listAnyOrganizationSetting

getSelfUserProfile
getAnyUserProfile
listSystemTemplate
getSystemInfo
```

### 2.1 `Self` 与 `Any` 的调用边界

- `Self` 用于当前登录用户直接使用的自服务能力，例如个人资料、自己的 API Key、自己的安全绑定。`SelfUser` 不接受目标 `userId`，主体始终来自认证上下文。
- `Any` 用于管理端、运营端或服务间的受权管理能力，例如管理员查看或修改指定用户。目标可以由 pathParams、query 或 body 选择，但授权范围仍受调用者权限约束。
- 同一个资源可以同时提供 `Self` 和 `Any` 两套接口，它们必须是独立 path、独立 `operationId` 和独立权限键。例如 `getSelfUserProfile` 与 `getAnyUserProfile`、`createSelfUserApiKey` 与 `createAnyUserApiKey`。
- `Any` 不是“全部资源”，也不是“跳过权限校验”；它只表示调用者可以在授权边界内选择任意匹配资源。
- 如果 path 已经用 `:{userId}` / `{userId}` 指定目标用户，接口属于管理语义，必须使用 `AnyUser`，不得使用 `SelfUser`。

### 2.2 前端权限键

Web 端的权限键固定为 `service:operationId`，例如 `account:queryAnyUser`。`operationId`
只在所属 service 内唯一，不同服务可能有同名操作，因此前端不能只写 `queryAnyUser` 判断。
`AuthPermission` 快照必须同时保留 `service` 与 `operationId`；`allows()`、
`authorize()`、`PermissionGuard` 和菜单 `access` 都使用完整的 `OperationKey`。

`auth.hasManagePermission` 只回答“是否展示管理后台入口”，默认按权限快照里任意一个
`effect === 'Allow'` 且 `operationId` 含独立 `Any` 段的操作推断；它不替代具体接口或按钮
的精确权限检查，也不表示用户拥有管理端全部操作。

## 3. 动作语义与基础契约

动作词不是 scope，也不负责表达“谁有权访问”。它只回答“这次调用要做什么”，并同时约定请求参数和 `data` 的基础形状。`Self` / `Any` / `Shared` / `Inherited` 只改变资源选择范围，不能改变动作语义。

所有成功响应仍由框架统一封装为：

```ts
{
  status: 'SUCCESS',
  message: 'ok',
  data: unknown
}
```

所有错误的 `data` 固定为 `null`。下表中的“返回 `data`”只描述信封里的 `data`，不重复描述 `status` 和 `message`。

### 3.1 标准动作

下表是推荐的公共动作词表，不是封闭白名单。标准动作的语义能够准确描述接口时优先使用；领域动作能更准确地表达业务命令时，按 §3.1.1 扩展，不要为了让名称“看起来标准”而硬映射到含义更宽的标准动作。

| 动作家族 | 准确语义 | 请求基础结构 | 返回 `data` 基础结构 | path action | 标准示例 |
| --- | --- | --- | --- | --- | --- |
| `create` | 创建一个新资源；调用方不指定资源主键，由服务端生成 | body 为创建 DTO；必要时带 owner/context pathParams | 创建后的资源，或仅创建时返回一次的凭据 DTO | `create` | `createAnyUser`、`createSelfUserApiKey` |
| `get` | 无副作用地读取一个明确资源或一个明确聚合快照 | pathParams/query 定位目标；不使用分页和列表过滤 | 单个资源或单个聚合对象 | `get` | `getSelfUserProfile`、`getDashboardOverview` |
| `list` | 返回当前上下文中的固定集合；不分页、不提供业务过滤和用户排序 | 只允许 owner/context pathParams；不接受 `filter` / `paging` / `sort` | `{ total, list }`，使用 `createListResultSchema` | `list` | `listSelfUserApiKey`、`listAnyUserSetting` |
| `query` | 在当前选择范围内按条件检索、分页或排序 | 标准分页查询使用 `createQueryParamsSchema`：`{ filter, paging, sort }` | `{ total, list }`，使用 `createQueryResultSchema` | `query` | `querySelfUserMessage`、`queryAnyUserEvent` |
| `search` | 以关键词为中心的模糊检索；关键词是主要输入 | 使用 `createFuzzyQueryParamsSchema`，通常为 `{ filter: string, paging, sort? }` | `{ total, list }`，使用 `createFuzzyQueryResultSchema` 或等价的 `createQueryResultSchema` | `search` | `searchAnyUser` |
| `map` | 按一组明确的 key/ID 逐项映射资源；纯读取，不做过滤、分页或搜索 | body 为有序 key/ID 数组；元素类型和最大长度由接口声明 | 数组与输入等长、同序、一一对应；缺失项默认返回 `null`，不使用分页信封 | `map` | `mapAnyUserProfile` |
| `update` | 修改一个已存在资源的部分字段 | pathParams 定位目标；body 为部分更新 DTO | 更新后的资源，或明确的更新结果 DTO | `update` | `updateSelfUserProfile`、`updateEmailTemplate` |
| `upsert` | 以稳定 key 幂等创建或更新一个资源 | 稳定 key 放在 pathParams；body 为可写 DTO | 资源或操作结果 | `upsert` | `upsertSelfUserSetting`、`upsertAnyUserLabel` |
| `save` | 保存一个完整聚合；创建或更新由可选资源 ID 和业务规则决定 | body 为完整可写 DTO，可包含可选 `id` | 保存后的资源 | `save` | `saveTemplateLayout` |
| `delete` | 删除一个明确目标；软删除时返回被删除资源，硬删除可返回布尔值 | pathParams 定位目标；不使用列表过滤 | 被删除资源或 `boolean` | `delete` | `deleteSelfUserApiKey`、`deleteEmailTemplate` |
| `set` | 设置一个明确属性或状态值，而不是提交完整资源 | pathParams 定位目标；body 只包含要设置的值 | 更新后的资源或 `boolean` | `set` | `setSelfUserPassword`、`setAnyUserPassword` |
| `enable` / `disable` / `toggle` | 修改一个明确布尔状态；`toggle` 只用于没有显式目标值时切换状态 | pathParams 或唯一业务 key 定位目标 | 更新后的资源或 `boolean` | `enable` / `disable` / `toggle` | `enableAnyUserApiKey`、`disableEmailProvider`、`toggleSystemConfig` |
| `read` | 执行“标记已读”这类会改变状态、但语义上仍以读取行为为中心的操作 | pathParams 定位目标 | 读取后的资源或阅读结果 | `read` | `readSelfUserMessage`、`readAnyUserEmail` |
| `preview` / `render` | 计算展示结果；`preview` 面向编辑/调试，`render` 面向最终消费者 | 目标 key/pathParams 加上渲染数据 DTO；不产生持久化写入 | 渲染后的标题、正文、内容或结构化展示 DTO | `preview` / `render` | `previewEmailTemplate`、`renderSelfUserMessage` |
| `apply` | 发起一个异步或两阶段流程，例如申请验证码、绑定或票据 | body 描述申请目标和上下文 | 申请结果、挑战信息或流程 DTO | `apply` | `applySelfUserSecurityCode`、`applySelfUserEmailBinding` |
| `verify` / `check` | 校验凭证、验证码、权限、票据或状态；`verify` 不消费一次性资源，`check` 表示只检查 | body 或 pathParams 提供待验证材料 | 判定结果、布尔值或校验上下文 DTO | `verify` / `check` | `verifySelfUserSecurityCode`、`checkCrossAuthTicket` |
| `consume` | 校验并消耗一次性资源，例如验证码、票据或 token | pathParams 定位 owner；body 提供一次性材料 | 消耗结果或业务结果 DTO | `consume` | `consumeAnyUserSecurityCode` |
| `bind` / `unbind` | 建立或解除两个资源之间的关系 | pathParams/body 提供双方目标 | 关系结果 DTO 或 `boolean` | `bind` / `unbind` | `bindAnyOrganizationRole`、`unbindAnyUserPermissionRole` |
| `add` / `remove` / `move` / `leave` | 对成员、树节点或组织关系执行明确的领域命令 | pathParams/body 提供目标与位置 | 更新后的关系、资源或 `boolean` | `add` / `remove` / `move` / `leave` | `addAnyOrganizationMember`、`moveAnyOrganization` |
| `revoke` | 撤销授权、票据或凭据；目标在撤销后不再有效 | pathParams/body 定位要撤销的目标 | 撤销结果 DTO 或 `boolean` | `revoke` | `revokeAnyUserPermissionRole` |
| `trigger` / `send` | 触发事件或发起发送；动作重点是产生副作用 | pathParams 定位事件分类；body 为事件/发送 DTO | 新事件、发送结果或发送记录 DTO | `trigger` / `send` | `triggerSelfUserEvent`、`sendUserMessage` |
| `register` | 注册外部契约或目录资源，并返回注册摘要 | body 为完整注册材料 | 注册结果摘要或已注册资源 | `register` | `registerOpenApi` |
| `clean` | 批量清理历史数据；与删除单个资源区分 | body 描述保留期或清理条件 | 清理结果摘要，例如数量 | `clean` | `cleanPermissionVerifyHistory` |
| `setup` | 初始化系统级数据或首次运行状态 | body 为最小可启动初始化配置 | 初始化结果 DTO | `setup` | `setupSystem` |
| `test` | 显式测试入口；必须清楚标注为测试用途 | body 为测试输入 | 测试结果 DTO 或 `boolean` | `test` | `testSystemNotice` |
| `signUp` / `signIn` / `signOut` / `resetPassword` | 认证流程动作；发起、验证和完成阶段属于同一个动作家族 | body 为认证 DTO；验证阶段可增加验证码/token | 认证会话、挑战信息或 `boolean` | `sign-up` / `sign-in` / `sign-out` / `reset-password` | `signUp`、`emailSignInVerify` |

`batch<Action>` 暂不提供，不允许使用 `batchGet`、`batchUpsert`、`batchSuspend` 这类动作，也不允许使用 `batch-get`、`batch-upsert` 这类 path action。按 key 逐项读取统一使用 `map`；批量写入先拆成明确的业务动作，并在后续规范确认后再设计。

### 3.1.1 领域动作扩展

标准动作表无法准确表达一个稳定、明确的业务命令时，可以使用领域动作。领域动作不受标准动作表白名单限制，但必须满足以下规则：

- 动作词位于 `operationId` 的动作位，并转成 kebab-case 后放在 path 的最后一个静态 action 段，例如 `importCassette -> /cassette/import`、`refreshDataset -> /dataset/refresh`、`runTestTask -> /test/task/run/:taskId`、`cancelTestRun -> /test/run/cancel/:runId`。
- 动作必须语义准确、稳定、可审计，不能使用 `do`、`manage`、`operation`、`process` 等无法说明具体行为的泛词。
- 同一业务概念只保留一个动作词，不能同时用 `import` / `ingest`、`remove` / `discard` 等同义词造成 API 和权限目录漂移。
- 标准动作的语义完全匹配时优先使用标准动作；领域动作与标准动作只是语义相近但不等价时，保留领域动作，不要为了套词表把 `import` 改成语义更宽的 `create`，或把 `cancel` 改成 `delete`。
- 自定义动作不改变请求、返回和错误的基本契约。例如集合读取仍必须满足 `list` / `query` 的结果结构，状态变更仍必须使用统一响应信封和稳定错误类型。

`assertPermissionOpenApi` 会核对 OpenAPI 中动作词与 path 最后一个静态 action 段是否一致；动作语义是否足够准确仍由接口评审和项目级契约测试保证。

`stats`、`health`、`trend`、`overview`、`schema`、`with-content`、`by-key` 是 qualifier，不是动作。动作仍取 `get` / `query` / `list` / `preview`，例如：

```text
getEmailProviderHealth       -> /email/provider/health/get
getDashboardOverview         -> /dashboard/overview/get
getEventClassByKey           -> /event/class/by-key/get/:classKey
queryEmailProviderTrend      -> /email/provider/trend/query
previewEmailTemplateWithContent -> /email/template/preview
```

### 3.2 集合动作与 schema 工厂

集合接口的动作、请求和返回必须成套出现：

| operationId 动作 | 请求工厂 | 返回 `data` 工厂 | 适用场景 |
| --- | --- | --- | --- |
| `list` | 无业务请求体；固定集合不需要 `createListParamsSchema` | `createListResultSchema(item)` | 小型固定集合、字典、当前用户的完整资源集合 |
| `query` | `createQueryParamsSchema(filter, sort?, options?)` | `createQueryResultSchema(item)` | 常规分页、过滤、排序 |
| `query` + `cursor` paging | `createCursorQueryParamsSchema(filter, sort?, options?)` | `createCursorQueryResultSchema(item)` | 数据量庞大、无法承受 `count` 的集合；Web 使用加载更多 |
| `search` | `createFuzzyQueryParamsSchema(keyword, sort?)` | `createFuzzyQueryResultSchema(item)` 或 `createQueryResultSchema(item)` | 关键词模糊检索 |
| `query` + `range` qualifier | `createRangeQueryParamsSchema(filter, sort?)` | `createRangeQueryResultSchema(item)` | 时间范围序列；动作仍是 `query` |
| `query` + `statistic` qualifier | `createStatisticQueryParamsSchema(filter)` | `createStatisticQueryResultSchema(item)` | 按分钟/小时/天等粒度聚合；动作仍是 `query` |
| `map` | 有序 key/ID 数组，例如 `{ keys: string[] }` | `Array<item \| null>` | 按 key 逐项映射，结果与输入等长、同序 |
| `get` | 只允许定位目标的 pathParams/query | 单个资源 schema | 单个资源或单个聚合快照 |

`createListResultSchema` 和 `createQueryResultSchema` 当前都是 `{ total, list }`。它们的区别不在返回信封，而在契约：

- `list` 的集合由上下文固定，调用方不能改变筛选、分页和排序；
- `query` 的集合由调用方通过 `filter`、`paging`、`sort` 选择，即使某次请求恰好没有实际过滤条件，也不能把标准 query 接口改名为 list；
- 标准 `list` / 分页 `query` 的 `data` 只能包含 `total` 和 `list`，不得通过 `.extend()` 或其他方式夹带 `stats`、`trend`、`config` 等额外同级字段；
- 页面同时需要列表和统计摘要时，拆成独立接口，例如 `listCassette` + `getCassetteStats`、`queryTestRun` + `getTestRunStats`，不要为了一次请求方便而破坏集合接口的稳定形状；
- `range` / `statistic` 变体使用对应的专用结果工厂；同理，不要在这些结果旁边临时追加不相关聚合块。

`createQueryResultSchema` 与 `createCursorQueryResultSchema` 的区别是分页协议本身：

- `createQueryResultSchema` 返回 `{ total, list }`，要求服务端能承担精确 `count`；
- `createCursorQueryResultSchema` 的 `data` 严格为 `{ list, next }`，不提供 `total`，也不得夹带 `hasMore`、`cursor`、统计或趋势；首次请求省略 `cursor`，之后原样回传上一批的 `next`，`next: null` 表示已到底；
- 只有数据量庞大、`count` 本身成为主要成本时才使用游标信封。禁止返回 `total: -1`、`total: null` 或其他哨兵值伪装“分页结果”；
- 游标接口必须使用稳定排序并提供唯一 tie-breaker（例如 `createdTime desc, id desc`）；游标是不透明字符串，客户端不得解析；
- 游标接口的 Web 呈现固定为“加载更多”，不得渲染页码、总页数或“共 N 条”。

时间范围和统计查询是 `query` 的变体，不是新动词。不要发明 `trend`、`stats`、`overview`、`range` 作为第一个动作词；把它们放在资源或 qualifier 上。

### 3.3 非集合动作的返回约定

非集合动作不强行套 `{ total, list }`：

- `get` 返回单个资源或单个聚合对象；
- `create`、`update`、`upsert`、`save` 默认返回变更后的资源；
- `delete`、`set`、`enable`、`disable`、`toggle` 在资源没有继续展示价值时返回 `boolean`；
- `map` 返回数组且与输入等长、同序；缺失项默认用 `null`，不能压缩数组、重排或直接省略，确需其他占位时必须在接口契约中写明；
- `verify`、`check`、`consume`、`apply`、`register`、`clean` 使用自己的结果 DTO，不伪装成列表；
- 认证流程、第三方 OAuth、一次性凭据和供应商统计允许使用领域专用 DTO，但仍必须使用统一响应信封。

### 3.4 禁止和歧义用法

- 禁止用 `list` 承载分页、业务过滤或关键词搜索；改名为 `query` 或 `search`。
- 禁止在不可计数的集合上伪造 `total`；改用 `createCursorQueryParamsSchema` / `createCursorQueryResultSchema`。
- 禁止用 `query` 表示权限校验、健康检查或“检查是否存在”；使用 `verify` / `check` / `get`。
- 禁止用 `get` 执行会改变状态的读取；会写已读时间的操作使用 `read`。
- 禁止用 `update` 表示“设置某个明确值”；使用 `set`。
- 禁止用 `save` 替代所有 `create` / `update` / `upsert`；只有保存完整聚合时才用 `save`。
- 禁止使用 `batch` / `batch<Action>` 和 `batch-*` path action；按 key 逐项读取使用 `map`，并保证输出等长、同序。
- 禁止使用 `do`、`manage`、`operation` 等无法说明业务动作的词。
- 禁止把 `Self` / `Any` / `Shared` / `Inherited` 当作动作语义的一部分来决定接口返回列表还是单项。
- 不要为了语法通顺重排动作、scope、owner 和资源；统一顺序优先于英文句子自然度。

common 当前只机械校验能稳定判定的命名和 path 关系，不根据 OpenAPI 结构反推动作语义。请求/返回是否使用了正确的基础 schema，仍由接口评审和项目级契约测试保证；实施方法见 [`api-contract.md`](./api-contract.md)。

## 4. operationId 与 API path 对照示例

`operationId` 和 API path 是两份独立契约：`operationId` 表达动作、授权范围和归属语义，path 表达资源定位、pathParams 和路由层级。path 不应机械拼接 scope 词，尤其不能使用 `/all/...` 这种读起来像“直接操作系统内全部资源”的结构。

产品 API 默认使用 `POST`。以下是推荐的标准对照关系，用于接口评审和生成契约；common 校验器会同时校验 `operationId` 和已注册 OpenAPI 的 path。

pathParams 规则：

- 用户拥有的资源必须显式放在 `/user/...` 下，例如 `/user/message/query`、`/user/contact/get/:contactId`、`/user/event/trigger/:classKey`。不能因为调用者默认知道自己是谁，就把用户资源写成 `/message/query` 或 `/event/trigger/:classKey`。
- 请求只有一个明确目标主体时，目标主体的 ID 放在 action 后面，例如 `/user/setting/list/:userId`、`/organization/setting/list/:organizationId`。
- 当前认证主体或当前上下文主体不需要伪造 ID；使用不带 owner-id 的上下文路由，例如 `/user/setting/list`、`/organization/setting/list`。
- `Any` 表示跨主体的受权访问，不使用 `/any/...` 前缀。集合检索把实际过滤条件放在 query/body 中；明确操作某一个受权主体时，把真实 owner-id 放在 action 后，例如 `/user/setting/list/:userId`。
- 共享、继承是访问关系集合，可以使用关系命名空间，例如 `/shared/<owner-type>/<resource>/<action>`、`/inherited/<owner-type>/<resource>/<action>`。
- 目标是单个子资源时，所有 ID 按 owner → 子资源顺序放在 action 后面，例如 `/organization/event/get/:organizationId/:eventId`；集合操作不带子资源 ID。
- pathParam 使用完整资源名，例如 `:userId`、`:organizationId`、`:eventId`，不使用 `:id`。
- 过滤、排序、分页条件和跨主体选择条件放在 query/body，不把业务过滤值拼进 path。
- action 前的资源层级保持稳定，便于 Nginx、网关和鉴权中间件按固定前缀分流；不要把 ID 插到资源段和 action 中间。
- action 必须是最后一个静态段，pathParams 只能紧跟在 action 后面。需要补足语义时，把 qualifier 放在 action 前面，例如 `/email/provider/health/get`、`/event/class/by-key/get/:classKey`、`/public/event/trigger/:classKey`。

通用 path 结构：

```text
/<owner-type>/<resource>/<action>                       // Self / 当前上下文
/<owner-type>/<resource>/query                          // Any 集合检索
/<owner-type>/<resource>/<action>                       // Any 单项访问，action 为 get / read / render 等
/<owner-type>/<resource>/<action>/:<owner-type-id>      // 明确一个主体
/<owner-type>/<resource>/<action>/:<owner-type-id>/:<resource-id> // 明确主体和子资源
/<owner-type>/<resource>/<qualifier>/<action>           // 带语义限定
/shared/<owner-type>/<resource>/<action>                // Shared
/inherited/<owner-type>/<resource>/<action>             // Inherited
/system/<resource>/<action>                             // System
```

`Self`、`Any`、`Shared`、`Inherited` 只描述资源选择范围，不决定集合动作必须叫 `list` 还是 `query`。集合动作由请求语义决定：固定集合使用 `list`，需要过滤、分页、搜索时使用 `query`。因此 `querySelfUserMessage`、`listSelfUserSetting`、`queryAnyUserEvent`、`listAnyUserSetting` 都是合法写法。不要为了区分 scope 而把 `/all`、`/any` 放进资源路径。

用户资源：

| operationId | HTTP | API path | 语义 |
| --- | --- | --- | --- |
| `listSelfUserSetting` | `POST` | `/user/setting/list` | 当前用户自己的设置 |
| `querySelfUserSetting` | `POST` | `/user/setting/query` | 过滤、分页或搜索当前用户自己的设置 |
| `listAnyUserSetting` | `POST` | `/user/setting/list/:userId` | 指定用户的设置 |
| `queryAnyUserSetting` | `POST` | `/user/setting/query` | 当前授权范围内任意匹配的用户设置 |
| `mapAnyUserProfile` | `POST` | `/user/profile/map` | 按有序 userId 数组映射用户资料 |
| `listSharedUserSetting` | `POST` | `/shared/user/setting/list` | 分享给当前用户的用户设置 |
| `listInheritedUserSetting` | `POST` | `/inherited/user/setting/list` | 当前用户继承得到的用户设置 |
| `getSelfUserProfile` | `POST` | `/user/profile/get` | 当前用户自己的资料 |
| `getAnyUserProfile` | `POST` | `/user/profile/get/:userId` | 指定用户的资料 |

组织资源：

| operationId | HTTP | API path | 语义 |
| --- | --- | --- | --- |
| `listSelfOrganizationSetting` | `POST` | `/organization/setting/list` | 当前上下文组织的设置 |
| `listAnyOrganizationSetting` | `POST` | `/organization/setting/list/:organizationId` | 指定组织的设置 |
| `queryAnyOrganizationSetting` | `POST` | `/organization/setting/query` | 当前授权范围内任意匹配的组织设置 |
| `listSharedOrganizationSetting` | `POST` | `/shared/organization/setting/list` | 分享给当前主体的组织设置 |
| `listInheritedOrganizationSetting` | `POST` | `/inherited/organization/setting/list` | 当前主体继承得到的组织设置 |

系统资源：

| operationId | HTTP | API path | 语义 |
| --- | --- | --- | --- |
| `listSystemTemplate` | `POST` | `/system/template/list` | 系统模板列表 |
| `getSystemInfo` | `GET` | `/system/info` | 系统信息 |
| `updateSystemSetting` | `POST` | `/system/setting/update` | 修改系统设置 |

对应关系规则：

- `operationId` 的动作家族与 path 的 action segment 保持一致，例如 `list` 对应 `/list`、`query` 对应 `/query`、`get` 对应 `/get`、`map` 对应 `/map`。
- 动作家族必须等于 path 的最后一个静态 action segment。复合动作按其完整动作家族转换，例如 `signUp` → `sign-up`、`resetPassword` → `reset-password`；不能把它拆成 `sign`、`reset` 后只校验首词。
- 第 4 节列出的框架内置端点属于固定基础设施契约，只豁免 action/path 推导；operationId 的格式、唯一性和 scope 规则仍然必须通过。
- qualifier 放在 action 前面，不能把 `get-by-key`、`list-public`、`query-trend` 这类复合路径当作新的原子动作。
- `Self` 不写 owner-id；`Any` 集合检索不写 owner-id，明确操作某一个受权主体时把 `:<owner-type>Id` 放在 action 后面。
- 多个 pathParams 按 owner → 子资源顺序排列在 action 后面，例如 `/organization/event/get/:organizationId/:eventId`。
- `Shared` / `Inherited` 可以使用关系命名空间：`/shared`、`/inherited`。
- `OwnerType` 对应 `<owner-type>` 路径段：`user`、`organization`、`system`。
- `Self`、`Any`、`Shared`、`Inherited` 是不同授权范围，不得靠 `/all`、`/any` 这类伪资源段强行区分。
- `Self` 表示当前认证主体，不代表 path 中可以省略主体校验；明确主体时，授权检查仍必须验证调用者是否有权访问该用户或组织。
- `/manage`、`/public`、`/internal` 等命名空间只改变接口定位，不改变上述 scope 和 owner 语义。

框架内置路由例外只允许以下稳定端点保留框架约定，不参与业务资源的 path action 推导：

```text
GET  /
GET  /health
GET  /system/openapi
GET /system/health
GET /system/info
```

除这些框架端点外，业务接口不能再新增“最后一个静态段不是 action”的 path。

## 5. SelectScope 语义

| 值 | 准确语义 |
| --- | --- |
| `Self` | 当前认证主体自己拥有或正在操作自己的资源 |
| `Any` | 当前授权边界内任意匹配的资源；过滤、分页、排序由请求参数决定，不表示一次操作全部资源，也不表示绕过权限 |
| `Shared` | 其他主体共享给当前主体的资源 |
| `Inherited` | 通过组织、父级、层级关系继承到的资源 |

硬边界：

- `Self` / `Any` / `Shared` / `Inherited` 是同级、互斥的选择范围，一个 ID 只能出现其中一个。
- `User` / `Organization` 归属不得省略 `SelectScope`。pathParams 只负责定位具体主体，权限键仍必须表达这是 `Self`、`Any`、`Shared` 还是 `Inherited`，例如 `listAnyUserSetting`、`getAnyUserProfile`。
- `Shared` 表示“分享给当前主体的资源”，`SharedOut` 不是独立 scope；不能写 `listSharedOutUserSetting`。
- `Delegated` 不纳入范围模型：授权来源不应混进资源范围。未来需要表达授权关系时，在鉴权数据里表达，不扩展 `operationId` 的 scope。
- `Target` 不存在：明确某一个主体仍使用 `Any`，具体目标由 pathParams 表达；授权范围内的任意匹配集合同样使用 `Any`。
- `All` 已废弃：它容易被误解为一次操作全部资源；授权范围内的任意匹配资源统一使用 `Any`。
- `CurrentUser` / `SpecifyUser` / `SpecifiedUser` / `ForUser` / `Me` 已废弃。

## 6. OwnerType 省略规则

`OwnerType` 可以省略，但只在资源是全局概念或不会产生契约歧义时省略：

- 资源本身是平台全局配置或全局概念，例如模板、事件分类、事件类型、公告、供应商、全局变量、系统配置；
- 或路由命名空间已经明确归属边界，例如 `/system/...`、`/shared/...`、`/inherited/...`；
- 或操作是框架级动作，不需要归属主体维度，例如 `getRoot`、`checkHealth`。

不能因为“调用者大多知道”而省略。只要资源本身确实归属于用户、组织或系统，就必须写出 `OwnerType`，path 也必须显式带对应归属段。notice 的 `/message/query`、`/event/query`、`/user-contact/list` 这类写法是违规示例，正确方向分别是 `/user/message/query`、`/user/event/query`、`/user/contact/list`。

`System` 是合法归属类型，用于系统初始化、系统配置和平台内置资源：

```text
listSystemTemplate
getSystemInfo
updateSystemSetting
```

## 7. 非法示例

| 非法 ID | 原因 | 正确方向 |
| --- | --- | --- |
| `getCurrentUser` | `CurrentUser` 已废弃 | `getSelfUserProfile` |
| `updateSpecifyUser` | `SpecifyUser` 已废弃 | `updateAnyUser` |
| `queryAllUserEvent` | `All` 已废弃，容易被理解为一次操作全部资源 | `queryAnyUserEvent` |
| `listMessagesForUser` | `ForUser` 顺序模型已废弃，且资源是复数 | `listAnyUserMessage` |
| `getMe` | `Me` 已废弃 | `getSelfUserProfile` |
| `listDelegatedUserSetting` | `Delegated` 不进入 scope | 按真实资源选择 `Self` / `Any` / `Shared` / `Inherited` |
| `listSelfSharedUserSetting` | 同时出现两个 `SelectScope` | 只保留一个 |
| `listUserSelfSetting` | `OwnerType` 出现在 `SelectScope` 前 | `listSelfUserSetting` |
| `listTargetUserSetting` | `Target` 不存在 | `listAnyUserSetting` |
| `listAllMessages` | `All` 已废弃；资源名使用复数 | `listAnyUserMessage` |
| `listUserSettings` | 资源名使用复数 | `listAnyUserSetting` |

## 8. 权限目录注册链路

内置 `auth` 插件在 `onReady` 执行以下步骤：

1. 从 OpenAPI 文档提取带 `operationId` 的操作；
2. 校验 `operationId` 基础规则；
3. 检查全目录唯一性；
4. 按 `operationId` 升序排序；
5. 调用 `AuthProvider.registerOpenApi`，提交完整 OpenAPI 与角色声明。

失败策略：

- 本地命名规则不合规：抛出错误，阻断启动；
- 重复 `operationId`：抛出错误，阻断启动；
- 外部权限中心注册网络失败：记录错误，不阻断启动。

本地目录是代码声明的事实，写错必须在发布前修复；外部权限中心是否可用属于运行期依赖，不改变本服务的契约合法性。

## 9. common 校验范围

`@taicode/common-server` 当前机械校验：

- 非空、ASCII camelCase；
- 全局唯一；
- 最多一个 `SelectScope`；
- 最多一个 `OwnerType`；
- `SelectScope` 必须位于 `OwnerType` 之前；
- `User` / `Organization` 归属必须包含一个 `SelectScope`，不能写裸 `User` / `Organization`；
- 禁止旧 scope 词：`CurrentUser` / `SpecifyUser` / `SpecifiedUser` / `ForUser` / `Me` / `All`；
- 禁止 `Target`、`Delegated`、`SharedOut`；
- 禁止已知复数资源词，例如 `Users` / `Settings` / `Messages` / `Labels` / `Events` / `Templates`。
- 提供 path 时校验 OwnerType 与归属段：`User` 必须对应 `/user`、`/shared/user` 或 `/inherited/user`，`Organization` 必须对应 `/organization` 等，`System` 必须对应 `/system`。
- 提供 path 时校验 `/user`、`/organization` 反向一致：path 已经声明归属时，`operationId` 不能漏掉对应 `OwnerType`。
- 校验最后一个静态 action 段与 `operationId` 的动作家族一致，且 pathParams 紧跟 action。
- 仅对第 4 节列出的框架内置端点豁免 action/path 推导，其他路由全部执行同一套规则。
- 对可机械识别的复合动作按完整动作家族校验，例如 `sign-up` 对应 `signUp`、`reset-password` 对应 `resetPassword`。
- 阻断所有 `batch` / `batch<Action>` operationId 与 `batch-*` path action；按 key 逐项读取必须使用 `map`。
- 对标准动作和领域动作都校验 action 与 path 最后一个静态段一致；领域动作只豁免“必须出现在标准动作表”这一要求，不豁免 path、参数和 OpenAPI 结构规则。

不在本阶段自动判断：

- 英语动词是否自然；
- `Any` 是否真的只返回当前授权边界内的匹配资源；
- 资源词表是否覆盖所有业务名词。
- `list` / `query` / `search` / `get` 是否真的使用了对应基础 schema；这需要读取 OpenAPI 结构并结合业务语义判断，不能只看动作名。
- 领域专用命令的请求体和返回 `data` 是否完整；common 只要求声明了结构，不推断业务字段是否正确。

这些问题仍由接口评审和项目测试保证。common 只阻断那些可以稳定、低误报、机械判断的规则。

## 10. 迁移要求

改名时同步处理：

- 路由 `operationId`；
- OpenAPI 产物；
- 生成 SDK 方法名；
- account 权限操作目录和角色绑定；
- 审计、日志、监控中的操作标识；
- 前端权限判断和按钮/路由守卫；
- 测试夹具里的 `operationId`。

不保留旧 ID 兼容别名。外部消费方暂时无法原子切换时，必须记录调用方、负责人、截止日期、观测方式和删除条件；过渡入口仍复用同一 service 和权限事实，禁止长期双实现。

## 11. 验收

- 目标项目中旧词使用为零：`CurrentUser`、`SpecifyUser`、`SpecifiedUser`、`ForUser`、`Me`、`All`、`Delegated`、`SharedOut`。
- 所有 `operationId` 在 OpenAPI 中唯一。
- 所有 User 资源的 operationId 与 `/user/...` path 双向一致。
- 所有非框架业务的 path 都以 operated action 结尾，qualifier 位于 action 之前。
- 用户、组织、系统资源都能按同一格式找到对应示例。
- 每个标准集合接口都能在动作表中找到对应的请求工厂和返回 `data` 工厂。
- `list` 不包含分页/业务过滤；`query` 使用分页查询基础封装；`get` 返回单个对象。
- `list` / 分页 `query` 的 `data` 严格为 `{ total, list }`，游标 `query` 严格为 `{ list, next }`，没有通过 `.extend()` 夹带统计、趋势或配置。
- `map` 与普通 `query/list` 明确区分，输出必须与输入等长、同序；`batch<Action>` 暂不提供。
- 合理的领域动作保留为稳定领域词，没有为了通过词表而被硬改成语义更宽的标准动作。
- 权限目录注册前会执行 common 校验；非法目录启动失败。
- OpenAPI 构建链路调用 `assertPermissionOpenApi`，项目级契约测试对结构语义进行机械审计。
- 生成 SDK、权限绑定、前端调用和测试已随重命名同步更新。

## 12. 未决问题（待确认，不构成规范）

以下问题在 account / notice 迁移中出现，目前还没有稳定结论；确认后再写入正式条款。

- **聚合快照 schema**：`getXxxOverview` 等聚合对象是否统一为 `{ summary, trends, list }`，数组字段是否必须带 `total`，是否允许直接返回数组。
- **统计与时间序列**：`range` / `statistic` 语义、相对 `days` 与绝对时间窗口的选择、时区、步长、空桶补齐和排序规则尚未统一。分页集合与趋势、统计、配置状态已确定拆成独立接口，不再向集合结果追加聚合块。
- **health / stats 返回形态**：统一为 `{ list }`、`{ total, list }` 还是专用聚合对象；部分失败是否仍使用成功响应信封；空结果如何表示。
- **动作语义与业务 schema 校验**：`assertPermissionOpenApi` 已校验 OpenAPI 结构、`operationId`、path 参数和 action / path 对应，但仍不能仅凭动作名稳定判断 `list` / `query` / `search` / `get` / `map` 的业务语义。项目需按 [`api-contract.md`](./api-contract.md#6-项目级契约测试) 在测试中读取 `generateOpenApi(server)` 补充审计。
- **`createQueryParamsSchema` 可选 sort 的类型**：运行时可选，但 TypeScript 推断仍要求显式传 `sort: undefined`；是修工厂类型还是统一调用方输入类型待定。
- **前端查询状态**：筛选、排序、分页是否进入 URL，日期格式和默认首屏请求尚未形成共同规范。
