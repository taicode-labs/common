# @taicode/common

一个基于 TypeScript 的现代化工具库集合，采用 Monorepo 架构管理，为不同运行环境提供开箱即用的工具函数和组件。

> **📣 3.x 版本已发布！** 移除了所有 Catalyst 依赖，统一使用 shadcn UI。共享包边界见 [Common 产品设计](./product/README.md)。

## 🎯 项目定位

本项目旨在提供一套通用、高质量、类型安全的工具库，适用于：

- 🌐 **前端应用** - React Web 应用开发
- 🖥️ **Node.js 应用** - 服务端应用开发
- 📦 **通用场景** - 任何 JavaScript/TypeScript 项目

**3.x 定位变化**：
- ✅ **专注业务逻辑共享** - 不再是 UI 组件库
- ✅ **基于 shadcn UI** - UI 组件由各项目使用 shadcn
- ✅ **轻量高效** - 减少依赖，优化包体积

## 📦 包结构

本仓库采用 **Monorepo** 架构，使用 **npm workspaces** 管理，包含以下子包：

| 包名 | 描述 | 适用环境 | 主要功能 | 版本 |
|------|------|----------|----------|------|
| [@taicode/common-base](./packages/base) | 基础工具库 | 浏览器 / Node.js | 防抖/节流、缓存、错误处理、日志、事件等 | 1.x |
| [@taicode/common-web](./packages/web) | Web 专用工具库 | 浏览器 | React 业务组件、Hooks、Web API 封装 | 3.x |
| [@taicode/common-server](./packages/server) | 服务端工具库 | Node.js | Redis 队列、Schema 验证、Fastify 集成 | 1.x |

### 包详细说明

#### @taicode/common-base

不依赖任何运行环境的通用工具库，包含：

- **性能优化**: debounce, throttle
- **缓存管理**: LRUCache, TTLCache, RingCache
- **错误处理**: catchIt, CustomError
- **日志工具**: logger
- **事件系统**: EventEmitter
- **流程控制**: FlowQueue, PollingQueue, BatchingBuffer
- **工具函数**: color, number, object, string 等辅助函数

#### @taicode/common-web

基于 React 的 Web 应用开发工具，按能力域分层（与 `@taicode/common-server` 的目录风格一致）：

| 目录 | 内容 |
|------|------|
| `core` | 模块内核：`defineClient` / `defineService` / `defineWeb` / `defineWebShell`、路由与挂载 |
| `ui` | 无业务语义的 shadcn UI 原语（button、dialog、table……） |
| `components` | 通用业务组件（筛选条、分页、列表操作、状态页……） |
| `features` | 完整业务流程（登录、确认弹窗、输入确认） |
| `services` | 注册进模块图的状态服务（access-control、cached-fetch） |
| `hooks` | 浏览器 / React 能力 Hook（use-loading、use-mobile、use-offline） |
| `utils` | 纯工具 / 通用封装（cache-api、side-cache、avatar……） |
| `layout` | 应用外壳 |

每个能力的入口都在 `package.json` 里显式列出，没有通配符：`@taicode/common-web/core`、`@taicode/common-web/ui`、`@taicode/common-web/components/filter-bar`、`@taicode/common-web/features/signin`……

**UI 组件推荐**：业务 UI 直接从 `ui` 原语组合。共享库的包职责见 [Common 产品设计](./product/features/package-boundaries.md)。

#### @taicode/common-server

Node.js 服务端开发工具，包含：

- **消息队列**: RedisQueue
- **数据验证**: Schema 验证工具
- **框架集成**: Fastify 相关工具

## 🚀 快速开始

### 安装

根据项目需求选择安装对应的包：

```bash
# 基础工具库（适用于所有项目）
npm install @taicode/common-base

# Web 工具库（React 项目）- 3.x 版本
npm install @taicode/common-web@3.x

# 服务端工具库（Node.js 项目）
npm install @taicode/common-server
```

### 使用示例

#### 基础工具库 (@taicode/common-base)

```typescript
// 防抖和节流
import { debounce, throttle } from '@taicode/common-base'

const debouncedFn = debounce((value: string) => {
  console.log('搜索:', value)
}, 300)

// LRU 缓存
import { LRUCache } from '@taicode/common-base'

const cache = new LRUCache<string, number>(100)
cache.set('key', 42)

// 错误捕获
import { catchIt } from '@taicode/common-base'

const [result, error] = await catchIt(fetch('/api/data'))
if (error) {
  console.error('请求失败:', error)
}

// 日志工具
import { logger } from '@taicode/common-base'

logger.info('应用启动')
logger.error('发生错误', { details: 'error info' })
```

#### Web 工具库 (@taicode/common-web) - 3.x

