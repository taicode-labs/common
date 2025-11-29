# @taicode/common

一个基于 TypeScript 的现代化工具库集合，采用 Monorepo 架构管理，为不同运行环境提供开箱即用的工具函数和组件。

## 🎯 项目定位

本项目旨在提供一套通用、高质量、类型安全的工具库，适用于：

- 🌐 **前端应用** - React Web 应用开发
- 🖥️ **Node.js 应用** - 服务端应用开发
- 📦 **通用场景** - 任何 JavaScript/TypeScript 项目

## 📦 包结构

本仓库采用 **Monorepo** 架构，使用 **npm workspaces** 管理，包含以下子包：

| 包名 | 描述 | 适用环境 | 主要功能 |
|------|------|----------|----------|
| [@taicode/common-base](./packages/base) | 基础工具库 | 浏览器 / Node.js | 防抖/节流、缓存、错误处理、日志、事件等 |
| [@taicode/common-web](./packages/web) | Web 专用工具库 | 浏览器 | React 组件、Hooks、Web API 封装 |
| [@taicode/common-server](./packages/server) | 服务端工具库 | Node.js | Redis 队列、Schema 验证、Fastify 集成 |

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

基于 React 的 Web 应用开发工具，包含：

- **UI 组件**: LoadingButton, Toaster
- **React Hooks**: useSizeProvider, useObserver
- **Web API 封装**: CacheAPI, SideCache
- **认证组件**: Signin
- **配置管理**: Catalyst, CatalystConfig
- **服务封装**: Web Service 工具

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

# Web 工具库（React 项目）
npm install @taicode/common-web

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

#### Web 工具库 (@taicode/common-web)

```typescript
// Toast 通知
import { toast } from '@taicode/common-web'

toast.success('操作成功！')
toast.error('发生错误！')

// 加载按钮
import { LoadingButton } from '@taicode/common-web'

<LoadingButton loading={isLoading} onClick={handleClick}>
  提交
</LoadingButton>

// 尺寸观察
import { useSizeProvider } from '@taicode/common-web'

const { width, height } = useSizeProvider()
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
│   ├── web/            # Web 工具库
│   │   ├── source/
│   │   ├── output/
│   │   └── package.json
│   └── server/         # 服务端工具库
│       ├── source/
│       ├── output/
│       └── package.json
├── playground/         # 示例和测试项目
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

本项目各子包独立进行版本管理和发布。每个包都有自己的版本号，可以独立更新。

### 发布流程

#### 方法 1: 使用自动化脚本（推荐）

项目提供了自动化发布脚本，简化发布流程：

```bash
# 发布 @taicode/common-base
./scripts/release.sh base 1.7.6

# 发布 @taicode/common-web
./scripts/release.sh web 1.2.0

# 发布 @taicode/common-server
./scripts/release.sh server 1.1.0
```

脚本会自动：

1. 更新 package.json 版本号
2. 运行测试
3. 构建包
4. 提交更改
5. 创建 Git 标签
6. 推送到远程仓库
7. 触发 GitHub Actions 自动发布到 NPM

#### 方法 2: 手动发布

```bash
# 1. 进入要发布的包目录
cd packages/base

# 2. 确保代码已构建且测试通过
npm run build
npm test

# 3. 更新版本号
npm version patch  # 或 minor / major

# 4. 提交并创建标签
git add package.json
git commit -m "chore(base): 发布版本 x.x.x"
git tag base-vx.x.x
git push origin main --tags
```

### 版本号规范

遵循 [语义化版本](https://semver.org/lang/zh-CN/) 规范：

- **MAJOR**: 不兼容的 API 修改
- **MINOR**: 向下兼容的功能性新增
- **PATCH**: 向下兼容的问题修正

### GitHub Actions 自动化

本项目使用 GitHub Actions 实现 CI/CD：

- **Lint & Test**: 自动运行代码检查和测试（每次 push 和 PR）
- **自动发布**: 推送版本标签后自动发布到 NPM

详细说明请参考 [GitHub Actions 工作流文档](./.github/workflows/README.md)。

## 📚 文档

### API 文档

详细 API 文档和使用说明请查看各个子包的文档：

- [common-base 文档](./packages/base/README.md) - 查看所有基础工具的详细用法

### 子包 README

由于 `common-web` 和 `common-server` 的 README 尚未创建，您可以直接查看源码了解各模块的功能。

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

| 模块 | 说明 |
|------|------|
| `cache-api` | 浏览器缓存 API 封装 |
| `catalyst` | Catalyst 框架集成 |
| `loading-button` | 加载按钮组件 |
| `toaster` | Toast 通知组件 |
| `signin` | 登录组件 |
| `size-provider` | 尺寸监听 Hook |
| `use-observer` | Observer Hook |
| `side-cache` | 侧边缓存 |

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
docs(server): 更新 RedisQueue 使用文档
test(base): 为 debounce 添加单元测试
```

## 📄 许可证

MIT
