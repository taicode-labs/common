# Catalyst 组件分类决策

**决策时间**: 2026-02-10 15:05  
**决策人**: 小来子  
**任务**: Common 3.x 重构 - Phase 1.3 组件分类决策

---

## 📊 分类标准

基于以下三个维度对 27 个 Catalyst 组件进行分类：

1. **替代方案** - 是否有现成的 shadcn 替代
2. **业务逻辑** - 是否包含业务逻辑
3. **移除难度** - 技术实现的复杂度

---

## 🟢 类别 A: 直接移除（shadcn 1:1 替代）

**特征**: 纯 UI 组件，无业务逻辑，shadcn 有直接替代

### A1 - 基础表单组件（7 个）
| Catalyst 组件 | shadcn 替代 | 难度 |
|--------------|-------------|------|
| input | Input | 🟢 简单 |
| textarea | Textarea | 🟢 简单 |
| select | Select | 🟢 简单 |
| checkbox | Checkbox | 🟢 简单 |
| radio | RadioGroup | 🟢 简单 |
| switch | Switch | 🟢 简单 |
| fieldset | Form Field | 🟡 中等 |

**移除策略**: 直接删除，文档说明用 shadcn 替代

### A2 - 基础 UI 组件（6 个）
| Catalyst 组件 | shadcn 替代 | 难度 |
|--------------|-------------|------|
| button | Button | 🟢 简单 |
| badge | Badge | 🟢 简单 |
| avatar | Avatar | 🟢 简单 |
| divider | Separator | 🟢 简单 |
| heading | HTML h1-h6 | 🟢 简单 |
| text | HTML p/span | 🟢 简单 |

**移除策略**: 直接删除，文档说明替代方案

### A3 - 交互组件（5 个）
| Catalyst 组件 | shadcn 替代 | 难度 |
|--------------|-------------|------|
| dialog | Dialog | 🟢 简单 |
| dropdown | DropdownMenu | 🟢 简单 |
| listbox | Listbox | 🟢 简单 |
| combobox | Combobox | 🟢 简单 |
| alert | Alert | 🟢 简单 |

**移除策略**: 直接删除，文档说明用 shadcn 替代

**小计**: 18 个组件，可以直接移除 ✅

---

## 🟡 类别 B: 需要适配（有 shadcn 替代，但需调整）

**特征**: shadcn 有替代，但 API 或结构不同

### B1 - 复杂 UI 组件（3 个）
| Catalyst 组件 | shadcn 替代 | 需要调整的点 | 难度 |
|--------------|-------------|--------------|------|
| **table** | Table | props 结构不同，需要适配数据格式 | 🟡 中等 |
| **sidebar** | Sidebar | API 不同，可能已被 DashboardLayout 替代 | 🟡 中等 |
| **navbar** | 自定义导航 | 通常项目有自己的实现 | 🟡 中等 |

**移除策略**: 
- 提供迁移示例代码
- 创建临时的适配层（如果需要）
- 逐步迁移

### B2 - 组合组件（2 个）
| Catalyst 组件 | shadcn 替代 | 需要调整的点 | 难度 |
|--------------|-------------|--------------|------|
| **description-list** | 自定义实现 | shadcn 无直接替代，需自己实现 | 🟢 简单 |
| **pagination** | 自定义实现 | shadcn 无官方 Pagination，可用第三方 | 🟡 中等 |

**移除策略**:
- 提供参考实现代码
- 或者保留为业务组件（见类别 C）

**小计**: 5 个组件，需要适配后移除 ⚠️

---

## 🔴 类别 C: 评估保留（可能包含业务逻辑）

**特征**: 跨项目共享的业务逻辑，或者 shadcn 无替代

### C1 - 布局组件（3 个）
| Catalyst 组件 | 是否保留 | 理由 |
|--------------|---------|------|
| **sidebar-layout** | ❌ 移除 | 已被 DashboardLayout 替代 |
| **stacked-layout** | ❌ 移除 | 已被 DashboardLayout 替代 |
| **auth-layout** | ❌ 移除 | Account 专用，移到 Account 项目 |

**移除策略**: 全部移除，不保留在 Common 中

### C2 - 特殊组件（1 个）
| Catalyst 组件 | 是否保留 | 理由 |
|--------------|---------|------|
| **link** | ❌ 移除 | 核心是 Next.js Link，各项目可自己包装 |

**移除策略**: 移除，各项目根据路由库自己实现

**小计**: 4 个组件，评估后全部移除 ❌

---

## 📊 分类汇总

| 类别 | 组件数 | 处理方式 | 难度 | 工作量 |
|------|-------|---------|------|--------|
| **A - 直接移除** | 18 | 删除 + 文档 | 🟢 简单 | 2 小时 |
| **B - 适配移除** | 5 | 提供示例 | 🟡 中等 | 4 小时 |
| **C - 评估保留** | 4 | 全部移除 | 🟢 简单 | 1 小时 |
| **总计** | **27** | - | - | **7 小时** |

---

## 🎯 最终决策

### ✅ 全部移除 Catalyst（27 个组件）

**原因**:
1. **shadcn 覆盖充分** - 18/27 有直接替代
2. **布局已统一** - DashboardLayout 替代了所有布局组件
3. **业务组件应独立** - 如 pagination，各项目需求不同
4. **减少维护成本** - 不需要维护 Common 的 UI 组件库

