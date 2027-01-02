# Common 库使用与维护

`@taicode/common-base`、`@taicode/common-core`、`@taicode/common-server`、`@taicode/common-command`、`@taicode/common-web` 的实际版本、exports、peer dependency 和脚本以各自 `package.json` 为准。不要从旧文档、仓库源码路径或传递依赖推断公开入口。

## 选择正确的包

| 需求 | 归属 | 判定 |
| --- | --- | --- |
| 纯函数、错误、日志、缓存、事件、批处理、流程控制、模块图 | `common-base` | 与 React、Fastify 和业务模型无关 |
| store/config/client/service、`createCoreContext`、env、schema、权限契约、Redis store/cache、Redis 队列 | `common-core` | 不含 HTTP、Fastify、Commander、Web 或业务模型 |
| Fastify、HTTP 路由、鉴权适配、OpenAPI | `common-server` | 不含单元工厂、env、schema、权限契约、Redis cache、队列或业务命令 |
| CLI 命令声明、输入/secret/确认/退出码与 core context | `common-command` | 不含 server、Fastify、业务命令、业务数据访问或跨服务编排 |
| Web 内核、应用级 auth/permission、组件、布局、主题、i18n、浏览器工具 | `common-web` | Web 通用语义，不绑定某个控制台的领域模型 |
| 跨项目开发规则和决策方法 | `skills` | 只承载知识，不参与安装器或运行时 |

同一需求先搜索现有包和 exports。能在已有机制上组合就不新增抽象；确实无法容纳时，再按 `architecture.md` 的晋升门槛评估。

## common-base

优先从根入口或明确子路径复用已有能力，例如错误、日志、`catchIt`、`TtlCache`、`Disposer`、事件、队列和模块图。不要重新实现这些成熟原语，也不要把 React、Fastify 或数据库依赖带进 base。

业务错误与系统错误属于 `common-base`。跨单元边界必须抛出或转换为其结构化错误类型，不用裸 `Error`、字符串消息或依赖 `instanceof` 的跨副本判断。

## common-core

与 HTTP、CLI、Web 框架无关的核心入口（依赖 Node 运行时）：

- 根入口提供 `createCoreContext`、`defineStore` / `defineConfig` / `defineClient` / `defineService`、seed、env、schema 和权限契约。
- `@taicode/common-core/redis` 提供 `redisStore`、`RedisCache` 与 `createRedisClient`。
- `@taicode/common-core/redis-queue` 提供 Redis 队列 provider / consumer 与对应单元工厂。
- `@taicode/common-core/runtime` 只供运行时适配器复用的模块图与生命周期原语，不属于业务 API。
- 项目的 `packages/core` 只保存可复用的 store / config / client / service 单元声明；server 与 command 各自按需要组合这些单元，不先构造一个全局 `Core` 根对象。

## common-server

- 根入口只提供 `defineServer`、`definePlugin`、`defineAuth`、`defineRouter`、`withRawResponse`、`startServer`、`createTestServer`、`generateOpenApi`、`refreshConfig`、`createRouterSchema` 和 Fastify 相关契约。
- Redis 队列、cache 与 store 都不从 server 暴露；分别使用 `@taicode/common-core/redis-queue` 与 `@taicode/common-core/redis`。
- auth 使用 `defineAuth({ uses?, provider })` 登记到 `modules.auth`；provider 只提供 `verify` / 可选 `registerOpenApi`，生命周期由内核负责。rateLimit 才是可 `override` 的能力单元。
- `server.ts` 直接组合需要的 store / config / client / service，再显式追加 HTTP 专属的 auth / routes / plugins；不就地实现 `create`、handler、plugin 或业务函数。
- schema 层与 TypeScript 类型必须锁在同一契约上；能用 `satisfies` 或类型测试证明的约束，不靠重复手写 interface。

后端装配、生命周期、auth 权限和错误边界见 `server-development` 的 `define-server.md`。

## common-command