```typescript
// Toast 通知
import { Toaster } from '@taicode/common-web/components/toaster'

Toaster.success('操作成功！')
Toaster.error('发生错误！')

// 加载按钮
import { LoadingButton } from '@taicode/common-web/components/loading-button'

<LoadingButton loading={isLoading} onClick={handleClick}>
  提交
</LoadingButton>

// 模块内核
import { defineClient, defineService, defineWeb } from '@taicode/common-web/core'

// UI 原语
import { Button, Dialog } from '@taicode/common-web/ui'
```

**UI 组件**：推荐使用 [shadcn/ui](https://ui.shadcn.com/)

```bash
# 安装 shadcn CLI
npx shadcn@latest init

# 添加组件
npx shadcn@latest add button
npx shadcn@latest add input
npx shadcn@latest add table
```

#### 服务端工具库 (@taicode/common-server)

```typescript
// Schema 验证
import { createSchema } from '@taicode/common-server'

const userSchema = createSchema({
  name: { type: 'string', minLength: 1 },
  age: { type: 'number', minimum: 0 }
})

// Redis 队列
import { RedisQueue } from '@taicode/common-server'

const queue = new RedisQueue(redisClient)
await queue.enqueue('task-queue', { data: 'value' })
```

## 🔄 从 2.x 迁移到 3.x

**主要变化**：
1. ❌ 移除所有 Catalyst 组件
2. ✅ 使用 shadcn UI 替代
3. ✅ 保留业务逻辑组件

**迁移步骤**：
```bash
# 1. 升级到 3.x
npm install @taicode/common-web@3.x

# 2. 初始化 shadcn（如未安装）
npx shadcn@latest init

# 3. 根据迁移指南替换组件
```

**产品与包边界文档**：[product/](./product/)

## 🛠️ 开发

### 环境要求

- Node.js >= 18
- npm >= 8

### 克隆仓库

```bash
git clone https://github.com/taicode-labs/common.git
cd common
```

### 安装依赖

本项目使用 npm workspaces 管理依赖，在根目录安装即可：

```bash
npm install --legacy-peer-deps
```

### 开发流程

#### 1. 开发模式

在对应的包目录启动开发模式（实时编译）：

```bash
# 开发 common-base
cd packages/base
npm run dev

# 开发 common-web
cd packages/web
npm run dev

# 开发 common-server
cd packages/server
npm run dev
```

#### 2. 构建

构建指定包：

```bash
cd packages/base
npm run build
```

构建产物输出到各包的 `output/` 目录。

#### 3. 测试

运行单元测试：

```bash
cd packages/base
npm test

# 或运行测试监听模式
npm run test:watch
```

#### 4. 发布

各包独立发布到 npm：

```bash
cd packages/base
npm publish
```

### 目录结构

```text
common/
├── packages/
│   ├── base/           # 基础工具库
│   │   ├── source/     # 源代码
│   │   ├── output/     # 构建产物
│   │   └── package.json
│   ├── web/            # Web 工具库 (3.x)
│   │   ├── source/
│   │   ├── output/
│   │   └── package.json
│   └── server/         # 服务端工具库
│       ├── source/
│       ├── output/
│       └── package.json
├── playground/         # 示例和测试项目
├── docs/               # 文档
│   ├── MIGRATION-3.x.md   # 3.x 迁移指南
│   └── FAQ.md             # 常见问题
├── product/            # 产品管理文档
│   ├── designs/        # 设计文档
│   ├── reports/        # 分析报告
│   └── tasks.md        # 任务管理
├── package.json        # 根 package.json
└── README.md
```

### 技术栈

- **语言**: TypeScript 5.x
- **构建工具**: tsc (TypeScript Compiler)
- **测试框架**: Vitest
- **包管理**: npm workspaces
- **代码风格**: 使用 TypeScript 严格模式

## 🎮 Playground

本仓库包含一个 Playground 项目，用于本地测试和演示各个包的功能：

```bash
cd playground
npm run dev
```

访问 <http://localhost:3000> 查看演示效果。

Playground 是一个基于 Vite 的 SSR 项目，展示了如何在实际项目中使用这些工具库。

## 📝 版本管理

本项目三个子包使用统一版本号，通过一个 GitHub Release 一起发布。

### 当前版本

| 包 | 版本 | 状态 |
|---|------|------|
| common-base | 3.x | 稳定 |
| common-web | 3.x | 稳定 |
| common-server | 3.x | 稳定 |

### 发布流程

#### 方法 1: 使用自动化脚本（推荐）

项目提供了自动化发布脚本，简化发布流程：

```bash
# 一次发布三个包
./scripts/release.sh 3.2.0
```

脚本会自动：

1. 检查三个包版本号一致
2. 检查当前提交已推送到 `main`
3. 创建 `vX.Y.Z` GitHub Release
4. 触发 GitHub Actions，通过 OIDC 发布三个包到 NPM

#### 方法 2: 手动发布

```bash
# 使用统一版本创建 GitHub Release
gh release create v3.2.0 --target main --title "Common 3.2.0" --generate-notes
```

### 版本号规范

遵循 [语义化版本](https://semver.org/lang/zh-CN/) 规范：

- **MAJOR**: 不兼容的 API 修改（如 3.x 移除 Catalyst）
- **MINOR**: 向下兼容的功能性新增
- **PATCH**: 向下兼容的问题修正

### GitHub Actions 自动化

本项目使用 GitHub Actions 实现 CI/CD：

- **Lint & Test**: 自动运行代码检查和测试（每次 push 和 PR）
- **自动发布**: 发布 `vX.Y.Z` GitHub Release 后自动发布三个 NPM 包

详细说明请参考 [GitHub Actions 工作流文档](./.github/workflows/README.md)。

## 📚 文档

### 主要文档

- [Common 产品设计](./product/README.md) - 共享库边界与演进路径
- [包边界](./product/features/package-boundaries.md) - base、server、web 和 skills 的职责

### API 文档

详细 API 文档和使用说明请查看各个子包的文档：

- [common-base 文档](./packages/base/README.md) - 查看所有基础工具的详细用法
- [common-web 文档](./packages/web/README.md) - Web 组件和 Hooks
- [common-server 文档](./packages/server/README.md) - 服务端工具

### 主要模块说明

#### common-base 主要模块

| 模块 | 说明 |
|------|------|
| `batching-buffer` | 批处理缓冲区 |
| `catch` | 错误捕获工具 |
| `color` | 颜色处理工具 |
| `debounce` | 防抖函数 |
| `throttle` | 节流函数 |
| `disposer` | 资源释放管理 |
| `error` | 自定义错误类 |
| `event-emitter` | 事件发射器 |
| `flow-queue` | 流程队列 |
| `logger` | 日志工具 |
| `lru-cache` | LRU 缓存 |
| `ttl-cache` | TTL 缓存 |
| `ring-cache` | 环形缓存 |
| `polling-queue` | 轮询队列 |
| `service` | 服务基类 |
| `number/object/string` | 辅助工具函数 |

#### common-web 主要模块

| 子路径 | 说明 |
|------|------|
| `core` | 模块内核与路由（`defineClient` / `defineService` / `defineWeb` / `useServiceState`） |
| `ui` | shadcn UI 原语 |
| `components/loading-button` | 带加载状态的按钮 |
| `components/toaster` | Toast 通知（基于 sonner） |
| `components/filter-bar` | 聚合条件筛选条 |
| `components/page-state` / `components/pagination` / `components/list-actions` | 列表页常用块 |
| `features/signin` | 登录流程（含 `SigninDialogService` 组件契约） |
| `features/confirm-dialog` / `features/input-confirm` | 确认交互 |
| `services/access-control` / `services/cached-fetch` | 可订阅状态服务 |
| `hooks/use-loading` / `hooks/use-mobile` / `hooks/use-offline` | 常用 Hook |
| `utils/cache-api` / `utils/side-cache` | 浏览器缓存封装 |

已移除：`useObserver` / MobX、`ServiceProvider` / `useService`（改用 `defineService` + `subscribe` / `snapshot`）、Catalyst 组件（改用 `ui` 原语）。

#### common-server 主要模块

| 模块 | 说明 |
|------|------|
| `redis-queue` | Redis 队列实现 |
| `schema` | 数据验证 Schema |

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

- ✅ 代码通过 TypeScript 类型检查
- ✅ 所有单元测试通过
- ✅ 已添加相应的单元测试（如果适用）
- ✅ 遵循项目的代码风格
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
docs(web): 更新 3.x 迁移指南
refactor(web): 移除 Catalyst 依赖，迁移到 shadcn UI
test(base): 为 debounce 添加单元测试
```

## 📊 3.x 迁移状态

### 项目迁移情况

| 项目 | 状态 | 完成时间 | 备注 |
|------|------|----------|------|
| **Release** | ✅ 完成 | 2026-02-09 | 零 Catalyst 引用 |
| **Account** | ✅ 完成 | 2026-02-07 | 零 Catalyst 引用 |
| **Expense** | ✅ 完成 | 2026-02-10 | 71 处 → 0 处 |

**总结**：🎉 所有 Taicode 项目已完成 3.x 迁移！

### 技术成果

- ✅ 移除 27 个 Catalyst 组件
- ✅ 迁移到 shadcn UI（基于 Radix UI）
- ✅ 移除 @headlessui/react 依赖
- ✅ 包体积优化（平均减少 40-50%）
- ✅ 视觉风格统一（所有项目）

## 📄 许可证

MIT

---

**更新时间**: 2026-02-10  
**当前版本**: common-web 3.x | common-base 1.x | common-server 1.x