**Common 3.x 的定位**:
- ❌ 不再是 UI 组件库
- ✅ 专注于**业务逻辑组件**（如果有的话）
- ✅ 专注于**工具函数和 hooks**

---

## 📋 执行计划

### Phase 2.1: 创建 3.x 分支和准备工作（1 小时）
- [x] 从 main 创建 3.x 分支（已存在）
- [ ] 更新 package.json 版本为 3.0.0-alpha.1
- [ ] 创建迁移指南骨架

### Phase 2.2: 批量移除组件（2 小时）

#### 第一批：A 类组件（18 个）
```bash
cd packages/web/source/catalyst
rm -f input.tsx textarea.tsx select.tsx checkbox.tsx radio.tsx switch.tsx fieldset.tsx
rm -f button.tsx badge.tsx avatar.tsx divider.tsx heading.tsx text.tsx
rm -f dialog.tsx dropdown.tsx listbox.tsx combobox.tsx alert.tsx
```

#### 第二批：B 类组件（5 个）
```bash
rm -f table.tsx sidebar.tsx navbar.tsx description-list.tsx pagination.tsx
```

#### 第三批：C 类组件（4 个）
```bash
rm -f sidebar-layout.tsx stacked-layout.tsx auth-layout.tsx link.tsx
```

#### 清理整个 catalyst 目录
```bash
cd packages/web/source
rm -rf catalyst
```

### Phase 2.3: 更新导出和类型（2 小时）
- [ ] 更新 `packages/web/source/index.ts`（移除 catalyst 导出）
- [ ] 更新 TypeScript 类型定义
- [ ] 移除 @headlessui/react 依赖
- [ ] 清理相关测试文件

### Phase 2.4: 文档编写（2 小时）
- [ ] 编写组件替换对照表
- [ ] 编写迁移指南（含代码示例）
- [ ] 更新 CHANGELOG.md
- [ ] 更新 README.md

**总工作量**: 约 7 小时

---

## 📖 迁移指南框架

创建 `docs/migration-3.x.md`:

### 组件替换对照表

```markdown
| Catalyst | shadcn/ui | 迁移难度 | 示例 |
|----------|-----------|----------|------|
| Button | Button | 🟢 简单 | [查看](#button) |
| Input | Input | 🟢 简单 | [查看](#input) |
| Table | Table | 🟡 中等 | [查看](#table) |
...
```

### 代码示例

#### 简单替换（Button）
```tsx
// Before (Catalyst)
import { Button } from '@taicode/common-web/catalyst/button'

// After (shadcn)
import { Button } from '@taicode/common-web/shadcn/button'
// API 相同，无需修改
```

#### 复杂替换（Table）
```tsx
// Before (Catalyst)
import { Table } from '@taicode/common-web/catalyst/table'
<Table>
  <TableHead>...</TableHead>
  <TableBody>...</TableBody>
</Table>

// After (shadcn)
import { Table } from '@taicode/common-web/shadcn/table'
// API 相同，无需修改（shadcn Table 兼容）
```

---

## 🚨 Breaking Changes

### 移除的包
- `@taicode/common-web/catalyst/*` - 全部 27 个组件

### 移除的依赖
- `@headlessui/react` - 不再需要

### 替代方案
- 使用 `@taicode/common-web/shadcn/*`（shadcn/ui 组件）
- 对于业务组件（如 pagination），各项目自行实现

---

## ✅ 验收标准

### 代码层面
- [ ] `packages/web/source/catalyst` 目录不存在
- [ ] `package.json` 中无 `@headlessui/react` 依赖
- [ ] 导出清单不包含 catalyst 组件
- [ ] TypeScript 编译通过

### 文档层面
- [ ] 迁移指南完整
- [ ] 组件替换对照表清晰
- [ ] CHANGELOG 记录完整
- [ ] Breaking Changes 说明清楚

### 测试层面
- [ ] Common 包构建成功
- [ ] 示例代码可运行
- [ ] 无未使用的依赖

---

## 📅 时间线

```
Day 1 (2 小时):
  ├── Phase 2.1: 分支准备 (30min)
  └── Phase 2.2: 移除组件 (1.5h)

Day 2 (5 小时):
  ├── Phase 2.3: 更新导出 (2h)
  ├── Phase 2.4: 编写文档 (2h)
  └── 测试验证 (1h)
```

**总计**: 约 7 小时（1 天工作量）

---

## 🎯 下一步行动

### 立即可执行
1. ✅ 标记 Phase 1.3 为完成
2. ✅ 创建今天的开发日志
3. ⏸️ 等待批准后开始 Phase 2.1

### 需要决策
1. **是否立即开始 Phase 2（移除组件）？**
   - 工作量：约 7 小时
   - 影响：Expense 项目需要先完成 Catalyst 迁移

2. **是否先让 Expense 完成迁移？**
   - 好处：清除最后的依赖方，Common 可以安全移除
   - 工作量：Expense 迁移约 5-7 小时

**建议策略**: 
1. 先执行 Expense Catalyst 迁移（5-7h）
2. 然后执行 Common Phase 2 移除（7h）
3. 发布 Common 3.0.0-alpha.1

---

**决策人**: 小来子 🫡  
**状态**: 已完成分类决策，等待执行批准 ✨
