# @taicode/common

一个基于 TypeScript 的现代化工具库集合，采用 Monorepo 架构管理，为不同运行环境提供开箱即用的工具函数和组件。

> **📣 4.x 正在 beta**：4.x 发布在 npm 的 `beta` dist-tag 上；`latest` 仍然是稳定版 `3.8.0`。
> 安装 4.x 请显式写版本或 `@beta`（见[安装](#安装)）。4.0 是不兼容大版本，迁移看[从 3.x 迁移到 4.x](#-从-3x-迁移到-4x)。beta 只表达成熟度；已发布的同一大版本仍遵守[版本与接口兼容规范](./product/specs/versioning-and-compatibility.md)。

## 🎯 项目定位

本项目旨在提供一套通用、高质量、类型安全的工具库，适用于：

- 🌐 **前端应用** - React Web 应用开发
- 🖥️ **Node.js 应用** - 服务端应用开发
- 📦 **通用场景** - 任何 JavaScript/TypeScript 项目

**4.x 定位**：

- ✅ **共享业务逻辑与内核** - 业务项目不复制实现，只做适配
- ✅ **声明式装配** - web 与 server 各有一套同构的 `define*` 单元内核（server 的单元是 store / config / client / service，web 是 store / client / service，再各自加路由），装配顺序、依赖校验、释放顺序都由框架负责
- ✅ **视觉与交互规范由 common 拥有** - `ui` 是 shadcn 原语，`components` / `features` / `layout` 基于它组合
- 🧪 **beta 阶段** - 4.x 尚未成为 `latest`，生产项目需评估预发布成熟度；同一 `MAJOR` 内的兼容边界不变

## 📦 包结构

本仓库采用 **Monorepo** 架构，使用 **pnpm workspaces + Turborepo** 管理，包含以下子包：

| 包名 | 描述 | 适用环境 | 主要功能 | 版本 |
|------|------|----------|----------|------|
| [@taicode/common-base](./packages/base) | 基础工具库 | 浏览器 / Node.js | 防抖/节流、缓存、错误处理、日志、事件、模块图内核、setup 契约等 | `4.0.0-beta.156` |
| [@taicode/common-web](./packages/web) | Web 专用工具库 | 浏览器 | 模块内核、shadcn 原语、业务组件、Hooks、Web API 封装 | `4.0.0-beta.156` |
| [@taicode/common-server](./packages/server) | 服务端框架 | Node.js | 单元装配、路由与 OpenAPI、Redis 队列、Schema 约定 | `4.0.0-beta.156` |
| [@taicode/skills](./packages/skills) | Agent Skills 规范包 | 开发者 / Agent | server、web、common、deployment 开发规范 | `4.0.0-beta.156` |

开发态各包版本以各自的 `package.json` 为准，可能不一致；创建 GitHub Release 前必须把四个公开包对齐到同一版本，并由一个 Release 一起发布。npm 上的稳定版 `latest` 目前是 `3.8.0`。

工作区里还有：

- `packages/demo` - 消费 `@taicode/common-web` 的 Vite 演示应用

### 包详细说明

#### @taicode/common-base

不依赖 React / Fastify 的通用工具库，按模块目录组织（每个模块都是独立子路径导出）：

| 模块 | 内容 |
|------|------|
| `disposer` | 资源释放管理（`Disposer`） |
| `event-emitter` | 事件发射器（`EventEmitter`） |
| `logger` | 日志工具（`Logger` / `logger`） |
| `error` | 错误类型（`UserError` / `SystemError`，支持 `.define()` 绑定错误码） |
| `service` | 可初始化服务基类（`InitializableService`） |
| `debounce` / `throttle` | 普通函数包装器 `debounce` / `throttle`，类方法装饰器 `debounceMethod` / `throttleMethod` |
| `lru-cache` / `ttl-cache` / `ring-cache` | 缓存实现（`LruCache` / `TtlCache` / `RingCache`） |
| `batching-buffer` | 批处理缓冲区（`BatchingBuffer`） |
| `flow-queue` | 流程队列（`FlowQueue`） |
| `catch` | 错误捕获（`catchIt`，返回 `{ value, error, isError() }`） |
| `internal/module` | 跨包共享的模块图内核：分层策略 + 依赖解析 + 生命周期顺序（`defineLayerPolicy` / `planModules` / `runModules`），web 与 server 内核共用同一份口径 |
| `setup` | setup / 配置检查的跨端契约：manifest、检查结果、问题路径与规范化指纹纯函数，web 与 server 共用 |
| `color` / `number` / `object` / `string` | 辅助函数 |

#### @taicode/common-web

基于 React 的 Web 应用工具，按能力域分层（与 `@taicode/common-server` 的目录风格一致）：

| 目录 | 内容 |
|------|------|
| `core` | 模块内核：`defineApp` / `defineStore` / `defineClient` / `defineService` / `defineRoute` / `defineGuard` / `defineSearch`，路由与挂载 |
| `ui` | 无业务语义的 shadcn UI 原语（button、dialog、table……） |
| `components` | 通用业务组件（筛选条、分页、列表操作、状态页……） |
| `features` | 完整业务流程（登录、初始化 / 配置、确认弹窗、输入确认） |
| `services` | 可复用的有状态查询基类（`cached-fetch`）；auth 与权限能力统一从 `core` 导入 |
| `hooks` | 浏览器 / React 能力 Hook（use-loading、use-is-mobile、use-offline） |
| `utils` | 纯工具 / 通用封装（cached-api、side-cache、avatar……） |
| `layout` | 登录后工作台与管理端外壳（workspace、manage） |

每个能力的入口都在 `package.json` 的 `exports` 里**逐条显式列出**，没有通配符，也没有根导出：`@taicode/common-web/core`、`@taicode/common-web/ui`、`@taicode/common-web/components/filter-bar`、`@taicode/common-web/features/signin`、`@taicode/common-web/styles.css`……

**UI 组件推荐**：业务 UI 优先用 `ui` 原语组合；共享库的包职责见 [Common 包边界](./product/specs/package-boundaries.md)。

#### @taicode/common-server

Node.js 服务端框架，核心是「声明有哪些单元 + 路由」，再由入口消费同一份定义：

| 能力 | 入口 |
|------|------|
| 服务声明 | `defineServer` / `definePlugin` |
| 单元定义 | `defineStore` / `defineConfig`（含 `defineConfig.from`）/ `defineClient` / `defineService` |
| 路由 | `defineRouter`（配 `status` / `withRawResponse`） |
| 进程入口 | `startServer`、`generateOpenApi`、`refreshConfig` |
| 测试 | `createTestServer`、`silentLogger` |
| 接口形状约定 | `@taicode/common-server/schema`（纯 zod 工厂：分页 / 排序 / 列表 / 区间 / 统计 / 模糊查询、`createResponseSchema`、setup check / manifest schema） |
| Redis | `@taicode/common-server/redis`（`redisStore`、`RedisCache`、`createRedisClient`）、`@taicode/common-server/redis-queue`（`RedisQueueProvider` / `RedisQueueConsumer` / `RedisQueueBatchConsumer` 及对应 `defineRedisQueue*`） |

完整写法见 [`defineServer` 应用开发与迁移指南](./product/guides/server-development.md)。

## 🚀 快速开始

### 安装

4.x 只在 `beta` dist-tag 上，`npm install @taicode/common-web` 装到的仍是 3.8.0。要装 4.x：

```bash
# 跟着 beta dist-tag 走
pnpm add @taicode/common-base@beta @taicode/common-server@beta @taicode/common-web@beta

# 或锁定仓库当前 web 版本（base / server 以各自 package.json 为准）
npm install @taicode/common-web@4.0.0-beta.156
```

`@taicode/common-base` 是 web / server 的 peer 依赖，用 web 或 server 时要一起装。
`@taicode/common-server` 要求 Node.js >= 20。`@taicode/common-web` / `@taicode/common-server`
的内部实现依赖由共享包自己安装，应用不需要重复安装 Radix、`clsx`、`tailwind-merge`
等包；规则见[应用依赖治理](./product/guides/app-dependencies.md)。

### 使用示例

#### 基础工具库 (@taicode/common-base)

```typescript
import { catchIt, debounce, logger, LruCache } from '@taicode/common-base'

// 错误捕获：返回 { value, error, isError() }，不是元组
const result = await catchIt(() => fetch('/api/data'))
if (result.isError()) {
  logger.error('请求失败', result.error)
} else {
  console.log('数据:', result.value)
}

// 缓存（键是 string，泛型是值的类型）
const cache = new LruCache<number>(100)
cache.set('key', 42)
console.log(cache.get('key'))

// 普通函数使用 debounce / throttle；类方法使用 debounceMethod / throttleMethod 装饰器
const onSearch = debounce((keyword: string) => {
  console.log('搜索:', keyword)
}, 300)

logger.info('应用启动')
```

#### Web 工具库 (@taicode/common-web) - 4.x

4.x 的 Web 应用由「模块内核 + 路由树」组成：client / service 是模块，页面是路由声明里的组件。

```typescript
// todos.service.ts —— 业务状态放在 service 里，组件只订阅
import { defineService, StatefulService } from '@taicode/common-web/core'

export interface Todo {
  readonly id: string
  readonly title: string
}

export class TodosService extends StatefulService<readonly Todo[]> {
  private items: readonly Todo[] = []

  protected build(): readonly Todo[] {
    return this.items
  }

  add(title: string): void {
    this.items = [...this.items, { id: crypto.randomUUID(), title }]
    this.emit()
  }
}

export const todos = defineService({ name: 'todos', create: () => new TodosService() })
```

```tsx
// page.tsx —— 组件通过 useCore 取 service，通过 useServiceState 订阅
import { useCore, useServiceState } from '@taicode/common-web/core'

import type { App } from './app.js'

export function TodoPage() {
  const { services, toaster } = useCore<App>()
  const items = useServiceState(services.todos)

  return (
    <button onClick={() => { services.todos.add('新待办'); toaster.success('已添加') }}>
      共 {items.length} 条
    </button>
  )
}
```

```typescript
// routes.ts —— 路由作为独立声明导出
import { defineRoute } from '@taicode/common-web/core'

import { TodoPage } from './page.js'

export const homeRoute = defineRoute({ path: '/', title: '待办', component: TodoPage })
```

```typescript
// app.ts —— 分散声明、集中组装；应用定义不持有宿主平台
import { defineApp } from '@taicode/common-web/core'

import { homeRoute } from './routes.js'
import { todos } from './todos.service.js'

export const app = defineApp({
  modules: {
    services: [todos],
    routes: [homeRoute],
  },
})

export type App = typeof app
```

```tsx
// main.tsx —— 执行入口显式注入宿主平台
import { browserPlatform, mountApp } from '@taicode/common-web/core'

import { app } from './app.js'

const container = document.getElementById('root')
if (container === null) throw new Error('缺少 #root 容器')

void mountApp(app, browserPlatform, { container, env: {} })
```

几点约定：

- `defineApp({ modules, runtime })` 只描述应用：`modules` 放 auth / store / client / service / routes / guards，`runtime` 只放内核消费的 i18n / error；浏览器平台由 `mountApp` / `startApp` / `renderApp` 显式注入
- `app.ts` / `server.ts` 只是组合根：逐项 import 各职责文件导出的模块与配置项后直接登记，业务实现放独立文件；禁止内联实现，也禁止另建导出整份 `modules` / `runtime` 的聚合模块
- 路由组件不是模块，不进模块图：本节点数据由 props 注入（`params` / `search` / `data`），完整 core 用 `useCore()`
- 地址策略固定为 history，宿主需要提供 SPA fallback
- Toaster 由内核在根上挂一次，业务调 `useCore().toaster`（或模块 `create` 里的 `ctx.toaster`），不要自己在布局里再渲染
- 样式需要引入 `@taicode/common-web/styles.css`（Tailwind v4，`@source` 指向 `packages/web/source`）；可直接照 `packages/demo/source/styles.css` 抄
- 示例沿用仓库内部的导入风格（相对导入带 `.js` 后缀）；你的宿主用 bundler 解析时写不写后缀都可以

#### 服务端工具库 (@taicode/common-server)

```typescript
// todo/service.ts
import { defineService } from '@taicode/common-server'

export const todo = defineService({
  name: 'todo',
  create: () => {
    const items: string[] = []
    return {
      list: () => items,
      add: (title: string) => { items.push(title); return title },
    }
  },
})
```

```typescript
// todo/routes.ts
import { z } from 'zod'
import { defineRouter } from '@taicode/common-server'

import { todo } from './service.js'

export const listTodoRoute = defineRouter({
  method: 'GET',
  path: '/todos',
  operationId: 'listTodo',
  summary: '列出待办',
  tags: ['todo'],
  access: 'public',
  uses: [todo] as const,
  response: z.array(z.string()),
  handler: (_request, ctx) => ctx.services.todo.list(),
})

export const createTodoRoute = defineRouter({
  method: 'POST',
  path: '/todos',
  operationId: 'createTodo',
  summary: '创建待办',
  tags: ['todo'],
  access: 'public',
  uses: [todo] as const,
  request: { body: z.object({ title: z.string().min(1) }) },
  response: z.string(),
  status: 201,
  handler: async (request, ctx) => ctx.services.todo.add(request.body.title),
})
```

```typescript
// config/identity.ts —— 独立配置项
import type { AppIdentity } from '@taicode/common-server'

export const appIdentity = {
  service: 'todo-demo',
  title: 'Todo Demo',
  version: '0.1.0',
} satisfies AppIdentity
```

```typescript
// server.ts —— 只 import 与接线：不连接、不 listen、不读库
import { defineServer } from '@taicode/common-server'

import { appIdentity } from './config/identity.js'
import { createTodoRoute, listTodoRoute } from './todo/routes.js'
import { todo } from './todo/service.js'

export const server = defineServer({
  manifest: {
    identity: appIdentity,
  },
  modules: {
    stores: [],
    configs: [],
    services: [todo],
    routes: [listTodoRoute, createTodoRoute],
  },
})
```

```typescript
// index.ts —— 进程入口只有一行 startServer
import { startServer } from '@taicode/common-server'

import { server } from './server.js'

await startServer(server)
```

```typescript
// build/openapi-gen.ts —— 构建期出文档：不建 Fastify、不读 env、不构造任何单元
import { generateOpenApi } from '@taicode/common-server'

import { server } from '../server.js'

const document = await generateOpenApi(server)
```

- `response` 是**数据本身**的 schema，信封（`{ status, message, data }`）由框架统一套
- 内置系统路由（`GET /`、`/health`、`/system/openapi`、`/system/info`、`/system/health`）由框架注册，应用不要再定义同名路由
- `access` 必填：`'public'` / `'authenticated'` / `{ roles: [...] }` / `{ securityCode: true }` / `{ ignorePermission: true }`

## 🔄 从 3.x 迁移到 4.x

4.0 是**不兼容大版本**，web 与 server 都换了装配方式：

- **server**：从「Fastify 插件 / 自建 app.ts」改为 `defineServer` 声明单元 + `defineRouter` 声明路由，内置 auth / CORS / cookie / 信封 / OpenAPI
- **web**：从扁平路由与 Provider 改为模块内核（`defineApp` / `defineStore` / `defineClient` / `defineService`）+ 路由 v2（`defineRoute` / `defineGuard` / `defineSearch`），顶层导出按能力域拆分、`exports` 逐条显式化

完整的设计思想、迁移顺序、逐项 API 对照和验收清单见正式升级指南；服务端与 Web 内核文档作为技术附录：

| 场景 | 指南 |
|------|------|
| **3.x 升级 4.x（先读）** | [`product/guides/upgrade-v3-to-v4.md`](./product/guides/upgrade-v3-to-v4.md) |
| 服务端迁移（顺序、能力接管、常见坑） | [`product/guides/server-development.md`](./product/guides/server-development.md)（§12 迁移顺序、§13 常见坑） |
| Web 内核与迁移步骤 | [`product/specs/web-module-kernel.md`](./product/specs/web-module-kernel.md) §10（迁移方案）；§9 是 4.x 公共 API 变更清单 |

安装 beta（发布版本以 npm 的 `beta` dist-tag 为准）：

```bash
pnpm add @taicode/common-web@beta @taicode/common-server@beta @taicode/common-base@beta
```

## 🛠️ 开发

### 环境要求

- 开发基线 Node.js 22.21.1、pnpm 12.14.0（与 dev-container 一致）
- 发布兼容范围：`@taicode/common-server` Node.js >= 20；base / web Node.js >= 16

### 克隆仓库

```bash
git clone https://github.com/taicode-labs/common.git
cd common
```

### 安装依赖

在根目录安装即可（pnpm workspace）：

```bash
pnpm install
```

### 常用命令

根目录用 Turborepo 统一驱动：

```bash
pnpm build      # 构建全部包
pnpm lint       # ESLint（base / server 的 lint 含 tsc --noEmit）
pnpm typecheck  # 类型检查
pnpm test       # 跑全部单测（turbo run test:ci）
```

单包操作：

```bash
cd packages/base
pnpm dev        # 实时编译（tsc --watch）
pnpm build      # 构建到 output/
pnpm test       # base：vitest run
pnpm typecheck

# 或从根目录按包过滤
pnpm --filter @taicode/common-web build
```

- 构建产物输出到各包的 `output/` 目录
- CI 的单测作业带 `redis:7-alpine` 服务容器（server 的队列测试要用，见 `.github/workflows/dev-check.yml`）
- web 的 `pnpm test` 是 vitest 监听模式，一次跑完用 `pnpm test:run` 或根目录的 `pnpm test`

### 发布（本地）

日常不需要手动 `npm publish`：版本由 GitHub Release 触发 CI 发布（见[版本管理](#-版本管理)）。
要本地验证打包产物：

```bash
cd packages/web
pnpm build
pnpm pack:local   # 产物写到仓库根的 .local-packages/
```

### 目录结构

```text
common/
├── packages/
│   ├── base/                 # 基础工具库
│   │   ├── source/           # 源代码
│   │   ├── output/           # 构建产物
│   │   └── package.json
│   ├── web/                  # Web 工具库
│   │   ├── source/           # core / ui / components / features / services / hooks / utils / layout
│   │   ├── styles.css        # 对外样式入口
│   │   ├── output/
│   │   └── package.json
│   ├── server/               # 服务端框架
│   │   ├── source/           # core / http/schema / redis
│   │   ├── demo/             # 可运行的最小服务端样例
│   │   ├── output/
│   │   └── package.json
│   ├── demo/                 # Vite 演示应用（消费 common-web）
│   └── skills/               # Agent Skills npm 包
├── product/                  # 产品与设计文档
│   ├── specs/                # 现行规范（server / web / 包边界 / operationId）
│   ├── guides/               # 开发与升级指南
│   └── README.md
├── scripts/
│   └── release.sh            # 校验版本一致性并创建 GitHub Release
├── .github/workflows/        # CI（dev-check.yml / npm-publish.yml）
├── turbo.json
├── pnpm-workspace.yaml
├── package.json              # 根 package.json（私有，不发布）
└── README.md
```

### 技术栈

- **语言**: TypeScript 5.x（严格模式）
- **构建工具**: tsc (TypeScript Compiler)
- **测试框架**: Vitest
- **包管理**: pnpm workspaces + Turborepo
- **Web 路由引擎**: TanStack Router（`~` 锁定 minor，由内核封装）
- **Schema**: zod（server 的 `defineRouter` / `schema` 出口）

## 🎮 Demo

本仓库有两个可运行的样例，用来本地验证各包的能力：

```bash
# Web：Vite 演示应用（含 mock /api/todos 接口）
cd packages/demo
pnpm dev

# 服务端：启动 → 打一圈请求 → 刷新配置 → 出 OpenAPI → 关停
cd packages/server
pnpm run demo        # 先 build，再用 node 直接跑 demo/main.ts
```

`packages/demo` 展示了完整用法：`defineApp` 组合根、`defineService` + `StatefulService`、路由 v2（可选参数 / search / loader / 嵌套布局）、根布局路由、i18n、HMR 原地重装配。`packages/server/demo` 展示了 `defineServer` + `defineRouter` + `modules.auth` 装配 + 配置热更新 + `generateOpenApi`。

## 📝 版本管理

完整规则见[版本与接口兼容规范](./product/specs/versioning-and-compatibility.md)。四个公开包是同一个版本列车，通过一个 GitHub Release 一起发布；Release 前必须对齐版本号，任一包出现破坏性公共 API 变化时四个包一起升 `MAJOR`。

### 当前版本

| 包 | 仓库当前版本 | 稳定版 `latest` |
|---|------|------|
| common-base | `4.0.0-beta.156` | `3.8.0` |
| common-web | `4.0.0-beta.156` | `3.8.0` |
| common-server | `4.0.0-beta.156` | `3.8.0` |
| skills | `4.0.0-beta.156` | - |

### 发布流程

发布由 GitHub Release 触发，**不要手动 `npm publish`**：

1. 把 `packages/{base,server,web,skills}/package.json` 四处 `version` 对齐（Release 必须一致）
2. 提交到 `main` 并推送
3. 创建 GitHub Release：

```bash
# 预发布（4.x beta）：只占 npm 的 beta dist-tag
gh release create v4.0.0-beta.N --prerelease --target main --title "Common 4.0.0-beta.N" --generate-notes

# 稳定版：占 latest
gh release create v4.1.0 --target main --title "Common 4.1.0" --generate-notes
```

4. `.github/workflows/npm-publish.yml` 被 `release: published` 触发：校验 tag 与四个包的 `package.json` 版本一致 → 构建 → 按包发布
5. dist-tag 由版本号推导：带预发布后缀（例如 `4.0.0-beta.N`）→ `--tag beta`；不带后缀 → `latest`

第 3 步可以用仓库脚本代劳，它要求当前分支是 `main`、工作区干净、HEAD 与 `origin/main` 一致，并校验四个包版本、tag 不存在，预发布版本还会自动加 `--prerelease`：

```bash
./scripts/release.sh 4.0.0-beta.N
```

**`latest` 只由稳定版 release 推动**：beta 发布不会改动 `latest`，所以下游 `npm install @taicode/common-web` 继续拿到 3.8.0，直到发布一个不带预发布后缀的版本。

### 版本号规范

遵循 [Semantic Versioning 2.0.0](https://semver.org/lang/zh-CN/) 和组织兼容规则：

- **MAJOR**：删除、改名或收紧接口、权限、配置、导出及可观察语义，或改变响应值域；旧调用方不再能安全工作。
- **MINOR**：向后兼容地增加接口、可选输入、可忽略响应字段、配置或公开能力。
- **PATCH**：不改变公共兼容面的修复、内部重构、性能与安全改进。
- **预发布**：`X.Y.Z-beta.N` / `X.Y.Z-rc.N`，只表达成熟度，仍须遵守目标 `MAJOR` 的兼容边界，并发布到对应预发布 dist-tag。

服务制品同时发布不可变的精确版本、`MAJOR.MINOR` 和 `MAJOR` 通道。部署默认使用 `MAJOR` 大版本同位锁定，例如 `account:4`；回滚固定到精确版本或 digest，生产不以 `latest` 作为依赖。服务间使用新 minor 能力时，消费方必须声明并验证最低生产者版本。

### GitHub Actions 自动化

本项目使用 GitHub Actions 实现 CI/CD：

- **Lint & Test**（`dev-check.yml`）：每次 push / PR 跑 ESLint、类型检查、单测（带 Redis 服务容器）、构建检查
- **自动发布**（`npm-publish.yml`）：发布 GitHub Release 后校验版本一致性并发布三个 NPM 包

详细说明请参考 [GitHub Actions 工作流文档](./.github/workflows/README.md)。

## 📚 文档

### 主要文档

- [Common 3.x 升级到 4.x](./product/guides/upgrade-v3-to-v4.md) - 架构换代的设计思路、完整迁移步骤、API 对照与验收清单
- [Common 产品设计](./product/README.md) - 文档导航、共享库边界与演进路径

### 现行规范

| 主题 | 文档 |
|------|------|
| 包边界 | [`product/specs/package-boundaries.md`](./product/specs/package-boundaries.md) |
| Server 框架设计 | [`product/specs/server-framework.md`](./product/specs/server-framework.md) |
| operationId 规范 | [`product/specs/operation-id.md`](./product/specs/operation-id.md) |
| 版本与接口兼容 | [`product/specs/versioning-and-compatibility.md`](./product/specs/versioning-and-compatibility.md) |
| Web 模块内核 | [`product/specs/web-module-kernel.md`](./product/specs/web-module-kernel.md) |
| Web 路由架构 | [`product/specs/web-route-architecture.md`](./product/specs/web-route-architecture.md) |
| Web 设计语言 | [`product/specs/web-design-language.md`](./product/specs/web-design-language.md) |
| Web 设计 Token | [`product/specs/web-design-tokens.md`](./product/specs/web-design-tokens.md) |

### 开发与升级指南

| 主题 | 文档 |
|------|------|
| 3.x 升级 4.x | [`product/guides/upgrade-v3-to-v4.md`](./product/guides/upgrade-v3-to-v4.md) |
| Server 应用开发与迁移 | [`product/guides/server-development.md`](./product/guides/server-development.md) |

### 子包文档

- [common-base 文档](./packages/base/README.md) - 基础工具的安装与使用
- common-web / common-server 目前没有独立 README，最新用法以 `core` / `defineServer` 的源码注释与上述正式指南、技术文档为准

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！

### 贡献流程

1. Fork 本仓库
2. 创建您的特性分支 (`git checkout -b feature/AmazingFeature`)
3. 提交您的修改 (`git commit -m 'feat(base): 添加某个功能'`)
4. 推送到分支 (`git push origin feature/AmazingFeature`)
5. 开启一个 Pull Request

### 提交前检查清单

在提交代码前，请确保：

- ✅ 代码通过 TypeScript 类型检查（`pnpm typecheck`）
- ✅ 所有单元测试通过（`pnpm test`）
- ✅ 已添加相应的单元测试（如果适用）
- ✅ 遵循项目的代码风格（`pnpm lint`）
- ✅ 更新了相关文档

### Commit 消息规范

请使用语义化的 commit 消息，格式为：

```text
<类型>(<子包>): <描述>

[可选的正文]
```

**类型**：

- `feat`: 新功能
- `fix`: 修复问题
- `docs`: 文档变更
- `style`: 代码格式变更（不影响功能）
- `refactor`: 重构代码
- `test`: 添加或修改测试
- `chore`: 构建过程或辅助工具的变动

**子包**：`base`、`web`、`server` 或 `*`（表示所有包）

**示例**：

```bash
feat(base): 添加 TTL 缓存功能
fix(web): 修复 Toast 组件样式问题
docs(web): 更新模块内核迁移指南
refactor(web): 移除 MobX 依赖，改为 useServiceState
feat(server): defineRouter 支持 rateLimit 规则
test(base): 为 debounce 添加单元测试
```

## 📄 许可证

ISC

---

**更新时间**: 2026-12-24
**当前版本**: common-base `4.0.0-beta.156`｜common-web `4.0.0-beta.156`｜common-server `4.0.0-beta.156`｜skills `4.0.0-beta.156`｜稳定版 `3.8.0`（`latest`）
