---
name: server-development
description: 'Server development standards for Fastify, Zod, Prisma, PostgreSQL, OpenAPI routes, services, modules, authentication, permissions, and backend tests. Use when implementing, reviewing, debugging, or designing a TypeScript backend; inspect the target project before applying any domain rule.'
argument-hint: 'Describe the project, workspace, feature, or code slice to implement.'
---

# Server Development

## 适用范围

本 Skill 面向 `taicode-labs` 组织内采用 TypeScript 后端工程体系的项目。仅当当前仓库属于该组织，或用户明确要求采用 `taicode-labs` 后端规范时加载；不要把其中的 API、权限、迁移或发布约定自动应用到其他组织或个人项目。

提供所有适用 TypeScript 后端项目都应遵循的分层、API 契约、数据访问、权限和验证规范。目标项目的代码、配置和领域模型用于确认具体实现与同步变更范围。

## 使用方式

1. 读取目标 server 的 `package.json`、最近邻模块和测试，再决定命令与实现方式。
2. 后端分层和数据库任务加载 [`backend.md`](./references/backend.md)。
3. API 变更加载 [`api-contract.md`](./references/api-contract.md)，验证和生成物加载 [`workflow.md`](./references/workflow.md)。
4. 先搜索目标项目和已安装依赖中的现有抽象；只有现有能力不适用时才新增抽象。
5. 修改 API、Schema、Prisma 或生成链路后，执行对应的生成和窄范围验证。

## 决策流

- 新功能：先确定资源边界和用例，再确定 schema、授权、事务和持久化责任。
- API 变更：先加载 API 契约规范，完成 operationId/path/错误和内部调用方同步方案，再实现 route 和 service。
- 数据库变更：先评估发布期间是否存在新旧实例重叠、索引和迁移顺序，再修改 Prisma schema。
- 故障修复：先复现并锁定边界条件，补回归测试，再修复根因；不要只改错误消息或绕过校验。

交付必须包含实现、生成物、测试和变更影响说明；只修改某一层而未验证上下游不算完成。

## 不应假设

- 不假设所有项目使用同一种顶层编排；先读取根目录和 workspace scripts。
- 不假设所有 `web` 的 `test` 都是单元测试；先读目标 package scripts。
- 不假设 server build 一定会生成 Prisma Client。
- 不手工编辑自动生成的 API client、OpenAPI JSON 或 Prisma generated 文件。
- 不把领域业务规则、端口、API 前缀和测试数据库变量写成跨项目硬规则。
