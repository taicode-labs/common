# Project Architecture

## Mission and Scope

**@taicode/common** 是一个基于 TypeScript 的现代化工具库集合，采用 Monorepo 架构管理，为不同运行环境提供开箱即用的工具函数和组件。

**核心定位**：
- 专注业务逻辑共享，而非 UI 组件库
- 轻量高效，减少依赖，优化包体积
- 跨环境兼容：浏览器、Node.js、通用场景

**不做什么**：
- 不提供基础 UI 组件（推荐使用 shadcn/ui）
- 不包含重型框架依赖
- 不做特定业务场景的完整解决方案

## System Boundaries

### 输入（依赖）
- **运行环境**：浏览器 / Node.js
- **主要依赖**：React（web）、Node.js 原生模块
- **开发工具**：TypeScript、Vitest、ESLint

### 输出（发布的包）
| 包名 | 环境 | 版本 |
|------|------|------|
| @taicode/common-base | 浏览器 / Node.js | 1.x |
| @taicode/common-web | 浏览器（React） | 3.x |
| @taicode/common-server | Node.js | 1.x |

### 外部集成
- **Web**：shadcn/ui（UI 组件）、sonner（Toast 通知）
- **Server**：Redis（队列）、Fastify（框架集成）
- **发布**：npm registry

## Modules and Responsibilities

### packages/base — 基础工具库
**职责**：不依赖任何运行环境的通用工具函数

**主要模块**：
- `cache/` — LRUCache、TTLCache、RingCache
- `async/` — debounce、throttle、FlowQueue、PollingQueue、BatchingBuffer
- `error/` — catchIt、CustomError
- `log/` — logger
- `event/` — EventEmitter
- `util/` — color、number、object、string 等辅助函数

**发布**：@taicode/common-base

### packages/web — Web 专用工具库
**职责**：基于 React 的 Web 应用开发工具

**主要模块**：
- `components/` — LoadingButton
- `auth/` — Signin 登录流程封装
- `hooks/` — useSizeProvider、useObserver
- `api/` — CacheAPI、SideCache
- `service/` — Service 状态管理
- `toaster/` — 基于 sonner 的通知封装

**发布**：@taicode/common-web

### packages/server — 服务端工具库
**职责**：Node.js 服务端开发工具

**主要模块**：
- `queue/` — RedisQueue
- `schema/` — Schema 验证工具
- `fastify/` — Fastify 集成工具

**发布**：@taicode/common-server

### playground — 开发调试场
用于本地开发和调试各包的功能，不发布。

## Key Flows

### 1. 包发布流程
```
packages/{base,web,server}
    → 构建（tsc/vite）
    → 发布（npm publish）
    → @taicode/common-{base,web,server}@x.x.x
```

### 2. Web 应用使用流程
```
安装 @taicode/common-web
    → 导入所需模块（components/hooks/api）
    → 在 React 应用中使用
```

### 3. 服务端使用流程
```
安装 @taicode/common-server
    → 配置 Redis/Fastify 集成
    → 使用 Schema 验证和队列功能
```

## Change Triggers

当以下情况发生时，需更新本文档：
- 新增或移除子包
- 修改包的环境边界（base → web/server）
- 变更核心模块职责
- 集成新的外部服务
