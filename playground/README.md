# @taicode/common Playground

这是一个用于测试 `@taicode/common` 包的 Vite SSR 项目。

## 安装依赖

在项目根目录运行:

```bash
npm install
```

这会自动安装所有 workspace 包的依赖,包括 playground。

## 运行开发服务器

```bash
cd playground
npm run dev
```

服务器将在 http://localhost:3000 启动。

## 构建生产版本

```bash
npm run build
npm run preview
```

## 技术栈

- **Vite** - 构建工具
- **React 18** - UI 框架
- **Fastify** - SSR 服务器
- **TypeScript** - 类型系统
- **@taicode/common-base** - 基础工具库
- **@taicode/common-web** - Web 工具库

## 开发说明

- 服务端代码位于 `server/` 目录
- 前端页面代码位于 `pages/` 目录
- 使用 `tsx` 来运行 TypeScript 服务端代码
- 支持 HMR (热模块替换)
- 自动链接本地 workspace 包
