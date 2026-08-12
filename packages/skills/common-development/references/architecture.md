# 项目架构

## 结构原则

项目可以采用 monorepo 或多仓库布局。无论采用哪种布局，都应明确应用、公共包和部署配置的边界：

```text
<project>/
  server/
  web/
  deploy/
  scripts/
  package.json
  pnpm-workspace.yaml
```

目录名称和 workspace 工具可以按项目需要调整。公共能力应通过稳定的包边界和 exports 暴露，不复制源码；是否使用某个包管理器、任务编排器或部署目录，应由项目的实际约束决定。

## Monorepo 与 Workspace 约定

在 `taicode-labs` 的工程实践中，多个应用通常使用根目录 `package.json` + `pnpm-workspace.yaml` + `server/web/deploy/scripts` 的方式管理协作。典型结构如下：

```text
<project>/
  package.json
  pnpm-workspace.yaml
  server/
  web/
  deploy/
  scripts/
  .github/
```

根脚本负责统一协调：

```bash
pnpm run dev        # 同时启动核心应用
pnpm test           # 运行所有 workspace 测试
pnpm run lint       # 统一检查
pnpm run build      # 构建所有 workspace
```

推荐按项目实际情况实现：

- `server` 负责 Fastify + Prisma + OpenAPI 等后端能力。
- `web` 负责 React + Vite + 生成 client 的前端能力。
- `deploy` 负责 Helm / Docker / runtime 配置与发布模板。
- `scripts` 提供初始化、生成和环境准备步骤。

跨 workspace 协作时，优先遵循：

1. 共用能力通过稳定包边界或 workspace 依赖暴露，不直接复制源码。
2. 后端和前端之间通过 OpenAPI/Schema 生成链路同步，而不是手工维护两份不一致的契约。
3. 版本与配置由目标项目实际 `package.json` 和 workspace scripts 决定；不要把其他仓库的端口、环境名或 API 前缀强行固定为全局规则。
4. 统一脚本只负责协作入口，不能替代具体 workspace 的实现细节。

## Server 边界

```text
server/source/
  app.ts       # 组装 Fastify 应用
  index.ts     # 运行时入口
  clients/     # 外部或跨服务客户端
  config/      # 配置和 Zod schema
  helpers/     # 无领域归属的辅助函数
  modules/     # 领域模块
  plugins/     # Fastify 插件
  test/        # 测试初始化和辅助设施
server/prisma/ # schema、migrations、typed SQL
```

模块应保持高内聚，路由负责协议适配，服务负责业务逻辑，数据库访问集中在服务或明确的数据访问边界中。新增模块前先寻找同领域模块的现有组织方式。

## Web 边界

```text
web/source/
  base/       # 应用壳、布局、认证和导航
  clients/    # 自动生成或 API 适配客户端
  components/ # 跨页面组件
  hooks/      # 跨页面 hooks
  locale/     # 国际化资源
  pages/      # 业务页面
  router/     # 路由定义和守卫
  services/   # 状态和业务服务
```

页面业务放在 `pages`，跨页面能力放在相应的基础目录；不要把页面专属状态无理由提升为全局服务。

## 适配原则

Skills 定义跨项目的架构原则；实施时读取目标项目的代码、配置和测试，用于确认这些原则如何落地以及哪些消费者需要同步修改。目标项目的领域模型、目录命名和编排方式不能成为其他项目的默认模板。
