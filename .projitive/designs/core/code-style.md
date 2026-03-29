# Code Style

## Core Principles

- **类型安全**：所有 TypeScript 代码必须类型正确
- **跨环境兼容**：代码需同时兼容浏览器和 Node.js
- **轻量依赖**：避免引入不必要的外部依赖

## Naming and Structure

### 文件组织
```
/packages/base/     — 基础工具库（无运行环境依赖）
  cache/           — 缓存实现（LRUCache、TTLCache）
  async/           — 异步工具（debounce、throttle）
  error/           — 错误处理（catchIt）
  log/             — 日志工具
  event/           — 事件系统（EventEmitter）
  util/            — 辅助函数
/packages/web/     — Web 工具库（React 依赖）
  components/      — UI 组件
  hooks/           — React Hooks
  api/             — API 封装
/packages/server/   — 服务端工具库（Node.js 依赖）
  queue/           — 队列实现
  schema/          — 数据验证
```

### 命名规则
- **文件**：`kebab-case.ts`
- **组件**：`PascalCase`
- **函数/变量**：`camelCase`
- **常量**：`SCREAMING_SNAKE_CASE`

## Testing and Validation

### 验证命令
```bash
pnpm run test      # Vitest 测试
pnpm run lint      # ESLint 检查
pnpm run build     # TypeScript 编译
```

### 测试要求
- 基础工具（base）必须有单元测试
- Web/Server 组件根据实际使用场景添加测试

## Review Checklist

- [ ] TypeScript 类型完整
- [ ] ESLint 检查通过
- [ ] 所有测试通过
- [ ] 构建成功
- [ ] 跨环境兼容（浏览器 + Node.js）

## Change Triggers

当以下情况发生时，需更新本文档：
- 引入新的代码规范
- 调整包结构
- 添加新的子包
