# defineServer 架构与开发原则

本文件定义项目的 server 适配层。核心原则是：**业务单元各自声明，server 与 command 按自身需要直接组合；不存在必须先构造的全局 Core 根对象。**

依赖方向固定为 `common-base -> common-core -> common-server`。store / config / client / service 来自 `@taicode/common-core`；Fastify、路由、auth 适配、plugin、OpenAPI 与 queue 来自 `@taicode/common-server`。

## 模块单元共享，入口各自组合

业务项目在 `packages/core` 导出可复用的 store / config / client / service 单元声明：

```ts
export { memoryStore } from './todo/store.js'
export { settings } from './settings/config.js'
export { profileClient } from './profile/client.js'
export { todoService } from './todo/service.js'
```

server 入口按自身需要组合这些单元，再声明 HTTP 定义：

```text
defineServer({
  manifest: {
    identity,
    roles?,
  },
  modules: {
    stores,
    configs,
    clients,
    services,
    auth?,
    plugins?,
    routes,
  },
})
```

三个入口消费同一份定义：

`manifest` 只放服务稳定声明（身份与角色目录）；`modules` 直接组合 store / config / client / service，并追加 HTTP 专属的 auth / plugins / routes。槽位既接受单个模块，也接受有序数组。定义本身不持有宿主或执行期状态。

组合根只做装配，原则是**分散声明、集中组装**：职责文件分别导出单元；`packages/server/source/server.ts` 只选择 server 需要的单元并追加 HTTP 专属的 auth / route / plugin。server 不就地写 service / client / store / auth 的 `create`、route handler、plugin setup 或业务辅助函数。`auth` 实现独立导出为 `defineAuth({ uses?, provider })` 配置。

| 入口 | 用途 | 必须保持的边界 |
| --- | --- | --- |
| `startServer` | 实际启动服务 | 按固定步序装配、初始化、执行匹配环境的 seed、ready 后监听 |
| `generateOpenApi` | 生成接口契约 | 纯投影；不加载 `.env`，不构造单元，不执行插件，不连接数据库/Redis/config |
| `createTestServer` | 测试装配 | 复用运行期装配步序，不监听端口；使用经过闸门的测试 env 与 reset/reprovision |

不提供通用 `mode`、`phase`、跳过集或入口标记让业务仓改变框架步序。业务仓不再手工组合 Fastify 插件、响应信封、OpenAPI 导出、CORS、request id 或日志开关。

## 单元与责任

服务由以下单元组成；名称必须保持字面量，单元在各自层内唯一。

| 单元 | 拥有什么 | 可以依赖 | 生命周期要点 |
| --- | --- | --- | --- |
| `store` | 我们拥有的基础设施和数据句柄，例如数据库、Redis、缓存 | 无；store 之间不能互相依赖 | `create` 保存参数或构造客户端，`init` 建连，`dispose` 释放；可声明 `seeds` 与 `clean` |
| `config` | 运行期业务配置，不是连接串容器 | store | 首份配置装配期加载；后续原子刷新；坏数据在 loader 内明确处理 |
| `client` | 外部服务客户端、跨服务协议和共享连接池 | store、config | `create` 构造并按本次装配绑定配置；需要时 `dispose`；不读 env |
| `service` | 业务用例、事务、资源归属、后台循环与跨单元编排 | store、config、client、同层前面声明的 service | `create` 构造；consumer/cron 等由 `init` 启动、`dispose` 停止 |
| `plugin` | Fastify 层的功能中间件、hook、decorator 和启动后注册 | config、client、service；不能直接依赖 store | 在 service 之后、route 之前按顺序执行；`onReady` 负责启动后副作用 |
| `route` | 请求协议适配、输入输出 schema、认证/权限声明 | config、client、service；不能直接依赖 store/env | 请求期才读取视图；不承担业务规则 |

没有外部客户端时省略 `clients`；不要为了形式创建空层。表的类型和运行期 `ctx` 必须使用同一套可见性规则，缺声明、依赖错层或在同层向后依赖都应由类型或装配校验阻断。

