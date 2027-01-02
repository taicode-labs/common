# taicode-labs Shared Skills

本包是 `taicode-labs` 组织内部项目共享的 Agent Skills 集合，遵循 Agent Skills 与 [`skills`](https://github.com/vercel-labs/skills) 的标准 npm 包布局。每个 Skill 位于 `skills/<name>/`，入口固定为该目录根部的 `SKILL.md`。Skills 本身是组织内部项目设计与实施的规范来源，不是任何业务仓库文档的索引，也不是面向所有用户项目的通用默认规则。

## 当前 Skills

- [`server-development`](./skills/server-development/)：`defineServer`、单元与生命周期、数据库设计、网关与韧性、OpenAPI、权限、后端测试和交付。
- [`web-development`](./skills/web-development/)：`defineApp` 模块内核、路由与 search、状态、认证权限、视觉语言、API client 和浏览器验收。
- [`common-development`](./skills/common-development/)：包职责、依赖归属、定义与契约边界、版本与接口兼容、公共抽象晋升、跨项目架构决策，以及经验复盘和 Skill 维护流程。
- [`deployment-development`](./skills/deployment-development/)：制品、运行时、健康检查、版本阶段与迁移、发布授权和回滚设计。
- [`command-development`](./skills/command-development/)：项目 CLI 的职责准入、领域调用、secret、确认、退出码、组合部署和测试规范。

## 适用范围

当满足以下任一条件时，必须加载对应 Skill：

- 目标仓库属于 `taicode-labs` 组织。
- 用户明确授权将本规范用于该仓库。
- 项目采用或正在接入本组织约定的 TypeScript server、web、common package 或 deployment 工程体系。
- 用户希望遵循本组织的工程约定，而不是仅需要通用技术问题的解答。

在这些仓库中，Skill 内的**强制规则**不因项目差异而降级为建议。当前明确标记为强制的是 [测试数据库隔离](./skills/server-development/references/test-database-isolation.md)：任何会写入、清理或 reset 数据库的测试，只能连接以 `_test` 结尾的 schema，并由 `loadEnvironment({ mode: 'test' })` 内置的环境闸门与 Schema 闸门共同保护。

在其他组织、个人项目或客户项目中发现这些 Skills 时，不应自动加载或将其作为项目规范；应先确认用户明确要求采用，或改用更通用的 Skill。Skills 中的组织范围是适用边界，不是权限控制，真正的安装范围仍由 Skill 文件所在目录决定。

## 规范来源

这些 Skill 的架构规范以 `common/product/specs` 和 `common/product/guides` 的现行口径为维护时的重要来源，并结合组织内多个仓库已验证的工程实践。Skill 是安装后的自包含规范，不在运行时要求读取某个业务仓库或 `common/product`；`common/product` 发生架构变化时，应在同一工作项中同步审阅并更新受影响 Skill。提炼时保持以下原则：

- 保留可复用的工程约束，不复制单一业务代码中的硬编码配置。
- 只纳入适用于多个 `taicode-labs` 项目的通用规则：包边界、依赖方向、模块生命周期、契约同步、视觉归属、迁移阶段和发布安全。
- 对版本号、端口、环境名和非公共配置使用“按项目实际配置校验”的表述，而不是写死固定值。

## npm 安装与自动加载

`@taicode/skills` 是标准 npm 技能包，不提供自定义安装器。使用社区标准工具 [`skills`](https://github.com/vercel-labs/skills) 完成安装、自动加载和更新：

```bash
pnpm add -D skills @taicode/skills
pnpm exec skills sync -y
```

`skills sync` 会扫描已安装 npm 依赖中的 `skills/<name>/SKILL.md`，并把 Skills 链接到当前项目的 `.agents/skills/` 以及检测到的 Agent 目录。因为默认使用链接，`@taicode/skills` 升级后执行一次 `skills sync` 即可更新，不需要手工复制或维护另一套同步工具。

推荐在目标项目的 `package.json` 中加入：

```json
{
  "scripts": {
    "prepare": "skills sync -y"
  }
}
```

这样每次安装或更新依赖后都会自动重新链接最新 Skills。常用检查命令：

```bash
pnpm exec skills list
pnpm exec skills check
```

需要为特定 Agent 生成链接时，使用 `skills sync` 的 `-a` 参数，例如 `pnpm exec skills sync -a codex -a claude-code -y`。Skills 应安装到具体项目，使规范随项目依赖版本化；不要用用户级目录模拟组织级安装。

## 维护原则

- Skill 名称保持短、按职责命名，不重复添加 `taicode` 前缀；组织范围由本文档和各 Skill 的适用范围声明表达。
- 通用设计规则、实施流程和安全边界必须写在 Skill 内部，不能要求读取某个业务项目的文档才能理解规范。
- 目标项目的代码、配置和脚本只用于验证规范如何落地，不能反向改变或补充 Skill 的规范；只有明确纳入组织约定的项目才适用这些规则。
- 不把具体业务领域、项目脚本、端口、域名、API 前缀或部署平台写成所有项目必须采用的规则。
- 只记录当前有效架构；被否决的方案、旧名称和迁移过程由 git 保存，不留在 Skill 中继续指导开发。
- 对容易漂移的版本、命令和 exports，只描述选择原则；实施时检查目标项目的实际配置。
- 涉及目标仓库行为的强制规则必须在仓库中实际可验证（有守卫代码或 CI 检查），不允许只停留在文档；否则应视为未落实并当场补齐。Agent 工作流的强制规则通过入口 Skill 和交付复盘执行。
- 用户纠正、明确偏好和验证过的工程经验先作为“经验候选”保留；AI 在任务收尾或自然检查点提醒用户确认，未经确认不静默修改共享 Skill。
- 每个 Skill 必须位于 `skills/<name>/SKILL.md`，保证标准 `skills` 工具能够从 npm 包自动发现。
