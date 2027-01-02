# Common 产品文档

本目录记录 `@taicode/common-*` 的现行规范与任务指南。工程实现以 `packages/*` 为事实来源；文档与源码冲突时以源码为准，并同步修正文档。

## 目录约定

```text
product/
├── README.md      # 唯一导航入口
├── specs/         # 现行规范：契约、边界、设计理由（是什么 / 为什么）
└── guides/        # 操作指南：开发、迁移、升级步骤（怎么做）
```

- `specs/` 只放当前有效、可验收的规范。被否决或被取代的内容直接删除，历史由 git 保存。
- `guides/` 放面向任务的步骤和检查清单，不复制规范正文，只链接到对应章节。
- 不保留 `designs/`、`features/`、`proposals/`、`notes/` 这类按文档新旧或来源划分的目录；文档只按“规范 / 指南”分类。

## 现行规范

| 文档 | 内容 |
| --- | --- |
| [`specs/package-boundaries.md`](./specs/package-boundaries.md) | base、core、server、command、web、skills 的依赖方向、职责与不负责内容 |
| [`specs/public-api-naming.md`](./specs/public-api-naming.md) | 公共导出、接口命名、默认实现与子路径命名规则 |
| [`specs/server-framework.md`](./specs/server-framework.md) | `defineServer` 单元模型、装配、生命周期与决策记录 |
| [`specs/command-architecture.md`](./specs/command-architecture.md) | 项目 CLI 的定位、准入边界、安全、退出码与组合部署规则 |
| [`specs/api-contract.md`](./specs/api-contract.md) | OpenAPI 契约、接口形状、构建阻断与项目级契约测试 |
| [`specs/operation-id.md`](./specs/operation-id.md) | operationId 格式、动作家族、校验范围与未决问题 |
| [`specs/versioning-and-compatibility.md`](./specs/versioning-and-compatibility.md) | 服务与公共包版本号、接口兼容面、变更分类、预发布和制品通道 |
| [`specs/web-module-kernel.md`](./specs/web-module-kernel.md) | Web 模块内核、路由 v2、4.x 公共 API 变更 |
| [`specs/web-route-architecture.md`](./specs/web-route-architecture.md) | 用户态与管理态路由树、URL 语义 |
| [`specs/web-design-language.md`](./specs/web-design-language.md) | Web 表面、排版、间距与组件视觉契约 |
| [`specs/web-design-tokens.md`](./specs/web-design-tokens.md) | 设计 token 分层、主题切换与调参入口 |

## 开发与升级指南

| 文档 | 内容 |
| --- | --- |
| [`guides/upgrade-v3-to-v4.md`](./guides/upgrade-v3-to-v4.md) | 3.x 到 4.x 的架构变化、迁移顺序、API 对照与验收 |
| [`guides/web-error-handling.md`](./guides/web-error-handling.md) | `common-web` 标准错误运行时、目录、policy、action 与各场景演示 |
| [`guides/server-development.md`](./guides/server-development.md) | `defineServer` 应用开发、迁移顺序与常见坑 |
| [`guides/app-dependencies.md`](./guides/app-dependencies.md) | 应用侧依赖归属：哪些必须自装、哪些由 common 承担 |

## 维护规则

1. **规范只保留现行口径**。新增能力先改 `specs/`，再改实现；指南只描述操作步骤。
2. **删除而不是归档**。被否决的方案直接删掉，由 git 保存历史，不在仓库里留提案、草稿或迁移记录。
3. **状态必须标**。规范里的 ✅ / 🚧 表示落地状态；未定案的方向最多用一句“未来目标”带过，不得写成规格或验收依据。
4. **链接必须可达**。移动或重命名文档时同步更新仓库内所有引用，提交前跑一次链接检查。
