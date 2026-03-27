# UI Style

> Visual design conventions for @taicode/common-web components
> Based on: shadcn/ui + Radix UI + Tailwind CSS

---

## Visual Language

### Design Principles

1. **纯工具性**：Common Web 组件为底层工具，不带业务语义
2. **可定制性**：通过 Props/Tailwind class 覆盖默认样式
3. **无品牌色**：组件默认无色，避免污染业务主题

### Typography

| 场景 | 规范 |
|------|------|
| 组件内部文字 | 继承上下文 |
| 辅助文字 | `text-xs text-muted-foreground` |

### Spacing

- 组件内间距：Tailwind 默认间距体系
- 组件外间距：由 Consumer 控制在布局中

### Color

使用 Radix Colors，通过 Tailwind CSS 变量引用，组件本身不预设主色：

```
背景: bg-background
边框: border-border
主色: text-foreground
辅色: text-muted-foreground
```

## Components

### 基础组件库

| 组件 | 文件 | 用途 |
|------|------|------|
| LoadingButton | `loading-button/index.tsx` | 带 Loading 状态的按钮 |

### 组件行为规范

- **LoadingButton**：接受 `loading` prop，显示 spinner 并禁用交互
- **Toaster**：通过 `toaster.success()` / `toaster.error()` 调用
- **SignIn**：登录守卫，检测未登录自动跳转

## Change Triggers

- shadcn/ui 组件库升级
- React 版本升级（影响 Hooks 兼容性）
- Tailwind CSS 版本升级
