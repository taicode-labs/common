# @taicode/common

一个基于 TypeScript 的现代化工具库集合，采用 Monorepo 架构管理，为不同运行环境提供开箱即用的工具函数和组件。

## 🎯 项目定位

本项目旨在提供一套通用、高质量、类型安全的工具库，适用于：

- 🌐 **前端应用** - React Web 应用开发
- 🖥️ **Node.js 应用** - 服务端应用开发
- 📦 **通用场景** - 任何 JavaScript/TypeScript 项目

## 📦 包结构

本仓库采用 **Monorepo** 架构，使用 **npm workspaces** 管理，包含以下子包：

| 包名 | 描述 | 适用环境 |
|------|------|----------|
| [@taicode/common-base](./packages/base) | 基础工具库，提供通用的工具函数和类 | 浏览器 / Node.js |
| [@taicode/common-web](./packages/web) | Web 专用工具库，提供 React 组件和 Web API 封装 | 浏览器 |
| [@taicode/common-server](./packages/server) | 服务端工具库，提供 Node.js 开发工具 | Node.js |

### 包说明

- **common-base**: 不依赖任何运行环境，提供通用的工具函数和类，可在浏览器和 Node.js 中使用
- **common-web**: 依赖浏览器 API 和 React，提供 Web 应用开发的组件和工具
- **common-server**: 依赖 Node.js API，提供服务端开发工具（如 Fastify 集成、Schema 验证等）

## 🚀 安装使用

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

```typescript
// 从 common-base 导入工具函数
import { debounce, LRUCache } from '@taicode/common-base'

const debouncedFn = debounce(() => console.log('执行'), 300)
const cache = new LRUCache<string, number>(100)

// 从 common-web 导入 React 组件
import { toast } from '@taicode/common-web'

toast.success('操作成功！')

// 从 common-server 导入服务端工具
import { createSchema } from '@taicode/common-server'
```

## 🛠️ 开发指南

### 环境要求

- Node.js >= 18
- npm >= 8

### 克隆仓库

```bash
# 安装基础工具库
npm install @taicode/common-base

# 安装 Web 工具库
npm install @taicode/common-web

# 安装服务端工具库
npm install @taicode/common-server
```

### 使用示例

```typescript
// 使用防抖函数
import { debounce } from '@taicode/common-base'

const debouncedFn = debounce((value: string) => {
  console.log('搜索:', value)
}, 300)

// 使用 LRU 缓存
import { LRUCache } from '@taicode/common-base'

const cache = new LRUCache<string, number>(100)
cache.set('key', 42)
const value = cache.get('key')

// 使用 Toast 通知
import { toast } from '@taicode/common-web'

toast.success('操作成功！')
toast.error('发生错误！')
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

本项目使用 [Changesets](https://github.com/changesets/changesets) 管理版本和发布：

```bash
# 添加变更集
npx changeset

# 应用版本变更
npx changeset version

# 发布包
npx changeset publish
```

## 📚 文档

详细 API 文档和使用说明请查看各个子包的 README：

- [common-base 文档](./packages/base/README.md)
- [common-web 文档](./packages/web/README.md)
- [common-server 文档](./packages/server/README.md)

## 🤝 贡献

欢迎提交 Issue 和 Pull Request！

在提交代码前，请确保：

- ✅ 代码通过 TypeScript 类型检查
- ✅ 单元测试全部通过
- ✅ 遵循项目的代码风格

## 📄 许可证

MIT