- 根入口提供 `defineCommand({ manifest, modules })`、`defineOperation` 与 `runCommand`；项目在 command 自己的 `modules` 中直接组合需要的 store / config / client / service，每条 operation 直接用 `uses: [serviceUnit] as const` 引用领域 service。
- command 与 server 共用 `loadEnvironment` 的分层规则：默认读当前工作目录，跨目录执行时显式传 `--cwd <项目根>`；不另写配置加载器。
- 命令只做输入映射、service 调用和输出格式化，不复制业务状态机。
- command 不依赖 server、Fastify 或 HTTP。

## common-web

按职责导入明确子路径或 core：

- `core`：应用内核、`defineApp` 模块、auth/permission、路由模型、平台、主题、i18n、toast 与日志。
- auth 用 `defineAuth({ uses?, provider })` 写到 `modules.auth`，i18n / error 写到 `runtime` 对象；不要再引入 `defineAuthService`、`defineI18n`、`defineErrorCatalog` 这类配置工厂。
- `app.ts` 逐项 import 并登记各职责文件导出的模块与配置项；auth 实现等业务代码放独立文件，不内联配置，也不另建导出整份 `modules` / `runtime` 的聚合模块。
- `ui`：无业务语义的基础原语。
- `components`：有通用业务语义但不绑定领域模型的组件。
- `features`：完整通用流程和组合原语；业务仍持有自己的领域字段和提交载荷。
- `layout`：用户态与管理态应用壳。
- `hooks` / `utils` / `services`：跨页面 Hook、纯工具和可复用基础设施；不要把页面逻辑塞入公共目录。

公共组件拥有自己的多语言 `messages`，通过当前语言 Hook 输出文案；业务不逐处传文案。视觉 token、字号、控件高度、表面层级、主题、焦点与响应式行为由 common 统一，业务只做领域适配。

common-web 不负责收集所有业务页面组件。不要把带领域模型、固定路由或项目权限编码的组件晋升为公共组件；先提取真正通用的契约与组合原语。

## 依赖归属与公开出口

- **依赖跟着 import 走**：应用声明自己直接 import 的包、common 要求的 peer 和构建/测试直接使用的工具。
- common 的内部实现依赖由 common 自己承担；应用不因 hoisted 可用、peer 警告或编辑器提示重复安装。
- 应用不补装 common 内部工具的类型包，也不复制 common 内部的样式入口。
- 消费者只 import `package.json` exports 列出的入口；未导出的源码、内部注册表、编译器和测试辅助不是公共 API。
- 新增、改名或删除导出时同步 `exports`、声明文件、生成物、测试和全部内部消费者，不保留长期兼容别名。

## 抽象晋升与消费者迁移

1. 搜索全部消费者的本地实现，比较行为、类型、错误、生命周期、国际化、可访问性和依赖，不只比较文件名。
2. 在 common 中定义最小稳定契约、显式 exports、测试和文档，再由真实消费者验证。
3. 公共实现不得依赖业务路由、数据库模型、环境变量命名、全局单例或某个宿主的私有 API。
4. 破坏性变更默认在同一工作项中升级公共包与全部内部消费者；没有独立发布边界时，不建立兼容窗口。
5. 每个消费者运行 typecheck、test、lint/build，并检查 bundle、peer、运行时副作用、样式生成和宿主平台差异。
6. 全部迁移完成后删除旧导出、旧类型、旧组件、重复本地实现和临时适配。不能长期保留两套名称相近、行为逐渐分叉的实现。
7. 发布或打包前从真实 tarball 解析一次示例 import，确认声明文件、样式和运行时文件都在包内。

## 验证清单

- 公共包自身测试、类型检查、lint 和相关 build 通过。
- 至少一个真实消费者的类型检查和构建通过；涉及行为或视觉时运行对应测试和浏览器验收。
- `exports`、声明文件和生成物一致，没有消费者引用未导出 source。
- 没有新增循环依赖、重复框架实例、重复全局 Provider 或隐式全局副作用。
- 应用没有因 common 内部重构而补装内部实现依赖。
- 公共组件在浅色/深色、不同产品色板和窄屏下保持同一契约；相关组件测试或浏览器截图覆盖真实页面。
- 变更说明列出被删除的旧 API、已迁移消费者和未执行的环境验证。
