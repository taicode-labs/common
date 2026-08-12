---
name: web-development
description: 'Web development standards for React, TypeScript, Vite, routing, UI components, internationalization, frontend permissions, and generated API clients. Use when implementing, reviewing, debugging, or designing a frontend; inspect the target project before applying any domain rule.'
argument-hint: 'Describe the web page, route, component, or client change to implement.'
---

# Web Development

## 适用范围

本 Skill 面向 `taicode-labs` 组织内采用 React、Vite 和生成式 API client 的项目。仅当当前仓库属于该组织，或用户明确要求采用 `taicode-labs` Web 规范时加载；不要把其中的路由、权限展示、UI 或 API client 约定自动应用到其他项目。

提供所有适用 Web 前端项目都应遵循的页面、路由、权限展示、UI、国际化和 API client 规范。目标项目的代码、配置和领域模型用于确认具体实现与同步变更范围。

## 使用方式

1. 读取目标 web 的 `package.json`、Vite 配置、路由树和最近邻页面。
2. 页面、路由和 UI 任务加载 [`frontend.md`](./references/frontend.md)。
3. API client 或生成链路任务加载 [`api-contract.md`](./references/api-contract.md)。
4. 需要公共组件时，检查目标项目依赖的公共包 exports 和现有用法，不假设某个公共组件必然可用。
5. 优先使用仓库现有 scripts 和组件模式，完成后运行目标 web 的窄范围验证。

不要手工编辑 `clients/**/*.gen.ts`、OpenAPI JSON 或其他生成物；修改后端契约后重新生成。

## Monorepo 集成与 API 同步规则

在 `taicode-labs` 的 monorepo 中，前端通常是 `web/` workspace，后端是 `server/` workspace。推荐按以下顺序协作：

```text
后端 Prisma/Router/Zod
  -> Swagger/OpenAPI
  -> server/build/openapi-gen.ts
  -> web/build/api-gen.ts
  -> web/source/clients/<service>
```

前端交付必须遵守：

- 先读取现有 route、layout、权限和状态模式，再新增页面或表单。
- 页面的数据状态、空状态、错误状态和权限状态必须完整覆盖，不只靠前端隐藏按钮掩盖后端授权问题。
- 使用 `catchIt`、Service 层和统一的 toast/错误映射处理异步请求；不要在 Service 层直接调用 UI 反馈。
- 若项目使用 shadcn/ui、CommandPalette、AppSidebar、ServiceProvider 等全局方案，应先查现有实现再扩展，不自创一套完全不同的模式。
- 如果 API 契约变更，必须同步更新 `operationId`/path、生成 client、类型使用、权限展示和测试；不能只改 UI 表单。

## 编码细节优先级

前端不是只靠组件拼接，而是要把状态、权限、请求、错误和国际化边界一起处理好。关键实现要求：

- 页面状态要区分首次加载、空数据、错误、无权限、提交中和成功恢复。
- Service 层只做请求编排和错误传播；Toast、Dialog、导航属于组件层。
- `catchIt` 要与 `Service`、`Toaster` 和 `URL Search Params` 一起使用，而不是零散 try/catch。
- 设计系统 token、layout 与 shadcn 组件应复用已有方案，不靠硬编码样式和独立设计方式。
- 表单、权限和 route guard 必须保持和后端契约一致，不能只在前端隐藏按钮。

## 决策流

- 新页面：先定义 route 输入、权限层级、数据状态和空/错/加载状态，再拆组件。
- 新交互：先判断状态属于 URL、服务端缓存、表单草稿还是临时 UI，再选择存放位置。
- API 变更：先确认生成 client 和错误 code，再更新调用方、缓存 key、权限展示和国际化文案。
- 权限问题：先区分未认证、无权限、资源不存在和网络失败，不用隐藏按钮代替后端授权。

交付必须覆盖主要成功路径、拒绝路径和异常恢复路径，并完成生成物、类型检查和关键页面验证。
