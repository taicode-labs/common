# API 契约设计

本文是跨项目的 API 设计规范。业务资源、权限模型和领域词汇由实施项目定义，但不能覆盖这里的契约原则。

## OpenAPI 是唯一接口契约

服务端通过 route 与 schema 声明接口，再生成 OpenAPI。OpenAPI 同时是：

- 权限目录和角色声明的来源；
- 生成客户端 SDK 的唯一输入；
- 构建期校验与项目级契约测试的对象。

不要维护手写接口清单、前端 DTO 映射或第二套请求方法表。路由、权限目录和客户端漂移时，应修改服务端契约并重新生成，不在消费方补兼容。

生成脚本的顺序固定：

```text
generateOpenApi -> assertPermissionOpenApi / validatePermissionOpenApi -> 写入生成物
```

校验失败必须阻断构建。生成 OpenAPI 不得要求真实数据库、Redis、有效 config 或生产 secret；业务项目保留直接审计生成文档的机械契约测试。

## HTTP 方法与路由

### 方法与 path

- 产品 API 默认统一使用 `POST`，包括读取、创建、更新、删除、批量、状态转换和查询。
- `GET` 只保留给协议或框架要求浏览器/平台直接发起的入口，例如根信息、健康探针、OpenAPI 文档、OAuth callback 和浏览器跳转。GET 必须可安全重复；协议回调即使有业务副作用，也必须有一次性的 code/state 或等价重放保护。
- 不用 `PUT`、`PATCH`、`DELETE` 另造一套产品路由语义；第三方 webhook 强制指定方法时按协议例外记录来源、签名、重放保护和响应时限。
- `operationId` 的动作词必须与 path 最后一个静态 action 段一致，例如 `queryAnyUserSetting` 对应 `/user/setting/query`。
- path 参数只跟在 action 段之后，按 owner -> 子资源排序。使用 `:userId`、`:organizationId`、`:apiKeyId` 等完整语义名，禁止裸 `:id`。
- 资源与动作段使用 `kebab-case`；分页、过滤、排序和业务条件进入 body/query，不硬编码进 path。
- `Self` / `Any` 等范围不写成 `/self`、`/any` 路径前缀。`/shared`、`/inherited` 作为关系命名空间时可以保留。

### operationId

固定结构：

```text
<ActionFamily><SelectScope?><OwnerType?><ResourceSingular><Qualifier?>
```

- `ActionFamily`：本次操作做什么，例如 `get`、`list`、`query`、`create`、`map`、`update`、`delete` 或语义准确的领域动作。
- `SelectScope`：`Self` / `Any` / `Shared` / `Inherited`，最多一个。
- `OwnerType`：`User` / `Organization` / `System`，最多一个；资源本身全局或命名空间已明确归属时才可省略。
- `Resource` 永远使用单数；集合语义由动作表达。
- 两者同时出现时必须是 `SelectScope` 在 `OwnerType` 前。`User` / `Organization` 归属必须显式带范围，不能只写裸 `User` / `Organization`。
- 指定某一个用户或组织仍使用 `Any`，具体目标由 path/query/body 定位，例如 `getAnyUserProfile`、`listAnyUserSetting`。`Any` 表示授权边界内任意匹配资源，不表示一次操作全部资源，也不表示跳过授权。
- `Self` 只用于当前认证主体自己的资源，不接受伪造的目标主体参数。
- `CurrentUser`、`SpecifyUser`、`SpecifiedUser`、`ForUser`、`Me`、`All`、`Target`、`Delegated`、`SharedOut` 都是旧词或不存在的范围，禁止继续使用。
- 领域动作允许存在，但必须稳定、准确、可审计，不能为了套标准词改成含义更宽的 `do` / `manage` / `process`。
- `batch<Action>` 和 `batch-*` path 不提供；按有序 key 批量读取使用 `map`。
- operationId 必须小写开头、ASCII camelCase、在 OpenAPI 中全局唯一。

