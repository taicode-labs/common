# 后端设计规范

## 技术边界

当前代码库常使用 TypeScript、Fastify、Zod、Prisma、PostgreSQL、OpenAPI 和 Vitest，但规则不依赖这些具体框架。实际技术、版本和扩展点以目标 server 的 `package.json` 与最近邻实现为准。

## 路由与 Schema

- 路由只处理请求协议、参数校验、调用 service 和返回业务 `data`；框架统一封装成功/错误信封。
- 路由与插件不能访问 store 或 `env`。数据访问穿过 service，运行期策略来自声明的 config/client/service。
- 请求和响应契约使用 Zod，并通过项目已有的 `createRouterSchema`、分页 schema 等公共抽象保持一致。
- `operationId` 是 OpenAPI、生成 SDK、权限目录和审计的共同标识；新增或修改时必须同步评估授权和调用方影响，并加载 [`api-contract.md`](./api-contract.md)。
- 先寻找同模块的 `router.ts`、`schema.ts`、`service.ts`，保持局部命名和依赖注入风格。

### 具体编码规则

#### API 设计

- 产品 API 默认使用 `POST`，读取、创建、更新、删除和领域动作都通过 path 和 `operationId` 表达真实行为。
- `GET` 只用于框架端点、健康探针、OAuth callback 等协议入口；禁止把普通业务读取用 GET 包装。
- 路径使用 `/<owner-resource>/<resource>/<action>`，path 参数紧跟在 action 后，例如 `/user/setting/list/:userId`；资源名和动作使用 `kebab-case`，动态参数写全语义名，例如 `:userId`、`:roleId`，禁止裸 `:id`。
- `operationId` 固定结构为 `<ActionFamily><SelectScope?><OwnerType?><ResourceSingular><Qualifier?>`，例如 `listSelfUserSetting`、`getAnyUserProfile`、`queryAnyUserSetting`。`User` / `Organization` 归属必须显式带 `Self` / `Any` / `Shared` / `Inherited`；指定单个目标仍使用 `Any`，不写裸 `User` 或旧式 `SpecifyUser`。
- 列表查询和过滤条件必须落在 query 或 body 中，不能把分页/过滤条件硬编码进 path。

#### Schema 与错误

- 请求与响应字段务必由 Zod schema 显式定义，且需要说明默认值、枚举、时区、可空值和分页上限。
- 错误响应要保持稳定的机器可读 code；message 只能提示人类理解，不要让调用方依赖自然语言。
- 统一形状：路由 schema 只声明业务 `data`；`list` 和标准分页 `query` 返回 `{ total, list }`，游标查询返回 `{ list, next }`。不要在标准集合上附加统计或配置字段，也不要让同一字段在不同接口表达不同含义。
- 资源不存在、权限失败、状态冲突、限流、依赖失败都要映射为稳定的错误类别，不要在业务代码中直接抛出原始 `Error`。

#### 代码分层

```ts
// service: 业务规则与事务
export async function createUser(ctx: RequestContext, payload: CreateUserInput) {
  // 资源归属 + 业务校验 + 事务 + 数据写入 + 错误翻译
}

// route: 协议适配；具体工厂签名以目标项目当前 defineRouter API 为准
// 1. 声明 request/response schema、operationId 与 access
// 2. 把已验证参数和所需 service 交给业务用例
// 3. 返回业务 data，由框架封装响应
```

- router 只接收请求、调用 service 和返回格式化响应，不能塞入业务判断。
- service 承担领域逻辑、事务、权限和资源归属判断。
- 数据访问层集中在 Prisma 查询、锁、事务和外部 client 封装；不要在 router 中直接写 SQL 或调用数据库。
- 业务单元从 `@taicode/common-core` 导入 `defineStore` / `defineConfig` / `defineClient` / `defineService`；HTTP 专属能力从 `@taicode/common-server` 导入 `definePlugin` / `defineRouter`。不要手写第二套装配器。

## Service 与错误

领域判断、事务和数据库操作放在 service 边界，不把复杂业务逻辑堆进 router。业务错误使用 `UserError`，系统错误使用 `SystemError`；错误由拥有依赖语义的单元翻译，不用随意的 `new Error('...')` 跨越边界。

Service 使用目标项目的显式依赖注入模式。数据库、外部 client、配置和时钟等由 store/config/client 单元创建并通过声明的依赖进入 service；不要在请求处理函数里临时创建连接、读取 `process.env` 或改写全局 client。使用普通工厂时可从工厂返回值推导契约类型，不为简单组装引入重量级 IoC 容器或服务定位器。

## Prisma

修改 `schema.prisma` 前先确认目标项目的 Prisma 配置和迁移流程，并按 [`database-design.md`](./database-design.md) 完成所有权、字段、约束、索引、事务与删除生命周期设计。开发数据库才允许执行迁移 reset；生产数据库不能 reset。生成 Client、typed SQL 和 migration 使用项目脚本或专用 Prisma 工具，不手改 generated 输出。

