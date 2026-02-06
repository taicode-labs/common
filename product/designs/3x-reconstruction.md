# Common 3.x 重构计划

**目标**: 移除 Catalyst 组件，根据最新设计指南重新设计共享组件库

**版本**: 3.x (Breaking Change)
**分支**: `3.x`

---

## 📊 当前状态

### Catalyst 组件清单
位于 `packages/web/source/catalyst/`，共 30 个组件：

#### 布局组件 (3)
- `auth-layout.tsx` - 认证页面布局
- `sidebar-layout.tsx` - 侧边栏布局
- `stacked-layout.tsx` - 堆叠布局

#### 表单组件 (9)
- `input.tsx` - 输入框
- `textarea.tsx` - 文本域
- `select.tsx` - 下拉选择
- `combobox.tsx` - 组合框
- `listbox.tsx` - 列表框
- `checkbox.tsx` - 复选框
- `radio.tsx` - 单选框
- `switch.tsx` - 开关
- `fieldset.tsx` - 字段集

#### 导航组件 (3)
- `sidebar.tsx` - 侧边栏
- `navbar.tsx` - 导航栏
- `pagination.tsx` - 分页

#### 交互组件 (5)
- `button.tsx` - 按钮
- `dropdown.tsx` - 下拉菜单
- `dialog.tsx` - 对话框
- `link.tsx` - 链接
- `badge.tsx` - 徽章

#### 展示组件 (7)
- `alert.tsx` - 警告提示
- `avatar.tsx` - 头像
- `table.tsx` - 表格
- `description-list.tsx` - 描述列表
- `heading.tsx` - 标题
- `text.tsx` - 文本
- `divider.tsx` - 分割线

#### 其他 (3)
- `CHANGELOG.md`
- `README.md`
- (可能还有其他工具文件)

---

## 🎯 重构策略

### 方案 A: 完全移除 Catalyst
**优点**: 彻底解耦，各项目完全独立使用 shadcn
**缺点**: 各项目需要独立维护 shadcn 组件，共享组件需要重新设计

### 方案 B: 保留必要的共享组件，重新设计
**优点**: 保持共享逻辑，减少重复代码
**缺点**: 需要设计新的组件 API

### 推荐方案: **方案 B**
保留真正需要共享的业务组件，移除纯 UI 组件

---

## 📋 重构任务清单

### Phase 1: 分析和规划 (Week 1)

#### 1.1 组件使用分析
- [ ] 统计各项目对 Catalyst 组件的使用频率
- [ ] 识别真正需要共享的组件
- [ ] 识别可以直接用 shadcn 替代的组件

#### 1.2 依赖分析
- [ ] 检查 Catalyst 组件之间的依赖关系
- [ ] 检查外部依赖（Headless UI 等）
- [ ] 确定移除顺序

#### 1.3 设计新的组件结构
- [ ] 定义 common 3.x 的定位（纯业务共享 vs UI 组件库）
- [ ] 设计新的组件 API
- [ ] 制定组件开发规范

---

### Phase 2: 组件分类和处理 (Week 2-3)

#### 2.1 直接移除 (不需要保留)
**纯 UI 组件 - 直接用 shadcn 替代**:
- [ ] `button.tsx` → shadcn Button
- [ ] `input.tsx` → shadcn Input
- [ ] `textarea.tsx` → shadcn Textarea
- [ ] `select.tsx` → shadcn Select
- [ ] `checkbox.tsx` → shadcn Checkbox
- [ ] `radio.tsx` → shadcn RadioGroup
- [ ] `switch.tsx` → shadcn Switch
- [ ] `dialog.tsx` → shadcn Dialog
- [ ] `alert.tsx` → shadcn Alert
- [ ] `badge.tsx` → shadcn Badge
- [ ] `table.tsx` → shadcn Table
- [ ] `heading.tsx` → HTML h1-h6
- [ ] `text.tsx` → HTML p/span
- [ ] `divider.tsx` → shadcn Separator
- [ ] `link.tsx` → Next.js Link or HTML a
- [ ] `avatar.tsx` → shadcn Avatar

**布局组件 - 各项目自行实现**:
- [ ] `auth-layout.tsx` (Account 专用，不共享)
- [ ] `sidebar-layout.tsx` (已被 dashboard-layout 替代)
- [ ] `stacked-layout.tsx` (各项目独立实现)

#### 2.2 重新设计保留 (业务共享组件)
**需要保留但需要重新设计**:

##### 导航组件
- [ ] `sidebar.tsx` 
  - **决策**: 是否需要共享？还是各项目独立实现？
  - **建议**: 移除，用 shadcn Sidebar
  
- [ ] `navbar.tsx`
  - **决策**: 是否有跨项目的导航栏需求？
  - **建议**: 如果没有就移除
  
- [ ] `pagination.tsx`
  - **决策**: 是否需要自定义分页逻辑？
  - **建议**: 重新设计成业务分页组件（如支持后端分页）

