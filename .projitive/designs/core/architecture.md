# Project Architecture

## Mission and Scope

**Common** 是 Taicode 项目组的**共享基础库**，为所有业务服务（Account、Release、Expense、Airouter、OpenTrade）提供可复用的工具函数、组件和基础设施。

**核心职责：**
- 提供 Server 端通用工具（错误处理、日志、限流、队列）
- 提供 Web 端通用组件（LoadingButton、SignIn、Toaster、Cache 等）
- 提供跨项目共享的 Zod Schema 和类型定义
- 统一技术规范，降低业务项目重复代码

**非职责：**
- 不持有业务数据（无数据库）
- 不处理用户认证（由 Account 服务负责）
- 不实现具体业务逻辑

## System Boundaries

### 被依赖方

| 依赖方 | 依赖内容 | 说明 |
|--------|---------|------|
| Account | @taicode/common-base, @taicode/common-web | 共享工具库 |
| Release | @taicode/common-base, @taicode/common-web | 共享工具库 |
| Expense | @taicode/common-base, @taicode/common-web | 共享工具库 |
| Airouter | @taicode/common-base, @taicode/common-web | 共享工具库 |
| OpenTrade | @taicode/common-base, @taicode/common-web | 共享工具库 |

### 集成协议

- **npm 包发布**：通过 `pnpm -C packages/xxx build` 构建后发布
- **包导入**：`import { catchAync } from '@taicode/common-base/catch'`
- **版本管理**：SemVer，主版本号变更表示不兼容更新

## Modules and Responsibilities

### Base (`packages/base/source/`)

| 模块 | 职责 |
|------|------|
| `batching-buffer/` | 批量缓冲器，合并高频写入操作 |
| `catch/` | 异步错误捕获包装（catchAync） |
| `color/` | ANSI 彩色日志输出 |
| `debounce/` | 防抖函数 |
| `disposer/` | 资源释放模式（注册/批量释放） |
| `error/` | 错误类定义（UserError、SystemError） |
| `event-emitter/` | 事件发布订阅 |
| `flow-queue/` | 流程队列，控制并发执行顺序 |
| `logger/` | 结构化日志输出 |
| `lru-cache/` | LRU 缓存实现 |
| `number/` | 数字格式化工具 |
| `object/` | 对象操作工具（deepMerge、pick 等） |
| `ring-cache/` | 环形缓存（固定时间窗口） |
| `service/` | Service 基类（带生命周期管理） |
| `string/` | 字符串工具（truncate、slugify 等） |
| `throttle/` | 节流函数 |
| `ttl-cache/` | TTL 缓存（带过期时间） |

### Server (`packages/server/source/`)

| 模块 | 职责 |
|------|------|
| `rate-limiter/` | 基于 Redis 的请求限流器 |
| `redis-queue/` | Redis 队列封装（延迟任务） |
| `schema/` | 共享 Zod Schema（分页、ID、时间范围等） |

### Web (`packages/web/source/`)

| 模块 | 职责 |
|------|------|
| `cache-api/` | TanStack Query 缓存策略封装 |
| `loading-button/` | Loading 状态按钮组件 |
| `service/` | Web Service 基类（统一错误处理） |
| `side-cache/` | Side-cache 缓存策略 |
| `signin/` | 登录态守卫组件 |
| `size-provider/` | 元素尺寸响应式 Provider |
| `toaster/` | Toast 通知封装 |
| `use-observer/` | Intersection Observer Hook |
| `vite-config/` | 共享 Vite 配置 |

## Key Flows

### 1. 包发布流程

```
修改 packages/base 或 packages/server 或 packages/web
  → pnpm -C packages/xxx build（构建）
  → 更新版本号（pnpm version）
  → pnpm publish（发布到私有 registry）
  → 各业务项目更新依赖版本
```

### 2. Consumer 使用流程

```typescript
// 业务项目安装
pnpm add @taicode/common-base
// 或
pnpm add @taicode/common-web

// 代码中使用
import { catchAync } from '@taicode/common-base/catch'
import { UserError } from '@taicode/common-base/error'
```

## Change Triggers

- 新增跨项目通用工具
- 现有工具行为不兼容变更
- 包结构重组（影响导入路径）
