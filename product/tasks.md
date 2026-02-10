# Common 项目任务

## 🔴 待办任务 (TODO)

### Phase 1: 分析和规划 (Week 1)

#### 1.1 组件使用分析 ✅
- [x] 统计 Release 对 Catalyst 组件的使用（0 处引用）
- [x] 统计 Expense 对 Catalyst 组件的使用（71 处引用）
- [x] 统计 Account 对 Catalyst 组件的使用（0 处引用）
- [x] 生成使用频率报告（`reports/2026-02-10-catalyst-usage-analysis.md`）

**完成时间**: 2026-02-10 14:45  
**关键发现**: 
- ✅ Release 和 Account 已完全移除 Catalyst
- ⚠️ Expense 是唯一使用 Catalyst 的项目（71 处引用）
- 📊 详细分析：9 个组件，预计迁移时间 6-9 小时

#### 1.2 依赖分析 ✅
- [x] 检查 Catalyst 组件之间的依赖关系（27 个组件）
- [x] 检查外部依赖（20 个组件使用 @headlessui/react）
- [x] 确定安全的移除顺序（5 批次，详见分析报告）

**完成时间**: 2026-02-10 15:00  
**关键发现**:
- 🔗 **link.tsx** 是核心依赖（被 8 个组件依赖）
- 🎯 **button.tsx** 是第二核心（被 6 个组件依赖）
- 📦 74% 组件依赖 Headless UI，移除后可减少包体积
- 📋 已制定 27 个组件的 5 批次移除顺序
- ⏱️ Expense 迁移预计 5-7 小时
- 📊 详细分析：`reports/2026-02-10-catalyst-dependency-analysis.md`

#### 1.3 组件分类决策 ✅
- [x] 列出可直接移除的组件（18 个 A 类组件）
- [x] 列出需要适配的组件（5 个 B 类组件）
- [x] 评估保留组件（4 个 C 类组件，最终决定全部移除）

**完成时间**: 2026-02-10 15:05  
**关键决策**:
- ✅ **全部 27 个组件都移除** - 不保留任何 Catalyst 组件
- 📋 分为 3 类：A 类直接删除（18），B 类适配删除（5），C 类评估删除（4）
- 🎯 Common 3.x 定位：专注业务逻辑和工具，不再是 UI 组件库
- 📊 详细决策：`reports/2026-02-10-component-classification.md`

### Phase 2: 组件移除和分类 ✅ (已完成)

#### 2.1 创建 3.x 分支 ✅
- [x] 从 main 创建 3.x 分支
- [x] 更新 package.json 版本为 3.0.0
- [x] 完成分支迁移

**完成时间**: 已在早期完成  
**提交**: `0b19507 - feat(web,playground): 迁移到 Radix UI 和 shadcn,移除 Catalyst 依赖`

#### 2.2 直接移除组件 ✅
- [x] 移除所有 Catalyst 组件（27 个全部移除）
- [x] 更新导出清单
- [x] 更新 TypeScript 类型
- [x] 移除 @headlessui/react 依赖

**完成方式**: 迁移到 shadcn UI（基于 Radix UI）

#### 2.3 文档更新 ⚠️
- [ ] 编写组件替换对照表
- [ ] 编写迁移指南初稿
- [ ] 记录 Breaking Changes

**状态**: 部分完成（分析报告已有，迁移指南待补充）

### Phase 3: 新组件开发 ✅ (已完成)

#### 3.1 确定保留组件清单 ✅
- [x] 评估共享组件需求
- [x] 保留业务逻辑组件（loading-button, signin, toaster, service 等）
- [x] 制定开发规范

**决策**: 仅保留业务逻辑组件，UI 组件由各项目使用 shadcn

#### 3.2 重新实现保留组件 ✅
- [x] loading-button - 带加载状态的按钮组件
- [x] signin - 登录相关组件
- [x] toaster - 通知组件（基于 sonner）
- [x] service - 服务状态管理
- [x] size-provider - 响应式尺寸提供者
- [x] cache-api - 缓存工具
- [x] side-cache - 副作用缓存
- [x] use-observer - MobX observer hook