## 显式依赖与声明顺序

- `uses` 是单元引用数组，不是可选的类型提示。只有列出的单元才出现在 `ctx`，类型与运行时一致。
- 同层单元只能引用数组中声明在它前面的单元，因此声明顺序就是依赖顺序，不依赖隐式拓扑排序。
- service 可以依赖更细粒度的同层 service，以表达编排关系；不允许循环依赖。
- 只有 store 和 config 读取 `env`。client、service、plugin、route 不能绕过单元直接读取 `process.env`。
- 路由和插件不能直接访问 store；数据访问必须穿过 service。这是薄协议层和事务边界的结构保障。
- 插件在 route 之前注册；需要常驻资源或后台循环的能力属于 service，不属于 plugin 或 client。

## 生命周期与失败语义

运行期装配顺序保持为：

```text
env
  -> Fastify 与 core
  -> stores（create -> init）
  -> configs
  -> clients
  -> services
  -> plugins
  -> routes
  -> app.ready()
  -> 当前环境的 seeds
  -> onReady 任务
  -> listen
```

关键规则：

1. **构造与启动副作用分开**：真实连接、预热、consumer 和定时器不放在纯构造步骤；需要启动后执行的动作进入 `init`、plugin 的 `onReady` 或 service 生命周期。
2. **失败必须回滚**：任一装配步骤失败，释放已构造资源后关闭应用，不能遗留连接池、consumer 或 timer。
3. **关闭按层逆序**：services -> clients -> configs -> stores，各层内再逆声明序；一个单元释放失败要记录并继续释放其他单元。
4. **关闭幂等**：重复调用 `app.close()` 不重复释放。
5. **端口在初始化完成后开放**：seed 和 ready 任务在监听前完成后，第一条外部请求才能看到完整基线。
6. **config 是活视图**：刷新以完整新快照原子替换，单飞执行；首份失败阻断启动，自动刷新失败保留上一份并记录错误，手动刷新把失败抛给调用方。需要最新值时不要长期解构叶子值。
7. **测试替代改组合，不改装配**：测试通过传入另一份 `defineServer` 的 stub 单元替换依赖，不给 `createTestServer` 增加自动覆盖开关，否则会绕过真实接线。

## generateOpenApi 的硬约束

OpenAPI 是权限目录、SDK 生成和契约验收的唯一接口来源。生成路径必须满足：

- 不读取 `.env` 或要求有效 `DATABASE_URL` / `REDIS_URL`；
- 不构造 store/config/client/service，不执行 plugin、seed、定时器或外部注册；
- 路由注册期不读取 `ctx` 视图；视图只能在请求期访问；
- 构建脚本先执行 `generateOpenApi`，再执行 `assertPermissionOpenApi`，校验通过后才写文件；
- 业务项目保留机械契约测试，直接审计生成的 OpenAPI，不启动真实 HTTP 后猜测 schema。

任何“出 spec 必须先连数据库/配置中心”的实现都说明定义和运行期职责仍耦合，应修组装边界，而不是给 CI 注入生产依赖。

## env、config 与 secrets

- `env` 负责“怎么连”和部署环境：数据库、Redis、端口、日志级别等。由框架环境加载出口解析，业务不手写 `.env` 读取器。
- `config` 负责“怎么跑”：可在线调整的业务策略。每份配置独立声明、校验和刷新，不把所有设置合成一个巨型对象。
- 构建工具进程和脚本使用框架的运行期 env 入口；测试使用测试模式入口，不能自行解析另一套环境变量。
- config 影响外部客户端、签名器或连接池时，切换后要重建受影响实例或清理旧注册，避免新配置与旧凭据混用。
- secret 只在受控运行环境注入；不得进入镜像、日志、OpenAPI 示例、测试快照或真实提交。

## Seeds 与测试基线

store 的 `seeds` 是初始化数据和测试基线的唯一来源，不把业务样本散落到测试 helper 或公共 migration SQL：

