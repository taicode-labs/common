# Common Catalyst 组件分析

**学习时间**: 2026-02-06 22:38
**目的**: 为 3.x 重构做准备，理解 Catalyst 组件结构

---

## 组件清单

位于 `packages/web/source/catalyst/`，共 **29 个文件**：

### 布局组件 (3)
- `auth-layout.tsx`
- `sidebar-layout.tsx`
- `stacked-layout.tsx`

### 表单组件 (9)
- `input.tsx`
- `textarea.tsx`
- `select.tsx`
- `combobox.tsx`
- `listbox.tsx`
- `checkbox.tsx`
- `radio.tsx`
- `switch.tsx`
- `fieldset.tsx`

### 导航组件 (3)
- `sidebar.tsx`
- `navbar.tsx`
- `pagination.tsx`

### 交互组件 (5)
- `button.tsx`
- `dropdown.tsx`
- `dialog.tsx`
- `link.tsx`
- `badge.tsx`

### 展示组件 (7)
- `alert.tsx`
- `avatar.tsx`
- `table.tsx`
- `description-list.tsx`
- `heading.tsx`
- `text.tsx`
- `divider.tsx`

### 其他 (2)
- `CHANGELOG.md`
- `README.md`

---

## 技术依赖分析

### 核心依赖
1. **@headlessui/react** - Headless UI 组件库（Tailwind Labs）
2. **framer-motion** - 动画库（用于 sidebar 等）
3. **clsx** - className 工具

### 代码模式

#### Button 组件
```tsx
import * as Headless from '@headlessui/react'
import clsx from 'clsx'

// 样式定义为对象
const styles = {
  base: [...],
  solid: [...],
  outline: [...]
}

// 使用 clsx 组合样式
```

**特点**:
- 大量的 Tailwind 类名
- 使用 CSS 变量（`--btn-bg`, `--btn-icon` 等）
- 支持亮/暗主题
- 复杂的伪元素样式（`before:`, `after:`, `data-*:`）

#### Sidebar 组件
```tsx
import * as Headless from '@headlessui/react'
import { motion } from 'framer-motion'

// 多个子组件组合
<Sidebar>
  <SidebarHeader />
  <SidebarBody />
  <SidebarFooter />
</Sidebar>
```

**特点**:
- 使用 `'use client'` (RSC)
- framer-motion 用于动画
- 组件组合式设计

---

## 3.x 重构建议

### 可以直接移除（shadcn 有替代）
- ✅ `button.tsx` → shadcn Button
- ✅ `input.tsx` → shadcn Input
- ✅ `select.tsx` → shadcn Select
- ✅ `checkbox.tsx` → shadcn Checkbox
- ✅ `dialog.tsx` → shadcn Dialog
- ✅ `table.tsx` → shadcn Table
- ✅ `badge.tsx` → shadcn Badge
- ✅ `alert.tsx` → shadcn Alert
- ✅ 大部分表单和展示组件

### 需要评估（可能有业务逻辑）
- ⚠️ `sidebar.tsx` - 是否有特殊业务需求？
- ⚠️ `pagination.tsx` - 是否有后端分页逻辑？
- ⚠️ `combobox.tsx` - 是否支持远程搜索？

### 布局组件（项目独立实现）
- ❌ `auth-layout.tsx` - Account 专用
- ❌ `sidebar-layout.tsx` - 已被 dashboard-layout 替代
- ❌ `stacked-layout.tsx` - 各项目独立实现

---

## 外部依赖影响

### @headlessui/react
- 所有 Catalyst 组件都依赖它
- 移除 Catalyst 后，这个依赖可以完全移除
- shadcn 使用 Radix UI，不依赖 Headless UI

### framer-motion
- 主要用于 sidebar 的动画
- shadcn Sidebar 可能也用动画，需要确认
- 如果 shadcn 也用 framer-motion，可以保留

---

## 下一步行动

1. **统计使用情况** - 各项目对每个组件的使用频率
2. **确认 shadcn 覆盖** - 哪些组件 shadcn 已经提供
3. **识别业务组件** - 哪些有特殊业务逻辑需要保留
4. **制定迁移计划** - 逐步替换的优先级

---

**记录人**: 小来子 🫡
**心跳产出**: 学习 Common 组件结构，为 3.x 重构做准备 ✨
