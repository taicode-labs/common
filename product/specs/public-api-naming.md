# Common 公共 API 命名规范

本规范约束 `@taicode/common-base`、`@taicode/common-core`、`@taicode/common-server`、
`@taicode/common-command`、`@taicode/common-web`
通过 `package.json#exports` 暴露的全部符号和子路径。目标不是追求统一前缀，而是让调用方
只看名字就能判断它承担什么职责、是契约还是默认实现。包名和模块路径已经提供领域上下文，
能力、入口和辅助类型不再重复 `Web`、`Server` 这类容器名。

## 核心原则

### 1. 一个概念只保留一个名字

- 不为迁移保留兼容别名。破坏性重构在同一次变更中更新所有消费者。
- 不导出 `XxxAlias`、`LegacyXxx` 或只换一个近义词的重复类型。
- 包装第三方类型时可以使用本地语义名，例如 `ToastOptions`，但名字必须表达用途，
  不能只是把外部类型原样再导出。

### 2. 名字先表达职责，再表达实现

- 接口或能力契约使用能力名：`AuthService`、`SigninService`、`Guard`、`Router`。
- 框架提供的默认实现使用 `Default*`：`DefaultLogFormatter`。
- 区分不同实现策略时使用具体语义，不用 `Simple*`、`Basic*`、`Impl`：
  `LocalStore`、`SessionStore`、`CookieStore`、`MemoryLogTransport`。
- 状态服务基类使用领域明确的名词，`StatefulService`、`InitializableService`；
  `Store` 只用于持久化或键值存储层。

### 3. 按调用角色选择词形

| 角色 | 规则 | 示例 |
| --- | --- | --- |
| 普通函数 | 动词开头，描述结果或动作；修改入参时在名字里体现 | `mergeObjectsInto`、`formatDateTime`、`resolveSafeRedirect` |
| 返回函数、实例或构造结果值的工厂 | `create*` | `createColorGenerator`、`createFuzzySearch`、`createQueryParamsSchema` |
| 在已有值上附加标记或配置后返回 | `with*` | `withRawResponse` |
| 声明式构造器 | `define*` | `defineStore`、`defineRoute`、`defineServer`、`defineCommand`、`defineApp` |
| React Hook | `use*` | `useAuth`、`useRoutePath`、`useServiceState` |
| 高阶函数包装器 | 直接用动作名 | `debounce`、`throttle` |
| 方法装饰器 | 动作加 `Method` | `debounceMethod`、`throttleMethod` |
| React 组件 | PascalCase 名词 | `DataTable`、`EntityHeader`、`PermissionGuard` |
| 布尔判断 | `is*`、`has*`、`can*` | `isHttpError`、`hasPermission`、`canSubmit` |

### 4. 类型后缀必须表达真实职责

- 入参对象使用 `*Options`，已解析配置使用 `*Config`。
- 返回值使用 `*Result`，状态使用 `*State`，回调参数使用 `*Context`。
- 函数类型使用完整语义名，例如 `Translator`、`GuardFunction`，
  不使用 `Fn`、`Def`、`Ctx`、`Init` 等缩写后缀。
- 只有领域名无法自解释时才增加 `Data`、`Payload`、`Record`；不要用这些词掩盖职责不清。
- `create*` 只表示构造调用方可直接使用的值；协议层的状态码属于路由声明本身，
  不再额外造一个响应工厂或第二份状态来源。跳过快照 / 信封的逃生口用 `with*` 表达。

### 5. 包和模块负责领域，符号不重复领域名

包名、入口和目录已经限定了领域，能力名和派生类型不再加 `Web*`、`Server*` 前缀：

- `common-web` 使用 `AuthService`、`RoutePath`、`ErrorPolicy`、`Platform`、
  `StatefulService`、`logger`，不使用 `WebAuthService`、`WebRoutePath`、
  `WebPlatform`、`webLogger`。
- `common-web` 的入口函数使用 `defineApp`、`startApp`、`mountApp`、`renderApp`，
  不使用 `defineWeb`、`startWebApp`。
- `common-web` 的常量使用 `COLOR_THEMES`、`DEFAULT_COLOR_THEME`，不把包名写进
  `WEB_COLOR_THEMES`。
