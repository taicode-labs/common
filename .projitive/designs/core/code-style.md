# Code Style

> Engineering conventions for @taicode/common monorepo
> Based on: TypeScript + Node.js (base/server) + React (web)

---

## Core Principles

1. **TypeScript-first**: 所有代码必须为 TypeScript，无 `any`
2. **无副作用优先**（base 包）：工具函数尽量纯函数设计
3. **可 Tree-shaking**：每个工具独立导出，不使用 barrel re-export
4. **零运行时依赖**（base 包）：避免引入外部运行时依赖
5. **Error Handling**：所有异步操作包装 try-catch

## Naming Conventions

### Files

| 类型 | 规范 | 示例 |
|------|------|------|
| 工具函数 | camelCase | `debounce.ts` |
| 工具类/组件 | PascalCase | `LoadingButton.tsx` |
| 类型/接口 | PascalCase | `CacheOptions`, `DisposerHandle` |
| 目录 | kebab-case | `batching-buffer/` |

### Package Structure

```
packages/
  base/        # 纯 TS 工具，无外部依赖
    source/
      [tool-name]/
        index.ts      # 导出主入口
        index.test.ts # 测试文件
  server/      # Node.js 服务工具（可依赖 Node 内置模块）
    source/
      [tool-name]/
        index.ts
  web/         # React 组件/hooks（依赖 React）
    source/
      [component-name]/
        index.tsx     # 组件
        index.test.tsx
```

## Base Package Rules

### 零运行时依赖原则

```ts
// ✅ 正确：只依赖 TypeScript 内置类型
export function debounce<T extends (...args: any[]) => any>(
  fn: T,
  ms: number
): (...args: Parameters<T>) => void

// ❌ 错误：引入外部运行时依赖
import lodash from 'lodash'
```

### 可 Tree-shaking 导出

```ts
// ✅ 正确：每个工具独立导出
export { debounce } from './debounce'
export { throttle } from './throttle'

// ❌ 错误：barrel export 导致无法 tree-shake
export * from './debounce'
export * from './throttle'
```

## Server Package Rules

### Redis 工具

```ts
// 使用 @taicode/common-base 中的 logger
import { logger } from '@taicode/common-base/logger'
```

## Web Package Rules

### React 组件

```tsx
// 使用 interface 定义 Props
interface Props {
  children?: React.ReactNode
  onClick?: () => void
}

// 使用 zodResolver + react-hook-form 做表单验证
// 使用 @tanstack/react-router 做路由
```

## Testing Requirements

| 类型 | 要求 | 命令 |
|------|------|------|
| 单元测试 | 必须覆盖（100% 工具函数） | `pnpm test` |

## Review Checklist

- [ ] 没有 `any` 类型
- [ ] base 包无外部运行时依赖
- [ ] 导出可 tree-shaking
- [ ] 所有异步操作有 try-catch
- [ ] 有单元测试覆盖
- [ ] 没有 barrel re-export（`export *`）

## Change Triggers

- TypeScript 版本升级
- 新增跨项目通用工具
- 包依赖策略变更
- Tree-shaking 优化需求
