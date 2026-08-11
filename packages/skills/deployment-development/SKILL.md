---
name: deployment-development
description: 'Deployment and delivery design standards for containerized TypeScript services and web applications. Use when designing Docker images, runtime configuration, health checks, migrations, Kubernetes or Helm resources, CI/CD, registry publishing, rollout, rollback, or release verification; inspect the target project and platform before choosing implementation details.'
argument-hint: 'Describe the deployment, release, runtime, or infrastructure change to design.'
---

# Deployment Development

## 适用范围

本 Skill 面向 `taicode-labs` 组织内的服务、Web、worker 和基础设施项目。仅当当前仓库属于该组织，或用户明确要求采用 `taicode-labs` 发布规范时加载；不要把其中的镜像、迁移、滚动发布或回滚约定自动应用到其他项目。

提供与平台无关的部署设计规则。Kubernetes、Helm、Docker、云厂商和 registry 只是可选实现，必须以目标仓库和运行平台为事实来源，不要凭 Skill 自动生成固定资源名、端口、域名或 secret。

## 工作顺序

1. 读取目标项目的 `package.json`、Dockerfile、部署目录、CI workflow、环境变量说明和现有发布脚本。
2. 明确部署对象：server、web、worker、migration job、定时任务或队列消费者；分别定义生命周期和资源需求。
3. 明确环境边界：镜像构建时配置、运行时配置、secret、外部服务、网络入口和持久化数据不能混淆。
4. 先设计可观测性和失败处理，再选择编排资源；至少考虑健康检查、日志、指标、超时、优雅退出、滚动升级和回滚。
5. 变更数据库 schema 或数据格式时，先决定原子升级还是滚动/在线迁移；内部项目不默认保留兼容层，禁止把生产 reset 或破坏性迁移藏在普通启动命令里。
6. 发布前先构建并在本地或等价隔离环境运行镜像，确认 server/web/worker 的真实启动行为，再按项目授权的流程推送 registry。

按任务加载 reference：容器与运行时加载 [`container-runtime.md`](./references/container-runtime.md)，编排资源加载 [`orchestration.md`](./references/orchestration.md)，发布与回滚加载 [`release-process.md`](./references/release-process.md)。

## 决策流

- 构建问题：先确认制品边界、依赖锁定、生成物和运行时文件，再优化镜像层。
- 启动问题：先检查配置校验、信号处理、监听地址、依赖连接和健康检查，再调整探针或超时。
- 发布问题：先核对制品 digest、配置 diff、迁移状态和 readiness，再判断是应用、平台还是数据问题。
- 回滚问题：先冻结高风险变更并保护数据，再回滚不可变制品；数据库回滚必须单独评估。

发布完成的最低标准是：构建成功、制品在本地或隔离环境真实运行、关键路径通过、发布后指标稳定，并且回滚路径已经明确。

## 不应假设

- 不假设必须使用 Docker、Kubernetes、Helm、某个云厂商或某个 registry。
- 不把 `values.yaml` 中的示例密码、连接串、域名或端口复制成新项目配置。
- 不把 secret 写入镜像、日志、Helm values、CI 输出或版本库。
- 不把数据库迁移、队列消费和 web 静态资源服务混在同一个不可观测进程中，除非目标项目已有明确理由。
- 不为了“部署成功”跳过 readiness、权限、资源限制、网络策略或回滚设计。

## 验证清单

- 镜像以非 root 用户运行，基础镜像和依赖来源可追踪。
- 启动命令、监听地址、端口和健康检查来自 Dockerfile/应用配置，而不是猜测。
- 环境变量区分必填、可选、敏感和构建时值，并在启动时尽早校验。
- liveness 不依赖外部数据库等易抖动依赖；readiness 能反映实际接流量条件。
- 迁移可重复、可审计；若发布期间存在新旧实例重叠，临时 schema 必须同时支持两者，并在升级完成后及时收缩。
- 发布验证包含日志、健康状态、关键 API/页面和回滚路径。