- `common-server` 的根领域对象保留 `Server` / `ServerDefinition`，因为它们就是框架定义的
  实体；HTTP 派生类型使用职责名，例如 `RouterRoleDefinition`，不使用
  `ServerRoleDefinition`。
- `common-core` 用 `ViewOf`、`EnvOf`、`StoresOf`、`ConfigsOf`、`ClientsOf`、
  `ServicesOf` 描述 core 及其单元视图，不再复制带 `Server` 前缀的同义类型。
- `common-core` 的纯数据 schema 工厂统一使用 `create*Schema`，例如
  `createQueryParamsSchema`、`createResponseSchema`；`common-server` 的 HTTP schema
  装配工厂使用 `createRouterSchema`。不把工厂写成难以区分常量还是函数的 `queryParamsSchema`。
- `common-base` 的结果值函数使用明确动作，例如 `createRandomString`、`getStartOfDay`、
  `shortId`；单一能力和默认实现继续通过 `LogFormatter` /
  `DefaultLogFormatter` 区分。
- `common-core` 的 Redis 队列仍用 `RedisQueue*`，因为 `Redis` 是具体基础设施域，
  不是包名；日志格式化同理使用 `LogFormatter*`。
- 不同包按各自边界命名能力契约：server 对外提供 `AuthProvider`（内核内部再编译为
  `AuthService`），web 对外提供 `AuthService`。调用方通过 `@taicode/common-server` 或
  `@taicode/common-web` 区分，不需要把包名塞进类型名。

### 6. 默认实现与能力契约不能重名

同一包内不能让接口和默认类共享一个名字。例如：

```ts
interface LogFormatter {}
class DefaultLogFormatter implements LogFormatter {}
```

这样可以明确区分「业务可以实现的契约」和「框架提供的可选实现」。包名负责区分服务端与
客户端，符号本身只区分契约和默认实现。

### 7. 子路径按能力命名，不暴露实现布局

- `package.json#exports` 逐项显式声明，不使用通配符。
- 子路径使用调用方理解的能力名，例如 `redis-queue`、`utils/cached-api`、
  `hooks/use-is-mobile`，不暴露 `internal`、`private` 或具体源码文件名。
- 测试支撑只能放在 `*/testing`，不能混入生产出口。
- 内部路由规划、模块装配器、可选 context hook 等实现细节不得从公共入口泄漏。

## 审查清单

新增或重命名公共 API 时逐项确认：

1. 名字是否描述职责，而不是实现细节或历史背景。
2. 是否与现有接口、类、类型或 Hook 重名或近似重名。
3. 工厂、声明器、Hook、装饰器是否使用正确词形。
4. 类型后缀是否准确表达 Options、Config、Result、State、Context 等职责。
5. 名字是否重复了包名或入口名，例如在 `common-web` 里使用 `Web*`、`defineWeb`。
6. 默认实现是否使用 `Default*`，接口是否使用能力名。
7. 是否新增了兼容别名；如果是，删除它并同步消费者。
8. 返回结果对象是否使用准确后缀，例如 `SigninCheckResult`，而不是含义模糊的动作名词。
9. 对应子路径是否确实需要公开，是否存在测试 API 泄漏。

## 自动约束

`pnpm run check:exports` 会检查：

- 显式导出、源码映射、测试出口隔离和 barrel 重复导出；
- 已删除的旧名称和旧子路径不能回流，包括 `common-server/core`、`common-server/schema`、
  `common-server/redis` 和已经完成的那批破坏性重命名；
- 公共符号不能使用 `Fn`、`Def`、`Ctx`、`Init` 缩写后缀；
- `common-web` 的公共导出不得包含 `Web` 或 `WEB` 字样，包名已经提供领域上下文；
- 除核心领域对象 `Server` / `ServerDefinition` 外，`common-server` 不得再新增
  `Server*` 公共名称。
- `common-core` 不得导入 Fastify、`common-server` 或 Commander；`common-command`
  不得导入 Fastify 或 `common-server`。

规则与源码冲突时，先修正规范或实现，不允许在脚本里添加无说明的例外。
