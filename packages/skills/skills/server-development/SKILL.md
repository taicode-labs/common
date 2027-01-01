---
name: server-development
description: 'Server architecture and development standards for defineServer, Fastify, Zod, Prisma, PostgreSQL, gateways, scheduling, resilience, OpenAPI routes, authentication, permissions, lifecycle and backend tests. Use when implementing, reviewing, debugging, or designing a taicode-labs TypeScript backend; inspect the target project and current framework exports first.'
---

# Server Development

## 适用范围

本 Skill 面向 `taicode-labs` 组织内采用 TypeScript 后端工程体系的项目。仅当当前仓库属于该组织，或用户明确要求采用 `taicode-labs` 后端规范时加载；不要把其中的 API、权限、迁移或发布约定自动应用到其他组织或个人项目。

提供所有适用 TypeScript 后端项目都应遵循的架构、分层、API 契约、数据访问、权限、生命周期和验证规范。目标项目的代码、配置和领域模型用于确认具体实现与同步变更范围；公共 Skill 不依赖某个业务仓库文档才能理解。

## 使用方式

1. 读取目标 server 的 `package.json`、服务定义入口、最近邻单元和测试，再决定命令与实现方式。
2. 新增服务、治理模块边界、调整依赖或生命周期时加载 [`define-server.md`](./references/define-server.md)。
3. 新增或修改表、关系、约束、索引、事务、软删除和迁移时加载 [`database-design.md`](./references/database-design.md)。
4. 实现代理网关、协议透传、插件链、调度、故障转移、流式响应、健康冷却或上游探测时加载 [`gateway-and-resilience.md`](./references/gateway-and-resilience.md)。
5. 业务分层、配置、日志和数据库访问实现加载 [`backend.md`](./references/backend.md)。
6. API 变更加载 [`api-contract.md`](./references/api-contract.md)，验证和生成物加载 [`workflow.md`](./references/workflow.md)。
7. **任何与测试数据库相关的改动**必须加载强制规则 [`test-database-isolation.md`](./references/test-database-isolation.md)。
8. 先搜索目标项目和已安装 common 依赖中的现有能力；只有现有能力不适用时才新增抽象。
9. 修改 API、Schema、Prisma 或生成链路后，执行对应生成和窄范围验证；跨层变更再运行消费者与完整构建。

## 强制规则：测试数据库隔离

**任何会写入、清理或 reset 数据库的测试，只能连接以 `_test` 结尾的 schema。** 这是跨项目强制项，不是可选项，也不是"每个项目自己决定"的事项。

两道闸门必须同时存在，缺一不可。两者都内置在 `loadEnvironment({ mode: 'test' })` 中：

- **环境闸门**：测试入口确认当前环境可被清理，否则立即以非零状态退出。
- **Schema 闸门**：测试全局初始化拒绝非 `_test` 结尾的 schema。

两条命名不变式还必须同时成立：测试 schema 必须以 `_test` 结尾，应用运行时 schema 绝不能以 `_test` 结尾。这样测试目标与应用目标在结构上不可能相同，不需要在运行期比较两份连接串。

完整规则、检查清单和常见违规形态见 [`test-database-isolation.md`](./references/test-database-isolation.md)。新增或修改测试引导时必须逐条对照该清单。

测试入口不要再包一层自建闸门或第二套 env 加载逻辑：`createTestServer`、`scripts/test.js` 与直连工厂的单测都调用同一个 `loadEnvironment({ mode: 'test' })`。闸门本身有行为单测覆盖；判据是移除守卫后测试会红，不是文档写了规则。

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
- API 变化先判定 `MAJOR` / `MINOR` / `PATCH`，再同步更新 OpenAPI/contract、生成 client、前端调用方和权限判断；同一 `MAJOR` 内保持双向兼容，不保留长期兼容路由。
- 共享依赖优先使用项目已有的 `@taicode/common-base`、`@taicode/common-server`、`@taicode/auth-sdk` 等公共包，不创建重复的“业务工具箱”。
- 数据库、运行时配置和迁移必须通过项目实际脚本执行，生产环境决不能将 destructive reset 作为普通启动流程。