## 删除生命周期

- 需要审计、恢复、历史唯一性或关联追踪的业务实体默认评估软删除；临时数据、缓存、幂等记录和可重建派生数据不机械增加软删除字段。
- 采用软删除时统一字段语义和索引，普通查询默认排除已删除记录；管理查询、恢复和永久清理必须是显式用例，不能靠调用方忘记过滤来决定可见性。
- 唯一约束要说明删除后的名称或标识能否复用，并通过数据库约束或事务保证，不只在应用层先查后写。
- 软删除不能代替数据保留策略。明确保留期限、级联关系、匿名化、归档和最终物理清理；涉及隐私删除或法规要求时，以不可恢复删除和审计证明为准。
- 硬删除必须处理引用完整性和外部资源清理；外部删除失败时使用可重试任务或补偿状态，不把不可控网络调用塞进数据库事务。

## 安全

认证、权限、用户范围和敏感字段必须沿用现有边界。不要把 token、密码、密钥或完整连接字符串写进日志、测试输出、文档或提交记录。数据库查询应有明确的用户范围和输入校验。

## 模块设计流程

新增或修改后端能力时，按以下顺序定位责任：

1. 在入口层解析配置、认证上下文和请求协议；不要在 service 中读取原始 request。
2. 在 schema 层完成类型、格式、范围、枚举和跨字段约束；schema 通过后仍要在 service 做资源和业务校验。
3. 在 service 层编排业务用例、事务和领域错误；service 的输入应是明确的领域参数，而不是 Fastify request/reply。
4. 在数据访问边界集中 Prisma 查询、锁和事务；查询必须从授权范围开始，再叠加用户过滤条件。
5. 在 router 层返回业务 `data` 或抛出已翻译的结构化错误，由框架按错误类型映射 HTTP 状态与响应；不要手写第二套信封，也不要把数据库异常原样返回客户端。
6. 为正常路径、边界条件、权限拒绝、重复请求和依赖失败补测试，再运行生成链路。

常见的模块内协作关系是：

```text
router -> schema/context -> service -> repository/Prisma -> external client -> structured error / audit event
```

箭头表示依赖方向，不表示必须创建同名文件。已有项目如果把 repository、client 或 service 合并，应保持相同的责任边界，避免为了形式复制空层。

## 事务与外部依赖

- 一个业务不变量涉及多次数据库写入时，事务边界应由 service 决定，并保持事务回调内只做必要的数据库工作。
- 不要在数据库事务中进行不可控的网络请求、文件上传或长时间等待；使用 outbox、任务表或项目已有可靠协调机制。
- 事务重试前确认操作可重放，避免把非幂等外部副作用重复执行。
- 唯一约束、外键和数据库级状态约束是最后一道保护；应用层错误应将冲突映射为稳定业务 code。
- 列表查询默认限制返回规模、选择字段和关联深度；发现 N+1、无界 `include` 或未索引过滤时，应先修查询边界再扩大缓存。

## RequestContext 与结构化日志

- HTTP 入口从框架 request 创建 RequestContext，并将它显式传入需要日志、追踪或调用方信息的 service；service 不接收原始 request/reply。
- Context 至少提供带 request id 的结构化 logger。IP、User-Agent、租户、操作者等字段只有在用例确实需要且经过可信代理和隐私边界确认后才加入，不能把所有 header 原样传播。
- 非 HTTP 的 queue、cron、迁移脚本和内部任务使用独立的 internal context，生成 task/job correlation id，并标记调用来源；不要伪造 Fastify request。
- 同一项目的 service 方法保持稳定签名；如果采用 context-first，则统一为 `serviceMethod(ctx, ...)`，context 不应作为可有可无的尾部参数。
- 使用 `ctx.log.level({ structuredData }, 'message')` 记录结构化字段，不用字符串插值拼接标识，不重复手工写入 logger 已绑定的 request id。错误日志保留原始 error 对象或安全字段，禁止记录 token、密码、密钥、完整连接串和未脱敏业务数据。

### Logger 与 RequestContext 实战规则

```ts
export async function loadUserProfile(ctx: RequestContext, userId: string) {
  ctx.log.info({ userId }, 'load user profile')

  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user) {
    throw new NotFoundError('user.not_found', { userId })
  }

  return { id: user.id, username: user.username }
}
```

- 错误日志要保留 `requestId`、`userId`、`resourceId` 等必要上下文，不堆叠字符串。
- 日志级别只用于真实风险：`info` 用于正常业务事件，`warn` 用于可恢复异常，`error` 仅用于必须关注的失败。
- `RequestContext` 统一放在 service 方法第一个参数，避免请求对象在深层调用里串联。
- 不要把密码、session token、鉴权 header、数据库 DSN 或完整外部调用参数写进日志。

## 动态系统配置

