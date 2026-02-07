# Common 库 Catalyst 分析报告

**分析时间**: 2026-02-07 08:06  
**项目**: @taicode/common-web  
**当前版本**: 1.1.21

---

## 📊 总体情况

### 项目结构
```
packages/web/source/
├── catalyst/           # Catalyst 组件目录
│   ├── *.tsx          # 29 个组件文件
│   ├── README.md
│   └── CHANGELOG.md
├── catalyst-config/    # Catalyst 配置
├── service/
├── toaster/
└── ...
```

### Catalyst 组件清单

| 组件 | 代码行数 | 复杂度 | shadcn 替代 | 备注 |
|------|----------|--------|-------------|------|
| button.tsx | 204 | ⭐⭐⭐ | Button | 复杂，多变体 |
| switch.tsx | 195 | ⭐⭐⭐ | Switch | 复杂动画 |
| combobox.tsx | 188 | ⭐⭐⭐⭐ | Combobox | 很复杂 |
| dropdown.tsx | 183 | ⭐⭐⭐ | Dropdown Menu | 复杂 |
| listbox.tsx | 177 | ⭐⭐⭐ | Select | 复杂 |
| checkbox.tsx | 157 | ⭐⭐ | Checkbox | 中等 |
| sidebar.tsx | 142 | ⭐⭐⭐ | Sidebar | 已迁移？ |
| radio.tsx | 142 | ⭐⭐ | Radio Group | 中等 |
| table.tsx | 124 | ⭐⭐⭐⭐ | Table | 最复杂 |
| pagination.tsx | 98 | ⭐⭐ | Pagination | 中等 |
| navbar.tsx | 96 | ⭐⭐ | - | 业务组件 |
| alert.tsx | 95 | ⭐⭐ | Alert | 中等 |
| input.tsx | 94 | ⭐⭐ | Input | 中等 |
| fieldset.tsx | 91 | ⭐⭐ | - | 自定义 |
| dialog.tsx | 86 | ⭐⭐ | Dialog | 中等 |
| avatar.tsx | 84 | ⭐ | Avatar | 简单 |
| badge.tsx | 82 | ⭐ | Badge | 简单 |
| sidebar-layout.tsx | 82 | ⭐⭐⭐ | - | 已废弃 |
| stacked-layout.tsx | 79 | ⭐⭐⭐ | - | 已废弃 |
| select.tsx | 68 | ⭐⭐ | Select | 中等 |
| auth-layout.tsx | ? | ⭐⭐ | - | 业务组件 |
| description-list.tsx | ? | ⭐ | - | 自定义 |
| divider.tsx | ? | ⭐ | Separator | 简单 |
| heading.tsx | ? | ⭐ | - | 自定义 |
| link.tsx | ? | ⭐ | - | 自定义 |
| textarea.tsx | ? | ⭐ | Textarea | 简单 |
| text.tsx | ? | ⭐ | - | 自定义 |

**总计**: 27 个组件（29 个文件 - 2 个文档）

---

## 🔍 依赖分析

### 外部依赖
```json
{
  "@headlessui/react": "^2.2.4",   // Catalyst 基础
  "framer-motion": "^12.19.2",     // 动画
  "clsx": "^2.1.1",                // CSS 工具
  "@heroicons/react": "^2.2.0"     // 图标
}
```

### 关键发现
1. **@headlessui/react**: Catalyst 的核心依赖
2. **framer-motion**: 用于复杂动画（button, switch 等）
3. 组件平均代码量: ~100-150 行

---

## 📈 组件分类

### 1. 可直接替换为 shadcn (15 个) ⭐优先
- Button, Input, Textarea, Select
- Dialog, Checkbox, Radio, Switch
- Badge, Avatar, Alert
- Dropdown (→ Dropdown Menu)
- Listbox (→ Select)
- Divider (→ Separator)
- Table

### 2. 需要自定义实现 (8 个) ⭐⭐次要
- Text, Heading
- Fieldset
- Description List
- Link
- Pagination (shadcn 有，但可能需要调整)
- Combobox (shadcn 有，但复杂)

### 3. 业务组件/已废弃 (4 个) ⭐⭐⭐保留或删除
- Navbar (业务组件)
- Auth Layout (业务组件)
- Sidebar Layout (已废弃)
- Stacked Layout (已废弃)

---

## 🎯 迁移策略

### Phase 1: 准备阶段（1-2 天）

**任务**:
- [ ] 创建 Common 3.x 分支
- [ ] 设置 shadcn/ui 配置
- [ ] 制定详细迁移计划
- [ ] 确定保留/删除清单

**产出**: `common-3x-migration-plan.md`

---

### Phase 2: 简单组件迁移（Week 1）

