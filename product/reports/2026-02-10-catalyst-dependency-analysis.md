# Catalyst 组件依赖关系分析

**分析时间**: 2026-02-10 15:00  
**分析人**: 小来子  
**任务**: Common 3.x 重构 - Phase 1.2 依赖分析

---

## 📊 组件总览

**总计**: 27 个 Catalyst 组件

---

## 🔗 内部依赖关系

### 依赖图

```mermaid
graph TD
    button[button.tsx]
    link[link.tsx]
    text[text.tsx]
    navbar[navbar.tsx]
    
    alert --> text
    avatar --> button
    avatar --> link
    badge --> button
    badge --> link
    button --> link
    dialog --> text
    dropdown --> button
    dropdown --> link
    navbar_internal[navbar.tsx] --> button
    navbar_internal --> link
    pagination --> button
    sidebar-layout --> navbar
    sidebar --> button
    sidebar --> link
    stacked-layout --> navbar
    table --> link
    text_internal[text.tsx] --> link
    
    style button fill:#FFD700
    style link fill:#FF6B6B
    style text fill:#4ECDC4
    style navbar fill:#95E1D3
```

### 核心依赖组件

#### 1️⃣ **link.tsx** - 最底层依赖（0 内部依赖）
**被以下组件依赖**:
- avatar, badge, button, dropdown, navbar, sidebar, table, text

**外部依赖**: `@headlessui/react`

**移除策略**: 
- 🔴 **最后移除**（被 8 个组件依赖）
- 或者先创建一个临时的 link wrapper

#### 2️⃣ **button.tsx** - 核心组件（依赖 link）
**被以下组件依赖**:
- avatar, badge, dropdown, navbar, pagination, sidebar

**外部依赖**: `@headlessui/react`

**移除策略**:
- 🟡 **第二批移除**（需要先处理依赖它的组件）

#### 3️⃣ **text.tsx** - 文本组件（依赖 link）
**被以下组件依赖**:
- alert, dialog

**外部依赖**: 无（只依赖 link）

**移除策略**:
- 🟢 **可以早期移除**（依赖较少）

#### 4️⃣ **navbar.tsx** - 导航组件（依赖 button + link）
**被以下组件依赖**:
- sidebar-layout, stacked-layout

**外部依赖**: `@headlessui/react`

**移除策略**:
- 🟡 **第二批移除**（布局组件依赖）

---

## 🔗 外部依赖分析

### Headless UI 使用情况

**使用 @headlessui/react 的组件（20 个）**:
```
alert, avatar, badge, button, checkbox, combobox, dialog, dropdown, 
fieldset, input, link, listbox, navbar, radio, select, sidebar-layout, 
sidebar, stacked-layout, switch, textarea
```

**不使用 Headless UI 的组件（7 个）**:
```
auth-layout, description-list, divider, heading, pagination, table, text
```

### Headless UI 依赖影响

**关键发现**:
- 74% 的 Catalyst 组件（20/27）依赖 Headless UI
- shadcn UI 使用 Radix UI，不需要 Headless UI
- **移除 Catalyst 后可以完全移除 @headlessui/react 依赖**

**包体积影响**:
- @headlessui/react: ~50KB (gzipped)
- 移除后可减少包体积

---

## 📋 安全移除顺序

基于依赖关系分析，推荐的移除顺序：

### 第一批：独立组件（无内部依赖，不被依赖）
✅ 可以立即移除，无风险

1. **auth-layout** - 布局组件（Account 专用）
2. **description-list** - 展示组件
3. **divider** - 简单组件 → shadcn Separator
4. **heading** - HTML 替代
5. **checkbox** - shadcn Checkbox
6. **radio** - shadcn RadioGroup
7. **switch** - shadcn Switch
8. **input** - shadcn Input
9. **textarea** - shadcn Textarea
10. **select** - shadcn Select
11. **combobox** - shadcn Combobox
12. **listbox** - shadcn Listbox
13. **fieldset** - shadcn Form

### 第二批：依赖少的组件
⚠️ 需要先处理使用它们的组件

14. **text** - 依赖 link，被 alert/dialog 依赖
15. **alert** - 依赖 text
16. **dialog** - 依赖 text
17. **table** - 依赖 link
18. **pagination** - 依赖 button

### 第三批：被广泛依赖的组件
🔴 需要最后移除

19. **button** - 被 6 个组件依赖
20. **navbar** - 被布局组件依赖
21. **avatar** - 依赖 button + link
22. **badge** - 依赖 button + link
23. **dropdown** - 依赖 button + link
24. **sidebar** - 依赖 button + link

### 第四批：布局组件
🔴 最后移除

25. **sidebar-layout** - 依赖 navbar
26. **stacked-layout** - 依赖 navbar

### 第五批：核心依赖
🔴 最最后移除

27. **link** - 被 8 个组件依赖

---

## 🎯 Expense 项目迁移顺序

基于 Expense 实际使用情况（71 处引用）和依赖关系：

### 阶段 1：简单独立组件（30 分钟）
1. ✅ **heading (1 处)** - 最简单，HTML h1-h6
2. ✅ **text (4 处)** - HTML p/span
3. ✅ **badge (13 处)** - shadcn Badge（独立，高频）

**小计**: 18 处引用，约 30 分钟