- 环境变量用于启动必需、部署相关且不适合在线修改的配置；需要运行时修改的业务配置可存入数据库，但必须有 schema、默认策略和明确所有者。
- 启动时在对外接流量前完成配置加载和校验。刷新时先构造并校验完整的新快照，再原子替换旧快照；单项解析失败不能留下半更新状态。
- 定时刷新或变更订阅必须定义刷新间隔、失败日志、旧值保留和恢复行为。配置更新成功后应触发显式刷新，不只依赖下一次轮询。
- 配置影响跨服务 client、签名器或连接池时，在快照切换后重建受影响实例或先清理旧 interceptor 再注册新 interceptor，避免重复注入和混用旧凭据。
- 可对外读取的配置应区分 public/private 或使用等价敏感字段模型；任何响应、日志和 OpenAPI 示例都必须经过 schema 驱动的 sanitize，不能靠字段名黑名单临时裁剪。

## 跨服务调用

- 内部服务身份使用统一 SDK、签名器或平台凭据注入，不在业务模块硬编码共享 token。用户身份透传与服务身份认证是不同信任边界，必须显式决定是否允许、透传哪些声明以及下游如何授权。
- client 在组装层统一设置 base URL、认证、超时、错误转换和必要的重试；service 不直接拼接内部服务 URL，也不通过解析上游自然语言错误决定流程。
- 只重试明确可重放的请求，并设置次数、退避和总时限。下游 401/403、限流、超时和不可用应映射为稳定错误类别，并携带可关联但不泄密的调用标识。

## 限流

- 限流在认证信息可用且进入业务 service 之前执行，优先使用路由声明式配置，而不是在 handler 中散落计数逻辑。
- key 根据风险选择可信 IP、用户 ID、用户名或资源标识；用户名、邮箱等敏感 key 应规范化并哈希，避免在存储或日志中暴露。
- 多副本部署使用共享 store 或能够证明等价全局语义的网关限流；进程内 store 只适用于单实例或明确接受近似限制的场景。
- 登录、验证码、密码恢复、邀请验证和昂贵操作分别评估窗口与阈值。限流响应使用稳定错误 code、重试提示和一致状态，不能泄露账户是否存在。

## Cron、Queue 与 Worker

- cron 负责按时间触发、分页扫描和投递任务；worker 负责单项业务处理。不要让 cron 在一次执行中无界加载并同步处理全部记录。
- 队列名称、payload 和 handler 应通过项目已有 registry 或类型映射注册，生产者与消费者共享 schema；payload 只携带重取业务状态所需的稳定标识，不复制大型或敏感对象。
- 每个任务定义幂等键或等价去重策略、最大尝试次数、退避、超时、失败记录和人工恢复路径。重试前重新读取当前状态，已完成或不再适用的任务应安全结束。
- worker 使用 internal context 和 job correlation id 记录结构化日志；优雅退出时停止拉取新任务，并在有限时间内完成、释放或重新入队正在处理的任务。
- 对顺序、并发或至少一次投递有要求时，将约束落实到数据库状态机、唯一约束或队列配置，不假设消息只会投递一次。

## 错误分类

错误至少区分参数无效、未认证、无权限、资源不存在、状态冲突、限流/配额、依赖不可用和内部未知错误。每类错误都应有：稳定 code、HTTP 映射、是否可重试、日志级别、是否需要审计以及是否允许向客户端暴露细节。

不要通过错误消息判断流程，也不要把堆栈、SQL、上游 token 或内部 host 放入响应。日志应携带可关联的 request id 和必要的资源标识，但对用户、密钥和金额等敏感值做脱敏。

### 错误处理边界

```text
client：下游 HTTP / SDK / 超时错误 -> 稳定的 SystemError / UserError
store：Prisma / Redis 错误 -> 稳定的数据或依赖错误
service：业务状态冲突、资源归属和用例失败 -> 稳定业务 code
route：不重复分类；返回业务 data 或让框架按错误类型映射响应
```

- `catchIt` 是显式捕获 Promise 结果并保留结构化错误的工具，适合需要在当前边界转换或恢复的代码；不要统一套一层“catch 后原样重抛”。
- service 只表达业务与系统错误，不拼 HTTP `reply` 或信封。
- route 不根据自然语言 message 或具体业务 code 逐条手写 HTTP 状态映射；需要稳定错误目录时通过错误定义完成，框架按 `UserError` / `SystemError` 映射。
- 客户端和前端可以用 `catchIt` 把调用结果改为显式 Result，但 Toast、跳转和错误展示不属于 transport 或 service。

## 后端完成标准

- 新 route 有结构化 request/response schema、唯一 operationId 和明确授权入口。
- 正常路径和至少一个拒绝路径有测试；有状态转换时覆盖非法前置状态和重复调用。
- 数据库变更有迁移文件、回滚/恢复判断，并说明发布期间是否会有新旧实例重叠。
- 外部依赖有超时、错误映射和必要的重试边界，不能无限等待。
- 动态配置、后台任务和跨服务 client 有初始化、刷新/重试、退出和敏感信息边界。
- 生成物已通过项目脚本更新，diff 中没有手工修改 generated 输出。
