# Common 包边界

本文件规定每个 common 包**拥有什么**、**不拥有什么**。判断一个能力该放哪，
先问「它是跨产品的通用语义，还是某个产品的业务规则」。

## 总原则

- **视觉与交互规范由 common 全权负责。** 业务项目不再各自维护一套「表面、字号、
  按钮尺寸、错误提示、加载骨架、图表配色」的规则；它们只提供导航数据、权限判断和
  领域字段。
- **组件自带国际化。** 每个公共组件把自己的文案写成按语言分组的 `messages`
  对象，用 `useTranslate(messages)` 拿到绑定当前语言的 `t`；它只向全局 i18n 借
  「当前语言」，不要求应用把组件词条合并进全局语言包，业务也不再逐处传文案。
- **业务只做适配，不复制实现。** 当一个业务组件和另一个产品重复时，把实现下沉到
  common，业务侧保留一个薄适配（映射 props / 提供领域 loader）。

## 依赖归属

**依赖跟着 import 走。** 应用只声明自己源码、构建配置直接使用的包，以及
`react` / `react-dom` / `fastify` 这类必须由宿主提供的 peer。共享包的内部实现依赖
由共享包自己声明，业务应用不重复安装；应用确实直接 import 某个包时，再单独声明。

完整判定规则、归属表和迁移步骤见
[应用依赖治理](../guides/app-dependencies.md)。

运行时依赖方向固定：

```text
@taicode/common-base
   ↑                  ↑
@taicode/common-core  @taicode/common-web
   ↑          ↑
common-server  common-command
   ↑          ↑
server       command
```

`common-core` 提供公共业务单元与运行时；`common-server` 与 `common-command` 是并列适配器，
互不依赖。业务项目的 `packages/core` 保存可复用的 store / config / client / service 单元声明，
server 与 command 按自身需要直接组合，不先把它们包成一个全局 Core 根对象。

## 工作区结构

```text
packages/         运行时公共包（base / core / server / command / web）
skills/           开发规范资产，独立于运行时依赖图
demo/packages/    与真实项目对齐的示例项目（core / server / command / console）
```

分包只按真实依赖边界判断：只有使用方、安装依赖或运行环境确实需要独立时才拆包。
同一个 Web 运行时与视觉体系保持在 `common-web`，不按目录概念拆成多个包。

## Base

`@taicode/common-base` 提供缓存、错误处理、日志、事件和流程控制等跨运行环境工具，
不依赖 React、Fastify 或具体业务服务。

## Core

`@taicode/common-core` 提供与 HTTP、CLI、Web 框架无关的业务单元与运行时：store /
config / client / service、`createCoreContext`、seed、env、配置刷新、接口形状 schema、权限契约、角色校验，
以及依赖 Node 运行时的 Redis store / cache / client 与 Redis 队列。它不依赖 Fastify、
`common-server`、Commander 或 Web。

HTTP、CLI、Worker 等进程入口都必须复用正式业务单元，并按自身需要组合；不先构造一个全局 Core 根对象，也不复制领域实现。

## Server

`@taicode/common-server` 只提供 HTTP 传输层：Fastify、`defineServer`、`defineRouter`、
`definePlugin`、`defineAuth`、响应信封、OpenAPI、进程与测试入口。它依赖 `common-core`，
不得再公开或转发 core 工厂、schema、env、权限契约、Redis cache 或 Redis 队列。

## Command

`@taicode/common-command` 提供项目 CLI 的声明、输入校验、secret、确认、输出、退出码
和 `createCoreContext(definition)` 机制。它直接依赖 `common-core`，不依赖 `common-server`、
Fastify 或 HTTP；项目在 `packages/command` 中调用自己的领域 service，并遵守
[Command 架构规范](./command-architecture.md)。

## Web

`@taicode/common-web` 提供 React 业务工具、Hooks、浏览器 API 封装、通用组件、
布局骨架与视觉规范。**产品视觉规范同样由它拥有**，不再由各业务项目维护。

组件按层组织：

| 目录 | 职责 | 例子 |
| --- | --- | --- |
| `ui/` | 无业务语义的原语 | `Button`、`Drawer`、`ThemeSwitcher`、`ColorThemeSwitcher` |
| `components/` | 带通用业务语义、但不绑定领域模型 | `CardStack`、`DataTable`（含 `DataTableSelection`）、`FilterBar`、`Pagination`、`IdCell`、`EntityReference`、`UserSearch`、`SurfaceCard` / `CollapsibleSurface`、`UserMenu` |
| `features/` | 完整业务流程；内置 Provider / Dialog 由根运行时或布局组装 | `ConfirmDialog`、`useInputConfirm`、`useSignin`、`SystemConfigContent` / `SystemConfigCard` / `useSystemConfigCatalog` / `useConfigEditor` |
| `layout/` | 应用外壳 | `workspace`、`manage` |
| `utils/` | 浏览器相关工具 | `avatar`、`cached-api`、`http-error`、`redirect` |

系统配置页的公共层只统一目录加载、卡片、编辑弹窗与草稿状态；配置键、字段、
默认值、校验和提交载荷仍由业务持有。用法见
[`features/system-config/README.md`](../../packages/web/source/features/system-config/README.md)。

## Skills

`skills/` 是供开发代理和团队复用的知识资产，与发布到运行时的包保持分离。
