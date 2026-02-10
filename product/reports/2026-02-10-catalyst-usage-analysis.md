# Catalyst 组件使用情况分析

**分析时间**: 2026-02-10 14:45  
**分析人**: 小来子  
**任务**: Common 3.x 重构 - Phase 1.1 组件使用分析

---

## 📊 总体统计

### 项目使用情况

| 项目 | Catalyst 引用数 | 状态 |
|------|----------------|------|
| **Release** | 0 | ✅ 已完全迁移 |
| **Account** | 0 | ✅ 已完全迁移 |
| **Expense** | 71 | ⚠️ 需要迁移 |

**关键发现**:
- ✅ Release 和 Account 项目已经完全移除 Catalyst 依赖
- ⚠️ **Expense 项目是唯一还在使用 Catalyst 的项目**

---

## 🔍 Expense 项目详细分析

### 使用的 Catalyst 组件（按使用频率）

| 组件 | 使用次数 | shadcn 替代方案 | 迁移难度 |
|------|---------|----------------|---------|
| **table** | 17 | shadcn Table | 🟡 中等 |
| **badge** | 13 | shadcn Badge | 🟢 简单 |
| **fieldset** | 10 | shadcn Form Field | 🟡 中等 |
| **select** | 8 | shadcn Select | 🟢 简单 |
| **input** | 8 | shadcn Input | 🟢 简单 |
| **button** | 7 | shadcn Button | 🟢 简单 |
| **text** | 4 | HTML p/span | 🟢 简单 |
| **sidebar** | 2 | shadcn Sidebar | 🟡 中等 |
| **heading** | 1 | HTML h1-h6 | 🟢 简单 |
| **总计** | **71** | - | - |

### 迁移复杂度分析

**🟢 简单组件（6 个，52 处引用）**
- badge (13), select (8), input (8), button (7), text (4), heading (1)
- **特点**: 1:1 替换，API 相似
- **预计时间**: 2-3 小时

**🟡 中等复杂度（3 个，29 处引用）**
- table (17), fieldset (10), sidebar (2)
- **特点**: 需要调整 props 和样式
- **预计时间**: 4-6 小时

**总计迁移时间**: **6-9 小时**（约 1 天）

---

## 🎯 迁移优先级

### 高优先级（使用频率 > 10）
1. **table (17 处)** - 最高频使用，影响最大
2. **badge (13 处)** - 简单但使用广泛
3. **fieldset (10 处)** - 表单核心组件

### 中优先级（使用频率 5-10）
4. **select (8 处)** - 表单组件
5. **input (8 处)** - 表单组件
6. **button (7 处)** - 通用组件

### 低优先级（使用频率 < 5）
7. **text (4 处)** - 可以最后处理
8. **sidebar (2 处)** - 布局组件，可能已被 DashboardLayout 替代
9. **heading (1 处)** - 最简单

---

## 📋 推荐迁移顺序

基于依赖关系和影响范围，推荐迁移顺序：

### 第一批：独立组件（无依赖）
1. ✅ **badge** → shadcn Badge（简单，无依赖）
2. ✅ **text** → HTML 标签（最简单）
3. ✅ **heading** → HTML h1-h6（最简单）

### 第二批：表单组件
4. ✅ **input** → shadcn Input
5. ✅ **select** → shadcn Select
6. ✅ **button** → shadcn Button
7. ✅ **fieldset** → shadcn Form Field

### 第三批：复杂组件
8. ✅ **table** → shadcn Table（最复杂，需要仔细测试）
9. ✅ **sidebar** → 检查是否已被 DashboardLayout 替代

---

## 🔎 Expense 项目当前状态

**分支**: `3.x`  
**重构进度**: 进行中  
**参考文档**: 
- `product/designs/code-standards.md` - 代码规范
- `product/designs/frontend-reconstruction.md` - 重构详情

**关键发现**:
- Expense 已经在进行 3.x 重构
- 已经完成了设计和体验审查（26+ 页面）
- 包体积优化：2.15 MB → 1.15 MB（-46%）
- **但尚未完成 Catalyst 组件的移除**

---

## ✅ 建议下一步行动

### 立即可执行（不需要询问）

1. **为 Expense 项目创建 Catalyst 迁移任务**
   - 在 Expense 的 tasks.md 中添加迁移计划
   - 按上述优先级顺序执行

2. **完成 Common 3.x 的 Phase 1.1 任务**
   - [x] 统计 Release 对 Catalyst 的使用（0 处）
   - [x] 统计 Expense 对 Catalyst 的使用（71 处）
   - [x] 统计 Account 对 Catalyst 的使用（0 处）
   - [x] 生成使用频率报告（本文档）

3. **更新 Common 项目的任务状态**
   - 将 Phase 1.1 标记为已完成
   - 开始 Phase 1.2 依赖分析

### 需要决策的问题

1. **是否现在立即为 Expense 执行 Catalyst 迁移？**
   - 优势：清除最后一个依赖方，加速 Common 3.x 重构
   - 时间：约 1 天工作量
   - 影响：Expense 项目需要测试验证

2. **Common 3.x 分支何时发布？**
   - 当前可以发布 `3.0.0-alpha.1`（移除 Catalyst）
   - 等待 Expense 迁移完成后发布 `3.0.0`

---

## 📈 项目依赖现状

```mermaid
graph LR
    Common[Common 2.x<br/>含 Catalyst]
    Release[Release<br/>✅ 无 Catalyst]
    Account[Account<br/>✅ 无 Catalyst]
    Expense[Expense 3.x<br/>⚠️ 71处 Catalyst]
    
    Common --> Release
    Common --> Account
    Common --> Expense
    
    style Release fill:#90EE90
    style Account fill:#90EE90
    style Expense fill:#FFD700
```

**现状**:
- Release 和 Account 实际上不再依赖 Catalyst
- Expense 是唯一的阻塞因素

**目标**:
```mermaid
graph LR
    Common3[Common 3.x<br/>✅ 零 Catalyst]
    Release[Release<br/>✅ shadcn only]
    Account[Account<br/>✅ shadcn only]
    Expense[Expense 3.x<br/>✅ shadcn only]
    
    Common3 -.业务组件.-> Release
    Common3 -.业务组件.-> Account
    Common3 -.业务组件.-> Expense
    
    style Common3 fill:#90EE90
    style Release fill:#90EE90
    style Account fill:#90EE90
    style Expense fill:#90EE90
```

---

## 🎯 结论

1. **Release 和 Account 已经完成迁移** - 可以直接使用 Common 3.x
2. **Expense 需要执行 Catalyst 迁移** - 约 1 天工作量
3. **Common 3.x 可以开始 Phase 1.2** - 依赖分析
4. **建议优先完成 Expense 迁移** - 清除最后的依赖方

---

**分析人**: 小来子 🫡  
**下一步**: 更新 Common tasks.md，标记 Phase 1.1 完成 ✨
