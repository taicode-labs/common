---
name: command-development
description: 'Design and implement taicode-labs service CLIs. Use when adding packages/command, defining or changing a project CLI, exposing initialization/recovery/service-credential/diagnostic commands, replacing cross-service bootstrap scripts, or reviewing CLI safety, secrets, exit codes and automation behavior.'
---

# Command Development

## 适用范围

本 Skill 面向 `taicode-labs` 组织内把可复用业务单元放到 `packages/core`、并同时提供 server 与 CLI 的服务。它规定项目 CLI 的边界和实现方式；仅当仓库属于该组织或用户明确要求采用该规范时使用。

## 强制规则：CLI 是领域控制面

- 项目在 `packages/command` 提供与项目同名的可执行 CLI，与 `server`、`console` 同级。
- 容器镜像把 CLI 安装到 `/app/bin/<service>`，不写入 `/usr/local/bin` 或修改 `PATH`；entrypoint、Helm Job 和运维命令都使用绝对路径，避免覆盖基础镜像或组合镜像里的命令。
- 命令必须调用项目正式领域 service。禁止复制业务逻辑、直接写业务表、直接操作 Redis 绕过缓存失效。
- 命令装配必须按 CLI 自身需要直接组合正式 store / config / client / service 单元，并通过 `createCoreContext(definition)` 运行；不得依赖 `common-server`、启动 Fastify、复制领域实现或重建另一套依赖图。
- 命令必须复用 `common-core` 的 `loadEnvironment`，与 server 保持同一套 env 文件和覆盖规则。默认从当前工作目录加载；不在项目根启动时必须显式传入 `--cwd <项目根>`，禁止在命令行里另写一套 dotenv 读取逻辑。
- 禁止 `eval`、动态脚本、任意 shell 字符串和通用 SQL 浏览器。数据库迁移命令可以调用受控 Prisma CLI，这是基础设施生命周期入口。
- 多服务组合部署中，每个服务只操作自己的数据库。Account 负责签发服务凭据，目标服务只读取凭据并调用 Account 验证；禁止跨服务 SQL bootstrap。

## 强制规则：只收录适合 CLI 的能力

允许进入 CLI 的场景：

1. 首次初始化与幂等 ensure。
2. 管理员密码重置、会话撤销、授予超管、解封、解除冻结等应急恢复。
3. 数据库迁移状态/执行和显式 seeds。
4. 服务凭据 ensure / rotate / disable。
5. 现场健康诊断和组合部署验证。
6. 可确认、可重复、可机器输出的核心维护动作。

普通 CRUD、组织/角色编辑、页面字段配置和日常系统配置编辑留在管理界面，不复制到 CLI。

## 强制规则：安全与自动化

- secret 只从 stdin、权限受限文件或交互式无回显提示读取；禁止普通命令行参数。
- 同一 secret 的 stdin 与文件来源互斥；非交互环境缺少必填 secret 必须立即失败。
- 写出的环境文件必须为 `0600`；日志、错误和 JSON 错误体不得包含 secret。
- destructive 或声明确认的命令在自动化环境必须显式 `--yes`；否则退出码为 `4`。
- 命令声明支持 `--dry-run` 时不得写数据，并明确返回 `dryRun: true`。
- 初始化、ensure、恢复命令必须幂等；rotate 必须停用旧凭据再签发新凭据。
- 稳定退出码：`0` 成功、`1` 运行失败、`2` 输入错误、`3` 业务前置条件失败、`4` 取消或缺少确认。
- `--json` 使用稳定信封：成功 `{ ok, command, data }`，失败 `{ ok, command, error: { code, message } }`。

## 实现方式

1. 先检查目标项目 `packages/core` 的领域 service，确认能力是否已存在；缺少时先补正式领域 service，再写命令。
2. 在 `packages/command/source/app.ts` 用 `defineCommand({ manifest, modules })` 直接组合 CLI 需要的 store / config / client / service。
3. 在 `modules.commands` 中逐条调用 `defineOperation({...})`；每条命令显式声明名称、摘要、`uses`（直接引用 service 单元）、Zod input、位置参数/选项、secret 和行为。不存在 `defineCommandsFor(modules)` 这类二次工厂。
4. 命令实现只做参数到 service 调用的适配，以及安全输出；不重新实现状态转换。
5. 命令入口只执行 `runCommand` 并把返回值写入 `process.exitCode`。
6. 构建产物必须可直接由 Node 执行并安装为同名 `bin`；容器镜像同时安装 CLI 与迁移资源。

## 组合部署

- 各服务先运行自己的 `database migrate` / `database seed`。
- Account CLI 执行 `system setup` 和 `service-credential ensure`，输出权限受限环境文件。
- 目标服务 CLI 读取该文件并验证 Account 调用能力。
- 目标服务 CLI 生成并持久化自己拥有的 secret，例如本地加密密钥。
- 编排器只处理依赖等待、文件权限和启动顺序，不解释或复制业务初始化 SQL。

`account-bootstrap`、`xxx-bootstrap` 一类跨服务脚本不是兼容层，应直接替换并删除。

## 验证清单

- 公共运行时测试覆盖输入校验、重复选项、JSON、确认、secret、`--cwd` 配置加载、退出码、资源关闭和 plugin 不执行。
- 项目 CLI 测试覆盖命令目录、帮助/版本、关键输入校验。
- 从非项目根目录执行时验证 `--cwd <项目根>` 与 server 读取同一份 env；未传 `--cwd` 时只从当前工作目录加载。
- 真实运行验证至少覆盖：空库 setup、重复 setup、密码重置并撤销会话、服务凭据 ensure 幂等、rotate 后旧凭据失效、doctor。
- 构建后直接执行 `packages/command/output/index.js --help`，确认没有依赖源码路径或开发 runner。
- 检查 Dockerfile 不含 `/usr/local/bin/<service>`，部署脚本和 Helm Job 只调用 `/app/bin/<service>`。
- 组合部署检查不存在跨服务数据库连接和 bootstrap SQL。