## 编码细节优先级

这类项目的核心价值不在泛泛的架构名词，而在具体编码习惯是否稳定、可检验和跨项目复用。优先遵循：

- 入口只做协议适配：路由不访问 store/env，不承担业务判断；业务、事务和资源归属进入 service。
- 定义与执行分离：定义保持纯声明，`startServer`、`generateOpenApi`、`createTestServer` 各自消费同一份定义。
- 依赖用显式引用声明，声明顺序就是依赖顺序；类型视图和运行期视图都不允许出现未声明依赖。
- `operationId`、path、权限和 API response 统一从服务端契约生成，生成 client 后不能再手工维护第二份契约。
- 数据库建模先守两条：主表只留稳定字段，同类能力扩展通过新增行、子表、关系或 JSON 完成；模型字段按固定语义块排序，不能随手追加在末尾。数据所有权、字段语义、约束、索引、事务和迁移遵循数据库设计规范；数据库、事务、配置、seed 和权限通过框架单元及项目脚本驱动，不在 handler 中临时插连接或全局状态。
- 错误在拥有依赖语义的单元边界翻译为稳定类型和 code；日志结构化，敏感信息默认脱敏。
- 网关与调度把控制面、数据面、观察面分开；协议默认透传，插件权限、失败分类、健康冷却和派生事实边界明确。
- 测试覆盖正常路径、权限拒绝、状态冲突和依赖失败等边界条件。

## 决策流

- 新功能：先确定资源边界和用例，再确定 store/config/client/service/plugin/route 单元与生命周期。
- API 变更：先加载 API 契约规范，完成 operationId/path/错误和内部调用方同步方案，再实现 route 和 service。
- 数据库变更：先回答“下个月增加一种同类能力是否还要改主表”，再确定模型所有者、事实与派生边界、字段所属语义块、约束、索引、事务和生命周期，最后评估发布期间是否存在新旧实例重叠及迁移顺序。
- 网关/调度变更：先明确协议改写白名单、插件契约、候选规划、逐次尝试、超时阶段、故障分类和观察旁路，再实现请求热路径。
- 故障修复：先复现并锁定边界条件，补回归测试，再修复根因；不要只改错误消息或绕过校验。

交付必须包含实现、生成物、测试和变更影响说明；只修改某一层而未验证上下游不算完成。

## 强制规则：保留经验候选并提醒用户确认

- 在当前任务内持续保留“经验候选”：用户对实现、数据模型、API 或交互提出的建议、纠正或明确新偏好，重复出现的问题根因，以及经过代码、测试或运行验证的非显然工程决策。保留用户原话或准确摘要、依据、拟提炼规则和适用范围。
- 用户纠正修复完成、同类问题第二次出现、任务交付、提交或发布前主动复盘。存在候选时用简短清单说明建议原则、证据、是组织通用还是项目专用，以及建议更新哪个 Skill/reference，询问用户是否固化。
- 只有适用于多个 `taicode-labs` 项目且已验证的规则才进入共享 Skill；项目表名、端口、领域模型和一次性修复不写成组织规范。与现有规则冲突时明确指出旧条款。
- 用户未明确要求或确认前，不修改共享 Skill。确认后再搜索现有归属并做最小一致修改；规则替代旧条款时立即删除旧口径，保持 Skill 自包含，并完成链接、官方 CLI 发现、构建和 `git diff --check` 验证。

## 不应假设

- 不假设所有项目使用同一种顶层编排；先读取根目录和 workspace scripts。
- 不假设所有 `web` 的 `test` 都是单元测试；先读目标 package scripts。
- 不假设 server build 一定会生成 Prisma Client。
- 不手工编辑自动生成的 API client、OpenAPI JSON 或 Prisma generated 文件。
- 不把领域业务规则、端口和 API 前缀写成跨项目硬规则。
- 不把 `generateOpenApi` 写成需要数据库、Redis、有效 config 或生产 secret 的重型启动路径。
- 测试连接变量名由目标项目现有配置决定，不假设所有项目使用同一名称；但**测试库隔离本身是强制项**，不在此列，见「强制规则：测试数据库隔离」。
