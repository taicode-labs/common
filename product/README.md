# Common 项目仪表盘

**版本**: 2.x (当前) → 3.x (规划中)
**仓库**: Taicode Common Monorepo

---

## 🎯 当前重点：3.x 架构升级

**目标**: 移除 Catalyst 组件，重新设计共享组件库

**详细计划**: `/taicode/product/designs/common-3x-reconstruction.md`

**状态**: 📋 规划中 - 待主人确认关键决策

---

## 📊 当前状态

### 包结构
```
packages/
├── base/          - 基础工具
├── server/        - 服务端共享
└── web/           - Web 共享组件
    └── catalyst/  - 【待移除】30 个 Catalyst 组件
```

### 关键指标
- **Catalyst 组件数**: 30 个
- **项目依赖**: Account, Release, Expense
- **当前版本**: 2.x
- **目标版本**: 3.0.0

---

## 🗺️ 3.x 规划

### Phase 1: 分析 (Week 1)
- 组件使用统计
- 依赖分析
- 分类决策

### Phase 2: 移除 (Week 2-3)
- 创建 3.x 分支
- 移除 Catalyst
- 更新文档

### Phase 3: 重构 (Week 4-5)
- 重新设计必要组件
- 开发和测试

### Phase 4: 发布 (Week 6-8)
- 版本发布
- 迁移支持

---

## ✅ 待确认决策

1. **Common 定位**: 纯业务组件库 or 完整 UI 库？
2. **保留组件**: 哪些组件真正需要共享？
3. **shadcn 管理**: Common 统一 or 各项目独立？

**建议**: 纯业务 + 各项目独立 shadcn

---

## 📋 任务清单

详见 `tasks/todo.md`

**总进度**: 0/4 phases (0%)

---

**更新时间**: 2026-02-06 21:27