##### 表单组件
- [ ] `combobox.tsx`
  - **决策**: shadcn Combobox 是否满足需求？
  - **建议**: 如果有特殊业务逻辑则重新设计，否则移除
  
- [ ] `listbox.tsx`
  - **决策**: 是否需要复杂的列表选择逻辑？
  - **建议**: 评估后决定
  
- [ ] `fieldset.tsx`
  - **建议**: 移除，用 shadcn Field

##### 交互组件
- [ ] `dropdown.tsx`
  - **建议**: 移除，用 shadcn DropdownMenu

##### 展示组件
- [ ] `description-list.tsx`
  - **决策**: 是否有业务级别的描述列表需求？
  - **建议**: 如果只是样式就移除

---

### Phase 3: 新组件开发 (Week 4-5)

#### 3.1 确定保留的组件并重新实现
基于 Phase 2 的决策，重新开发必要的共享组件：

**可能的候选（待确认）**:
- [ ] 业务级 Pagination（支持多种后端分页模式）
- [ ] 业务级 Combobox（支持远程搜索等）
- [ ] 其他业务组件（根据实际需求）

#### 3.2 组件开发规范
**新组件要求**:
- ✅ 基于 shadcn UI 构建（不重复造轮子）
- ✅ 只封装真正的业务逻辑
- ✅ 提供清晰的 TypeScript 类型
- ✅ 包含使用文档和示例
- ✅ 测试覆盖

#### 3.3 版本和文档
- [ ] 编写 3.x 迁移指南
- [ ] 记录 Breaking Changes
- [ ] 更新 README 和 CHANGELOG
- [ ] 发布 3.0.0-alpha.1

---

### Phase 4: 项目迁移支持 (Week 6-8)

#### 4.1 迁移工具和指南
- [ ] 创建迁移检查清单
- [ ] 提供组件替换对照表 (Catalyst → shadcn)
- [ ] 编写常见问题和解决方案

#### 4.2 协助项目迁移
- [ ] Account: 验证兼容性（已用 shadcn）
- [ ] Release: 配合前端重构一起迁移
- [ ] Expense: 配合前端重构一起迁移

#### 4.3 CI/CD 更新
- [ ] 更新构建配置
- [ ] 更新测试流程
- [ ] 更新发布流程

---

## 🌿 分支策略

### 分支结构
```
main (2.x) - 当前稳定版本
  |
  └─ 3.x - 重构主分支
       |
       ├─ 3.x-analysis - 分析和规划
       ├─ 3.x-removal - 组件移除
       └─ 3.x-redesign - 新组件开发
```

### 工作流程
1. 从 `main` 创建 `3.x` 分支
2. 在 `3.x` 上进行所有重构工作
3. 完成后发布 `3.0.0`
4. 各项目根据需要升级到 `3.x`

---

## ✅ 验收标准

### 代码层面
- [ ] 零 Catalyst 组件
- [ ] 所有保留组件基于 shadcn UI
- [ ] TypeScript 类型完整
- [ ] 测试覆盖 > 80%
- [ ] 零 ESLint 错误

### 文档层面
- [ ] 完整的迁移指南
- [ ] 组件替换对照表
- [ ] API 文档
- [ ] 使用示例

### 项目集成
- [ ] Account 可以无缝升级
- [ ] Release 可以配合重构使用
- [ ] Expense 可以配合重构使用

---

## 📊 影响评估

### Breaking Changes
- 所有 Catalyst 组件被移除
- 新的组件 API
- 可能的包结构调整

### 升级路径
```bash
# 从 2.x 升级到 3.x
npm install @taicode/common-web@3.x

# 迁移步骤：
# 1. 替换所有 Catalyst 导入为 shadcn
# 2. 更新组件 props（如有 API 变化）
# 3. 测试功能完整性
```

### 回退方案
- 保持 2.x 分支稳定，可随时回退
- 提供详细的降级指南

---

## 📅 时间规划

| Phase | 时间 | 任务 |
|-------|------|------|
| Phase 1 | Week 1 | 分析和规划 |
| Phase 2 | Week 2-3 | 组件分类和处理决策 |
| Phase 3 | Week 4-5 | 新组件开发（如有） |
| Phase 4 | Week 6-8 | 项目迁移支持 |

**总计**: 6-8 周

---

## 🎯 关键决策点

### 待确认的问题

1. **common 的定位**
   - 纯业务共享组件库？
   - 还是包含 UI 组件的完整库？
   - **建议**: 纯业务，UI 由 shadcn 提供

2. **需要保留的组件**
   - Sidebar? Navbar? Pagination?
   - Combobox? Listbox?
   - **建议**: 先移除全部，按需重新设计

3. **shadcn 版本和配置**
   - 各项目独立配置 shadcn？
   - 还是 common 统一提供？
   - **建议**: 各项目独立，common 只提供业务组件

---

**创建时间**: 2026-02-06 21:24
**创建人**: 小来子 🫡
**状态**: 待确认和启动 💕
