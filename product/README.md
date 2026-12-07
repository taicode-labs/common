# Common 产品设计

本目录记录 `@taicode/common-*` 共享库的产品边界、包职责和演进路径。

```text
product/
├── README.md
├── features/
├── research/
├── roadmaps/
└── plans/
```

Common 是跨项目共享的 TypeScript 工具库集合，不承载具体业务服务的数据和流程。各包的 API、运行环境和发布边界应保持清晰，工程实现以 `packages/*` 为事实来源。

## 文档索引

- [包边界](./features/package-boundaries.md)
- [Web 设计语言](./features/web-design-language.md)
- [Web 路由架构](./features/web-route-architecture.md)
- [operationId 规范](./features/operation-id.md)
- [埋点与遥测设计（草案）](./designs/telemetry/design.md)
- [调研](./research/README.md)
- [路线图](./roadmaps/README.md)
- [执行计划](./plans/README.md)

| 包 | 定位 |
| --- | --- |
| `packages/base` | 与运行环境无关的基础工具 |
| `packages/server` | Node.js、Fastify、Redis 等服务端工具 |
| `packages/web` | React、浏览器 API 和 Web 业务工具 |
| `packages/skills` | 开发与部署知识，不作为运行时依赖 |
