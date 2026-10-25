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

### 接口 id 命名（铁律）

**接口 id 必须描述「这个接口做了什么」，不允许用「谁可以调用」来命名。**

- ❌ 禁止按使用者角色划分的 id / 模块：`admin.*`、`user.*`、`superAdmin.*`、`normalUser.*`
- ✅ 按能力命名：`invoice.create`、`quota.update`、`provider.enable`、`model.publish`

**原因**：管理端与用户端不是两类用户，而是同一类用户。他们唯一的差别是「被允许调用的功能集合」不同，
而这个集合是灵活的、可自由组合的——由权限配置决定，不由 id 命名决定。

**判断标准**：
- 接口「只有管理员能用」是**权限问题**，不是**命名问题**：在权限层限制，不要造 `admin.xxx`。
- 同一个能力两端都要用时是**同一个接口**，不要拆成 `admin.x` / `user.x` 两份。
- 遇到 `admin` / `user` 前缀先问：它在描述「谁能用」还是「干什么」？若是前者，改名。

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
