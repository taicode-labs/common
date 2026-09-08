# Common 包边界

## Base

`@taicode/common-base` 提供缓存、错误处理、日志、事件和流程控制等跨运行环境工具，不依赖 React、Fastify 或具体业务服务。

## Server

`@taicode/common-server` 提供 Redis 队列、Schema 校验和 Fastify 集成能力。它不拥有业务数据模型，业务规则应留在调用方服务中。

## Web

`@taicode/common-web` 提供 React 业务工具、Hooks、浏览器 API 封装和少量通用组件。页面业务和产品视觉规范由各业务项目维护。

## Skills

`packages/skills` 是供开发代理和团队复用的知识资产，与发布到运行时的包保持分离。