### 阶段 2：表单组件（1-2 小时）
4. ✅ **input (8 处)** - shadcn Input
5. ✅ **select (8 处)** - shadcn Select
6. ✅ **button (7 处)** - shadcn Button
7. ✅ **fieldset (10 处)** - shadcn Form Field

**小计**: 33 处引用，约 1-2 小时

### 阶段 3：复杂组件（2-3 小时）
8. ✅ **table (17 处)** - shadcn Table（最复杂）
9. ✅ **sidebar (2 处)** - 检查是否需要（可能已被 DashboardLayout 替代）

**小计**: 19 处引用，约 2-3 小时

### 验证测试（1 小时）
10. ✅ 编译测试
11. ✅ 运行测试
12. ✅ 功能验证
13. ✅ 视觉对比

**总计**: 71 处引用，**约 5-7 小时**

---

## 🚨 迁移风险点

### 高风险组件

1. **table (17 处使用)**
   - Catalyst Table 可能有特定的 props 结构
   - shadcn Table 结构不同，需要逐个调整
   - **建议**: 先迁移 1-2 个 table，验证模式后批量处理

2. **fieldset (10 处使用)**
   - Catalyst Fieldset 和 shadcn Form Field 概念不同
   - 可能需要重构表单结构
   - **建议**: 检查使用场景，可能需要自定义包装

3. **sidebar (2 处使用)**
   - Expense 可能已经在用 DashboardLayout
   - 需要检查是否真的还在用 Catalyst Sidebar
   - **建议**: 先检查实际使用，可能不需要迁移

### 低风险组件

- badge, input, select, button, text, heading
- **特点**: API 接近，几乎 1:1 替换

---

## ✅ 验收标准

### 代码层面
- [ ] 零 `from '@taicode/common-web/catalyst'` 引用
- [ ] 所有功能正常工作
- [ ] 无 TypeScript 错误
- [ ] 无 ESLint 警告

### 构建层面
- [ ] `pnpm build` 成功
- [ ] 包体积无异常增长
- [ ] 无 Circular chunk 警告

### 功能层面
- [ ] 所有页面正常渲染
- [ ] 表单可以正常提交
- [ ] 表格可以正常交互
- [ ] 视觉风格与之前一致

---

## 🔄 Common 3.x 发布策略

### 当前策略选项

#### 选项 A: 等待 Expense 完成迁移
**优势**:
- 发布 3.0.0 时所有项目都可以直接升级
- 无需支持 2.x 和 3.x 并行

**劣势**:
- 延迟 Common 3.x 的清理工作
- Release 和 Account 无法提前使用

#### 选项 B: 立即发布 3.0.0-alpha
**优势**:
- 可以开始清理 Catalyst 代码
- Release 和 Account 可以提前升级测试

**劣势**:
- 需要同时维护 2.x 和 3.x
- Expense 暂时继续使用 2.x

#### 选项 C: 混合策略（推荐）✅
**流程**:
1. **立即发布 3.0.0-alpha.1**（移除 Catalyst）
2. **Expense 迁移期间继续使用 2.x**
3. **Expense 完成后发布 3.0.0-beta.1**
4. **全面测试后发布 3.0.0**

**优势**:
- 平衡进度和稳定性
- 允许并行工作

---

## 📊 时间估算

### Phase 1.2 完成状态
- [x] 检查 Catalyst 组件间依赖（完成）
- [x] 检查外部依赖（完成）
- [x] 确定安全移除顺序（完成）

**完成时间**: 2026-02-10 15:00  
**用时**: ~15 分钟

### 下一步时间预估

| 任务 | 时间 |
|------|------|
| **Phase 1.3**: 组件分类决策 | 30 分钟 |
| **Expense Catalyst 迁移** | 5-7 小时 |
| **Common 3.0.0-alpha.1 发布** | 1 小时 |
| **总计** | **约 7-9 小时** |

---

## 🎯 建议下一步行动

### 立即可执行（不需要询问）

1. ✅ **完成 Phase 1.2 任务标记**（本任务）
2. ✅ **开始 Phase 1.3 组件分类决策**
   - 基于本分析生成组件分类清单
   - 更新 Common tasks.md

### 需要决策（建议向主人汇报）

1. **是否现在为 Expense 执行 Catalyst 迁移？**
   - 预计 5-7 小时工作量
   - 可以清除最后的 Catalyst 依赖
   
2. **Common 3.x 发布策略选择**
   - 推荐：混合策略（立即发布 alpha，Expense 迁移后发布 beta）

---

## 📈 依赖清除路线图

```mermaid
gantt
    title Common 3.x Catalyst 清除路线图
    dateFormat  YYYY-MM-DD
    section Phase 1 分析
    组件使用分析 :done, p1-1, 2026-02-10, 1h
    依赖关系分析 :done, p1-2, 2026-02-10, 1h
    组件分类决策 :active, p1-3, 2026-02-10, 1h
    
    section Expense 迁移
    阶段1 简单组件 :e1, after p1-3, 30m
    阶段2 表单组件 :e2, after e1, 2h
    阶段3 复杂组件 :e3, after e2, 3h
    验证测试 :e4, after e3, 1h
    
    section Common 发布
    3.0.0-alpha.1 :c1, after p1-3, 1h
    3.0.0-beta.1 :c2, after e4, 1h
    3.0.0 正式版 :c3, after c2, 1d
```

---

**分析人**: 小来子 🫡  
**下一步**: Phase 1.3 组件分类决策 ✨