完整的范围与归属关系必须和授权逻辑一致。命名清晰不能代替真实的资源归属检查。

## 动作与返回形状

动作词同时约束请求和响应 `data` 的基础形状。成功响应由框架统一封装，路由 schema 只声明业务 `data`；错误响应的 `data` 固定为 `null`。

| 动作 | 语义与基础契约 |
| --- | --- |
| `list` | 当前上下文中的固定集合；不接受业务请求体或过滤/分页/排序参数；`data` 严格为 `{ total, list }` |
| `query` | 标准分页/过滤/排序查询；请求使用统一 query schema，普通分页 `data` 严格为 `{ total, list }` |
| 游标 `query` | 数据量大到不能承担精确 count 时使用；`data` 严格为 `{ list, next }`，`next: null` 表示到底，不额外返回 `total` / `hasMore` / `cursor` |
| `search` | 以关键词为中心的检索，使用对应 query/result 工厂，不改变集合结果原则 |
| `map` | 输入有序 key/ID 数组，输出等长同序数组；缺失项默认 `null`；不实现 `batchGet` |
| `get` | 无副作用读取单个资源或边界清晰的聚合快照，不用它返回标准分页集合 |
| `create` / `update` / `upsert` / `save` | 默认返回保存后的资源；只写一次的敏感凭据除外 |
| `delete` | 用 path 参数定位目标，不靠业务 body；没有回显需求时返回 `boolean`，否则返回稳定 DTO |
| `verify` / `consume` | `verify` 校验但不消耗一次性资源；验证并消费使用 `consume` |
| 领域动作 | 使用明确请求和结果 DTO，不借此改变 `list` / `query` / `map` 的基础契约 |

`list` / `query` 返回上不能 `.extend()` 夹带趋势、统计卡片或配置元数据。页面同时需要统计时增加独立 `get` 接口，并复用同一 service 事实。

标准动作包括认证流程、状态设置、校验、导入导出、预览、注册、绑定、撤销、发送等常用词；动作必须描述真实副作用，不能把动作藏在请求体里而让 path 最后一段只剩资源名。

## 请求、响应与错误

- path、query、headers、body、response 都由结构化 schema 描述；声明默认值、枚举、可空、时区、金额/单位、分页上限和未知字段策略。
- 响应只暴露调用方需要且被授权的字段，敏感字段不能依靠前端隐藏。
- 错误使用稳定机器 code；message 仅用于人类理解，不参与调用方流程判断。
- 业务错误通过 `UserError` 目录声明，系统错误通过 `SystemError` 目录声明。service/store/client 在各自边界翻译依赖错误，不跨层抛裸 `Error`。
- 资源不存在、未认证、无权限、状态冲突、参数无效、限流、依赖不可用和未知错误必须能区分；错误响应不泄露堆栈、SQL、内部 host 或 secret。
- 查询契约必须写清过滤、排序稳定性、分页形状、总数口径、时间范围和授权发生在过滤前还是过滤后。
- 状态变更、批量操作和异步任务要明确幂等键、并发控制、重复调用、部分成功、重试与补偿策略。

## 授权与数据范围

受保护接口按以下顺序处理：

```text
请求身份 -> 资源解析 -> 归属/数据范围 -> 操作权限 -> 字段与状态限制 -> 业务执行 -> 审计
```

授权必须在敏感数据返回或副作用发生前完成。列表接口不能只验证“能访问列表”而不限制每项资源；更新接口不能只检查资源存在而跳过归属和字段级限制。内部调用不自动等于可信或免授权，调用主体与服务身份是不同信任边界。

前端消费权限时使用 `service:operationId` 完整键；operationId 改名必须同步权限目录、角色绑定、路由守卫、菜单、按钮、缓存和审计。

## 查询、分页与并发