**Day 1-2: 基础输入组件**
- [ ] Button (shadcn)
- [ ] Input (shadcn)
- [ ] Textarea (shadcn)
- [ ] Badge (shadcn)
- [ ] Avatar (shadcn)

**Day 3-4: 表单组件**
- [ ] Checkbox (shadcn)
- [ ] Radio (shadcn)
- [ ] Switch (shadcn)
- [ ] Select (shadcn)

**Day 5: 自定义组件**
- [ ] Text (自定义)
- [ ] Heading (自定义)
- [ ] Link (自定义)

**验证**: 构建通过，基础组件可用

---

### Phase 3: 复杂组件迁移（Week 2）

**Day 1-2: 交互组件**
- [ ] Dialog (shadcn)
- [ ] Dropdown (shadcn Dropdown Menu)
- [ ] Listbox (shadcn Select)
- [ ] Alert (shadcn)

**Day 3-5: 最复杂组件**
- [ ] Table (shadcn，最复杂)
- [ ] Combobox (shadcn)
- [ ] Pagination (shadcn/自定义)
- [ ] Fieldset (自定义)

**验证**: 所有核心组件完成

---

### Phase 4: 清理与优化（Week 3）

**Day 1-2: 清理工作**
- [ ] 删除旧 Catalyst 目录
- [ ] 删除 @headlessui/react 依赖
- [ ] 删除 framer-motion（如不需要）
- [ ] 更新 exports

**Day 3-4: 业务组件处理**
- [ ] 评估 Navbar 是否保留
- [ ] 评估 Auth Layout 是否保留
- [ ] 删除废弃的 Layout 组件

**Day 5: 测试与文档**
- [ ] 编写迁移指南
- [ ] 编写 Breaking Changes 文档
- [ ] 更新 README 和 CHANGELOG

**产出**: 
- Common 3.0.0-alpha.1
- 完整迁移文档

---

## ⏱️ 时间估算

### 详细估算
- **Phase 1**: 1-2 天（准备）
- **Phase 2**: 5 天（简单组件）
- **Phase 3**: 5 天（复杂组件）
- **Phase 4**: 5 天（清理优化）

**总计**: 16-17 天 ≈ **3-3.5 周**

### 风险缓冲
考虑到可能的问题和调试时间：
- **保守估计**: 4 周
- **激进估计**: 3 周

---

## 💰 投入产出分析

### 投入
- **时间**: 3-4 周
- **风险**: 高（影响所有项目）
- **人力**: 1 人全职

### 产出
**直接收益**:
- ✅ 移除 @headlessui/react 依赖
- ✅ 移除 framer-motion 依赖（可选）
- ✅ 包体积减少 ~50KB (gzip)
- ✅ 统一到 shadcn/ui 生态

**间接收益**:
- ✅ 所有项目（Account, Expense, Release）自动受益
- ✅ 更好的文档和社区支持
- ✅ 更现代化的组件实现
- ✅ 更好的 TypeScript 类型支持

**长期收益**:
- ✅ 维护成本降低
- ✅ 新项目启动更快
- ✅ 组件质量更高
- ✅ 技术债务清零

**ROI**: 非常高 ✨

---

## 🚨 风险评估

### 高风险项
1. **Table 组件**: 最复杂，使用广泛
2. **Dialog 组件**: 大量使用，交互复杂
3. **Dropdown/Select**: 使用频繁，边缘情况多

### 风险缓解
1. **分阶段迁移**: 降低单次变更风险
2. **充分测试**: 每个组件独立测试
3. **Alpha 版本**: 先发 alpha 测试
4. **文档详细**: 提供完整迁移指南

---

## 📋 下一步行动

### 立即执行: 创建 3.x 分支

```bash
cd /home/yinxulai/Project/taicode/common
git checkout -b 3.x
git push -u origin 3.x
```

### 设置 shadcn/ui

```bash
cd packages/web
npx shadcn@latest init
```

### 开始第一个组件

选择最简单的开始验证流程：
- Badge (最简单)
- Button (高频)
- Input (高频)

---

## 💡 建议

### 推荐执行顺序
1. ✅ 创建 3.x 分支（5分钟）
2. ✅ 设置 shadcn/ui（10分钟）
3. 🚀 迁移 Badge 组件（30分钟）- 验证流程
4. 🚀 迁移 Button 组件（1小时）- 关键组件
5. 📈 继续按计划执行

### 今天可以完成
- 创建分支
- 设置 shadcn
- 迁移 Badge

**预计时间**: 45 分钟

---

**分析完成时间**: 2026-02-07 08:10  
**下一步**: 等待阿来确认 - 是否立即开始 Common 3.x？