**完成方式**: 基于 shadcn 和 Radix UI 重新实现

#### 3.3 测试和文档 ⚠️
- [x] 编写单元测试（部分）
- [ ] 编写使用文档（待补充）
- [ ] 更新 README（待更新）

**状态**: 功能完成，文档待补充

### Phase 4: 发布和迁移支持 (进行中)

#### 4.1 版本发布 🟡
- [x] 发布 3.0.0（已发布）
- [x] 在 Account 中测试 ✅
- [x] 在 Release 中测试 ✅
- [ ] 在 Expense 中测试 ⚠️（Expense 还在使用 Catalyst）
- [ ] 修复发现的问题

**当前版本**: 3.0.x  
**状态**: Account 和 Release 已完成迁移，Expense 待迁移

#### 4.2 项目迁移支持 🟡
- [x] 协助 Release 项目迁移 ✅（已完成）
- [x] 协助 Account 项目迁移 ✅（已完成）
- [ ] 协助 Expense 项目迁移 ⚠️（71 处 Catalyst 引用待处理）
- [ ] 处理迁移过程中的问题

**关键阻塞**: Expense 项目仍有 71 处 Catalyst 引用

#### 4.3 文档完善 ⚠️
- [ ] 完整的迁移指南（基础框架已有，需补充细节）
- [ ] FAQ 文档（待创建）
- [ ] 版本对比文档（待创建）

**状态**: 文档待补充

---

## 🟡 进行中 (IN PROGRESS)

### 🚀 Expense 项目 Catalyst 迁移

**优先级**: 🔴 最高  
**状态**: 待开始  
**阻塞原因**: Expense 是最后一个使用 Catalyst 的项目

**迁移范围**:
- 71 处 Catalyst 引用
- 9 个组件需要迁移
- 预计工作量：5-7 小时

**迁移组件列表**:
1. table - 17 处
2. badge - 13 处
3. fieldset - 10 处
4. select - 8 处
5. input - 8 处
6. button - 7 处
7. text - 4 处
8. sidebar - 2 处
9. heading - 1 处

**迁移计划**:
- 阶段 1：简单组件（heading, text, badge）- 30 分钟
- 阶段 2：表单组件（input, select, button, fieldset）- 2 小时
- 阶段 3：复杂组件（table, sidebar）- 3 小时
- 验证测试 - 1 小时

**目标**: 完成后 Common 3.x 可以正式移除所有 Catalyst 代码

---

## 🟢 已完成 (DONE)

### ✅ Common 3.x 重构 - Phase 1 & 2 & 3

**完成时间**: 2026-02-10 之前  
**状态**: ✅ 完成

#### Phase 1: 分析和规划 ✅
- [x] 1.1 组件使用分析（2026-02-10 完成补充分析）
- [x] 1.2 依赖分析（2026-02-10 完成补充分析）
- [x] 1.3 组件分类决策（2026-02-10 完成）

#### Phase 2: 组件移除 ✅
- [x] 创建 3.x 分支
- [x] 移除所有 Catalyst 组件（27 个）
- [x] 迁移到 Radix UI 和 shadcn
- [x] 移除 @headlessui/react 依赖

**关键提交**: `0b19507 - feat(web,playground): 迁移到 Radix UI 和 shadcn,移除 Catalyst 依赖`

#### Phase 3: 新组件开发 ✅
- [x] 保留业务逻辑组件（8 个）
- [x] 基于 shadcn 重新实现
- [x] toaster 迁移到 sonner

**保留的组件**:
- loading-button, signin, toaster, service, size-provider
- cache-api, side-cache, use-observer

---

**目标**: 移除 Catalyst，重新设计共享组件库  
**详细计划**: `designs/common-3x-reconstruction.md`  
**分支**: `3.x`  
**更新时间**: 2026-02-10
