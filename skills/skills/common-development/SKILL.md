---
name: common-development
description: 'Cross-project architecture, common package standards, and shared Skill maintenance. Use when designing package boundaries, dependency ownership, shared abstractions, public exports, or coordinated changes across taicode-labs repositories; or when consolidating verified engineering experience and maintaining taicode-labs skills. Inspect target manifests, exports, consumers, and current skills first.'
---

# Common Development

## 适用范围

本 Skill 面向 `taicode-labs` 组织内的公共包和跨项目架构。仅当当前仓库属于该组织，或用户明确要求采用 `taicode-labs` common 规范时加载；不要把组织内部的包边界、依赖归属、消费者同步升级或发布约定自动应用到其他项目。

这里定义跨项目的架构边界和决策原则，不充当某个业务仓库的文档索引。目标仓库的 `package.json`、exports、源码、配置、测试和现行规范用于确认如何落地；在组织已经定义通用规则时，不因单个项目的历史实现而降低规则。

## 使用方式

1. 先读取目标仓库和相关包的 `package.json`、exports、source 入口与真实消费者。
2. 设计或评审项目分层、包职责、依赖归属、契约边界和公共抽象时加载 [`architecture.md`](./references/architecture.md)。
3. 实现、升级或迁移 `@taicode/common-*` 能力时加载 [`common-library.md`](./references/common-library.md)。
4. 修改服务接口、公共导出、事件、配置、版本号、发布通道或跨服务依赖时，加载 [`versioning.md`](./references/versioning.md)。
5. server 的单元装配加载 `server-development`；Web 模块内核、路由和界面原则加载 `web-development`；项目 CLI 加载 `command-development`；部署边界加载 `deployment-development`。
6. 保留用户纠正、总结开发经验、判断是否沉淀或维护任何 Skill 时，加载 [`skill-maintenance.md`](./references/skill-maintenance.md)。

## 强制规则：版本号表达兼容边界

- 在修改公共契约前先判定 `MAJOR` / `MINOR` / `PATCH`；无法证明兼容时按 `MAJOR` 处理。
- 同一 `MAJOR` 内必须同时接受旧请求并让旧调用方安全消费新响应；预发布不豁免该规则。
- 破坏性变化同步升级生产者、生成物、调用方和测试后删除旧实现，不用长期兼容别名掩盖新的 `MAJOR`。
- `common` 六个公开包始终同一版本；服务制品的精确版本不可变，`MAJOR` 通道用于大版本同位锁定，回滚固定精确版本或 digest。
- 消费方使用新 minor 能力时必须声明最低生产者版本并在部署前验证，不能只凭 `:MAJOR` 可达推断兼容。

## 强制规则：保留经验候选并提醒用户确认

- 在当前任务内持续保留“经验候选”：用户提出的建议、纠正或明确新偏好、重复问题的根因、经过验证的非显然架构/数据库/API/UI/部署决策。保留原话或准确摘要、依据、拟提炼规则和适用范围，不在处理前丢弃。
- 在用户纠正修复完成、同类问题第二次出现、任务交付、提交或发布前主动复盘。存在候选时用简短清单告诉用户“哪条经验、依据是什么、建议写入哪个 Skill/reference”，询问是否固化。
- 只有适用于多个 `taicode-labs` 项目且已验证的规则才进入共享 Skill；项目特例留在项目文档，未验证或一次性的内容暂缓。与现有 Skill 冲突时必须指出旧条款。
- 用户未明确要求或确认前，不修改共享 Skill。确认后按 `skill-maintenance.md` 搜索现有归属、做最小一致修改、保持自包含并完成链接、CLI 发现、构建和差异检查。

## 决策流

1. 先判断这是组织级通用语义、单个产品的业务规则，还是仅本地可用的实现细节。
2. 确定责任所有者：定义、装配、执行、契约、视觉与交互、持久化分别归谁，避免一个模块同时承担全部角色。
3. 从 exports 和消费者确认公开 API；未导出源码、框架内部形状和传递依赖都不是可依赖的契约。
4. 用 `architecture.md` 的晋升门槛评估是否进入 common，并用“依赖跟着 import 走”核对依赖归属。
5. 按 `versioning.md` 判定版本影响、跨服务最低版本和发布通道。
6. 破坏性变更在同一工作项中同步公共包、生成物和全部内部消费者；完成后删除旧 API、别名和临时适配。
7. 在公共包自身和至少一个真实消费者上验证类型、测试、构建、打包出口和运行时副作用，确认没有环依赖或隐式全局行为。
8. 任务结束前检查经验候选，主动向用户列出值得固化的组织原则和推荐落点，确认后再回写 Skill。
