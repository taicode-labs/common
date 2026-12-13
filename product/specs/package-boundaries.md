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
`react` / `react-dom` / `fastify` 这类必须由宿主提供的 peer。`common-web` /
`common-server` 的内部实现依赖（Radix、`clsx`、`tailwind-merge`、`sonner`、
`cmdk` 等）由共享包自己声明，业务应用不重复安装；应用确实直接 import 某个包时，
再在应用里单独声明。

完整判定规则、归属表和迁移步骤见
[应用依赖治理](../guides/app-dependencies.md)。

## Base

`@taicode/common-base` 提供缓存、错误处理、日志、事件和流程控制等跨运行环境工具，
不依赖 React、Fastify 或具体业务服务。

## Server

`@taicode/common-server` 提供 Redis 队列、Schema 校验和 Fastify 集成能力。它不拥有
业务数据模型，业务规则应留在调用方服务中。

## Web

`@taicode/common-web` 提供 React 业务工具、Hooks、浏览器 API 封装、通用组件、
布局骨架与视觉规范。**产品视觉规范同样由它拥有**，不再由各业务项目维护。

组件按层组织：

| 目录 | 职责 | 例子 |
| --- | --- | --- |
| `ui/` | 无业务语义的原语 | `Button`、`Drawer`、`ThemeSwitcher`、`ColorThemeSwitcher` |
| `components/` | 带通用业务语义、但不绑定领域模型 | `DataTable`（含 `DataTableSelection`）、`FilterBar`、`Pagination`、`IdCell`、`EntityReference`、`UserSearch`、`SurfaceCard`、`HeaderUserMenu` / `ManageSidebarUserMenu` |
| `features/` | 完整业务流程；内置 Provider / Dialog 由根运行时或布局组装 | `ConfirmDialog`、`useInputConfirm`、`useSignin`、`SetupTemplate` / `useSetupCheck`、`SetupBootstrapLayout` / `SetupBootstrapForm` / `BootstrapSetupPage`、`SystemConfigContent` / `SystemConfigCard` / `useSystemConfigCatalog` / `useConfigEditor` |
| `layout/` | 应用外壳 | `workspace`、`manage` |
| `utils/` | 纯函数 | `datetime`、`date-range`、`short-id` |

系统配置页的公共层只统一目录加载、卡片、编辑弹窗与草稿状态；配置键、字段、
默认值、校验和提交载荷仍由业务持有。用法见
[`features/system-config/README.md`](../../packages/web/source/features/system-config/README.md)。

## Skills

`packages/skills` 是供开发代理和团队复用的知识资产，与发布到运行时的包保持分离。