- 标准分页明确默认排序、允许字段、同值 tie-breaker、最大 size、空集合、最后一页和越界行为。
- 游标由服务端基于稳定排序生成；业务不自行多取一条或拼装游标，统一走框架分页能力。
- 精确 count 不可接受时使用游标契约，前端固定呈现“加载更多”，不得伪造页码或总数。
- 高风险创建使用幂等键并定义有效期与作用域；并发覆盖使用版本号、更新时间或等价乐观锁。
- 批量接口明确全量事务还是逐项结果；重试只能用于可重放请求。
- 数据库事务内只做必要数据库工作，不在事务中等待不可控网络调用；外部副作用用 outbox、任务表或项目已有可靠机制协调。

## 版本与兼容判定

接口变化在实现前必须判定 `MAJOR` / `MINOR` / `PATCH`。同一 `MAJOR` 内，新服务必须继续接受旧版本允许的请求，并让旧调用方安全消费新响应；预发布版本不豁免该规则。

| 级别 | 服务端契约变化 |
| --- | --- |
| `MAJOR` | 删除或改名 path、method、`operationId`、权限键、字段、事件或配置；请求新增必填项或收紧输入；响应删除字段、扩大值域或改变类型、单位、时区、含义；改变状态码、错误 code、权限、排序、分页、范围、幂等或副作用语义 |
| `MINOR` | 新增接口、可选请求字段、可忽略响应字段、开放枚举值、可兜底错误 code、兼容配置或放宽输入 |
| `PATCH` | 不改变公共契约的内部重构和 bug 修复，使实现重新符合当前契约 |

无法证明兼容时按 `MAJOR`。错误 `message` 可以修正，机器判断依赖的错误 code 不能静默变化。新增响应字段要求客户端忽略未知字段；新增响应枚举值只有在 schema 明确为开放集合时才是 `MINOR`。新增没有默认值且会让旧部署启动失败的必填配置也属于 `MAJOR`。

版本由服务自身的公共契约决定，不因依赖库或其他服务升级而自动跳版本。OpenAPI `info.version`、`/system/info` 和发布制品使用同一个服务版本。需要其他服务新增能力时，消费方声明最低生产者版本，并先发布生产者再发布消费方。

## 接口变更与消费者同步

path、operationId、SDK 方法名、权限标识或响应结构变更时，在同一工作项中同步：

1. route、请求/响应 schema 与错误目录；
2. 生成的 OpenAPI；
3. 生成的 client；
4. 前端/服务调用方、缓存 key 和类型使用；
5. 权限目录、角色绑定、route guard、按钮和审计/监控标识；
6. 契约测试、调用方测试与生成物 diff。

内部项目能够同步升级时，验证完成后直接删除旧 path、旧 operationId、旧 SDK 方法和旧字段，不默认保留兼容别名或双 handler。只有仓库控制范围外的调用方、第三方协议或不能原子切换的部署窗口，才允许短期适配，并记录调用方、负责人、截止日期、观测方式和删除条件；新旧入口必须复用同一 service 和权限事实。

## 设计顺序与验收

设计接口时先做业务决定，再做命名和生成：

1. 定义资源、所有权、可见范围和唯一标识。
2. 区分固定集合、过滤查询、游标查询和单资源读取。
3. 定义创建、更新、状态转换、幂等和并发行为。
4. 定义身份、资源归属和操作权限的检查点。
5. 定义错误 code、日志字段、审计和敏感信息边界。
6. 最后确定 operationId、path、HTTP method 和 schema，并生成 OpenAPI/client。

交付前至少确认：

- OpenAPI 校验通过，除固定框架端点外业务接口全部为 POST；
- operationId 唯一，动作与 path 一致，范围和 owner 语义正确；
- `list` / 标准 `query` 严格返回 `{ total, list }`，游标查询严格返回 `{ list, next }`，`map` 等长同序；
- 请求/响应 schema、错误 code、幂等与并发语义完整；
- 生成物由源重新生成，全部调用方、权限、缓存与测试已同步；
- 正常、拒绝、冲突、重复请求、边界分页和依赖失败有可验证测试。
