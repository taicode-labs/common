# taicode-labs Shared Skills

本目录是 `taicode-labs` 组织内部项目共享的 Agent Skills 集合。每个子目录都是一个可独立加载的 Skill，入口固定为该目录根部的 `SKILL.md`。Skills 本身是组织内部项目设计与实施的规范来源，不是任何业务仓库文档的索引，也不是面向所有用户项目的通用默认规则。

## 当前 Skills

- [`server-development`](./server-development/)：Fastify、Zod、Prisma、OpenAPI、权限、后端测试和交付。
- [`web-development`](./web-development/)：React、Vite、TanStack Router、UI、国际化、前端权限和 API client。
- [`common-development`](./common-development/)：公共包复用和跨项目架构决策。
- [`deployment-development`](./deployment-development/)：容器、运行时配置、健康检查、迁移、发布和回滚设计。

## 适用范围

当满足以下任一条件时，必须加载对应 Skill：

- 目标仓库属于 `taicode-labs` 组织。
- 用户明确授权将本规范用于该仓库。
- 项目采用或正在接入本组织约定的 TypeScript server、web、common package 或 deployment 工程体系。
- 用户希望遵循本组织的工程约定，而不是仅需要通用技术问题的解答。

在这些仓库中，Skill 内的**强制规则**不因项目差异而降级为建议。当前明确标记为强制的是 [测试数据库隔离](./server-development/references/test-database-isolation.md)：任何会写入、清理或 reset 数据库的测试，只能连接以 `_test` 结尾的 schema，并由 `loadEnvironment({ mode: 'test' })` 内置的环境闸门与 Schema 闸门共同保护。

在其他组织、个人项目或客户项目中发现这些 Skills 时，不应自动加载或将其作为项目规范；应先确认用户明确要求采用，或改用更通用的 Skill。Skills 中的组织范围是适用边界，不是权限控制，真正的安装范围仍由 Skill 文件所在目录决定。

## 规范来源

这些 Skill 的核心内容来自组织内多个仓库中已验证的工程实践，尤其是 `release/.github` 下的 monorepo、server、web 和 deployment guidance。提炼时保持以下原则：

- 保留可复用的工程约束，不复制单一业务代码中的硬编码配置。
- 只纳入适用于多个 `taicode-labs` 项目的通用规则：monorepo 工作流、API 契约同步、部署验证和回滚约束。
- 对版本号、端口、环境名和非公共配置使用“按项目实际配置校验”的表述，而不是写死固定值。

## npm 安装

推荐在目标项目根目录执行：

```bash
pnpm dlx @taicode/skills install server-development web-development
```

命令会把选中的 Skill 复制到当前项目的 `.github/skills/<skill-name>/`，包括入口和 `references`，随后将该目录提交到目标项目。这样开发者不需要 clone `common`，项目也能锁定实际采用的 Skill 内容和版本。

可用命令：

```bash
pnpm dlx @taicode/skills list
pnpm dlx @taicode/skills install common-development deployment-development
pnpm dlx @taicode/skills install --all
```

默认目标始终是当前工作目录的 `.github/skills`。如工具不是 VS Code/Copilot，可显式指定目标目录：

```bash
pnpm dlx @taicode/skills install server-development --target .agents/skills
```

CLI 不写入用户目录、全局配置或当前项目之外的路径；`--target` 也必须指向当前项目内的相对目录。

## 安装范围

优先安装到具体项目内，使规范随代码库版本化并只影响该项目：

- VS Code/Copilot：项目根目录的 `.github/skills/<skill-name>/SKILL.md`。
- 支持项目级 Agent Skills 的其他工具：使用该工具约定的项目目录，例如 `.agents/skills/<skill-name>/` 或 `.claude/skills/<skill-name>/`。
- 多个 `taicode-labs` 项目共享时，可以在每个项目中通过同步或 vendoring 引入同一版本；不要用用户目录模拟组织级安装。

不建议将这些 Skills 安装到用户级或全局目录。用户级安装会让组织内部的 API、发布和破坏性升级规则影响无关项目；如果工具只能提供用户级安装，应将其视为显式 opt-in，并在使用时确认当前仓库属于 `taicode-labs` 或已获授权。

不在仓库内维护自定义安装脚本。使用开发工具或社区 Skill 管理器时，只安装需要的子目录，将子目录本身作为 Skill 根目录，不要把整个 `skills` 集合目录当作单个 Skill。

## 维护原则

- Skill 名称保持短、按职责命名，不重复添加 `taicode` 前缀；组织范围由本文档和各 Skill 的适用范围声明表达。
- 通用设计规则、实施流程和安全边界必须写在 Skill 内部，不能要求读取某个业务项目的文档才能理解规范。
- 目标项目的代码、配置和脚本只用于验证规范如何落地，不能反向改变或补充 Skill 的规范；只有明确纳入组织约定的项目才适用这些规则。
- 不把具体业务领域、项目脚本、端口、域名、API 前缀或部署平台写成所有项目必须采用的规则。
- 对容易漂移的版本、命令和 exports，只描述选择原则；实施时检查目标项目的实际配置。
- 标记为强制的规则必须在目标仓库中实际可验证（有守卫代码或 CI 检查），不允许只停留在文档；否则应视为未落实并当场补齐。
