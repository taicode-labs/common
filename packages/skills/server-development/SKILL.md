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
4. **任何与测试数据库相关的改动**必须加载强制规则 [`test-database-isolation.md`](./references/test-database-isolation.md)。
5. 先搜索目标项目和已安装依赖中的现有抽象；只有现有能力不适用时才新增抽象。
6. 修改 API、Schema、Prisma 或生成链路后，执行对应的生成和窄范围验证。

## 强制规则：测试数据库隔离

**任何会写入、清理或 reset 数据库的测试，只能连接以 `_test` 结尾的 schema。** 这是跨项目强制项，不是可选项，也不是"每个项目自己决定"的事项。

三道闸门必须同时存在，缺一不可：

- **环境闸门**：测试入口确认当前环境可被清理，否则立即以非零状态退出。
- **隔离闸门**：启动时实际比较应用与测试连接串的 host、port、database、schema；相同即拒绝。
- **Schema 闸门**：测试全局初始化拒绝非 `_test` 结尾的 schema。

同时注意：**应用运行时 schema 绝不能以 `_test` 结尾**。否则派生的测试 schema 会与应用 schema 相同，隔离闸门会正确拒绝启动测试——此时应修正配置，而不是放宽守卫。

完整规则、检查清单和常见违规形态见 [`test-database-isolation.md`](./references/test-database-isolation.md)。新增或修改测试引导时必须逐条对照该清单。

后端包还必须提供可被证伪的自检 `pnpm run check:test-isolation`（串联进 `test`，并在 CI 的 lint 与 test 作业显式执行）；自检需同时做结构断言和"真实结算配置、验证拒绝行为"的断言。**判据是移除守卫后自检会红，不是文档写了规则。**

## Monorepo 工作流与协作约定

在 `taicode-labs` 的项目中，后端通常与 `web`、`deploy`、`scripts` 共享一个根 monorepo。优先遵循以下结构和脚本：

```text
project/
  package.json
  server/
  web/
  deploy/
  scripts/
```

常见根脚本逻辑：

```bash
pnpm run dev         # 同时启动后端与前端
pnpm test            # 运行全部 workspace 测试
pnpm run lint        # 统一代码检查
pnpm run build       # 构建所有项目
pnpm run dev:server  # 仅启动后端
pnpm run build:server
```

核心协作原则：

- 服务端先定义资源、权限和 schema，再决定 service 与 repository 责任。
- API 变化必须同步更新 OpenAPI/contract、生成 client、前端调用方和权限判断；不保留长期兼容路由。
- 共享依赖优先使用项目已有的 `@taicode/common-base`、`@taicode/common-server`、`@taicode/auth-sdk` 等公共包，不创建重复的“业务工具箱”。
- 数据库、运行时配置和迁移必须通过项目实际脚本执行，生产环境决不能将 destructive reset 作为普通启动流程。

## 编码细节优先级

这类项目的核心价值不在泛泛的架构名词，而在具体编码习惯是否稳定、可检验和跨项目复用。优先遵循：

- 路由仅做认证上下文、参数校验和响应适配；业务判断必须进入 service。
- `operationId`、path、权限和 API response 要统一，生成 client 后不能再手工维护。
- 数据库、事务、配置和权限要通过项目现有抽象和脚本驱动，不要在 handler 中临时插入私有逻辑。
- 错误码必须稳定，日志必须结构化，敏感信息必须脱敏。
- 测试覆盖正常路径、权限拒绝、状态冲突和依赖失败等边界条件。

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
- 不把领域业务规则、端口和 API 前缀写成跨项目硬规则。
- 测试连接变量名由目标项目现有配置决定，不假设所有项目使用同一名称；但**测试库隔离本身是强制项**，不在此列，见「强制规则：测试数据库隔离」。