- 每个 seed 显式声明适用的 `environments`，一个模块只承载一类数据。
- 生产基线、开发演示和测试夹具必须拆成独立模块，禁止在一个 `load` 内按环境分支混装。
- `load` 必须幂等，因为每次启动和生产发布都会运行；不先清空再灌入。
- `deps` 只表达执行顺序，不注入另一个 seed 的数据。
- seed 只接收所属 store 值及 `{ env, log }`，不通过 HTTP 或全局单例制造不稳定基线。
- `reset()` 回到“装配后的基线”，不是空库；有 `store.clean` 时整体清空，否则用 seed 的精确 `clean` 回滚。
- `reprovision()` 在清理后重新装配，用于清空无法通过 seed 回滚的内存态。store 的整体 `clean` 不能与同库多文件清理并行。
- 生产启动可以执行匹配环境的初始化 seed，但绝不执行测试清理。

## Auth、权限与 OpenAPI

框架固定认证与限流的调用点和语义，业务服务提供可替换实现：

- 鉴权写成独立模块导出的 `defineAuth({ uses?, provider })`，provider 只提供 `verify` / 可选 `registerOpenApi`，由 `defineServer({ modules: { auth } })` 登记；框架内部编译成隐藏 service 并负责生命周期。默认实现必须 fail closed，不能静默放行。
- 分布式限流使用 `override` 提供可替换的 `RateLimitStore`；默认进程内实现只适合单副本或明确接受近似限流的场景。
- 操作权限的唯一声明面是路由 `access`，经 schema 编译到 OpenAPI；角色元数据在 `defineServer({ manifest: { roles } })` 声明一次，不逐路由复制。
- 服务级角色遵循命名空间约束，不把不同服务的同名角色混成同一个全局 key。
- 内置 auth 在 `onReady` 从同一份 OpenAPI 提取并校验 operationId，再注册权限目录；不维护第二张手写路由/权限表。
- 本地 operationId 不合规或重复时阻断启动；外部权限中心临时不可用时记录错误，不改变本地契约合法性。
- 前端使用的权限键是 `service:operationId`，不能只凭 operationId 判断；OpenAPI 变更必须同步 SDK、权限绑定、菜单、守卫和遥测。

`operationId`、`path`、动作语义和标准响应形状见 [`api-contract.md`](./api-contract.md)。

## 错误、日志与请求上下文

- 业务错误使用 `UserError`，系统/依赖错误使用 `SystemError`；框架按类型映射响应，不按每条业务 code 写分支。
- 错误在拥有依赖语义的边界转换：下游 HTTP/SDK 错误在 client，数据库错误在 store，业务状态冲突在 service。跨边界不抛裸 `Error`。
- 错误消息用于人类理解，调用方依赖稳定 code、类型和响应 schema，不解析自然语言。
- logger 由框架创建，业务使用 `ctx.log` / 请求日志；不自行创建第二套日志器。
- `x-request-id` 进入结构化日志和响应 header，不进入业务响应体；日志字段使用完整语义名。
- `development` / `test` 的渲染方式可以不同，字段、级别和脱敏口径不能不同；token、密码、密钥、DSN 与未脱敏业务数据禁止写入日志。

## 架构检查清单

- 服务是否只有一份纯定义，三个入口是否消费同一份定义？
- 每个能力是否放在正确单元；route/plugin 是否绕过 service 访问 store/env？
- `uses` 是否完整且顺序合法，同层是否只有向前依赖，是否存在环？
- 真实连接、后台循环、timer 是否放在 `init`/`onReady` 并有对称释放？
- `generateOpenApi` 是否在无数据库、Redis、config 和 secret 时可执行？
- 业务配置是否原子刷新、有默认与坏数据策略，且不混入连接凭据？
- seed 是否幂等、环境显式、职责单一；测试是否通过统一测试入口隔离？
- 权限目录是否只从 OpenAPI 产生，operationId 是否唯一并通过机械校验？
- 错误是否在正确边界翻译，日志和响应是否经过敏感信息边界？
- 是否覆盖正常路径、权限拒绝、状态冲突、依赖失败、关闭和生成链路测试？
