---
name: web-development
description: 'Web architecture and development standards for defineApp, React, TypeScript, Vite, typed routes and search, state services, authentication, permissions, design language, internationalization, generated API clients and browser verification. Use when implementing or reviewing a taicode-labs frontend; inspect current exports and neighboring patterns first.'
---

# Web Development

## 适用范围

本 Skill 面向 `taicode-labs` 组织内采用 React、Vite 和生成式 API client 的项目。仅当当前仓库属于该组织，或用户明确要求采用 `taicode-labs` Web 规范时加载；不要把其中的路由、权限展示、UI 或 API client 约定自动应用到其他项目。

提供所有适用 Web 前端项目都应遵循的模块内核、状态、路由、权限、视觉语言、国际化、API client 和浏览器验证规范。目标项目的代码、配置和领域模型用于确认具体实现与同步变更范围；通用规则写在 Skill 内，不依赖业务仓库文档才能理解。

## 使用方式

1. 读取目标 web 的 `package.json`、Vite 配置、`defineApp` 组合根、路由树、`modules.auth` 和最近邻页面。
2. 新增应用、设计模块依赖、调整生命周期、guard、search、client 或平台边界时加载 [`architecture.md`](./references/architecture.md)。
3. 页面、组件、状态、可访问性和视觉任务加载 [`frontend.md`](./references/frontend.md)。
4. API client 或生成链路任务加载 [`api-contract.md`](./references/api-contract.md)。
5. 需要公共组件时，检查目标项目依赖的 `@taicode/common-web` 真实 exports 和现有用法，不假设某个子路径必然可用。
6. 优先使用仓库现有 scripts 和组件模式，完成后运行目标 web 的窄范围验证，并在真实浏览器检查桌面与移动端关键路径。

不要手工编辑 `clients/**/*.gen.ts`、OpenAPI JSON 或其他生成物；修改后端契约后重新生成。

## 分层与 API 同步主线

前后端通过一份服务端契约同步，不手工维护第二份接口或 DTO：

```text
后端 Prisma/Router/Zod
  -> Swagger/OpenAPI
  -> server/build/openapi-gen.ts
  -> web/build/api-gen.ts
  -> web/source/clients/<service>
```

前端交付必须遵守：

- 先确认应用组合根、路由树、auth service、布局和状态归属，再新增页面或表单。
- `app.ts` 只逐项 import 与登记到 `modules` / `runtime`，遵循分散声明、集中组装；auth / i18n / error 等每项都由职责文件导出普通对象，业务实现放独立模块。不得内联实现，也不得另建导出整份 `modules` / `runtime` 的聚合模块。
- 业务逻辑放在全局 service；页面只消费 service 并持有纯 UI 状态，不创建页面级 service 或模块级单例。
- 页面必须覆盖加载、空数据、错误、无权限、提交中和失败恢复状态；前端隐藏不能代替后端授权。
- service/client 传播结构化错误，不直接调用 UI 反馈；应用级错误策略与组件按交互场景决定 toast、导航、状态码或局部恢复。
- 复用 common-web 的视觉 token、表面、控件、布局和通用组件；缺组件先在 common 评估通用抽象，不在业务仓复制一套设计系统。
- 路由、search 与链接使用内核 schema 和类型化 API；浏览器 path 表达稳定信息架构，业务实体 ID 和筛选进入 typed search。
- API 契约变更先判定服务版本影响，再同步更新 `operationId`/path、生成 client、类型使用、权限键、缓存、文案和测试；不能把破坏性变化当成普通 client 再生成，也不能只改 UI 表单。

## 编码细节优先级

前端不是只靠组件拼接，而是要把状态、权限、请求、错误和国际化边界一起处理好。关键实现要求：

- 首次加载、自动刷新、筛选和分页默认安静；创建、更新、删除等用户主动动作才给成功反馈，错误展示不重复弹层。
- 认证、当前用户和权限快照由应用级 auth service 持有；guard、菜单、`PermissionGuard` 和按钮都消费同一事实。
- 设计 token、单层表面、字号、控件高度、颜色、焦点和响应式规则来自 common；业务不写魔法 px、硬编码状态色或第二套主题机制。
- Service 只做请求编排、状态更新和错误传播；Toast、Dialog、导航由组件或应用级策略处理。
- 表单、权限、URL search 和 route guard 必须与后端契约一致；共享组件自带多语言文案，业务不再逐处传。

## 决策流

- 新页面：先定义稳定 path、typed search、权限层级、loader/service 数据归属和全部状态，再拆组件。
- 新交互：先判断状态属于 URL、服务端数据、跨页面业务状态、表单草稿还是临时 UI，再选择归属。
- API 变更：先确认生成 client 和错误 code，再更新调用方、缓存 key、权限展示和国际化文案。
- 权限问题：先区分未认证、无权限、资源不存在和网络失败，不用隐藏按钮代替后端授权。

交付必须覆盖主要成功路径、拒绝路径、异常恢复和窄屏操作，并完成生成物、类型检查、构建及真实浏览器验证。

## 强制规则：保留经验候选并提醒用户确认

- 在当前任务内持续保留“经验候选”：用户对布局、交互、组件职责、状态归属或文案提出的建议、纠正或明确新偏好，重复出现的体验问题根因，以及经过桌面/移动端浏览器验证的非显然设计或架构决策。保留用户原话或准确摘要、依据、拟提炼规则和适用范围。
- 用户纠正修复完成、同类问题第二次出现、任务交付、提交或发布前主动复盘。存在候选时用简短清单说明建议原则、证据、是组织通用还是项目专用，以及建议更新哪个 Skill/reference，询问用户是否固化。
- 只有适用于多个 `taicode-labs` 项目且已验证的规则才进入共享 Skill；某个产品页面、业务文案、领域组件和一次性样式修补不写成组织规范。与现有规则冲突时明确指出旧条款。
- 用户未明确要求或确认前，不修改共享 Skill。确认后再搜索现有归属并做最小一致修改；规则替代旧条款时立即删除旧口径，保持 Skill 自包含，并完成链接、官方 CLI 发现、构建和 `git diff --check` 验证。
