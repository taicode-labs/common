---
name: deployment-development
description: 'Deployment architecture and delivery standards for containerized TypeScript services and web applications. Use when designing artifact boundaries, runtime configuration, health checks, migrations, Kubernetes or Helm resources, CI/CD, registry publishing, beta/stable release policy, rollout, rollback, or post-release verification; inspect the target project and platform first.'
---

# Deployment Development

## 适用范围

本 Skill 面向 `taicode-labs` 组织内的服务、Web、worker 和基础设施项目。仅当当前仓库属于该组织，或用户明确要求采用 `taicode-labs` 发布规范时加载；不要把其中的镜像、迁移、滚动发布或回滚约定自动应用到其他项目。

提供与平台无关的部署设计规则。Kubernetes、Helm、Docker、云厂商和 registry 只是可选实现，必须以目标仓库和运行平台为事实来源，不要凭 Skill 自动生成固定资源名、端口、域名或 secret。

## 工作顺序

1. 读取目标项目的 `package.json`、Dockerfile、部署目录、CI workflow、环境变量说明和现有发布脚本。
2. 明确系统边界、部署对象和生命周期时加载 [`architecture.md`](./references/architecture.md)。
3. 容器、构建层级、启动和退出细节加载 [`container-runtime.md`](./references/container-runtime.md)。
4. 编排、探针、资源与最小权限加载 [`orchestration.md`](./references/orchestration.md)。
5. 版本阶段、迁移、发布确认、观察与回滚加载 [`release-process.md`](./references/release-process.md)。
6. 明确环境边界：镜像构建时配置、运行时配置、secret、外部服务、网络入口和持久化数据不能混淆。
7. 变更数据库 schema 或数据格式时，先决定原子升级还是滚动/在线迁移；正式版本不得改写已发布 migration，内部项目不默认保留长期兼容层，禁止把生产 reset 或破坏性迁移藏在普通启动命令里。
8. 发布前先构建并在本地或等价隔离环境运行真实制品，确认 server/web/worker/迁移任务的启动行为，再按项目明确授权的流程推送 registry 和部署。

release、push、tag、registry 发布和生产部署都会改变共享状态。除非用户已经给出覆盖本批操作的明确授权，否则只完成 preflight 并等待确认，不把“验证通过”等同于“授权发布”。

## 决策流

- 构建问题：先确认制品边界、依赖锁定、生成物和运行时文件，再优化镜像层。
- 启动问题：先检查配置校验、信号处理、监听地址、依赖连接和健康检查，再调整探针或超时。
- 发布问题：先核对制品 digest、配置 diff、迁移状态和 readiness，再判断是应用、平台还是数据问题。
- 回滚问题：先冻结高风险变更并保护数据，再回滚不可变制品；数据库回滚必须单独评估。

发布完成的最低标准是：构建成功、制品在本地或隔离环境真实运行、关键路径通过、发布后指标稳定，并且回滚路径已经明确。

## 强制规则：保留经验候选并提醒用户确认

- 在当前任务内持续保留“经验候选”：用户对发布流程、迁移策略、环境边界、回滚或授权提出的建议、纠正或明确新偏好，重复出现的部署故障根因，以及经过真实制品运行或环境验证的非显然决策。保留用户原话或准确摘要、依据、拟提炼规则和适用范围。
- 用户纠正修复完成、同类问题第二次出现、任务交付、提交、打 tag 或发布前主动复盘。存在候选时用简短清单说明建议原则、证据、是组织通用还是项目专用，以及建议更新哪个 Skill/reference，询问用户是否固化。
- 只有适用于多个 `taicode-labs` 项目且已验证的规则才进入共享 Skill；某个服务的镜像、集群、域名、values 和一次性故障处理不写成组织规范。与现有规则冲突时明确指出旧条款。
- 用户未明确要求或确认前，不修改共享 Skill。确认后再搜索现有归属并做最小一致修改；规则替代旧条款时立即删除旧口径，保持 Skill 自包含，并完成链接、官方 CLI 发现、构建和 `git diff --check` 验证。

## 不应假设

- 不假设必须使用 Docker、Kubernetes、Helm、某个云厂商或某个 registry。
- 不把 `values.yaml` 中的示例密码、连接串、域名或端口复制成新项目配置。
- 不把 secret 写入镜像、日志、Helm values、CI 输出或版本库。
- 不把数据库迁移、队列消费和 web 静态资源服务混在同一个不可观测进程中，除非目标项目已有明确理由。
- 不为了“部署成功”跳过 readiness、权限、资源限制、网络策略或回滚设计。
- 不把 beta 阶段的迁移重建规则带入正式版；正式版必须遵守追加迁移和正常升级路径。
- 不在未确认发布目标、版本和影响范围时推 registry、打tag、创建 Release 或部署环境。

## 验证清单

- 镜像以非 root 用户运行，基础镜像和依赖来源可追踪。
- 启动命令、监听地址、端口和健康检查来自 Dockerfile/应用配置，而不是猜测。
- 环境变量区分必填、可选、敏感和构建时值，并在启动时尽早校验。
- 每个长期进程都有清楚的日志身份、健康语义、资源预算、优雅退出和观测入口。
- liveness 不依赖外部数据库等易抖动依赖；readiness 能反映实际接流量条件。
- 迁移可重复、可审计；若发布期间存在新旧实例重叠，临时 schema 必须同时支持两者，并在升级完成后及时收缩。
- 发布验证包含日志、健康状态、关键 API/页面和回滚路径。
